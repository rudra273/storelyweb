import worklet from './capture.worklet.js?url&no-inline'

export function samples(bytes: ArrayBuffer) {
  if (bytes.byteLength % 2 !== 0 || !bytes.byteLength || bytes.byteLength > 192000) throw new Error('Invalid PCM')
  const view = new DataView(bytes)
  const data = new Float32Array(bytes.byteLength / 2)
  for (let i = 0; i < data.length; i++) data[i] = view.getInt16(i * 2, true) / 32768
  return data
}

/** One device stream per explicit press. Only start capturing after the server accepts the ticket. */
export function audioDevice(signal: AbortSignal, onEnded: () => void) {
  const context = new AudioContext({ sampleRate: 16000 })
  let stream: MediaStream | undefined
  let processor: AudioWorkletNode | undefined
  let next = 0
  let drained: (() => void) | undefined
  const queue = new Set<AudioBufferSourceNode>()

  function interrupt() {
    for (const part of queue) part.stop()
    queue.clear()
    drained?.()
    next = 0
  }
  signal.addEventListener('abort', () => {
    stream?.getTracks().forEach(track => track.stop())
    processor?.port.close()
    processor?.disconnect()
    interrupt()
    void context.close()
  }, { once: true })

  return {
    async prepare() {
      if (!context.audioWorklet || context.sampleRate !== 16000) throw new Error('Voice unsupported')
      await context.resume()
      signal.throwIfAborted()
      await context.audioWorklet.addModule(worklet)
      signal.throwIfAborted()
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        video: false,
      })
      if (signal.aborted) {
        stream.getTracks().forEach(track => track.stop())
        signal.throwIfAborted()
      }
      for (const track of stream.getAudioTracks()) {
        track.addEventListener('ended', onEnded, { once: true })
        track.addEventListener('mute', onEnded, { once: true })
      }
    },
    listen(enabled: boolean) {
      for (const track of stream?.getAudioTracks() ?? []) track.enabled = enabled
    },
    capture(send: (bytes: ArrayBuffer) => void) {
      if (!stream || signal.aborted || processor) return
      processor = new AudioWorkletNode(context, 'storely-capture', { channelCount: 1, channelCountMode: 'explicit', numberOfOutputs: 0 })
      processor.onprocessorerror = onEnded
      processor.port.onmessage = ({ data }) => { if (!signal.aborted) send(data) }
      context.createMediaStreamSource(stream).connect(processor)
    },
    play(bytes: ArrayBuffer) {
      if (signal.aborted) return
      const data = samples(bytes)
      if (next - context.currentTime > 15 || queue.size > 750) throw new Error('Playback stalled')
      const part = context.createBufferSource()
      const audio = context.createBuffer(1, data.length, 24000)
      audio.copyToChannel(data, 0)
      part.buffer = audio
      part.connect(context.destination)
      queue.add(part)
      part.onended = () => {
        queue.delete(part)
        if (!queue.size) drained?.()
      }
      next = Math.max(context.currentTime, next)
      part.start(next)
      next += audio.duration
    },
    async drain() {
      if (queue.size) await new Promise<void>(resolve => { drained = resolve })
      drained = undefined
    },
    interrupt,
    /** The short sound when an item goes on the bill. Quiet, so the mic does not hear it as speech. */
    chime() {
      if (signal.aborted) return
      const tone = context.createOscillator()
      const volume = context.createGain()
      const now = context.currentTime
      tone.frequency.value = 880
      volume.gain.setValueAtTime(0.08, now)
      volume.gain.exponentialRampToValueAtTime(0.001, now + 0.12)
      tone.connect(volume).connect(context.destination)
      tone.start(now)
      tone.stop(now + 0.12)
    },
  }
}
