import { copyPcmChannels } from "./pcm"
import { HOT_CUE_COUNT, type LoopRegion, type Track } from "./types"

interface WorkletMessage {
  t: string
  revision: number
  s?: number
  rawPos?: number
  f?: number
}

export type FxType = "off" | "echo" | "reverb" | "flanger"

/**
 * One playback deck: vinyl worklet -> trim -> 3-band EQ -> filter ->
 * channel fader -> crossfader gain -> master.
 *
 * Playback runs inside an AudioWorklet ("vinyl-player") that follows a
 * signed rate, so the jog wheel can scratch backward, hold the record
 * still, and release it like a real platter. The worklet is the source
 * of truth for the playhead and reports it back continuously.
 */
export class DeckEngine {
  readonly ctx: AudioContext
  readonly analyser: AnalyserNode

  private readonly autoGain: GainNode
  private readonly trim: GainNode
  private readonly eqLow: BiquadFilterNode
  private readonly eqMid: BiquadFilterNode
  private readonly eqHigh: BiquadFilterNode
  private readonly filter: BiquadFilterNode
  private readonly fader: GainNode
  private readonly xfade: GainNode

  // FX sends (post-filter, pre-fader). All three chains stay wired; only
  // the active one gets send/wet gain.
  private readonly echoSend: GainNode
  private readonly echoDelay: DelayNode
  private readonly echoFeedback: GainNode
  private readonly echoWet: GainNode
  private readonly reverbSend: GainNode
  private readonly reverb: ConvolverNode
  private readonly reverbWet: GainNode
  private readonly flangerSend: GainNode
  private readonly flangerDelay: DelayNode
  private readonly flangerFeedback: GainNode
  private readonly flangerWet: GainNode

  private _fxType: FxType = "off"
  private _fxWet = 0.5
  private _fxBeats = 0.5
  private _slipMode = false

  private node: AudioWorkletNode | null = null
  private trackRevision = 0
  private pendingLoad: AbortController | null = null
  private pendingMessages: { msg: unknown; transfer?: Transferable[] }[] = []

  track: Track | null = null
  hotCues: (number | null)[] = Array(HOT_CUE_COUNT).fill(null)
  cuePoint = 0
  loop: LoopRegion | null = null

  private _playing = false
  private _scratching = false
  private _rate = 1
  private _trim = 1
  private _eqLow = 0
  private _eqMid = 0
  private _eqHigh = 0
  private _filter = 0
  private _faderPosition = 1
  private _fader = 1
  private _xfade = 1
  private _startedAt = 0
  private posSeconds = 0
  private rawPosFrames = 0
  private posFrame = 0

