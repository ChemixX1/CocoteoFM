import { DeckEngine } from "./deck-engine"
import type { DeckId } from "./types"
import { getVinylWorkletUrl } from "./vinyl-worklet"

export interface OneShotOptions {
  offset?: number
  duration?: number
  duckLevel?: number
  attack?: number
  release?: number
  signal?: AbortSignal
}

/**
 * Top-level audio graph: two decks -> master gain -> limiter -> speakers,
 * with parallel taps (all post-limiter, so meters show what you hear)
 * for recording, the stereo VU pair, and the console glow.
 */
export class AudioEngine {
  readonly ctx: AudioContext
  readonly musicBus: GainNode
  readonly master: GainNode
  /** Brickwall-ish safety limiter so hot mixes don't clip the output. */
  readonly limiter: DynamicsCompressorNode
  readonly masterAnalyser: AnalyserNode
  readonly masterAnalyserL: AnalyserNode
  readonly masterAnalyserR: AnalyserNode
  /** Inaudible low-passed mono tap of the master, for the console glow. */
  readonly glowAnalyser: AnalyserNode
  readonly decks: Record<DeckId, DeckEngine>

  private readonly recordDest: MediaStreamAudioDestinationNode
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  recordingStartedAt: number | null = null
  private oneShotSource: AudioBufferSourceNode | null = null
  private oneShotGain: GainNode | null = null
  private readonly voiceHpf: BiquadFilterNode
  private readonly voicePresence: BiquadFilterNode
  private readonly meterScratch = new Float32Array(1024)
  activeOneShotId: string | null = null
  activeOneShotMeta: { title: string; artist: string } | null = null

  /** Current crossfader position (engine-owned so automation moves the UI). */
  crossfade = 0
  /** Current master volume (0..1, engine-owned so Auto-DJ & UI stay synced). */
  masterVolume = 0.9
  version = 0
  private listeners = new Set<() => void>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit() {
    this.version++
    for (const listener of this.listeners) listener()
  }

  constructor() {
    this.ctx = new AudioContext({ latencyHint: "playback" })
    this.musicBus = this.ctx.createGain()
    this.musicBus.gain.value = 1
    this.master = this.ctx.createGain()
    this.master.gain.value = 0.9
    this.musicBus.connect(this.master)

    // Broadcast voiceover chain: trims sub-bass rumble (<85 Hz) and adds gentle
    // FM vocal presence (~3.2 kHz) so station IDs sit cleanly over club basslines.
    this.voiceHpf = this.ctx.createBiquadFilter()
    this.voiceHpf.type = "highpass"
    this.voiceHpf.frequency.value = 85
    this.voiceHpf.Q.value = 0.707
    this.voicePresence = this.ctx.createBiquadFilter()
    this.voicePresence.type = "peaking"
    this.voicePresence.frequency.value = 3200
    this.voicePresence.Q.value = 0.85
    this.voicePresence.gain.value = 2.2
    this.voiceHpf.connect(this.voicePresence)
    this.voicePresence.connect(this.master)

    // Safety limiter: hard-knee, high-ratio compression that only bites
    // when both decks stack up near full scale.
    this.limiter = this.ctx.createDynamicsCompressor()
    this.limiter.threshold.value = -1.5
    this.limiter.knee.value = 0
    this.limiter.ratio.value = 20
    this.limiter.attack.value = 0.002
    this.limiter.release.value = 0.25
    this.master.connect(this.limiter)

    this.masterAnalyser = this.ctx.createAnalyser()
    this.masterAnalyser.fftSize = 1024
    this.recordDest = this.ctx.createMediaStreamDestination()

    this.limiter.connect(this.masterAnalyser)
    this.masterAnalyser.connect(this.ctx.destination)
    this.limiter.connect(this.recordDest)

    // Per-channel taps for the stereo master VU pair.
    this.masterAnalyserL = this.ctx.createAnalyser()
    this.masterAnalyserL.fftSize = 1024
    this.masterAnalyserR = this.ctx.createAnalyser()
    this.masterAnalyserR.fftSize = 1024
    const splitter = this.ctx.createChannelSplitter(2)
    this.limiter.connect(splitter)
    splitter.connect(this.masterAnalyserL, 0)
    splitter.connect(this.masterAnalyserR, 1)

    // Silent side-chain: low-pass the master so only the bass remains
    // (the analyser downmixes to mono), and dead-end it — this branch
    // never reaches the speakers. It only feeds the UI glow.
    const glowFilter = this.ctx.createBiquadFilter()
    glowFilter.type = "lowpass"
    glowFilter.frequency.value = 70
    glowFilter.Q.value = 0.7
    this.glowAnalyser = this.ctx.createAnalyser()
    this.glowAnalyser.fftSize = 512
    this.limiter.connect(glowFilter)
    glowFilter.connect(this.glowAnalyser)

    const workletReady = this.ctx.audioWorklet.addModule(getVinylWorkletUrl())
    this.decks = {
      A: new DeckEngine(this.ctx, this.musicBus, workletReady),
      B: new DeckEngine(this.ctx, this.musicBus, workletReady),
    }
    this.setCrossfade(0)
  }

