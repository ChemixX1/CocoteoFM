import {
  findCenterDropTime,
  findMixOutPoint,
  getEnergyProfile,
  linearToDb,
  relativeEnergyDb,
} from "./audio-energy"
import type { AudioEngine } from "./audio-engine"
import type { DeckEngine } from "./deck-engine"
import type { DeckId, Track, TrackKind } from "./types"

export type AutoDjPhase = "idle" | "starting" | "playing" | "mixing"
export type LocucionMode = "decks" | "overlay"
export type MixStyle =
  | "echo-swap"
  | "reverb-lpf"
  | "flanger-rise"
  | "dub-build"
  | "loop-roll-drop"
  | "silk-3band"
  | "filter-slam"
  | "latin-cut"
  | "voice-clean"

const MIX_STYLES: Exclude<MixStyle, "voice-clean">[] = [
  "echo-swap",
  "latin-cut",
  "reverb-lpf",
  "silk-3band",
  "dub-build",
  "flanger-rise",
  "filter-slam",
  "loop-roll-drop",
]

const STYLE_LABELS: Record<MixStyle, string> = {
  "echo-swap": "Echo 1/2→1/4 + Bass Swap",
  "reverb-lpf": "Reverb + Filtro LPF",
  "flanger-rise": "Flanger + Filtro HPF",
  "dub-build": "Dub Echo Rítmico + EQ",
  "loop-roll-drop": "Loop-Roll Slip + Drop",
  "silk-3band": "Mezcla Isolator 3 Bandas",
  "filter-slam": "Barrido HPF + Reverb Drop",
  "latin-cut": "Corte Urbano 1/4 + Sub Swap",
  "voice-clean": "Entrada radial limpia",
}

export interface AutoDjProviderRequest {
  kind: TrackKind
  excludeIds: string[]
  maxDurationSec?: number
  allowFallbackKind?: boolean
  signal: AbortSignal
}

export interface AutoDjParams {
  bars: number
  earlyEntrySec: number
  earlyTease: boolean
  centerLocucion: boolean
  voiceOverMix: boolean
  locucionDuck: number
  silenceGuard: boolean
  silenceThresholdDb: number
  fillerThresholdDb: number
  silenceHoldSec: number
  masterDynamics: boolean
  fxIntensity: number
}

const STORAGE_KEY = "cocoteo.autodj.params.v1"

const DEFAULT_PARAMS: AutoDjParams = {
  bars: 8,
  earlyEntrySec: 4,
  earlyTease: true,
  centerLocucion: true,
  voiceOverMix: true,
  locucionDuck: 0.36,
  silenceGuard: true,
  silenceThresholdDb: -28,
  fillerThresholdDb: -14,
  silenceHoldSec: 1.0,
  masterDynamics: true,
  fxIntensity: 0.78,
}

/**
 * Auto-DJ profesional completo de Cocoteo FM:
 *  - Plato A muestra y reproduce SIEMPRE lo que está sonando al aire.
 *  - Plato B precarga y muestra SIEMPRE la pista que sigue, adelantando entradas
 *    sincronizadas al compás (pre-entrada rítmica) y pasando a Plato A sin cortes.
 *  - Pisadores radiales sobre intro y locuciones de centro sobre el groove con
 *    ducking automático y tallado de medios para que la música nunca se detenga.
 *  - Detector acústico de silencio y relleno (PCM pre-fader + RMS del Máster) que
 *    rescata al instante cualquier vacío, cola débil o fade-out largo.
 *  - Automatización integral del Máster y Mixer: contorno y compresor/limitador
 *    de emisión, faders A/B, Trim compensado por energía, EQ de 3 bandas, filtros
 *    LPF/HPF, FX rítmicos (Echo/Reverb/Flanger), Loop-Roll con Slip y Hot Cues.
 */
export class AutoDj {
  private readonly engine: AudioEngine

  provider: ((req: AutoDjProviderRequest) => Promise<Track | null>) | null = null
  onTrackPlayed: ((track: Track) => void) | null = null
  countsProvider: (() => { music: number; locucion: number }) | null = null

  setProvider(
    fn: ((req: AutoDjProviderRequest) => Promise<Track | null>) | null,
    onPlayed: ((track: Track) => void) | null = null
  ) {
    this.provider = fn
    this.onTrackPlayed = onPlayed
    if (this.active && this.phase === "playing") {
      void this.ensureIdlePreloaded()
    }
  }

  setCountsProvider(fn: (() => { music: number; locucion: number }) | null) {
    this.countsProvider = fn
  }

  readonly shuffle = true
  bars = DEFAULT_PARAMS.bars
  locucionEvery = 3
  earlyEntrySec = DEFAULT_PARAMS.earlyEntrySec
  earlyTease = DEFAULT_PARAMS.earlyTease
  centerLocucion = DEFAULT_PARAMS.centerLocucion
  voiceOverMix = DEFAULT_PARAMS.voiceOverMix
  locucionDuck = DEFAULT_PARAMS.locucionDuck
  silenceGuard = DEFAULT_PARAMS.silenceGuard
  silenceThresholdDb = DEFAULT_PARAMS.silenceThresholdDb
  fillerThresholdDb = DEFAULT_PARAMS.fillerThresholdDb
  silenceHoldSec = DEFAULT_PARAMS.silenceHoldSec
  masterDynamics = DEFAULT_PARAMS.masterDynamics
  fxIntensity = DEFAULT_PARAMS.fxIntensity

  get locucionMode(): LocucionMode {
    return this.voiceOverMix ? "overlay" : "decks"
  }

  /** Transient live telemetry read by the booth settings panel without triggering global re-renders. */
  liveEnergyDb = -120
  masterOutputDb = -120
  effectiveMixOutSec = 0
  plannedCenterSec: number | null = null
  lastMixReason = ""

  onEvent: ((message: string, description?: string) => void) | null = null
  onLocucionEveryChanged: ((every: number) => void) | null = null

  setEventHandler(fn: ((message: string, description?: string) => void) | null) {
    this.onEvent = fn
  }

  setLocucionChangeHandler(fn: ((every: number) => void) | null) {
    this.onLocucionEveryChanged = fn
  }

  active = false
  phase: AutoDjPhase = "idle"
  songsSinceLocucion = 0

  private timer: ReturnType<typeof setInterval> | null = null
  private settleTimer: ReturnType<typeof setInterval> | null = null
  private introDropTimer: ReturnType<typeof setTimeout> | null = null
  private initialAutoStarted = false
  private manuallyDisabled = false
  private unlockCleanup: (() => void) | null = null
  private preparing = false
  private preloading = false
  private promoting = false
  private teasing = false
  private idleAutoPreloaded = false
  private voiceMidCarved = false

  // Per-song acoustic & voiceover plan for Deck A
  private plannedTrackId: string | null = null
  private cachedFillerDb = DEFAULT_PARAMS.fillerThresholdDb
  private centerDropFired = false
  private loadingVoice = false
  private preloadedCenterVoice: Track | null = null
  private pendingIntroVoice = false

  // Silence / dead-air watchdogs
  private trackSilentSinceMs: number | null = null
  private masterSilentSinceMs: number | null = null

  private session: AbortController | null = null
  private generation = 0
  private styleCursor = 0
  private fade: {
    from: number
    to: number
    start: number
    duration: number
    style: MixStyle
    energyTrimRatio: number
  } | null = null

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

  constructor(engine: AudioEngine) {
    this.engine = engine
    this.restoreParams()
  }

