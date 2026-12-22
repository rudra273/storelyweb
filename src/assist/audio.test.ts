import { afterEach, expect, test, vi } from 'vitest'
import { audioDevice, samples } from './audio'

afterEach(() => vi.unstubAllGlobals())

test('decodes little-endian PCM and rejects malformed or unbounded frames', () => {
  expect([...samples(new Uint8Array([0, 128, 0, 64, 255, 127]).buffer)]).toEqual([-1, 0.5, 32767 / 32768])
  expect(() => samples(new ArrayBuffer(1))).toThrow()
  expect(() => samples(new ArrayBuffer(500000))).toThrow()
})

test('stops a microphone granted after the user already left checkout', async () => {
  const stop = vi.fn()
  const close = vi.fn()
  const controller = new AbortController()
  vi.stubGlobal('AudioContext', class {
    sampleRate = 16000
    audioWorklet = { addModule: vi.fn() }
    resume = vi.fn()
    close = close
  })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => {
    controller.abort()
    return { getTracks: () => [{ stop }] }
  } } })
  await expect(audioDevice(controller.signal, vi.fn()).prepare()).rejects.toThrow()
  expect(stop).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledOnce()
})