  async resume() {
    if (this.ctx.state === "suspended") await this.ctx.resume()
  }

  /**
   * value in -1 (full A) .. 1 (full B). Plateau curve: each deck plays at
   * full volume across its own half; only past the middle does it fade,
   * reaching silence at the opposite end. The fade half follows a cosine
   * for a smooth roll-off.
   */
  setCrossfade(value: number) {
    this.crossfade = Math.min(1, Math.max(-1, value))
    const fadeA = Math.max(0, this.crossfade) // A fades only on B's half
    const fadeB = Math.max(0, -this.crossfade) // B fades only on A's half
    this.decks.A.setCrossfadeGain(Math.cos((fadeA * Math.PI) / 2))
    this.decks.B.setCrossfadeGain(Math.cos((fadeB * Math.PI) / 2))
    this.emit()
  }

  /** Relabel the two live channels without copying PCM or restarting the incoming playhead. */
  promoteDeckBToDeckA() {
    const { A, B } = this.decks
    if (!B.track) return
    A.clearTrack()
    this.decks.A = B
    this.decks.B = A
    this.setCrossfade(-1)
  }

  private masterSetting = 0.9
  private mixContour = 1

  getMasterSetting(): number {
    return this.masterSetting
  }

  setMasterVolume(volume: number) {
    this.masterSetting = Math.min(1, Math.max(0, volume))
    this.updateMasterGain()
  }

  setMixContour(factor: number) {
    this.mixContour = Number.isFinite(factor) ? Math.min(1.08, Math.max(0.2, factor)) : 1
    this.updateMasterGain()
  }

  /**
   * Adapts the Master dynamics processor between manual club limiting,
   * continuous FM broadcast warmth, and tight dual-deck mix glue.
   */
  setMasterDynamics(mode: "standard" | "broadcast" | "mix-glue") {
    const t = this.ctx.currentTime
    if (mode === "mix-glue") {
      this.limiter.threshold.setTargetAtTime(-2.8, t, 0.04)
      this.limiter.knee.setTargetAtTime(4, t, 0.04)
      this.limiter.ratio.setTargetAtTime(14, t, 0.04)
      this.limiter.attack.setTargetAtTime(0.002, t, 0.02)
      this.limiter.release.setTargetAtTime(0.14, t, 0.05)
    } else if (mode === "broadcast") {
      this.limiter.threshold.setTargetAtTime(-2.2, t, 0.05)
      this.limiter.knee.setTargetAtTime(3, t, 0.05)
      this.limiter.ratio.setTargetAtTime(12, t, 0.05)
      this.limiter.attack.setTargetAtTime(0.003, t, 0.03)
      this.limiter.release.setTargetAtTime(0.18, t, 0.06)
    } else {
      this.limiter.threshold.setTargetAtTime(-1.5, t, 0.05)
      this.limiter.knee.setTargetAtTime(0, t, 0.05)
      this.limiter.ratio.setTargetAtTime(20, t, 0.05)
      this.limiter.attack.setTargetAtTime(0.002, t, 0.02)
      this.limiter.release.setTargetAtTime(0.25, t, 0.06)
    }
  }

  /** Zero-allocation RMS read of the post-limiter master output for dead-air detection. */
  readMasterRms(): number {
    const buf =
      this.meterScratch.length === this.masterAnalyser.fftSize
        ? this.meterScratch
        : new Float32Array(this.masterAnalyser.fftSize)
    this.masterAnalyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (let i = 0; i < buf.length; i += 2) {
      const s = buf[i]
      sum += s * s
    }
    return Math.sqrt(sum / (buf.length / 2))
  }