  private restoreParams() {
    if (typeof window === "undefined") return
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<AutoDjParams>
      if (typeof parsed.bars === "number") {
        this.bars = Math.max(1, Math.min(32, Math.trunc(parsed.bars) || 8))
      }
      if (typeof parsed.earlyEntrySec === "number" && Number.isFinite(parsed.earlyEntrySec)) {
        this.earlyEntrySec = Math.max(0, Math.min(14, Math.round(parsed.earlyEntrySec * 2) / 2))
      }
      if (typeof parsed.earlyTease === "boolean") this.earlyTease = parsed.earlyTease
      if (typeof parsed.centerLocucion === "boolean") this.centerLocucion = parsed.centerLocucion
      if (typeof parsed.voiceOverMix === "boolean") this.voiceOverMix = parsed.voiceOverMix
      if (typeof parsed.locucionDuck === "number" && Number.isFinite(parsed.locucionDuck)) {
        this.locucionDuck = Math.max(0.15, Math.min(0.75, parsed.locucionDuck))
      }
      if (typeof parsed.silenceGuard === "boolean") this.silenceGuard = parsed.silenceGuard
      if (typeof parsed.silenceThresholdDb === "number" && Number.isFinite(parsed.silenceThresholdDb)) {
        this.silenceThresholdDb = Math.max(-42, Math.min(-18, Math.round(parsed.silenceThresholdDb)))
      }
      if (typeof parsed.fillerThresholdDb === "number" && Number.isFinite(parsed.fillerThresholdDb)) {
        this.fillerThresholdDb = Math.max(-24, Math.min(-8, Math.round(parsed.fillerThresholdDb)))
        this.cachedFillerDb = this.fillerThresholdDb
      }
      if (typeof parsed.silenceHoldSec === "number" && Number.isFinite(parsed.silenceHoldSec)) {
        this.silenceHoldSec = Math.max(0.4, Math.min(3.0, Math.round(parsed.silenceHoldSec * 10) / 10))
      }
      if (typeof parsed.masterDynamics === "boolean") this.masterDynamics = parsed.masterDynamics
      if (typeof parsed.fxIntensity === "number" && Number.isFinite(parsed.fxIntensity)) {
        this.fxIntensity = Math.max(0, Math.min(1, Math.round(parsed.fxIntensity * 100) / 100))
      }
    } catch {
      /* ignore malformed storage */
    }
  }

  private persistParams() {
    if (typeof window === "undefined") return
    try {
      const payload: AutoDjParams = {
        bars: this.bars,
        earlyEntrySec: this.earlyEntrySec,
        earlyTease: this.earlyTease,
        centerLocucion: this.centerLocucion,
        voiceOverMix: this.voiceOverMix,
        locucionDuck: this.locucionDuck,
        silenceGuard: this.silenceGuard,
        silenceThresholdDb: this.silenceThresholdDb,
        fillerThresholdDb: this.fillerThresholdDb,
        silenceHoldSec: this.silenceHoldSec,
        masterDynamics: this.masterDynamics,
        fxIntensity: this.fxIntensity,
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      /* ignore quota errors */
    }
  }

  getParams(): AutoDjParams {
    return {
      bars: this.bars,
      earlyEntrySec: this.earlyEntrySec,
      earlyTease: this.earlyTease,
      centerLocucion: this.centerLocucion,
      voiceOverMix: this.voiceOverMix,
      locucionDuck: this.locucionDuck,
      silenceGuard: this.silenceGuard,
      silenceThresholdDb: this.silenceThresholdDb,
      fillerThresholdDb: this.fillerThresholdDb,
      silenceHoldSec: this.silenceHoldSec,
      masterDynamics: this.masterDynamics,
      fxIntensity: this.fxIntensity,
    }
  }

  updateParams(patch: Partial<AutoDjParams>) {
    let changed = false
    let recheckDeckB = false

    if (typeof patch.bars === "number") {
      const clean = Math.max(1, Math.min(32, Math.trunc(patch.bars) || 8))
      if (clean !== this.bars) {
        this.bars = clean
        changed = true
      }
    }
    if (typeof patch.earlyEntrySec === "number" && Number.isFinite(patch.earlyEntrySec)) {
      const clean = Math.max(0, Math.min(14, Math.round(patch.earlyEntrySec * 2) / 2))
      if (clean !== this.earlyEntrySec) {
        this.earlyEntrySec = clean
        changed = true
      }
    }
    if (typeof patch.earlyTease === "boolean" && patch.earlyTease !== this.earlyTease) {
      this.earlyTease = patch.earlyTease
      if (!this.earlyTease && this.teasing) {
        this.stopTease()
      }
      changed = true
    }
    if (typeof patch.centerLocucion === "boolean" && patch.centerLocucion !== this.centerLocucion) {
      this.centerLocucion = patch.centerLocucion
      this.plannedTrackId = null
      changed = true
    }
    if (typeof patch.voiceOverMix === "boolean" && patch.voiceOverMix !== this.voiceOverMix) {
      this.voiceOverMix = patch.voiceOverMix
      recheckDeckB = true
      changed = true
    }
    if (typeof patch.locucionDuck === "number" && Number.isFinite(patch.locucionDuck)) {
      const clean = Math.max(0.15, Math.min(0.75, Math.round(patch.locucionDuck * 100) / 100))
      if (clean !== this.locucionDuck) {
        this.locucionDuck = clean
        changed = true
      }
    }
    if (typeof patch.silenceGuard === "boolean" && patch.silenceGuard !== this.silenceGuard) {
      this.silenceGuard = patch.silenceGuard
      this.trackSilentSinceMs = null
      this.masterSilentSinceMs = null
      changed = true
    }
    if (typeof patch.silenceThresholdDb === "number" && Number.isFinite(patch.silenceThresholdDb)) {
      const clean = Math.max(-42, Math.min(-18, Math.round(patch.silenceThresholdDb)))
      if (clean !== this.silenceThresholdDb) {
        this.silenceThresholdDb = clean
        this.trackSilentSinceMs = null
        changed = true
      }
    }
    if (typeof patch.fillerThresholdDb === "number" && Number.isFinite(patch.fillerThresholdDb)) {
      const clean = Math.max(-24, Math.min(-8, Math.round(patch.fillerThresholdDb)))
      if (clean !== this.fillerThresholdDb) {
        this.fillerThresholdDb = clean
        this.plannedTrackId = null
        changed = true
      }
    }
    if (typeof patch.silenceHoldSec === "number" && Number.isFinite(patch.silenceHoldSec)) {
      const clean = Math.max(0.4, Math.min(3.0, Math.round(patch.silenceHoldSec * 10) / 10))
      if (clean !== this.silenceHoldSec) {
        this.silenceHoldSec = clean
        changed = true
      }
    }
    if (typeof patch.masterDynamics === "boolean" && patch.masterDynamics !== this.masterDynamics) {
      this.masterDynamics = patch.masterDynamics
      if (this.active) {
        this.engine.setMasterDynamics(
          this.masterDynamics
            ? this.phase === "mixing"
              ? "mix-glue"
              : "broadcast"
            : "standard"
        )
        if (!this.masterDynamics) this.engine.setMixContour(1)
      }
      changed = true
    }
    if (typeof patch.fxIntensity === "number" && Number.isFinite(patch.fxIntensity)) {
      const clean = Math.max(0, Math.min(1, Math.round(patch.fxIntensity * 100) / 100))
      if (clean !== this.fxIntensity) {
        this.fxIntensity = clean
        changed = true
      }
    }

    if (!changed) return
    this.persistParams()
    this.emit()

    if (recheckDeckB && this.active && this.phase === "playing" && this.idleAutoPreloaded && !this.promoting && !this.teasing) {
      const expectedKind = this.computeNextDeckKind()
      const currentNextKind = this.engine.decks.B.track?.kind ?? "music"
      if (expectedKind !== currentNextKind) {
        this.engine.decks.B.clearTrack()
        this.idleAutoPreloaded = false
        void this.ensureIdlePreloaded()
      }
    }
  }

  resetDefaultParams() {
    this.updateParams(DEFAULT_PARAMS)
  }

  /** En Auto-DJ, Plato A es siempre el plato en reproducción actual. */
  get liveDeck(): DeckId {
    return "A"
  }

  /** En Auto-DJ, Plato B es siempre el plato con lo que sigue. */
  get idleDeck(): DeckId {
    return "B"
  }

  get availableCounts(): { music: number; locucion: number } {
    return this.countsProvider?.() ?? { music: 0, locucion: 0 }
  }

  setBars(nextBars: number) {
    this.updateParams({ bars: nextBars })
  }

  setLocucionEvery(every: number, silent = false) {
    const clean = Math.max(0, Math.min(50, Math.trunc(every) || 0))
    if (this.locucionEvery === clean) return
    this.locucionEvery = clean
    if (!silent) {
      this.onLocucionEveryChanged?.(clean)
    }
    this.emit()
    if (this.active) {
      if (!silent) {
        this.onEvent?.(
          clean === 0
            ? "Locuciones programadas desactivadas"
            : `Locución cada ${clean} ${clean === 1 ? "canción" : "canciones"}`,
          clean === 0
            ? "Auto-DJ mezclará música continua."
            : this.voiceOverMix
              ? "Entrarán pisando la intro sobre la mezcla sin parar la música."
              : "Las locuciones entrarán automáticamente en platos."
        )
      }
      if (this.phase === "playing" && this.idleAutoPreloaded && !this.promoting && !this.teasing) {
        const expectedKind = this.computeNextDeckKind()
        const currentNextKind = this.engine.decks.B.track?.kind ?? "music"
        if (expectedKind !== currentNextKind) {
          this.engine.decks.B.clearTrack()
          this.idleAutoPreloaded = false
          void this.ensureIdlePreloaded()
        }
      }
    }
  }

  private bindGestureAudioUnlock() {
    if (typeof window === "undefined" || this.unlockCleanup) return
    if (this.engine.ctx.state === "running") return
    const resumeNow = () => {
      void this.engine.resume().then(() => {
        if (this.engine.ctx.state === "running") {
          this.unlockCleanup?.()
        }
      })
    }
    const targets: EventTarget[] = [window]
    try {
      if (window.parent && window.parent !== window) targets.push(window.parent)
    } catch {
      /* ignore cross-origin */
    }
    for (const t of targets) {
      t.addEventListener("pointerdown", resumeNow, { passive: true })
      t.addEventListener("keydown", resumeNow, { passive: true })
    }
    this.unlockCleanup = () => {
      for (const t of targets) {
        t.removeEventListener("pointerdown", resumeNow)
        t.removeEventListener("keydown", resumeNow)
      }
      this.unlockCleanup = null
    }
  }

  notifyLibraryReady(hasCatalogTracks: boolean) {
    if (!hasCatalogTracks || this.initialAutoStarted || this.manuallyDisabled || this.active) {
      return
    }
    const { A, B } = this.engine.decks
    if (A.playing || B.playing || A.track || B.track || A.loading || B.loading) {
      this.initialAutoStarted = true
      return
    }
    this.initialAutoStarted = true
    void this.start({ silentToast: true })
  }

  /**
   * Si el operador carga manualmente una pista en Plato B, Auto-DJ la respeta
   * como «lo que sigue». Si reemplaza manualmente el Plato A mientras mezcla, cede control.
   */
  notifyManualLoad(deckId: DeckId) {
    if (!this.active) return
    if (deckId === "A" || this.phase === "mixing" || this.promoting) {
      this.stop()
      return
    }
    if (this.teasing) this.stopTease()
    this.idleAutoPreloaded = false
    this.emit()
  }

  private loadedTrackIds(): string[] {
    return [
      this.engine.decks.A.track?.id,
      this.engine.decks.B.track?.id,
      this.engine.activeOneShotId ?? undefined,
      this.preloadedCenterVoice?.id,
    ].filter((id): id is string => Boolean(id))
  }

  private isScheduledLocucionDue(): boolean {
    const { locucion } = this.availableCounts
    if (this.locucionEvery <= 0 || locucion <= 0) return false
    const minSongsBetween = locucion === 1 ? Math.max(2, this.locucionEvery) : this.locucionEvery
    return this.songsSinceLocucion >= minSongsBetween
  }

  private computeNextDeckKind(): TrackKind {
    const { music, locucion } = this.availableCounts
    if (music === 0 && locucion > 0) return "locucion"
    if (
      !this.voiceOverMix &&
      this.engine.decks.A.track?.kind !== "locucion" &&
      this.isScheduledLocucionDue()
    ) {
      return "locucion"
    }
    return "music"
  }

  private computeEntryPoint(track: Track): number {
    const sStart = Math.max(0, track.soundStart ?? 0)
    if (track.kind === "locucion") {
      return sStart
    }
    if (track.grid) {
      const barLen = (60 / track.grid.bpm) * (track.grid.beatsPerBar || 4)
      if (barLen > 0) {
        const k = Math.max(0, Math.ceil((sStart - track.grid.firstBar) / barLen))
        const snappedBar = track.grid.firstBar + k * barLen
        if (snappedBar >= sStart && snappedBar - sStart <= Math.min(2.2, barLen * 1.1)) {
          return Math.min(snappedBar, track.duration * 0.2)
        }
      }
    }
    return Math.min(sStart, track.duration * 0.2)
  }

  private assignDeckCueMarkers(deck: DeckEngine) {
    const track = deck.track
    if (!track) return
    const entry = this.computeEntryPoint(track)
    if (track.kind === "locucion") {
      deck.setAutoHotCues(entry, [entry, null, null, track.soundEnd ?? track.duration])
      return
    }
    const profile = getEnergyProfile(track.buffer)
    const sStart = Math.max(0, track.soundStart ?? 0)
    const sEnd = track.soundEnd && track.soundEnd > 0 ? track.soundEnd : track.duration
    const mixOut = findMixOutPoint(profile, {
      duration: track.duration,
      soundStart: sStart,
      soundEnd: sEnd,
      fillerThresholdDb: this.fillerThresholdDb,
    })
    const bpm = track.grid?.bpm ?? track.bpm ?? 120
    const barSec = (60 / bpm) * (track.grid?.beatsPerBar ?? 4)
    const grooveCue = Math.min(mixOut - 4, entry + barSec * 8)
    const centerCue =
      findCenterDropTime(profile, {
        duration: track.duration,
        soundStart: sStart,
        soundEnd: mixOut,
        voiceDuration: 6,
        gridFirstBar: track.grid?.firstBar ?? null,
        barSec,
      }) ?? (entry + mixOut) * 0.5
    const outCue = Math.max(entry + 4, mixOut - Math.min(this.bars * barSec, 16))
    deck.setAutoHotCues(entry, [
      entry,
      grooveCue > entry + 2 ? grooveCue : null,
      centerCue > entry + 6 && centerCue < outCue - 4 ? centerCue : null,
      outCue > entry + 4 ? outCue : null,
    ])
  }

  private syncLiveTrackPlan(live: DeckEngine) {
    const track = live.track
    if (!track) {
      this.plannedTrackId = null
      this.effectiveMixOutSec = 0
      this.plannedCenterSec = null
      return
    }
    if (this.plannedTrackId === track.id && this.cachedFillerDb === this.fillerThresholdDb) {
      return
    }

    const isNewTrack = this.plannedTrackId !== track.id
    this.plannedTrackId = track.id
    this.cachedFillerDb = this.fillerThresholdDb

    const sStart = Math.max(0, track.soundStart ?? 0)
    const sEnd =
      typeof track.soundEnd === "number" && track.soundEnd > 0
        ? Math.min(track.duration, track.soundEnd)
        : track.duration

    if (track.kind === "locucion") {
      this.effectiveMixOutSec = sEnd
      this.plannedCenterSec = null
      this.centerDropFired = true
      return
    }

    const profile = getEnergyProfile(track.buffer)
    this.effectiveMixOutSec = this.silenceGuard
      ? findMixOutPoint(profile, {
          duration: track.duration,
          soundStart: sStart,
          soundEnd: sEnd,
          fillerThresholdDb: this.fillerThresholdDb,
        })
      : sEnd

    const bpm = track.grid?.bpm ?? track.bpm ?? 120
    const barSec = (60 / bpm) * (track.grid?.beatsPerBar ?? 4)

    if (isNewTrack) {
      this.centerDropFired = false
      this.preloadedCenterVoice = null
      this.trackSilentSinceMs = null
      this.assignDeckCueMarkers(live)
    }

    this.plannedCenterSec = this.centerLocucion
      ? findCenterDropTime(profile, {
          duration: track.duration,
          soundStart: sStart,
          soundEnd: this.effectiveMixOutSec,
          voiceDuration: 6,
          gridFirstBar: track.grid?.firstBar ?? null,
          barSec,
        })
      : null
  }

  private computeAudibleRemaining(deck: DeckEngine): {
    remaining: number
    silenceTriggered: boolean
    fillerTriggered: boolean
  } {
    const track = deck.track
    if (!track) return { remaining: 0, silenceTriggered: false, fillerTriggered: false }
    this.syncLiveTrackPlan(deck)

    const sStart = Math.max(0, track.soundStart ?? 0)
    const hardEnd =
      typeof track.soundEnd === "number" && track.soundEnd > 0
        ? Math.min(track.duration, track.soundEnd)
        : track.duration
    const targetEnd = this.effectiveMixOutSec > 0 ? this.effectiveMixOutSec : hardEnd
    const pos = deck.position
    const rawRem = Math.max(0, targetEnd - pos)

    const profile = getEnergyProfile(track.buffer)
    const curDb = relativeEnergyDb(
      profile,
      Math.max(0, pos - 0.1),
      Math.min(track.duration, pos + 0.25)
    )
    this.liveEnergyDb = curDb

    if (!this.silenceGuard || pos <= sStart + 3.2) {
      this.trackSilentSinceMs = null
      return { remaining: rawRem, silenceTriggered: false, fillerTriggered: false }
    }

    // 1. Check if nothing audible remains ahead in peaks / energy profile -> mix immediately
    if (rawRem > 0.5 && track.peaks.length >= 32 && track.duration > 0) {
      const lookStartIdx = Math.min(
        track.peaks.length - 1,
        Math.floor(((pos + 0.2) / track.duration) * track.peaks.length)
      )
      const lookEndIdx = Math.min(
        track.peaks.length,
        Math.ceil((hardEnd / track.duration) * track.peaks.length)
      )
      if (lookEndIdx > lookStartIdx) {
        const silenceFloor = track.kind === "locucion" ? 0.035 : 0.055
        let anySoundAhead = false
        for (let i = lookStartIdx; i < lookEndIdx; i++) {
          if (track.peaks[i] >= silenceFloor) {
            anySoundAhead = true
            break
          }
        }
        if (!anySoundAhead) {
          return { remaining: 0.15, silenceTriggered: true, fillerTriggered: false }
        }
      }
    }

    // 2. Sustained mid-song / early-end silence watchdog (e.g. hidden track gap or dead encode)
    const now = performance.now()
    if (deck.playing && curDb <= this.silenceThresholdDb) {
      if (this.trackSilentSinceMs === null) {
        this.trackSilentSinceMs = now
      } else if (now - this.trackSilentSinceMs >= this.silenceHoldSec * 1000) {
        return { remaining: 0.2, silenceTriggered: true, fillerTriggered: false }
      }
    } else {
      this.trackSilentSinceMs = null
    }

    // 3. Dynamic filler / low-energy tail check in the final 42% of a song
    if (
      track.kind !== "locucion" &&
      pos > Math.max(sStart + 15, track.duration * 0.58) &&
      curDb <= this.fillerThresholdDb
    ) {
      const aheadDb = relativeEnergyDb(
        profile,
        pos + 0.2,
        Math.min(hardEnd, pos + 3.2)
      )
      if (aheadDb <= this.fillerThresholdDb) {
        return {
          remaining: Math.min(rawRem, 0.8),
          silenceTriggered: false,
          fillerTriggered: true,
        }
      }
    }

    return { remaining: rawRem, silenceTriggered: false, fillerTriggered: false }
  }

  private async requestTrack(
    preferredKind: TrackKind,
    signal: AbortSignal,
    opts?: { maxDurationSec?: number; allowFallbackKind?: boolean }
  ): Promise<Track | null> {
    if (!this.provider) return null
    const excludeIds = this.loadedTrackIds()
    const allowFallback = opts?.allowFallbackKind ?? true
    const primary = await this.provider({
      kind: preferredKind,
      excludeIds,
      maxDurationSec: opts?.maxDurationSec,
      allowFallbackKind: allowFallback,
      signal,
    })
    if (primary || !allowFallback) return primary
    const fallbackKind: TrackKind = preferredKind === "music" ? "locucion" : "music"
    return await this.provider({
      kind: fallbackKind,
      excludeIds,
      allowFallbackKind: false,
      signal,
    })
  }

  private async preloadCenterLocucion() {
    if (
      this.loadingVoice ||
      this.preloadedCenterVoice ||
      !this.active ||
      this.availableCounts.locucion <= 0
    ) {
      return
    }
    const generation = this.generation
    this.loadingVoice = true
    try {
      const signal = this.session?.signal ?? new AbortController().signal
      const voice = await this.requestTrack("locucion", signal, {
        maxDurationSec: 12,
        allowFallbackKind: false,
      })
      if (generation === this.generation && this.active && voice?.kind === "locucion") {
        this.preloadedCenterVoice = voice
      }
    } catch {
      /* ignore cancelled voice preload */
    } finally {
      if (generation === this.generation) this.loadingVoice = false
    }
  }

  private async fireOverlayLocucion(mode: "center" | "intro") {
    if (!this.active || this.engine.activeOneShotId || this.availableCounts.locucion <= 0) {
      return
    }
    const generation = this.generation
    this.loadingVoice = true
    try {
      const signal = this.session?.signal
      if (!signal || signal.aborted) return
      let voice = mode === "center" ? this.preloadedCenterVoice : null
      this.preloadedCenterVoice = null
      if (!voice) {
        voice = await this.requestTrack("locucion", signal, {
          maxDurationSec: mode === "center" ? 12 : 16,
          allowFallbackKind: false,
        })
      }
      if (
        !voice ||
        voice.kind !== "locucion" ||
        generation !== this.generation ||
        !this.active ||
        this.engine.activeOneShotId
      ) {
        return
      }

      const offset = Math.max(0, voice.soundStart ?? 0)
      const end =
        typeof voice.soundEnd === "number" && voice.soundEnd > offset + 0.3
          ? Math.min(voice.duration, voice.soundEnd)
          : voice.duration
      const duration = Math.max(0.4, end - offset)

      await this.engine.playOneShot(
        voice.id,
        voice.buffer,
        Math.min(1.35, (voice.gain || 1) * 1.06),
        {
          title: voice.title,
          artist: voice.artist || "Cabina Cocoteo FM",
        },
        true,
        {
          offset,
          duration,
          duckLevel: this.locucionDuck,
          attack: 0.03,
          release: 0.14,
          signal,
        }
      )
      this.onTrackPlayed?.(voice)
      this.onEvent?.(
        mode === "center" ? "🎙️ Locución de centro" : "🎙️ Pisador radial sobre intro",
        `"${voice.title}"`
      )
    } catch {
      /* ignore aborted voiceover */
    } finally {
      if (generation === this.generation) this.loadingVoice = false
    }
  }

  private stopTease() {
    if (!this.teasing) return
    this.teasing = false
    const next = this.engine.decks.B
    if (next.loop) next.clearLoop()
    if (next.slipMode) next.setSlip(false)
    if (next.playing) next.pause()
    this.cleanDeckState(next)
    if (next.track) next.seek(this.computeEntryPoint(next.track))
    this.engine.setCrossfade(-1)
  }

  private async startEarlyTease(live: DeckEngine, next: DeckEngine) {
    if (
      this.teasing ||
      this.preparing ||
      this.promoting ||
      next.loading ||
      !next.track ||
      next.track.kind === "locucion" ||
      live.track?.kind === "locucion"
    ) {
      return
    }
    this.teasing = true
    const generation = this.generation
    try {
      const fxScale = this.masterDynamics ? this.fxIntensity : 0.25
      const entry = this.computeEntryPoint(next.track)
      this.cleanDeckState(next)
      next.seek(entry)
      next.setEq("low", -1) // Full bass kill during pre-entry tease
      next.setEq("mid", -0.28)
      next.setEq("high", 0.08 * fxScale)
      next.setFilter(0.34 * fxScale)
      if (fxScale > 0.15) {
        next.setFxBeats(0.5)
        next.setFx("echo")
        next.setFxWet(0.16 * fxScale)
      }
      next.setFader(0.56)
      await next.play(this.session?.signal)
      if (generation !== this.generation || !this.active || !this.teasing) return
      next.syncTo(live)
      next.setBarLoop(2)
      this.engine.setCrossfade(-0.34)
    } catch {
      this.teasing = false
    }
  }

  private cleanDeckState(deck: DeckEngine) {
    if (deck.loop) deck.clearLoop()
    if (deck.slipMode) deck.setSlip(false)
    deck.resetChannelProcessing()
    deck.setFader(1)
  }

  private async ensureIdlePreloaded() {
    if (
      !this.active ||
      this.phase !== "playing" ||
      this.preparing ||
      this.preloading ||
      this.promoting
    ) {
      return
    }
    const nextDeck = this.engine.decks.B
    if (nextDeck.track || nextDeck.loading) return

    const generation = this.generation
    this.preloading = true
    try {
      const targetKind = this.computeNextDeckKind()
      await nextDeck.prepareTrack(async (signal) => {
        const track = await this.requestTrack(targetKind, signal)
        if (!track || generation !== this.generation || !this.active) {
          throw new DOMException("Preload cancelled", "AbortError")
        }
        return track
      }, this.session?.signal)
      if (generation !== this.generation || !this.active) return
      const loaded = nextDeck.track as Track | null
      if (loaded) {
        nextDeck.setRate(1)
        this.cleanDeckState(nextDeck)
        this.assignDeckCueMarkers(nextDeck)
        nextDeck.seek(this.computeEntryPoint(loaded))
        this.idleAutoPreloaded = true
        this.emit()
      }
    } catch {
      /* ignore cancelled or empty preload */
    } finally {
      if (generation === this.generation) this.preloading = false
    }
  }

  private cancelSettle() {
    if (this.settleTimer) {
      clearInterval(this.settleTimer)
      this.settleTimer = null
    }
    if (this.introDropTimer) {
      clearTimeout(this.introDropTimer)
      this.introDropTimer = null
    }
  }

  /**
   * Motor DJ completo: automatiza contorno del Máster, compresor/limitador,
   * Faders de canal A y B, Trim A y B compensado por energía, EQ de 3 bandas
   * (Hi/Mid/Low), Filtro resonante LPF/HPF, FX sincronizados al tempo
   * (Echo, Reverb, Flanger + divisiones rítmicas + Wet) y Loop-Roll con Slip.
   */
  private applyMixAutomation(
    live: DeckEngine,
    next: DeckEngine,
    t: number,
    style: MixStyle,
    energyTrimRatio: number
  ) {
    if (!this.active) return

    const clamped = Math.min(1, Math.max(0, t))
    const bell = Math.sin(clamped * Math.PI) // 0 -> 1 -> 0
    const smoothIn = clamped * clamped * (3 - 2 * clamped)
    const fxScale = this.masterDynamics ? this.fxIntensity : 0

    // Contorno dinámico del Master sin sobrescribir el ajuste manual del operador:
    // sujeta el headroom cuando suman ambos platos y devuelve toda la pegada en el drop.
    if (this.masterDynamics) {
      const dropRecovery =
        clamped > 0.72 ? Math.sin(((clamped - 0.72) / 0.28) * Math.PI) * 0.025 : 0
      this.engine.setMixContour(1 - 0.06 * bell + dropRecovery)
    } else {
      this.engine.setMixContour(1)
    }

    if (style === "voice-clean") {
      const liveIsLoc = live.track?.kind === "locucion"
      const nextIsLoc = next.track?.kind === "locucion"
      live.setFader(1 - 0.42 * smoothIn)
      next.setFader(0.86 + 0.14 * smoothIn)
      if (!liveIsLoc) {
        live.setFilter(-0.32 * clamped)
        live.setEq("low", -0.48 * clamped)
        live.setEq("mid", -0.24 * clamped)
        live.setTrim(1 - 0.06 * clamped)
      }
      if (nextIsLoc) {
        next.setTrim(1.08)
        next.setFilter(0)
        next.setEq("low", -0.08)
        next.setEq("mid", 0.12)
        next.setEq("high", 0.06)
      } else {
        next.setTrim(1)
        next.setFilter(0.14 * (1 - clamped))
        next.setEq("low", -0.35 * (1 - clamped))
        next.setEq("mid", 0)
        next.setEq("high", 0.06 * bell)
      }
      return
    }

    // Faders verticales de canal A y B trabajando junto al crossfader
    live.setFader(1 - 0.5 * Math.pow(clamped, 1.35))
    next.setFader(0.76 + 0.24 * smoothIn)

    // Ganancia Trim compensada por relación de energía real entre pista saliente y entrante
    const inTargetTrim = this.masterDynamics ? energyTrimRatio : 1
    live.setTrim(1 - 0.07 * clamped)
    next.setTrim(inTargetTrim * (0.95 + 0.05 * bell) + (1 - inTargetTrim) * smoothIn)

    // Bass-swap de precisión para que nunca choquen dos bombos simultáneos
    const outLow = clamped < 0.28 ? 0 : -0.94 * ((clamped - 0.28) / 0.72)
    const inLow = clamped < 0.5 ? -0.85 * (1 - clamped / 0.5) : 0
    live.setEq("low", outLow)
    next.setEq("low", inLow)

    if (!this.masterDynamics || fxScale <= 0.03) {
      live.setEq("mid", -0.2 * clamped)
      next.setEq("mid", -0.15 * (1 - clamped))
      return
    }

    switch (style) {
      case "echo-swap": {
        const targetBeats = clamped > 0.66 ? 0.25 : 0.5
        if (Math.abs(live.fxBeats - targetBeats) > 0.02) live.setFxBeats(targetBeats)
        if (live.fxType !== "echo") live.setFx("echo")
        live.setFxWet((0.14 + 0.36 * clamped) * fxScale)
        live.setFilter(0.42 * Math.pow(clamped, 1.15) * fxScale)
        live.setEq("mid", -0.24 * clamped)
        live.setEq("high", (0.1 * bell - 0.12 * clamped) * fxScale)

        if (clamped < 0.5) {
          if (next.fxType !== "reverb") next.setFx("reverb")
          next.setFxWet(0.18 * (1 - clamped / 0.5) * fxScale)
        } else if (next.fxType !== "off") {
          next.setFx("off")
        }
        next.setFilter(0.26 * (1 - clamped) * fxScale)
        next.setEq("mid", -0.16 * (1 - clamped) + 0.06 * bell)
        next.setEq("high", 0.12 * bell * fxScale)
        break
      }
      case "reverb-lpf": {
        if (live.fxType !== "reverb") live.setFx("reverb")
        live.setFxWet((0.14 + 0.4 * clamped) * fxScale)
        live.setFilter(-0.54 * Math.pow(clamped, 1.1) * fxScale)
        live.setEq("mid", -0.22 * clamped)
        live.setEq("high", -0.34 * clamped * fxScale)

        if (clamped < 0.48) {
          if (Math.abs(next.fxBeats - 0.5) > 0.02) next.setFxBeats(0.5)
          if (next.fxType !== "echo") next.setFx("echo")
          next.setFxWet(0.14 * (1 - clamped / 0.48) * fxScale)
        } else if (next.fxType !== "off") {
          next.setFx("off")
        }
        next.setFilter(-0.24 * (1 - clamped) * fxScale)
        next.setEq("mid", 0.1 * bell)
        next.setEq("high", -0.16 * (1 - clamped) + 0.08 * bell)
        break
      }
      case "flanger-rise": {
        if (Math.abs(live.fxBeats - 0.75) > 0.02) live.setFxBeats(0.75)
        if (live.fxType !== "flanger") live.setFx("flanger")
        live.setFxWet((0.18 + 0.34 * bell) * fxScale)
        live.setFilter(0.45 * Math.pow(clamped, 1.2) * fxScale)
        live.setEq("mid", 0.1 * bell - 0.24 * clamped)
        live.setEq("high", 0.14 * bell * fxScale)

        next.setFilter(0.22 * (1 - clamped) * fxScale)
        next.setEq("mid", -0.16 * (1 - clamped))
        next.setEq("high", 0.12 * (1 - clamped) * fxScale)
        break
      }
      case "dub-build": {
        const beatStep = clamped < 0.35 ? 1 : clamped < 0.7 ? 0.5 : 0.25
        if (Math.abs(live.fxBeats - beatStep) > 0.02) live.setFxBeats(beatStep)
        if (live.fxType !== "echo") live.setFx("echo")
        live.setFxWet((0.16 + 0.34 * clamped) * fxScale)
        live.setEq("mid", -0.3 * clamped)
        live.setEq("high", 0.16 * bell * fxScale)
        live.setFilter(-0.28 * clamped * fxScale)

        if (clamped < 0.44) {
          if (next.fxType !== "flanger") next.setFx("flanger")
          next.setFxWet(0.14 * (1 - clamped / 0.44) * fxScale)
        } else if (next.fxType !== "off") {
          next.setFx("off")
        }
        next.setEq("mid", -0.18 * (1 - clamped))
        next.setEq("high", 0.09 * bell * fxScale)
        next.setFilter(0)
        break
      }
      case "loop-roll-drop": {
        if (!live.slipMode && clamped < 0.85) live.setSlip(true)
        if (clamped >= 0.2 && clamped < 0.5) {
          if (live.loop?.bars !== 1) live.setBarLoop(1)
        } else if (clamped >= 0.5 && clamped < 0.72) {
          if (live.loop?.bars !== 0.5) live.setBarLoop(0.5)
        } else if (clamped >= 0.72 && clamped < 0.86) {
          if (live.loop?.bars !== 0.25) live.setBarLoop(0.25)
        } else if (clamped >= 0.86 && live.loop) {
          live.clearLoop()
          live.setSlip(false)
        }
        if (Math.abs(live.fxBeats - 0.5) > 0.02) live.setFxBeats(0.5)
        if (live.fxType !== "echo") live.setFx("echo")
        live.setFxWet((0.12 + 0.32 * clamped) * fxScale)
        live.setFilter(0.46 * Math.pow(clamped, 1.15) * fxScale)
        live.setEq("mid", -0.22 * clamped)
        live.setEq("high", 0.12 * bell * fxScale)

        next.setFilter(-0.2 * (1 - clamped) * fxScale)
        next.setEq("mid", -0.12 * (1 - clamped) + 0.06 * bell)
        next.setEq("high", 0.1 * bell * fxScale)
        break
      }
      case "silk-3band": {
        if (live.fxType !== "reverb") live.setFx("reverb")
        live.setFxWet(0.18 * bell * fxScale)
        const hiSwap = Math.min(1, clamped / 0.45)
        const midSwap = Math.min(1, Math.max(0, (clamped - 0.2) / 0.5))
        live.setEq("high", -0.45 * hiSwap)
        live.setEq("mid", -0.44 * midSwap)
        live.setFilter(-0.18 * clamped * fxScale)

        next.setEq("high", -0.38 * (1 - hiSwap) + 0.06 * bell)
        next.setEq("mid", -0.36 * (1 - midSwap))
        next.setFilter(0.12 * (1 - clamped) * fxScale)
        break
      }
      case "filter-slam": {
        if (live.fxType !== "reverb") live.setFx("reverb")
        live.setFxWet((0.16 + 0.38 * clamped) * fxScale)
        live.setFilter(0.56 * Math.pow(clamped, 1.05) * fxScale)
        live.setEq("mid", -0.28 * clamped)
        live.setEq("high", 0.14 * bell * fxScale)

        next.setFilter(clamped < 0.52 ? 0.32 * (1 - clamped / 0.52) * fxScale : 0)
        next.setEq("mid", -0.18 * (1 - smoothIn))
        next.setEq("high", 0.1 * bell * fxScale)
        break
      }
      case "latin-cut": {
        if (Math.abs(live.fxBeats - 0.25) > 0.02) live.setFxBeats(0.25)
        if (live.fxType !== "echo") live.setFx("echo")
        live.setFxWet((0.12 + 0.38 * smoothIn) * fxScale)
        live.setEq("mid", -0.32 * smoothIn)
        live.setEq("high", 0.08 * bell)
        live.setFilter(0.28 * smoothIn * fxScale)

        next.setFilter(0)
        next.setEq("mid", -0.14 * (1 - smoothIn) + 0.08 * bell)
        next.setEq("high", 0.1 * bell * fxScale)
        break
      }
    }
  }

  async start(opts?: { silentToast?: boolean }): Promise<boolean> {
    if (this.active) return true
    this.manuallyDisabled = false
    this.cancelSettle()
    const generation = ++this.generation
    const session = new AbortController()
    this.session = session
    this.active = true
    this.phase = "starting"
    this.emit()
    this.bindGestureAudioUnlock()
    void this.engine.resume().catch(() => {})

    const decks = this.engine.decks
    if (
      decks.B.track &&
      (!decks.A.track ||
        (decks.B.playing && (!decks.A.playing || decks.B.audibleLevel > decks.A.audibleLevel)))
    ) {
      this.engine.promoteDeckBToDeckA()
    }
    const { A, B } = decks
    if (!A.track) {
      try {
        await A.prepareTrack(async (signal) => {
          const first = await this.requestTrack("music", signal)
          if (!first) throw new Error("No tracks available")
          return first
        }, session.signal)
      } catch {
        if (generation !== this.generation) return false
        this.active = false
        this.phase = "idle"
        this.unlockCleanup?.()
        this.session = null
        if (!opts?.silentToast) {
          this.onEvent?.(
            "Auto-DJ necesita pistas",
            "Agrega una pista disponible en la biblioteca."
          )
        }
        this.emit()
        return false
      }
    }
    if (generation !== this.generation) return false
    this.phase = "playing"
    this.preparing = false
    this.preloading = false
    this.promoting = false
    this.teasing = false
    this.fade = null
    this.plannedTrackId = null
    this.preloadedCenterVoice = null
    this.pendingIntroVoice = false
    this.trackSilentSinceMs = null
    this.masterSilentSinceMs = null
    this.idleAutoPreloaded = Boolean(B.track)
    this.songsSinceLocucion = A.track?.kind === "locucion" ? 0 : 1

    this.engine.setMixContour(1)
    this.engine.setMasterDynamics(this.masterDynamics ? "broadcast" : "standard")

    this.cleanDeckState(A)
    this.assignDeckCueMarkers(A)
    this.syncLiveTrackPlan(A)
    if (generation !== this.generation) return false

    if (B.playing) {
      B.pause()
      this.cleanDeckState(B)
    }

    if (!A.playing) {
      if (A.track && A.position < 0.05) {
        A.seek(this.computeEntryPoint(A.track))
      }
      if (A.track?.kind === "locucion") {
        A.setRate(1)
      }
      await A.play(session.signal).catch(() => {})
    }
    if (generation !== this.generation) return false
    if (A.track) {
      this.onTrackPlayed?.(A.track)
    }
    if (generation !== this.generation) return false

    this.engine.setCrossfade(-1)

    if (!B.track && !B.loading) {
      void this.ensureIdlePreloaded()
    }

    this.timer = setInterval(() => void this.tick(), 80)
    if (!opts?.silentToast) {
      const { locucion } = this.availableCounts
      const locDesc =
        this.locucionEvery > 0 && locucion > 0
          ? ` · Locución c/${this.locucionEvery}`
          : ""
      this.onEvent?.(
        "Auto-DJ activo · Plato A al aire / Plato B siguiente",
        `Pre-entradas + Detector de silencio + Máster completo${locDesc}`
      )
    }
    this.emit()
    return true
  }

  stop() {
    this.generation++
    this.manuallyDisabled = true
    this.session?.abort()
    this.session = null
    this.unlockCleanup?.()
    if (!this.active) return

    const wasMixing = this.phase === "mixing" && this.fade !== null
    const fadeSnapshot = this.fade
    const wasTeasing = this.teasing

    this.active = false
    this.phase = "idle"
    this.fade = null
    this.preparing = false
    this.preloading = false
    this.promoting = false
    this.teasing = false
    this.idleAutoPreloaded = false
    this.voiceMidCarved = false
    this.preloadedCenterVoice = null
    this.pendingIntroVoice = false
    this.trackSilentSinceMs = null
    this.masterSilentSinceMs = null
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.cancelSettle()

    const { A, B } = this.engine.decks

    if (wasMixing && fadeSnapshot) {
      const elapsed = performance.now() - fadeSnapshot.start
      const progress = Math.min(1, Math.max(0, elapsed / fadeSnapshot.duration))
      const winnerSide: DeckId = progress >= 0.35 ? "B" : "A"
      const loserSide: DeckId = winnerSide === "A" ? "B" : "A"
      const targetXfade = winnerSide === "A" ? -1 : 1
      const startXfade = this.engine.crossfade
      const settleStart = performance.now()
      const settleDuration = 650

      this.settleTimer = setInterval(() => {
        const k = Math.min(1, (performance.now() - settleStart) / settleDuration)
        this.engine.setCrossfade(startXfade + (targetXfade - startXfade) * k)
        if (k >= 1) {
          this.cancelSettle()
          this.engine.setMixContour(1)
          this.engine.setMasterDynamics("standard")
          const winner = this.engine.decks[winnerSide]
          const loser = this.engine.decks[loserSide]
          loser.pause()
          this.cleanDeckState(winner)
          this.cleanDeckState(loser)
        }
      }, 40)
    } else {
      if (wasTeasing) {
        if (B.loop) B.clearLoop()
        if (B.playing) B.pause()
        this.engine.setCrossfade(-1)
      }
      this.engine.setMixContour(1)
      this.engine.setMasterDynamics("standard")
      this.cleanDeckState(A)
      if (!B.playing) this.cleanDeckState(B)
    }

    this.onEvent?.(
      "Modo manual · Reproducción continua",
      "La pista actual seguirá sonando hasta terminar para no cortar a los oyentes."
    )
    this.emit()
  }

  async skipNow() {
    if (!this.active) {
      await this.start()
      return
    }
    if (this.phase !== "playing" || this.preparing || this.promoting) return
    const live = this.engine.decks.A
    const next = this.engine.decks.B
    this.preparing = true
    this.lastMixReason = "Salto manual"
    const isVoiceTransition =
      live.track?.kind === "locucion" || next.track?.kind === "locucion"
    const fadeSec = isVoiceTransition
      ? 1.6
      : Math.min(4.5, Math.max(2, (60 / (live.effectiveBpm ?? 120)) * 4 * 2))
    await this.beginTransition(live, next, fadeSec)
  }

  private async tick() {
    if (!this.active || this.promoting) return
    const live = this.engine.decks.A
    const next = this.engine.decks.B

    const masterRms = this.engine.readMasterRms()
    this.masterOutputDb = linearToDb(masterRms)

    // ---- En plena transición A -> B: automatización completa del Master/Mixer ----
    if (this.phase === "mixing" && this.fade) {
      const t = (performance.now() - this.fade.start) / this.fade.duration
      if (t >= 1) {
        this.promoting = true
        this.fade = null
        this.teasing = false
        this.voiceMidCarved = false

        this.engine.setCrossfade(1)
        this.engine.setMixContour(1)
        this.engine.setMasterDynamics(this.masterDynamics ? "broadcast" : "standard")
        if (live.loop) live.clearLoop()
        if (live.slipMode) live.setSlip(false)
        live.pause()
        this.cleanDeckState(next)

        // Promover sin cortes la pista entrante de Plato B hacia Plato A
        this.engine.promoteDeckBToDeckA()

        this.cleanDeckState(live)
        this.phase = "playing"
        this.preparing = false
        this.promoting = false
        this.idleAutoPreloaded = false
        this.trackSilentSinceMs = null
        this.masterSilentSinceMs = null

        const nowDeck = this.engine.decks.A
        const nowTrack = nowDeck.track
        this.syncLiveTrackPlan(nowDeck)

        if (nowTrack?.kind === "locucion") {
          this.songsSinceLocucion = 0
          this.pendingIntroVoice = false
        } else {
          this.songsSinceLocucion++
          // Si toca locución programada y está activo el modo pisador sobre mezcla,
          // lanzarla sobre la intro del tema recién entrado sin cortar la música.
          if (this.voiceOverMix && this.isScheduledLocucionDue()) {
            this.songsSinceLocucion = 0
            this.pendingIntroVoice = true
            if ((nowTrack?.duration ?? 0) < 115) {
              // Evitar saturar temas cortos con pisador de intro + locución de centro
              this.centerDropFired = true
            }
            const gen = this.generation
            if (this.introDropTimer) clearTimeout(this.introDropTimer)
            this.introDropTimer = setTimeout(() => {
              this.introDropTimer = null
              if (gen === this.generation && this.active && this.pendingIntroVoice) {
                this.pendingIntroVoice = false
                void this.fireOverlayLocucion("intro")
              }
            }, 550)
          }
        }

        this.onEvent?.(
          nowTrack?.kind === "locucion"
            ? "🎙️ Plato A: Locución al aire"
            : "Auto-DJ · Sonando en Plato A",
          `"${nowTrack?.title ?? ""}"`
        )
        this.emit()
        void this.ensureIdlePreloaded()
      } else {
        const smooth = t * t * (3 - 2 * t)
        this.engine.setCrossfade(
          this.fade.from + (this.fade.to - this.fade.from) * smooth
        )
        this.applyMixAutomation(
          live,
          next,
          t,
          this.fade.style,
          this.fade.energyTrimRatio
        )
      }
      return
    }

    if (!live.track) return

    if (!next.track && !next.loading && !this.preloading && !this.preparing) {
      void this.ensureIdlePreloaded()
    }

    // ---- Tallado automático de medios en Plato A mientras habla una locución al aire ----
    const voiceSpeaking = Boolean(this.engine.activeOneShotId)
    if (voiceSpeaking && !this.voiceMidCarved && live.track.kind !== "locucion") {
      this.voiceMidCarved = true
      live.setEq("mid", -0.24)
    } else if (!voiceSpeaking && this.voiceMidCarved) {
      this.voiceMidCarved = false
      live.setEq("mid", 0)
    }

    // ---- Devolver suavemente el pitch del Plato A a su tempo natural (1.0x) ----
    if (live.track.kind === "locucion") {
      if (live.rate !== 1) live.setRate(1)
    } else if (!this.teasing && live.playing && !live.scratching && Math.abs(live.rate - 1) > 0.001) {
      live.setRate(live.rate + (1 - live.rate) * 0.02)
    } else if (!this.teasing && live.playing && live.rate !== 1 && Math.abs(live.rate - 1) <= 0.001) {
      live.setRate(1)
    }

    const { remaining: audibleRem, silenceTriggered, fillerTriggered } =
      this.computeAudibleRemaining(live)
    const rawFileRem = Math.max(0, live.duration - live.position)
    const liveIsLoc = live.track.kind === "locucion"
    const nextIsLoc =
      next.track?.kind === "locucion" ||
      (!next.track && this.computeNextDeckKind() === "locucion")

    let mixSeconds: number
    let leadTriggerSeconds: number
    let barSeconds = 2

    if (liveIsLoc) {
      mixSeconds = Math.min(1.3, Math.max(0.45, audibleRem > 0 ? live.duration * 0.16 : 0.6))
      leadTriggerSeconds = mixSeconds + 0.15
    } else if (nextIsLoc) {
      mixSeconds = Math.min(2.2, Math.max(0.8, live.duration * 0.12))
      leadTriggerSeconds = mixSeconds + 0.25
    } else {
      const bpm = live.effectiveBpm ?? 120
      barSeconds = (60 / bpm) * (live.track.grid?.beatsPerBar ?? 4)
      const rawMix = this.bars * barSeconds
      const liveAudibleSpan = Math.max(
        4,
        (this.effectiveMixOutSec || live.duration) - (live.track.soundStart ?? 0)
      )
      const nextAudibleSpan = next.track
        ? Math.max(
            4,
            (next.track.soundEnd ?? next.track.duration) - (next.track.soundStart ?? 0)
          )
        : liveAudibleSpan
      mixSeconds = Math.max(
        1.8,
        Math.min(rawMix, liveAudibleSpan * 0.38, nextAudibleSpan * 0.38)
      )
      const earlyOffset = Math.min(this.earlyEntrySec, liveAudibleSpan * 0.22)
      leadTriggerSeconds = mixSeconds + earlyOffset + Math.min(barSeconds * 0.5, 1.0)
    }

    // ---- Locución de centro (mid-song radio drop) sobre el bolsillo rítmico ----
    if (
      this.centerLocucion &&
      !liveIsLoc &&
      !this.centerDropFired &&
      !this.pendingIntroVoice &&
      this.plannedCenterSec !== null &&
      this.availableCounts.locucion > 0 &&
      audibleRem > leadTriggerSeconds + 9
    ) {
      if (
        !this.preloadedCenterVoice &&
        !this.loadingVoice &&
        live.position >= this.plannedCenterSec - 8
      ) {
        void this.preloadCenterLocucion()
      }
      if (live.playing && live.position >= this.plannedCenterSec) {
        this.centerDropFired = true
        void this.fireOverlayLocucion("center")
      }
    }

    // ---- Pre-entrada rítmica (Teaser de Plato B antes del cruce principal) ----
    if (
      this.earlyTease &&
      !this.teasing &&
      !this.preparing &&
      live.playing &&
      !liveIsLoc &&
      !nextIsLoc &&
      next.track &&
      !next.loading
    ) {
      const teaseWindow = Math.min(8, Math.max(3.5, barSeconds * 2))
      if (
        audibleRem <= leadTriggerSeconds + teaseWindow &&
        audibleRem > leadTriggerSeconds + 1.4
      ) {
        void this.startEarlyTease(live, next)
      }
    }

    // ---- Rescate acústico del Máster si el bus queda mudo en plena reproducción ----
    if (
      this.silenceGuard &&
      !this.preparing &&
      this.engine.ctx.state === "running" &&
      this.engine.getMasterSetting() > 0.08 &&
      live.playing &&
      live.position > (live.track.soundStart ?? 0) + 3.5 &&
      masterRms < 0.0012
    ) {
      const now = performance.now()
      if (this.masterSilentSinceMs === null) {
        this.masterSilentSinceMs = now
      } else if (now - this.masterSilentSinceMs >= Math.max(1.3, this.silenceHoldSec + 0.35) * 1000) {
        this.masterSilentSinceMs = null
        this.preparing = true
        this.lastMixReason = "Rescate anti-silencio"
        void this.beginTransition(live, next, 1.4)
        return
      }
    } else {
      this.masterSilentSinceMs = null
    }

    // ---- Disparo de mezcla principal (compás / pre-entrada / relleno / silencio) ----
    if (live.playing && !this.preparing && audibleRem <= leadTriggerSeconds) {
      const rescueFast = silenceTriggered || fillerTriggered
      const effectiveMix = rescueFast
        ? Math.max(0.9, Math.min(2.4, mixSeconds))
        : Math.max(0.9, Math.min(mixSeconds, Math.max(1.4, audibleRem)))
      this.preparing = true
      this.lastMixReason = silenceTriggered
        ? "Corte de silencio"
        : fillerTriggered
          ? "Corte de relleno"
          : "Mezcla anticipada"
      void this.beginTransition(live, next, effectiveMix)
      return
    }

    if (!live.playing && !this.preparing && rawFileRem < 0.5) {
      this.preparing = true
      this.lastMixReason = "Continuidad automática"
      void this.beginTransition(live, next, 1.2)
    }
  }

  private computeEnergyTrimRatio(live: DeckEngine, next: DeckEngine): number {
    if (!live.track || !next.track) return 1
    if (live.track.kind === "locucion" || next.track.kind === "locucion") return 1
    const liveRef = getEnergyProfile(live.track.buffer).reference
    const nextRef = getEnergyProfile(next.track.buffer).reference
    if (liveRef <= 1e-4 || nextRef <= 1e-4) return 1
    const liveEffective = liveRef * (live.track.gain || 1)
    const nextEffective = nextRef * (next.track.gain || 1)
    if (nextEffective <= 1e-4) return 1
    return Math.min(1.18, Math.max(0.84, liveEffective / nextEffective))
  }

  private async beginTransition(live: DeckEngine, next: DeckEngine, mixSeconds: number) {
    const generation = this.generation
    try {
      if (next.loading) return
      if (!next.track) {
        await next.prepareTrack(async (signal) => {
          const track = await this.requestTrack(this.computeNextDeckKind(), signal)
          if (!track) throw new Error("No tracks available")
          return track
        }, this.session?.signal)
      }
      if (generation !== this.generation || !this.active) return
      const track = next.track
      if (!track) return

      const wasTeasing = this.teasing && next.playing
      this.teasing = false
      this.voiceMidCarved = false

      if (live.loop) live.clearLoop()
      if (live.slipMode) live.setSlip(false)
      live.resetChannelProcessing()
      live.setFader(1)

      const isLocucion = track.kind === "locucion"
      const liveIsLocucion = live.track?.kind === "locucion"
      const entryPoint = this.computeEntryPoint(track)
      this.assignDeckCueMarkers(next)

      if (wasTeasing) {
        // Liberar el loop de pre-entrada manteniendo la fase rítmica exacta
        if (next.loop) next.clearLoop()
        if (next.slipMode) next.setSlip(false)
        next.setFx("off")
        next.setEq("low", -0.82)
        next.setFilter(0.22 * (this.masterDynamics ? this.fxIntensity : 0))
        next.setFader(0.76)
        if (live.playing && !liveIsLocucion) {
          next.syncTo(live)
        }
      } else {
        this.cleanDeckState(next)
        next.setRate(1)
        if (next.position < entryPoint - 0.05 || next.position < 0.05) {
          next.seek(entryPoint)
        }

        if (isLocucion) {
          next.setFader(0.86)
          await next.play(this.session?.signal)
        } else {
          if (!liveIsLocucion) {
            next.setEq("low", -0.82)
            next.setFilter(0.22 * (this.masterDynamics ? this.fxIntensity : 0))
            next.setFader(0.76)
          }
          await next.play(this.session?.signal)
          if (live.playing && !liveIsLocucion) {
            await new Promise((r) => setTimeout(r, 180))
            if (generation !== this.generation || !this.active) return
            next.syncTo(live)
          }
        }
      }

      if (generation !== this.generation || !this.active) return
      this.onTrackPlayed?.(track)

      if (this.masterDynamics) {
        this.engine.setMasterDynamics("mix-glue")
      }

      const currentCrossfade = Math.min(this.engine.crossfade, 0.85)
      const style: MixStyle =
        isLocucion || liveIsLocucion
          ? "voice-clean"
          : MIX_STYLES[this.styleCursor++ % MIX_STYLES.length]

      this.phase = "mixing"
      this.fade = {
        from: live.playing ? currentCrossfade : -1,
        to: 1,
        start: performance.now(),
        duration: Math.max(0.7, mixSeconds) * 1000,
        style,
        energyTrimRatio: this.computeEnergyTrimRatio(live, next),
      }

      const reasonTag =
        this.lastMixReason === "Corte de silencio" ||
        this.lastMixReason === "Rescate anti-silencio" ||
        this.lastMixReason === "Corte de relleno"
          ? ` · ${this.lastMixReason}`
          : ""

      this.onEvent?.(
        isLocucion ? "🎙️ Entrando locución" : "Auto-DJ · Mezclando siguiente pista",
        `"${track.title}" · ${STYLE_LABELS[style]}${reasonTag}`
      )
      this.emit()
    } catch {
      // A manual load or stop can supersede this transition.
    } finally {
      if (generation === this.generation && this.phase !== "mixing") this.preparing = false
    }
  }
}
