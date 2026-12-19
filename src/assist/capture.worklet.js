/* global AudioWorkletProcessor, registerProcessor, sampleRate */
// The AudioContext supplies mono 16 kHz input. Transfer 20 ms of PCM at a time.
class StorelyCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.offset = 0
    this.frame = new DataView(new ArrayBuffer(640))
  }

  process(inputs) {
    if (sampleRate !== 16000) return false
    const channel = inputs[0]?.[0]
    if (!channel) return true
    for (const sample of channel) {
      this.frame.setInt16(this.offset, Math.max(-32768, Math.min(32767, Math.round(sample * 32768))), true)
      this.offset += 2
      if (this.offset === this.frame.byteLength) {
        this.port.postMessage(this.frame.buffer, [this.frame.buffer])
        this.offset = 0
        this.frame = new DataView(new ArrayBuffer(640))
      }
    }
    return true
  }
}

registerProcessor('storely-capture', StorelyCapture)
