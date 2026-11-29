/** Yield during large copies so loading a deck leaves time for UI and playback. */
export async function copyPcmChannels(buffer: AudioBuffer, signal?: AbortSignal) {
  const channels: ArrayBuffer[] = []
  const chunk = 256 * 1024
  let deadline = performance.now() + 4
  for (let channel = 0; channel < Math.min(2, buffer.numberOfChannels); channel++) {
    const samples = new Float32Array(buffer.length)
    for (let offset = 0; offset < samples.length; offset += chunk) {
      if (performance.now() >= deadline) {
        await new Promise(resolve => setTimeout(resolve, 0))
        deadline = performance.now() + 4
      }
      signal?.throwIfAborted()
      buffer.copyFromChannel(samples.subarray(offset, offset + chunk), channel, offset)
    }
    channels.push(samples.buffer)
  }
  return channels
}
