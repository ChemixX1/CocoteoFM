import { computeAutoGain } from "./autogain"
import { analyzeBeatGrid } from "./beatgrid"
import { detectKey } from "./key"
import { computePeaks } from "./peaks"
import { detectSoundBounds } from "./sound-bounds"
import type { BeatGrid, KeyInfo } from "./types"

export interface WorkerAnalyzeRequest {
  id: number
  channels: ArrayBuffer[]
  sampleRate: number
  length: number
  skipMusical: boolean
}

export interface WorkerAnalyzeResponse {
  id: number
  channels: ArrayBuffer[]
  grid: BeatGrid | null
  key: KeyInfo | null
  gain: number
  soundStart: number
  soundEnd: number
  zoomPeaks: ArrayBuffer
  peaks: ArrayBuffer
}

function createBufferShim(channels: Float32Array[], sampleRate: number, length: number): AudioBuffer {
  const duration = sampleRate > 0 ? length / sampleRate : 0
  return {
    sampleRate,
    length,
    duration,
    numberOfChannels: channels.length,
    getChannelData(channel: number) {
      return channels[Math.min(channel, channels.length - 1)]
    },
    copyFromChannel(destination: Float32Array, channelNumber: number, bufferOffset = 0) {
      const src = channels[Math.min(channelNumber, channels.length - 1)]
      const end = Math.min(src.length, bufferOffset + destination.length)
      if (end > bufferOffset) {
        destination.set(src.subarray(bufferOffset, end))
      }
    },
    copyToChannel() {
      /* unused in analysis */
    },
  } as unknown as AudioBuffer
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerAnalyzeRequest>) => void) | null
  postMessage(message: unknown, transfer: Transferable[]): void
}

const ctx = self as unknown as WorkerScope

ctx.onmessage = async (event: MessageEvent<WorkerAnalyzeRequest>) => {
  const { id, channels: rawBuffers, sampleRate, length, skipMusical } = event.data
  const floatChannels = rawBuffers.map((b) => new Float32Array(b))
  const shim = createBufferShim(floatChannels, sampleRate, length)

  let grid: BeatGrid | null = null
  let key: KeyInfo | null = null
  if (!skipMusical) {
    ;[grid, key] = await Promise.all([analyzeBeatGrid(shim), detectKey(shim)])
  }
  const gain = computeAutoGain(shim)
  const peaksArr = computePeaks(shim)
  const { soundStart, soundEnd } = detectSoundBounds(shim, peaksArr, skipMusical)
  const peaksBuffer = peaksArr.buffer.slice(0) as ArrayBuffer

  const zoomPeaks = computePeaks(shim, Math.max(1, Math.ceil(shim.duration * 120))).buffer as ArrayBuffer

  const response: WorkerAnalyzeResponse = {
    id,
    channels: rawBuffers,
    grid,
    key,
    gain,
    soundStart,
    soundEnd,
    zoomPeaks,
    peaks: peaksBuffer,
  }
  ctx.postMessage(response, [...rawBuffers, peaksBuffer, zoomPeaks])
}
