import type { WorkerAnalyzeRequest, WorkerAnalyzeResponse } from "./analyzer.worker"
import { computeAutoGain } from "./autogain"
import { analyzeBeatGrid } from "./beatgrid"
import { detectKey } from "./key"
import { computePeaks } from "./peaks"
import { detectSoundBounds } from "./sound-bounds"
import type { BeatGrid, KeyInfo } from "./types"

export interface OffThreadAnalysisResult {
  channels: ArrayBuffer[]
  grid: BeatGrid | null
  key: KeyInfo | null
  gain: number
  soundStart: number
  soundEnd: number
  peaks: Float32Array
}

let workerInstance: Worker | null = null
let seq = 1
const pending = new Map<
  number,
  { resolve: (res: OffThreadAnalysisResult) => void; reject: (err: unknown) => void }
>()

function getAnalyzerWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL("./analyzer.worker.ts", import.meta.url), {
        type: "module",
      })
      workerInstance.onmessage = (e: MessageEvent<WorkerAnalyzeResponse>) => {
        const msg = e.data
        const entry = pending.get(msg.id)
        if (!entry) return
        pending.delete(msg.id)
        entry.resolve({
          channels: msg.channels,
          grid: msg.grid,
          key: msg.key,
          gain: msg.gain,
          soundStart: msg.soundStart,
          soundEnd: msg.soundEnd,
          peaks: new Float32Array(msg.peaks),
        })
      }
      workerInstance.onerror = (err) => {
        for (const [, entry] of pending) entry.reject(err)
        pending.clear()
        workerInstance?.terminate()
        workerInstance = null
      }
    } catch {
      workerInstance = null
    }
  }
  return workerInstance
}

const yieldMacrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/**
 * Decodes encoded audio bytes on an isolated OfflineAudioContext so the
 * live playback AudioContext never experiences lock contention or underruns.
 */
export async function decodeAudioIsolated(
  bytes: ArrayBuffer,
  targetSampleRate: number
): Promise<AudioBuffer> {
  const rate = targetSampleRate > 0 ? targetSampleRate : 48000
  const offline = new OfflineAudioContext(2, 1, rate)
  return await offline.decodeAudioData(bytes)
}

/**
 * Extracts stereo/mono PCM channels with macrotask yields between channels
 * and runs beatgrid, key, auto-gain, and waveform peaks inside a dedicated
 * background Web Worker so the main UI & WebRTC threads never stall.
 */
export async function analyzeAudioOffThread(
  buffer: AudioBuffer,
  skipMusical: boolean
): Promise<OffThreadAnalysisResult> {
  const numCh = Math.min(buffer.numberOfChannels, 2)
  const channels: ArrayBuffer[] = []
  for (let c = 0; c < numCh; c++) {
    await yieldMacrotask()
    const copy = new Float32Array(buffer.length)
    buffer.copyFromChannel(copy, c)
    channels.push(copy.buffer)
  }

  const worker = getAnalyzerWorker()
  if (!worker) {
    await yieldMacrotask()
    const [grid, key] = skipMusical
      ? [null, null]
      : await Promise.all([analyzeBeatGrid(buffer), detectKey(buffer)])
    await yieldMacrotask()
    const gain = computeAutoGain(buffer)
    const peaks = computePeaks(buffer)
    const { soundStart, soundEnd } = detectSoundBounds(buffer, peaks, skipMusical)
    return { channels, grid, key, gain, soundStart, soundEnd, peaks }
  }

  const id = seq++
  const request: WorkerAnalyzeRequest = {
    id,
    channels,
    sampleRate: buffer.sampleRate,
    length: buffer.length,
    skipMusical,
  }
  return await new Promise<OffThreadAnalysisResult>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    worker.postMessage(request, channels)
  })
}
