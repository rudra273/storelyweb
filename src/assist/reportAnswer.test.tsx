import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeApi, ok, renderApp, SIGNED_IN } from '../test-utils'
import cases from './fixtures/v3/cases/analyst.json'
import messages from './fixtures/v3/cases/messages.json'
import { ReportDialog } from './ReportAnswer'
import type { AccessV2 } from './v3'

type Body = Record<string, unknown>
const root = '/v1/shops/s1/ai'
const example = messages.valid[0]!.message as AccessV2
const access: AccessV2 = { ...example, analyst: { ...example.analyst, questions_left: 5, chats_left: 1 } }
const reply = (cases.cases.find(c => c.id === 'analyst-no-tool') as unknown as { exchanges: { reply: Body }[] }).exchanges[0]!.reply
const QUESTION = 'How do I add an item?'
const ANSWER = 'Open Items and tap Add.'
const FAILED = 'Could not send. Check your internet and try again.'

beforeEach(() => localStorage.setItem('storely.ai-notice.u1', '2'))
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear() })

/** Opens the chat with one answer. `report` answers POST /ai/reports. */
async function answered(report: () => Response | Promise<Response>, left = access) {
  const calls = fakeApi([...SIGNED_IN, ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }]), ok('GET', root + '/access?v=2', access),
    ok('POST', root + '/chat', (_: string, body: Body) => ({ ...reply, access: left, conversation_id: body.conversation_id, turn_id: body.turn_id }))])
  const other = globalThis.fetch
  const sent: Body[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path !== root + '/reports') return other(path, init)
    expect(init.method).toBe('POST')
    sent.push(JSON.parse(init.body as string) as Body)
    return report()
  })
  renderApp('/assist')
  fireEvent.change(await screen.findByLabelText('Your question'), { target: { value: QUESTION } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByRole('button', { name: 'Report this answer' })
  return { calls, sent }
}
const open = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Report this answer' }))
  return screen.findByRole('dialog', { name: 'Report this answer' })
}
const refuse = (status: number, code: string) => () => new Response(JSON.stringify({ error: { code, message: 'server text' } }), { status })
const accept = () => new Response(null, { status: 204 })

test('nothing is sent before Send report, and closing sends nothing', async () => {
  const { sent } = await answered(accept)
  const dialog = await open()
  expect(within(dialog).getAllByRole('radio')).toHaveLength(3)
  expect(within(dialog).getByRole('radio', { name: 'Wrong information' })).toBeChecked()
  expect(within(dialog).getByText('This question and answer will be sent to the Storely team.')).toBeVisible()
  expect(within(dialog).getByLabelText('Tell us more (optional)')).toHaveAttribute('maxlength', '500')
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Something else' }))
  await userEvent.type(within(dialog).getByLabelText('Tell us more (optional)'), 'Hello')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(sent).toEqual([])
  expect(screen.getByRole('button', { name: 'Report this answer' })).toHaveFocus()
})

test('sends the exact body, thanks the person, and marks the answer Reported for good', async () => {
  const { sent } = await answered(accept)
  const dialog = await open()
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Offensive or harmful' }))
  await userEvent.type(within(dialog).getByLabelText('Tell us more (optional)'), ' Rude words ')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Send report' }))
  expect(await screen.findByText('Thank you. Your report was sent.')).toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(sent).toEqual([{ client: 'web', reason: 'offensive', note: 'Rude words', question: QUESTION, answer: ANSWER }])
  const mark = await screen.findByText('Reported')
  expect(mark).toHaveFocus()
  expect(screen.queryByRole('button', { name: 'Report this answer' })).toBeNull()
  // Still marked after a look at another page.
  fireEvent.click(screen.getByRole('link', { name: 'Subscription' }))
  await waitFor(() => expect(screen.queryByText('Reported')).toBeNull())
  fireEvent.click(await screen.findByRole('link', { name: 'Storely AI' }))
  expect(await screen.findByText('Reported')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Report this answer' })).toBeNull()
})

test('an empty note is left out, and long texts are cut to whole characters', async () => {
  const calls = fakeApi([{ method: 'POST', path: root + '/reports', status: 204 }])
  const onSent = vi.fn()
  render(<ReportDialog base={root} question={'q'.repeat(2001)} answer={'a'.repeat(7999) + '🙂🙂'} onClose={() => {}} onSent={onSent} />)
  await userEvent.click(screen.getByRole('button', { name: 'Send report' }))
  await waitFor(() => expect(onSent).toHaveBeenCalledOnce())
  expect(calls.map(c => c.body)).toEqual([{ client: 'web', reason: 'wrong', question: 'q'.repeat(2000), answer: 'a'.repeat(7999) + '🙂' }])
})

test.each([
  ['the daily limit', refuse(429, 'ai_report_limit'), 'You have sent many reports today. Please try again tomorrow.'],
  ['an email that failed', refuse(503, 'ai_report_failed'), FAILED],
  ['no connection', () => { throw new TypeError('offline') }, FAILED],
])('%s keeps the dialog and what was typed, and it can be sent again', async (_, first, message) => {
  let tries = 0
  const { sent } = await answered(() => tries++ ? accept() : first())
  const dialog = await open()
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Something else' }))
  await userEvent.type(within(dialog).getByLabelText('Tell us more (optional)'), 'Wrong total')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Send report' }))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(message)
  expect(within(dialog).getByLabelText('Tell us more (optional)')).toHaveValue('Wrong total')
  expect(within(dialog).getByRole('radio', { name: 'Something else' })).toBeChecked()
  expect(screen.queryByText('Reported')).toBeNull()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Send report' }))
  expect(await screen.findByText('Reported')).toBeVisible()
  expect(sent).toHaveLength(2)
  expect(sent[1]).toEqual(sent[0])
})

test('a second press while sending does nothing', async () => {
  let release = () => {}
  const { sent } = await answered(() => new Promise<Response>(resolve => { release = () => resolve(accept()) }))
  const dialog = await open()
  const form = dialog.querySelector('form')!
  fireEvent.submit(form)
  fireEvent.submit(form)
  const button = await within(dialog).findByRole('button', { name: 'Sending…' })
  expect(button).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: 'Close' })).toBeDisabled()
  fireEvent.click(button)
  fireEvent.submit(form)
  await waitFor(() => expect(sent).toHaveLength(1))
  release()
  expect(await screen.findByText('Reported')).toBeVisible()
  expect(sent).toHaveLength(1)
})

test('an answer can be reported after today’s questions are used', async () => {
  const { sent } = await answered(accept, { ...access, analyst: { available: false, questions_left: 0, chats_left: null }, reason: 'ai_daily_limit' })
  expect(await screen.findByText(/Today’s questions are used/)).toBeVisible()
  await userEvent.click(within(await open()).getByRole('button', { name: 'Send report' }))
  await screen.findByText('Reported')
  expect(sent).toHaveLength(1)
})