  /** Bumped on every state change; lets React subscribe cheaply. */
  version = 0
  private listeners = new Set<() => void>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  constructor(ctx: AudioContext, destination: AudioNode, workletReady: Promise<unknown>) {
    this.ctx = ctx
    this.autoGain = ctx.createGain()
    this.trim = ctx.createGain()

    this.eqLow = ctx.createBiquadFilter()
    this.eqLow.type = "lowshelf"
    this.eqLow.frequency.value = 320

    this.eqMid = ctx.createBiquadFilter()
    this.eqMid.type = "peaking"
    this.eqMid.frequency.value = 1000
    this.eqMid.Q.value = 0.9

    this.eqHigh = ctx.createBiquadFilter()
    this.eqHigh.type = "highshelf"
    this.eqHigh.frequency.value = 3200

    this.filter = ctx.createBiquadFilter()
    this.setFilter(0)

    this.fader = ctx.createGain()
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 1024
    this.xfade = ctx.createGain()

    this.autoGain.connect(this.trim)
    this.trim.connect(this.eqLow)
    this.eqLow.connect(this.eqMid)
    this.eqMid.connect(this.eqHigh)
    this.eqHigh.connect(this.filter)
    this.filter.connect(this.fader)
    this.fader.connect(this.analyser)
    this.analyser.connect(this.xfade)
    this.xfade.connect(destination)

    // ----- FX chains (send-style, tapping the post-filter signal) -----
    // Echo: send -> delay -> wet, with a tone-shaped feedback loop.
    this.echoSend = ctx.createGain()
    this.echoSend.gain.value = 0
    this.echoDelay = ctx.createDelay(2)
    this.echoFeedback = ctx.createGain()
    this.echoFeedback.gain.value = 0
    const echoTone = ctx.createBiquadFilter()
    echoTone.type = "lowpass"
    echoTone.frequency.value = 4000
    this.echoWet = ctx.createGain()
    this.echoWet.gain.value = 0
    this.filter.connect(this.echoSend)
    this.echoSend.connect(this.echoDelay)
    this.echoDelay.connect(this.echoWet)
    this.echoDelay.connect(echoTone)
    echoTone.connect(this.echoFeedback)
    this.echoFeedback.connect(this.echoDelay)
    this.echoWet.connect(this.fader)

    // Reverb: send -> convolver (impulse generated lazily) -> wet.
    this.reverbSend = ctx.createGain()
    this.reverbSend.gain.value = 0
    this.reverb = ctx.createConvolver()
    this.reverbWet = ctx.createGain()
    this.reverbWet.gain.value = 0
    this.filter.connect(this.reverbSend)
    this.reverbSend.connect(this.reverb)
    this.reverb.connect(this.reverbWet)
    this.reverbWet.connect(this.fader)

    // Flanger: short modulated delay with feedback.
    this.flangerSend = ctx.createGain()
    this.flangerSend.gain.value = 0
    this.flangerDelay = ctx.createDelay(0.05)
    this.flangerDelay.delayTime.value = 0.0025
    this.flangerFeedback = ctx.createGain()
    this.flangerFeedback.gain.value = 0
    this.flangerWet = ctx.createGain()
    this.flangerWet.gain.value = 0
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 0.25
    const lfoDepth = ctx.createGain()
    lfoDepth.gain.value = 0.0018
    lfo.connect(lfoDepth)
    lfoDepth.connect(this.flangerDelay.delayTime)
    lfo.start()
    this.filter.connect(this.flangerSend)
    this.flangerSend.connect(this.flangerDelay)
    this.flangerDelay.connect(this.flangerWet)
    this.flangerDelay.connect(this.flangerFeedback)
    this.flangerFeedback.connect(this.flangerDelay)
    this.flangerWet.connect(this.fader)

    workletReady
      .then(() => {
        const node = new AudioWorkletNode(ctx, "vinyl-player", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        })
        node.port.onmessage = (e: MessageEvent<WorkletMessage>) => this.onWorkletMessage(e.data)
        node.connect(this.autoGain)
        this.node = node
        for (const p of this.pendingMessages) {
          node.port.postMessage(p.msg, p.transfer ?? [])
        }
        this.pendingMessages = []
      })
      .catch((err) => console.error("vinyl worklet failed to load", err))
  }

  private post(msg: unknown, transfer?: Transferable[]) {
    if (this.node) this.node.port.postMessage(msg, transfer ?? [])
    else this.pendingMessages.push({ msg, transfer })
  }

  private onWorkletMessage(d: WorkletMessage) {
    if (d.revision !== this.trackRevision || !this.track) return
    if (d.t === "pos" && d.s !== undefined) {
      this.posSeconds = d.s
      if (d.rawPos !== undefined) this.rawPosFrames = d.rawPos
      if (d.f !== undefined) this.posFrame = d.f
    } else if (d.t === "ended") {
      this._playing = false
      this.emit()
    }
  }

  private emit() {
    this.version++
    for (const listener of this.listeners) listener()
  }

  // ----- state -----

  get playing() {
    return this._playing
  }

  get faderLevel() {
    return this._fader
  }

  get faderPosition() {
    return this._faderPosition
  }

  get trimLevel() {
    return this._trim
  }

  get eqLowLevel() {
    return this._eqLow
  }

  get eqMidLevel() {
    return this._eqMid
  }

  get eqHighLevel() {
    return this._eqHigh
  }

  get filterLevel() {
    return this._filter
  }

  get crossfadeGain() {
    return this._xfade
  }

  get audibleLevel() {
    return this._playing ? this._fader * this._xfade : 0
  }

  get startedAt() {
    return this._startedAt
  }

  get scratching() {
    return this._scratching
  }

  get rate() {
    return this._rate
  }

  get duration() {
    return this.track?.duration ?? 0
  }

  /** Effective BPM after pitch is applied. */
  get effectiveBpm(): number | null {
    if (!this.track?.bpm) return null
    return this.track.bpm * this._rate
  }

  get position(): number {
    return Math.min(Math.max(this.posSeconds, 0), this.duration)
  }

  /** Audio-thread frame stamp of the last reported position. */
  get lastPosFrame(): number {
    return this.posFrame
  }

  /** Buffer-frame position reported with `lastPosFrame`. */
  get lastRawPosFrames(): number {
    return this.rawPosFrames
  }

  /**
   * Extrapolate this deck's playhead to a moment on the shared
   * audio-thread clock — lets two decks be compared sample-accurately.
   */
  positionAtFrame(frame: number): number {
    const rate = this._playing && !this._scratching ? this._rate : 0
    return this.posSeconds + ((frame - this.posFrame) / this.ctx.sampleRate) * rate
  }

  // ----- track loading -----

  get loading() {
    return this.pendingLoad !== null
  }

  async prepareTrack(resolve: (signal: AbortSignal) => Promise<Track>, owner?: AbortSignal) {
    this.pendingLoad?.abort()
    const load = new AbortController()
    const signal = owner ? AbortSignal.any([load.signal, owner]) : load.signal
    this.pendingLoad = load
    this.emit()
    try {
      const track = await resolve(signal)
      signal.throwIfAborted()
      const channels = track.preparedChannels ?? await copyPcmChannels(track.buffer, signal)
      signal.throwIfAborted()
      delete track.preparedChannels
      this.pendingLoad = null
      this.applyLoadedTrack(track, channels)
    } finally {
      if (this.pendingLoad === load) {
        this.pendingLoad = null
        this.emit()
      }
    }
  }

  private resetTransport(track: Track | null) {
    this.pendingLoad?.abort()
    this.pendingLoad = null
    this.trackRevision++
    this.track = track
    this._playing = false
    this._scratching = false
    this.posSeconds = 0
    this.rawPosFrames = 0
    this.posFrame = 0
    this._startedAt = 0
    this.cuePoint = 0
    this.loop = null
    this.hotCues = Array(HOT_CUE_COUNT).fill(null)
  }

  clearTrack() {
    this.resetTransport(null)
    this._rate = 1
    this.post({ t: "clear", revision: this.trackRevision })
    this.emit()
  }

  private applyLoadedTrack(track: Track, preparedChannels?: ArrayBuffer[]) {
    this.resetTransport(track)
    this._rate = 1
    const buf = track.buffer
    const channels: ArrayBuffer[] =
      preparedChannels ??
      Array.from({ length: Math.min(buf.numberOfChannels, 2) }, (_, c) => {
        const data = new Float32Array(buf.length)
        buf.copyFromChannel(data, c)
        return data.buffer
      })
    this.post(
      { t: "load", revision: this.trackRevision, channels, length: buf.length, rate: buf.sampleRate },
      channels
    )
    this.post({ t: "rate", rate: 1 })
    // Loudness normalization measured at analysis time.
    this.autoGain.gain.setTargetAtTime(track.gain || 1, this.ctx.currentTime, 0.01)
    this.updateFxTiming()
    this.emit()
  }

  loadTrack(track: Track) {
    this.applyLoadedTrack(track)
  }

  /**
   * Sample-accurate handoff: clones the active track + live playhead from
   * `source` onto this deck so AudioEngine can swap B -> A with zero glitch.
   */
  async adoptPlayingFrom(source: DeckEngine): Promise<boolean> {
    const track = source.track
    if (!track) return false
    const buf = track.buffer
    const channels: ArrayBuffer[] = []
    for (let c = 0; c < Math.min(buf.numberOfChannels, 2); c++) {
      await new Promise((r) => setTimeout(r, 0))
      if (source.track !== track) return false
      const data = new Float32Array(buf.length)
      buf.copyFromChannel(data, c)
      channels.push(data.buffer)
    }

    this.pendingLoad?.abort()
    this.pendingLoad = null
    this.trackRevision++
    this.track = track
    this._rate = source.rate
    this._playing = source.playing
    this._scratching = false
    this._slipMode = false
    this._startedAt = source.startedAt || Date.now()
    this.posSeconds = source.position
    this.rawPosFrames =
      source.lastRawPosFrames > 0
        ? source.lastRawPosFrames
        : source.position * buf.sampleRate
    this.posFrame = source.lastPosFrame
    this.cuePoint = source.cuePoint
    this.loop = null
    this.hotCues = [...source.hotCues]

    this.autoGain.gain.cancelScheduledValues(this.ctx.currentTime)
    this.autoGain.gain.setValueAtTime(track.gain || 1, this.ctx.currentTime)
    this.resetChannelProcessing()
    this.setFader(1)

    if (source.playing) {
      this.post(
        {
          t: "handoff",
          revision: this.trackRevision,
          channels,
          length: buf.length,
          rate: buf.sampleRate,
          refPos: this.rawPosFrames,
          refFrame: source.lastPosFrame,
          pitchRate: source.rate,
        },
        channels
      )
    } else {
      this.post(
        {
          t: "load",
          revision: this.trackRevision,
          channels,
          length: buf.length,
          rate: buf.sampleRate,
        },
        channels
      )
      this.post({ t: "rate", rate: source.rate })
      this.post({ t: "seek", s: source.position })
    }
    this.updateFxTiming()
    this.emit()
    return true
  }

  // ----- transport -----

  async play(signal?: AbortSignal) {
    if (!this.track || this._playing) return
    const revision = this.trackRevision
    if (this.ctx.state === "suspended") await this.ctx.resume()
    if (signal?.aborted || revision !== this.trackRevision) return
    if (this.posSeconds >= this.duration - 0.01) {
      this.posSeconds = 0
      this.post({ t: "seek", s: 0 })
    }
    this.post({ t: "play", rate: this._rate })
    this._playing = true
    this._startedAt = Date.now()
    this.emit()
  }

  pause() {
    if (!this._playing) return
    this.post({ t: "pause" })
    this._playing = false
    this.emit()
  }

  async togglePlay() {
    if (this._playing) this.pause()
    else await this.play()
  }

  /**
   * CDJ-style cue: while playing, snap back to the cue point and pause.
   * While paused, set the cue point to the current position.
   */
  async cue() {
    if (!this.track) return
    if (this._playing) {
      this.pause()
      this.seek(this.cuePoint)
    } else {
      this.cuePoint = this.position
      this.emit()
    }
  }

  seek(time: number) {
    if (!this.track) return
    const t = Math.min(Math.max(time, 0), this.duration)
    if (this.loop && (t < this.loop.start || t > this.loop.end)) {
      this.loop = null
      this.post({ t: "loop", loop: null })
    }
    this.post({ t: "seek", s: t })
    this.posSeconds = t
    this.rawPosFrames = t * this.track.buffer.sampleRate
    this.emit()
  }

  /**
   * Jump by a signed number of bars. Jumping in whole-bar multiples
   * keeps the beat phase intact, so a synced deck stays synced.
   */
  beatJump(bars: number) {
    if (!this.track) return
    const grid = this.track.grid
    const bpm = grid?.bpm ?? this.track.bpm ?? 120
    const barLen = (60 / bpm) * (grid?.beatsPerBar ?? 4)
    this.seek(this.position + bars * barLen)
  }

  /** Snap a time to the nearest beat when a grid is available. */
  private quantizeToBeat(time: number): number {
    const grid = this.track?.grid
    if (!grid) return time
    const beatLen = 60 / grid.bpm
    const snapped = grid.firstBeat + Math.round((time - grid.firstBeat) / beatLen) * beatLen
    return Math.min(Math.max(snapped, 0), this.duration)
  }

  // ----- pitch -----

  /** rate = 1 is original tempo. */
  setRate(rate: number) {
    this._rate = rate
    this.post({ t: "rate", rate })
    this.updateFxTiming()
    this.emit()
  }

  /**
   * Sync to another deck. Matches the exact analyzed tempo, and — when
   * both decks have beat grids and are playing — shifts the playhead so
   * both land on the same phase within their bars.
   */
  syncTo(other: DeckEngine): { pitch: number; barAligned: boolean } | null {
    const ownGrid = this.track?.grid ?? null
    const otherGrid = other.track?.grid ?? null
    const ownBpm = ownGrid?.bpm ?? this.track?.bpm
    const otherBpm = otherGrid?.bpm ?? other.track?.bpm
    if (!ownBpm || !otherBpm) return null

    let rate = (otherBpm * other.rate) / ownBpm
    // Fold doubled/halved detections into a sane range.
    while (rate > 1.5) rate /= 2
    while (rate < 0.66) rate *= 2
    this.setRate(rate)

    let barAligned = false
    if (ownGrid && otherGrid && this._playing && other.playing && !this._scratching) {
      // Compare both playheads at one shared audio-clock moment, then
      // shift this deck to the other's phase within the bar. Because the
      // rates are now an exact ratio, the alignment holds afterwards.
      const frame = Math.max(this.posFrame, other.lastPosFrame)
      const tSelf = this.positionAtFrame(frame)
      const tOther = other.positionAtFrame(frame)
      const ownBar = (60 / ownGrid.bpm) * ownGrid.beatsPerBar
      const otherBar = (60 / otherGrid.bpm) * otherGrid.beatsPerBar
      const phiSelf = positiveMod((tSelf - ownGrid.firstBar) / ownBar, 1)
      const phiOther = positiveMod((tOther - otherGrid.firstBar) / otherBar, 1)
      let dPhi = phiOther - phiSelf
      dPhi -= Math.round(dPhi) // nearest direction, at most half a bar
      const shift = dPhi * ownBar
      this.post({ t: "shift", s: shift })
      this.posSeconds = Math.min(Math.max(this.posSeconds + shift, 0), this.duration)
      barAligned = true
    }
    this.emit()
    return { pitch: (rate - 1) * 100, barAligned }
  }

  // ----- scratching (jog wheel) -----

  /** Grab the record: playback now follows the platter exclusively. */
  async scratchBegin() {
    if (!this.track) return
    const revision = this.trackRevision
    if (this.ctx.state === "suspended") await this.ctx.resume()
    if (revision !== this.trackRevision) return
    this._scratching = true
    this.post({ t: "scratchOn" })
  }

  /** Signed platter velocity; 1 = forward at normal speed, -1 = reverse. */
  scratchMove(rate: number) {
    if (!this._scratching) return
    this.post({ t: "scratchRate", rate })
  }

  /** Release the record: ramps back to play speed (or to rest if paused). */
  scratchEnd() {
    if (!this._scratching) return
    this._scratching = false
    this.post({ t: "scratchOff" })
  }

  // ----- slip mode -----

  get slipMode() {
    return this._slipMode
  }

  /**
   * With slip armed, a ghost playhead keeps running at play speed during
   * scratches and loops; releasing them snaps playback back to where the
   * track would have been (loop roll / slip scratch).
   */
  setSlip(on: boolean) {
    this._slipMode = on
    this.post({ t: "slip", on })
    this.emit()
  }

  // ----- FX -----

  get fxType() {
    return this._fxType
  }

  get fxWet() {
    return this._fxWet
  }

  get fxBeats() {
    return this._fxBeats
  }

  setFx(type: FxType) {
    this._fxType = type
    const t = this.ctx.currentTime
    if (type === "reverb" && !this.reverb.buffer) {
      this.reverb.buffer = makeReverbImpulse(this.ctx)
    }
    // Sends open only for the active effect; tails ring out via wet gains.
    this.echoSend.gain.setTargetAtTime(type === "echo" ? 1 : 0, t, 0.02)
    this.echoFeedback.gain.setTargetAtTime(type === "echo" ? 0.55 : 0, t, 0.02)
    this.reverbSend.gain.setTargetAtTime(type === "reverb" ? 1 : 0, t, 0.02)
    this.flangerSend.gain.setTargetAtTime(type === "flanger" ? 1 : 0, t, 0.02)
    this.flangerFeedback.gain.setTargetAtTime(type === "flanger" ? 0.45 : 0, t, 0.02)
    this.applyFxWet()
    this.updateFxTiming()
    this.emit()
  }

  setFxWet(wet: number) {
    this._fxWet = wet
    this.applyFxWet()
    this.emit()
  }

  /** Echo delay length in beats (synced to the effective tempo). */
  setFxBeats(beats: number) {
    this._fxBeats = beats
    this.updateFxTiming()
    this.emit()
  }

  private applyFxWet() {
    const t = this.ctx.currentTime
    this.echoWet.gain.setTargetAtTime(this._fxType === "echo" ? this._fxWet : 0, t, 0.05)
    this.reverbWet.gain.setTargetAtTime(this._fxType === "reverb" ? this._fxWet * 1.2 : 0, t, 0.05)
    this.flangerWet.gain.setTargetAtTime(this._fxType === "flanger" ? this._fxWet : 0, t, 0.05)
  }

  /** Keep the echo delay locked to the current effective tempo. */
  private updateFxTiming() {
    const bpm = this.effectiveBpm ?? 120
    const seconds = Math.min(this._fxBeats * (60 / bpm), 2)
    this.echoDelay.delayTime.setTargetAtTime(seconds, this.ctx.currentTime, 0.05)
  }

  // ----- hot cues -----

  triggerHotCue(index: number) {
    if (!this.track) return
    const existing = this.hotCues[index]
    if (existing === null) {
      // Quantized: new cues snap to the nearest beat of the grid.
      this.hotCues = [...this.hotCues]
      this.hotCues[index] = this.quantizeToBeat(this.position)
    } else {
      this.seek(existing)
    }
    this.emit()
  }

  clearHotCue(index: number) {
    this.hotCues = [...this.hotCues]
    this.hotCues[index] = null
    this.emit()
  }

  /**
   * Populates structural cue markers (Entry, Groove, Center, Mix-Out) when a track
   * has no manual hot cues yet, lighting up the deck pads for Auto-DJ & live takeover.
   */
  setAutoHotCues(entryPoint: number, markers: (number | null)[]) {
    if (!this.track) return
    this.cuePoint = Math.min(Math.max(0, entryPoint), this.duration)
    if (this.hotCues.some((c) => c !== null)) {
      this.emit()
      return
    }
    this.hotCues = Array.from({ length: HOT_CUE_COUNT }, (_, i) => {
      const raw = markers[i]
      if (raw === null || raw === undefined || !Number.isFinite(raw)) return null
      return this.quantizeToBeat(Math.min(Math.max(0, raw), Math.max(0, this.duration - 0.1)))
    })
    this.emit()
  }

  // ----- loops -----

  /**
   * Engage a loop of `bars` bars (fractions allowed: 0.125 = eighth of a
   * bar). With a beat grid the loop snaps onto the grid line of its own
   * subdivision, so it is always musically in place.
   */
  setBarLoop(bars: number) {
    if (!this.track) return
    const grid = this.track.grid
    const bpm = grid?.bpm ?? this.track.bpm ?? 120
    const beatsPerBar = grid?.beatsPerBar ?? 4
    const length = bars * (60 / bpm) * beatsPerBar

    let start: number
    if (grid) {
      // Snap to the previous grid line of this subdivision (grid lines
      // extrapolate backward from the downbeat anchor too).
      start = grid.firstBar + Math.floor((this.position - grid.firstBar) / length) * length
      if (start < 0) start = Math.max(this.position, 0)
    } else {
      start = this.position
    }
    const end = Math.min(start + length, this.duration)
    this.loop = { start, end, bars }
    this.post({ t: "loop", loop: { start, end } })
    this.emit()
  }

  clearLoop() {
    this.loop = null
    this.post({ t: "loop", loop: null })
    this.emit()
  }

  // ----- mixer controls -----

  setTrim(gain: number) {
    const clamped = Math.min(1.5, Math.max(0, gain))
    const changed = Math.abs(clamped - this._trim) >= 0.003
    this._trim = clamped
    this.trim.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.015)
    if (changed) this.emit()
  }

  /** value in -1..1, mapped to dB (full kill at -1). */
  setEq(band: "low" | "mid" | "high", value: number) {
    const clamped = Math.min(1, Math.max(-1, value))
    const prev = band === "low" ? this._eqLow : band === "mid" ? this._eqMid : this._eqHigh
    if (band === "low") this._eqLow = clamped
    else if (band === "mid") this._eqMid = clamped
    else this._eqHigh = clamped
    const node = band === "low" ? this.eqLow : band === "mid" ? this.eqMid : this.eqHigh
    const db = clamped <= -0.99 ? -40 : clamped * 12
    node.gain.setTargetAtTime(db, this.ctx.currentTime, 0.015)
    if (Math.abs(clamped - prev) >= 0.003) this.emit()
  }

  /** value in -1..1; negative = low-pass sweep, positive = high-pass sweep, 0 = bypass. */
  setFilter(value: number) {
    const clamped = Math.min(1, Math.max(-1, value))
    const changed = Math.abs(clamped - this._filter) >= 0.003
    this._filter = clamped
    const nyquist = this.ctx.sampleRate / 2
    if (clamped < -0.05) {
      this.filter.type = "lowpass"
      // 0 -> ~nyquist, -1 -> 80 Hz (log sweep)
      const t = -clamped
      const freq = Math.exp(Math.log(nyquist) + t * (Math.log(80) - Math.log(nyquist)))
      this.filter.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.015)
      this.filter.Q.setTargetAtTime(3.2, this.ctx.currentTime, 0.015)
    } else if (clamped > 0.05) {
      this.filter.type = "highpass"
      const t = clamped
      const freq = Math.exp(Math.log(20) + t * (Math.log(8000) - Math.log(20)))
      this.filter.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.015)
      this.filter.Q.setTargetAtTime(3.2, this.ctx.currentTime, 0.015)
    } else {
      this.filter.type = "allpass"
      this.filter.frequency.setTargetAtTime(nyquist * 0.9, this.ctx.currentTime, 0.015)
      this.filter.Q.setTargetAtTime(0.0001, this.ctx.currentTime, 0.015)
    }
    if (changed) this.emit()
  }

  /** Smoothly restores EQ, filter, trim, and FX back to neutral. */
  resetChannelProcessing() {
    this.setTrim(1)
    this.setEq("low", 0)
    this.setEq("mid", 0)
    this.setEq("high", 0)
    this.setFilter(0)
    if (this._fxType !== "off") {
      this.setFx("off")
    }
  }

  setFader(volume: number) {
    const clamped = Math.min(1, Math.max(0, volume))
    this._faderPosition = clamped
    this._fader = clamped * clamped
    this.fader.gain.setTargetAtTime(this._fader, this.ctx.currentTime, 0.01)
    this.emit()
  }

  setCrossfadeGain(gain: number) {
    this._xfade = gain
    const now = this.ctx.currentTime
    this.xfade.gain.cancelScheduledValues(now)
    this.xfade.gain.setTargetAtTime(gain, now, 0.01)
  }

  rampCrossfadeGain(from: number, to: number, startTime: number, endTime: number) {
    this._xfade = to
    this.xfade.gain.cancelScheduledValues(startTime)
    this.xfade.gain.setValueAtTime(from, startTime)
    this.xfade.gain.linearRampToValueAtTime(to, endTime)
  }
}

function positiveMod(v: number, m: number): number {
  return ((v % m) + m) % m
}

/** Exponentially decaying stereo noise burst — a serviceable room. */
function makeReverbImpulse(ctx: AudioContext): AudioBuffer {
  const seconds = 2.2
  const length = Math.floor(ctx.sampleRate * seconds)
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch)
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.8)
    }
  }
  return impulse
}