  private updateMasterGain() {
    this.masterVolume = Math.min(1, Math.max(0, this.masterSetting * this.mixContour))
    this.master.gain.setTargetAtTime(this.masterVolume ** 2, this.ctx.currentTime, 0.015)
    this.emit()
  }

  get recording() {
    return this.recorder?.state === "recording"
  }

  // Cocoteo FM broadcasts the same post-limiter stereo bus as the recorder.
  get broadcastStream() {
    return this.recordDest.stream
  }

  /** Play a locución / jingle one-shot straight into the master broadcast bus (with smooth music auto-duck). */
  async playOneShot(
    id: string,
    buffer: AudioBuffer,
    gain = 1,
    meta?: { title: string; artist: string },
    duckMusic = true,
    options: OneShotOptions = {}
  ) {
    await this.resume()
    options.signal?.throwIfAborted()
    this.stopOneShot()
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    const gainNode = this.ctx.createGain()
    const now = this.ctx.currentTime
    const offset = Math.min(buffer.duration, Math.max(0, options.offset ?? 0))
    const duration = Math.min(buffer.duration - offset, options.duration ?? buffer.duration)
    if (duration <= 0) return
    const level = Math.min(1.5, Math.max(0.1, gain || 1))
    const attack = Math.min(duration / 4, Math.max(0.01, options.attack ?? 0.025))
    const release = Math.min(duration / 4, Math.max(0.02, options.release ?? 0.1))
    gainNode.gain.setValueAtTime(0, now)
    gainNode.gain.linearRampToValueAtTime(level, now + attack)
    gainNode.gain.setValueAtTime(level, now + duration - release)
    gainNode.gain.linearRampToValueAtTime(0, now + duration)
    source.connect(gainNode)
    gainNode.connect(this.voiceHpf)
    if (duckMusic) {
      this.musicBus.gain.cancelScheduledValues(now)
      this.musicBus.gain.setTargetAtTime(Math.min(1, Math.max(0.08, options.duckLevel ?? 0.35)), now, 0.06)
      // Audio-clock recovery also works when the browser throttles UI timers.
      this.musicBus.gain.setTargetAtTime(1, now + duration - release, 0.18)
    }
    this.oneShotSource = source
    this.oneShotGain = gainNode
    this.activeOneShotId = id
    this.activeOneShotMeta = meta ?? null
    const abort = () => { if (this.oneShotSource === source) this.stopOneShot() }
    options.signal?.addEventListener("abort", abort, { once: true })
    source.onended = () => {
      options.signal?.removeEventListener("abort", abort)
      source.disconnect()
      if (this.oneShotSource === source) {
        this.oneShotSource = null
        this.oneShotGain?.disconnect()
        this.oneShotGain = null
        this.activeOneShotId = null
        this.activeOneShotMeta = null
        this.musicBus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.16)
        this.emit()
      }
    }
    source.start(now, offset, duration)
    this.emit()
  }

  stopOneShot() {
    if (this.oneShotSource) {
      const src = this.oneShotSource
      this.oneShotSource = null
      try {
        src.stop()
        src.disconnect()
      } catch {
        /* ignore already stopped source */
      }
    }
    if (this.oneShotGain) {
      this.oneShotGain.disconnect()
      this.oneShotGain = null
    }
    this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime)
    this.musicBus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.08)
    if (this.activeOneShotId !== null || this.activeOneShotMeta !== null) {
      this.activeOneShotId = null
      this.activeOneShotMeta = null
      this.emit()
    }
  }

  startRecording() {
    if (this.recording) return
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) =>
      MediaRecorder.isTypeSupported(m)
    )
    this.chunks = []
    this.recorder = new MediaRecorder(this.recordDest.stream, mime ? { mimeType: mime } : undefined)
    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data)
    }
    this.recorder.start(1000)
    this.recordingStartedAt = performance.now()
  }

  stopRecording(): Promise<Blob | null> {
    return new Promise((resolve) => {
      const rec = this.recorder
      if (!rec || rec.state !== "recording") {
        resolve(null)
        return
      }
      rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: rec.mimeType || "audio/webm" })
        this.chunks = []
        this.recordingStartedAt = null
        resolve(blob)
      }
      rec.stop()
      this.recorder = null
    })
  }
}

let engine: AudioEngine | null = null

/** Lazy singleton — only ever constructed in the browser. */
export function getEngine(): AudioEngine {
  if (typeof window === "undefined") {
    throw new Error("AudioEngine is client-only")
  }
  if (!engine) engine = new AudioEngine()
  return engine
}
