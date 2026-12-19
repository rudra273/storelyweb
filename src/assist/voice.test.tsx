import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { fakeApi, ok, renderApp, SIGNED_IN } from '../test-utils'
import { installInvoiceLocks } from '../billing/checkout/invoiceLocksTestSupport'
import type { Start } from './contract'
import fixture from './F01.json'
import { liveUrl } from './voice'

let frame: (bytes: ArrayBuffer) => void
const mic = vi.hoisted(() => ({
  listen: vi.fn(), prepare: vi.fn(), capture: vi.fn(), interrupt: vi.fn(), play: vi.fn(), drain: vi.fn(),
}))
vi.mock('./audio', async importOriginal => ({
  ...await importOriginal<typeof import('./audio')>(),
  audioDevice: () => mic,
}))

class Socket {
  static OPEN = 1
  static instance: Socket
  readonly readyState = 1
  readonly bufferedAmount = 0
  onopen?: () => void
  onmessage?: (message: { data: string | ArrayBuffer }) => void
  send = vi.fn()
  close = vi.fn()
  url: string
  constructor(url: string) { this.url = url; Socket.instance = this }
  receive(data: object) { this.onmessage?.({ data: data instanceof ArrayBuffer ? data : JSON.stringify(data) }) }
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks() })

const base = '/v1/shops/s1/ai'
async function setup() {
  installInvoiceLocks()
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('AudioWorkletNode', class {})
  vi.stubGlobal('WebSocket', Socket)
  const original = navigator
  vi.stubGlobal('navigator', new Proxy(original, { get: (target, key) => key === 'mediaDevices' ? { getUserMedia: vi.fn() } : Reflect.get(target, key, target) }))
  mic.capture.mockImplementation(callback => { frame = callback })
  const calls = fakeApi([
    ...SIGNED_IN,
    ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Store', role: 'staff' }]),
    ok('GET', base + '/access', { contract_version: 1, features: ['bill'], modes: ['text', 'voice'] }),
    ok('POST', base + '/sessions', { session_id: 's', task_id: 't' }),
    ok('POST', base + '/sessions/s/ticket', { ticket: 'single-use' }),
    ok('GET', /products\?q=milk/, { items: [{ name: 'Milk', uuid: 'p', selling_price: '25', unit_name: 'pack' }] }),
    ok('GET', /products\?q=rice/, { items: [] }),
    ok('GET', new RegExp('products[?]q=' + encodeURIComponent('चावल')), { items: [{ name: 'चावल', uuid: 'r', selling_price: '40', unit_name: 'किलो' }] }),
    ok('POST', base + '/sessions/s/events', { events: [] }),
  ])
  renderApp('/billing/new')
  fireEvent.click(await screen.findByText(/Assist · Add items by voice/))
  expect(screen.getByText('Start voice')).toHaveAccessibleDescription(/Google Gemini/)
  fireEvent.click(screen.getByText('Start voice'))
  return calls
}

test('one-use ticket, voice edits, playback interruption, acknowledgement and teardown', async () => {
  const calls = await setup()
  await waitFor(() => expect(Socket.instance?.onopen).toBeDefined())
  const socket = Socket.instance
  expect(socket.url).toBe('wss://' + window.location.host + base + '/live')
  socket.onopen?.()
  expect(JSON.parse(socket.send.mock.calls[0]![0])).toEqual({ type: 'auth', session_id: 's', ticket: 'single-use' })
  expect(mic.capture).not.toHaveBeenCalled()
  act(() => socket.receive({ type: 'session.ready' }))
  const talk = () => { for (let i = 0; i < 5; i++) frame(new Int16Array(320).fill(4096).buffer) }
  act(() => {
    for (let i = 0; i < 40; i++) frame(new ArrayBuffer(640))
    frame(new Int16Array(320).fill(4096).buffer)
    frame(new ArrayBuffer(640))
  })
  expect(socket.send).toHaveBeenCalledTimes(1)
  act(talk)
  expect(socket.send).toHaveBeenCalledTimes(17) // auth, start and 15 pre-roll frames
  const first = JSON.parse(socket.send.mock.calls[1]![0])
  expect(first).toMatchObject({ type: 'turn.start', base_revision: '0' })
  act(() => {
    socket.receive({ type: 'input.partial', text: 'Add milk' })
    frame(new ArrayBuffer(640))
  })
  expect(screen.getByText('Add milk')).toBeVisible()
  expect(calls.some(c => /products\?q=milk/.test(c.path))).toBe(false)
  fireEvent.click(screen.getByText('Finish speaking'))
  expect(socket.send.mock.calls[18]?.[0]).toBe('{"type":"turn.end"}')
  const start = calls.find(c => c.path.endsWith('/sessions'))?.body as Start
  expect(start.mode).toBe('voice')
  act(() => {
    socket.receive({ type: 'turn.result', events: [{ ...fixture.event, cart_id: start.cart_id, session_id: 's', task_id: 't', turn_id: first.turn_id, base_revision: '0' }] })
    socket.receive(new ArrayBuffer(320))
    frame(new ArrayBuffer(640))
  })
  expect(mic.play).toHaveBeenCalledOnce()
  expect(mic.listen).toHaveBeenLastCalledWith(false)
  expect(socket.send).toHaveBeenCalledTimes(19)
  fireEvent.click(screen.getByText('Skip reply'))
  expect(mic.interrupt).toHaveBeenCalledOnce()
  act(() => socket.receive({ type: 'turn.complete' }))
  await waitFor(() => expect(mic.listen).toHaveBeenLastCalledWith(true))
  expect(calls.find(c => c.path.endsWith('/events'))?.body).toMatchObject({
    payload: { results: [{ status: 'applied' }, { status: 'applied' }] },
  })
  act(() => { for (let i = 0; i < 100; i++) frame(new ArrayBuffer(640)) })
  expect(socket.send).toHaveBeenCalledTimes(19)
  act(talk)
  expect(JSON.parse(socket.send.mock.calls[19]![0])).toMatchObject({ type: 'turn.start', previous_revision: '1', base_revision: '1' })
  expect(calls.filter(c => c.path.endsWith('/events'))).toHaveLength(1)
  expect(calls.some(c => c.path.endsWith('/bills'))).toBe(false)
  act(() => window.dispatchEvent(new Event('pagehide')))
  expect(socket.close).toHaveBeenCalledOnce()
  expect(screen.getByLabelText('Bill instruction')).toBeEnabled()
})

test('permission denial leaves checkout editable and spends no server task', async () => {
  mic.prepare.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
  const calls = await setup()
  await screen.findByText(/Microphone access was denied/)
  expect(screen.getByLabelText('Bill instruction')).toBeEnabled()
  expect(calls.some(c => c.path.endsWith('/sessions'))).toBe(false)
})

test.each(['ws://api.example.org', 'wss://user@api.example.org', 'wss://api.example.org/?token=test'])('rejects unsafe voice target %s', origin => {
  vi.stubEnv('VITE_STORELY_VOICE_ORIGIN', origin)
  expect(() => liveUrl(base)).toThrow()
})
