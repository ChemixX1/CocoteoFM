import type { AudioEngine } from "./audio-engine"
import type { DeckEngine } from "./deck-engine"
import type { DeckId, Track, TrackKind } from "./types"

export type AutoDjPhase = "idle" | "playing" | "mixing"
export type LocucionMode = "decks"
type MixStyle =
  | "echo-swap"
  | "reverb-lpf"
  | "flanger-rise"
  | "dub-build"
  | "loop-roll-drop"
  | "silk-3band"
  | "voice-clean"

const MIX_STYLES: Exclude<MixStyle, "voice-clean">[] = [
  "echo-swap",
  "reverb-lpf",
  "flanger-rise",
  "dub-build",
  "loop-roll-drop",
  "silk-3band",
]

export interface AutoDjProviderRequest {
  kind: TrackKind
  excludeIds: string[]
  signal: AbortSignal
}

/**
 * Auto-DJ profesional completo de Cocoteo FM:
 *  - Plato A muestra y reproduce SIEMPRE lo que está sonando al aire.
 *  - Plato B precarga y muestra SIEMPRE la pista o locución que sigue, pasando
 *    a Plato A al terminar cada transición sin saltos ni cortes audibles.
 *  - Siempre aleatorio sin repetir canciones ni locuciones hasta agotar toda la lista.
 *  - Locuciones integradas por defecto en platos A/B.
 *  - Motor DJ completo sobre todo el Master/Mixer: Master Volume contour, Faders de
 *    canal A/B, Trim A/B, EQ de 3 bandas (Hi/Mid/Low), barridos de Filtro LPF/HPF,
 *    FX sincronizados al tempo (Echo/Reverb/Flanger + divisiones 1, 3/4, 1/2, 1/4 + Wet),
 *    Beat-Sync de BPM/fase y Loop-Roll con Slip.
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
  bars = 8
  locucionEvery = 3
  readonly locucionMode: LocucionMode = "decks"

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
  private initialAutoStarted = false
  private manuallyDisabled = false
  private unlockCleanup: (() => void) | null = null
  private preparing = false
  private preloading = false
  private promoting = false
  private idleAutoPreloaded = false
  private generation = 0
  private styleCursor = 0
  private fade: {
    from: number
    to: number
    start: number
    duration: number
    style: MixStyle
    baseMaster: number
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
    const clean = Math.max(1, Math.min(32, Math.trunc(nextBars) || 8))
    if (this.bars === clean) return
    this.bars = clean
    this.emit()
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
            ? "Locuciones desactivadas"
            : `Locución cada ${clean} ${clean === 1 ? "canción" : "canciones"}`,
          clean === 0
            ? "Auto-DJ mezclará únicamente música."
            : "Las locuciones entrarán automáticamente en platos."
        )
      }
      if (this.phase === "playing" && this.idleAutoPreloaded && !this.promoting) {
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
    this.idleAutoPreloaded = false
    this.emit()
  }

  private loadedTrackIds(): string[] {
    return [this.engine.decks.A.track?.id, this.engine.decks.B.track?.id].filter(
      (id): id is string => Boolean(id)
    )
  }

  private computeNextDeckKind(): TrackKind {
    const { music, locucion } = this.availableCounts
    if (music === 0 && locucion > 0) return "locucion"
    const minSongsBetween = locucion === 1 ? Math.max(2, this.locucionEvery) : this.locucionEvery
    if (
      this.locucionEvery > 0 &&
      locucion > 0 &&
      this.engine.decks.A.track?.kind !== "locucion" &&
      this.songsSinceLocucion >= minSongsBetween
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

  private computeAudibleRemaining(deck: DeckEngine): number {
    const track = deck.track
    if (!track) return 0
    const effectiveEnd =
      typeof track.soundEnd === "number" && track.soundEnd > 0
        ? Math.min(track.duration, track.soundEnd)
        : track.duration
    const rawRem = Math.max(0, effectiveEnd - deck.position)

    const minPlayed = (track.soundStart ?? 0) + 3
    if (deck.position > minPlayed && rawRem > 0.6 && track.peaks.length >= 32 && track.duration > 0) {
      const lookStartIdx = Math.min(
        track.peaks.length - 1,
        Math.floor(((deck.position + 0.25) / track.duration) * track.peaks.length)
      )
      const lookEndIdx = Math.min(
        track.peaks.length,
        Math.ceil((effectiveEnd / track.duration) * track.peaks.length)
      )
      if (lookEndIdx > lookStartIdx) {
        const silenceFloor = track.kind === "locucion" ? 0.035 : 0.06
        let anySoundAhead = false
        for (let i = lookStartIdx; i < lookEndIdx; i++) {
          if (track.peaks[i] >= silenceFloor) {
            anySoundAhead = true
            break
          }
        }
        if (!anySoundAhead) {
          return 0.2
        }
      }
    }

    return rawRem
  }

  private async requestTrack(
    preferredKind: TrackKind,
    signal: AbortSignal = new AbortController().signal
  ): Promise<Track | null> {
    if (!this.provider) return null
    const excludeIds = this.loadedTrackIds()
    const primary = await this.provider({ kind: preferredKind, excludeIds, signal })
    if (primary) return primary
    const fallbackKind: TrackKind = preferredKind === "music" ? "locucion" : "music"
    return await this.provider({ kind: fallbackKind, excludeIds, signal })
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
      })
      if (generation !== this.generation || !this.active) return
      const loaded = nextDeck.track as Track | null
      if (loaded) {
        nextDeck.setRate(1)
        this.cleanDeckState(nextDeck)
        nextDeck.seek(this.computeEntryPoint(loaded))
        this.idleAutoPreloaded = true
        this.emit()
      }
    } catch {
      /* ignore cancelled or empty preload */
    } finally {
      this.preloading = false
    }
  }

  private cancelSettle() {
    if (this.settleTimer) {
      clearInterval(this.settleTimer)
      this.settleTimer = null
    }
  }

  /**
   * Motor DJ completo: automatiza Master Volume, Faders de canal A y B, Trim A y B,
   * EQ de 3 bandas (Hi/Mid/Low), Filtro resonante LPF/HPF, FX sincronizados al tempo
   * (Echo, Reverb, Flanger + divisiones rítmicas + Wet) y Loop-Roll con Slip.
   */
  private applyMixAutomation(
    live: DeckEngine,
    next: DeckEngine,
    t: number,
    style: MixStyle,
    baseMaster: number
  ) {
    if (!this.active) return

    const clamped = Math.min(1, Math.max(0, t))
    const bell = Math.sin(clamped * Math.PI) // 0 -> 1 -> 0
    const smoothIn = clamped * clamped * (3 - 2 * clamped)

    // Contorno dinámico del Master: controla el headroom durante la suma de ambos platos
    // y recupera toda la pegada al caer el drop.
    const dropRecovery = clamped > 0.72 ? Math.sin(((clamped - 0.72) / 0.28) * Math.PI) * 0.018 : 0
    const contouredMaster = Math.min(
      1,
      Math.max(0.2, baseMaster - 0.055 * bell + dropRecovery)
    )
    this.engine.setMasterVolume(contouredMaster)

    if (style === "voice-clean") {
      const liveIsLoc = live.track?.kind === "locucion"
      const nextIsLoc = next.track?.kind === "locucion"
      live.setFader(1 - 0.42 * smoothIn)
      next.setFader(0.86 + 0.14 * smoothIn)
      if (!liveIsLoc) {
        live.setFilter(-0.32 * clamped)
        live.setEq("low", -0.48 * clamped)
        live.setEq("mid", -0.22 * clamped)
        live.setTrim(1 - 0.06 * clamped)
      }
      if (nextIsLoc) {
        next.setTrim(1.08)
        next.setFilter(0)
        next.setEq("low", -0.08)
        next.setEq("mid", 0.1)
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
    live.setFader(1 - 0.52 * Math.pow(clamped, 1.35))
    next.setFader(0.78 + 0.22 * smoothIn)

    // Ganancia Trim compensada para mantener energía constante
    live.setTrim(1 - 0.07 * clamped)
    next.setTrim(0.96 + 0.06 * bell + 0.04 * smoothIn)

    // Bass-swap de precisión para que nunca choquen dos bombos simultáneos
    const outLow = clamped < 0.28 ? 0 : -0.92 * ((clamped - 0.28) / 0.72)
    const inLow = clamped < 0.52 ? -0.78 * (1 - clamped / 0.52) : 0
    live.setEq("low", outLow)
    next.setEq("low", inLow)

    switch (style) {
      case "echo-swap": {
        const targetBeats = clamped > 0.66 ? 0.25 : 0.5
        if (Math.abs(live.fxBeats - targetBeats) > 0.02) live.setFxBeats(targetBeats)
        if (live.fxType !== "echo") live.setFx("echo")
        live.setFxWet(0.15 + 0.36 * clamped)
        live.setFilter(0.42 * Math.pow(clamped, 1.15))
        live.setEq("mid", -0.22 * clamped)
        live.setEq("high", 0.1 * bell - 0.12 * clamped)

        if (clamped < 0.5) {
          if (next.fxType !== "reverb") next.setFx("reverb")
          next.setFxWet(0.18 * (1 - clamped / 0.5))
        } else if (next.fxType !== "off") {
          next.setFx("off")
        }
        next.setFilter(0.26 * (1 - clamped))
        next.setEq("mid", -0.14 * (1 - clamped) + 0.06 * bell)
        next.setEq("high", 0.12 * bell)
        break
      }
      case "reverb-lpf": {
        if (live.fxType !== "reverb") live.setFx("reverb")
        live.setFxWet(0.14 + 0.4 * clamped)
        live.setFilter(-0.54 * Math.pow(clamped, 1.1))
        live.setEq("mid", -0.2 * clamped)
        live.setEq("high", -0.34 * clamped)

        if (clamped < 0.48) {
          if (Math.abs(next.fxBeats - 0.5) > 0.02) next.setFxBeats(0.5)
          if (next.fxType !== "echo") next.setFx("echo")
          next.setFxWet(0.14 * (1 - clamped / 0.48))
        } else if (next.fxType !== "off") {
          next.setFx("off")
        }
        next.setFilter(-0.26 * (1 - clamped))
        next.setEq("mid", 0.1 * bell)
        next.setEq("high", -0.16 * (1 - clamped) + 0.08 * bell)
        break
      }
      case "flanger-rise": {
        if (Math.abs(live.fxBeats - 0.75) > 0.02) live.setFxBeats(0.75)
        if (live.fxType !== "flanger") live.setFx("flanger")
        live.setFxWet(0.18 + 0.34 * bell)
        live.setFilter(0.45 * Math.pow(clamped, 1.2))
        live.setEq("mid", 0.1 * bell - 0.22 * clamped)
        live.setEq("high", 0.14 * bell)

        next.setFilter(0.22 * (1 - clamped))
        next.setEq("mid", -0.16 * (1 - clamped))
        next.setEq("high", 0.12 * (1 - clamped))
        break
      }
      case "dub-build": {
        const beatStep = clamped < 0.35 ? 1 : clamped < 0.7 ? 0.5 : 0.25
        if (Math.abs(live.fxBeats - beatStep) > 0.02) live.setFxBeats(beatStep)
        if (live.fxType !== "echo") live.setFx("echo")
        live.setFxWet(0.16 + 0.34 * clamped)
        live.setEq("mid", -0.3 * clamped)
        live.setEq("high", 0.16 * bell)
        live.setFilter(-0.28 * clamped)

        if (clamped < 0.44) {
          if (next.fxType !== "flanger") next.setFx("flanger")
          next.setFxWet(0.14 * (1 - clamped / 0.44))
        } else if (next.fxType !== "off") {
          next.setFx("off")
        }
        next.setEq("mid", -0.18 * (1 - clamped))
        next.setEq("high", 0.09 * bell)
        next.setFilter(0)
        break
      }
      case "loop-roll-drop": {
        if (!live.slipMode && clamped < 0.85) live.setSlip(true)
        if (clamped >= 0.2 && clamped < 0.55) {
          if (live.loop?.bars !== 1) live.setBarLoop(1)
        } else if (clamped >= 0.55 && clamped < 0.85) {
          if (live.loop?.bars !== 0.5) live.setBarLoop(0.5)
        } else if (clamped >= 0.85 && live.loop) {
          live.clearLoop()
          live.setSlip(false)
        }
        if (Math.abs(live.fxBeats - 0.5) > 0.02) live.setFxBeats(0.5)
        if (live.fxType !== "echo") live.setFx("echo")
        live.setFxWet(0.12 + 0.32 * clamped)
        live.setFilter(0.46 * Math.pow(clamped, 1.15))
        live.setEq("mid", -0.2 * clamped)
        live.setEq("high", 0.12 * bell)

        next.setFilter(-0.2 * (1 - clamped))
        next.setEq("mid", -0.1 * (1 - clamped) + 0.06 * bell)
        next.setEq("high", 0.1 * bell)
        break
      }
      case "silk-3band": {
        if (live.fxType !== "reverb") live.setFx("reverb")
        live.setFxWet(0.16 * bell)
        const hiSwap = Math.min(1, clamped / 0.45)
        const midSwap = Math.min(1, Math.max(0, (clamped - 0.2) / 0.5))
        live.setEq("high", -0.45 * hiSwap)
        live.setEq("mid", -0.42 * midSwap)
        live.setFilter(-0.18 * clamped)

        next.setEq("high", -0.38 * (1 - hiSwap) + 0.06 * bell)
        next.setEq("mid", -0.35 * (1 - midSwap))
        next.setFilter(0.12 * (1 - clamped))
        break
      }
    }
  }

  async start(opts?: { silentToast?: boolean }): Promise<boolean> {
    if (this.active) return true
    this.manuallyDisabled = false
    this.cancelSettle()
    const generation = ++this.generation
    const { A, B } = this.engine.decks

    // Asegurar que Plato A sea SIEMPRE el que reproduce la pista actual
    if (!A.playing && B.playing && B.track) {
      await this.engine.promoteDeckBToDeckA()
      if (generation !== this.generation) return false
    } else if (!A.track && B.track) {
      await this.engine.promoteDeckBToDeckA()
      if (generation !== this.generation) return false
    } else if (A.playing && B.playing && B.audibleLevel > A.audibleLevel) {
      await this.engine.promoteDeckBToDeckA()
      if (generation !== this.generation) return false
    } else if (!A.track && !B.track) {
      const first = await this.requestTrack("music")
      if (generation !== this.generation) return false
      if (!first) {
        if (!opts?.silentToast) {
          this.onEvent?.(
            "Auto-DJ necesita pistas",
            "Sube o agrega canciones o locuciones a la biblioteca primero."
          )
        }
        return false
      }
      await A.prepareTrack(async () => first)
      if (generation !== this.generation) return false
    }

    this.active = true
    this.phase = "playing"
    this.preparing = false
    this.preloading = false
    this.promoting = false
    this.fade = null
    this.idleAutoPreloaded = Boolean(B.track)
    this.songsSinceLocucion = A.track?.kind === "locucion" ? 0 : 1

    this.cleanDeckState(A)
    this.bindGestureAudioUnlock()
    void this.engine.resume().catch(() => {})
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
      await A.play().catch(() => {})
    }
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
        `Aleatorio sin repetición · Master & FX completos${locDesc}`
      )
    }
    this.emit()
    return true
  }

  stop() {
    this.generation++
    this.manuallyDisabled = true
    if (!this.active) return

    const wasMixing = this.phase === "mixing" && this.fade !== null
    const fadeSnapshot = this.fade

    this.active = false
    this.phase = "idle"
    this.fade = null
    this.preparing = false
    this.preloading = false
    this.promoting = false
    this.idleAutoPreloaded = false
    if (this.timer) clearInterval(this.timer)
    this.timer = null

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

      this.cancelSettle()
      this.settleTimer = setInterval(() => {
        const k = Math.min(1, (performance.now() - settleStart) / settleDuration)
        this.engine.setCrossfade(startXfade + (targetXfade - startXfade) * k)
        if (k >= 1) {
          this.cancelSettle()
          this.engine.setMasterVolume(fadeSnapshot.baseMaster)
          const winner = this.engine.decks[winnerSide]
          const loser = this.engine.decks[loserSide]
          loser.pause()
          this.cleanDeckState(winner)
          this.cleanDeckState(loser)
        }
      }, 40)
    } else {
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
    const isVoiceTransition =
      live.track?.kind === "locucion" || next.track?.kind === "locucion"
    const fadeSec = isVoiceTransition
      ? 1.6
      : Math.min(4.5, Math.max(2, ((60 / (live.effectiveBpm ?? 120)) * 4) * 2))
    await this.beginTransition(live, next, fadeSec)
  }

  private async tick() {
    if (!this.active || this.promoting) return
    const live = this.engine.decks.A
    const next = this.engine.decks.B

    // ---- En plena transición A -> B: automatización completa del Master/Mixer ----
    if (this.phase === "mixing" && this.fade) {
      const t = (performance.now() - this.fade.start) / this.fade.duration
      if (t >= 1) {
        const generation = this.generation
        const finishedFade = this.fade
        this.promoting = true
        this.fade = null

        this.engine.setCrossfade(1)
        this.engine.setMasterVolume(finishedFade.baseMaster)
        if (live.loop) live.clearLoop()
        if (live.slipMode) live.setSlip(false)
        live.pause()
        this.cleanDeckState(next)

        // Promover sin cortes la pista entrante de Plato B hacia Plato A
        // para que A sea siempre «lo actual» y B cargue enseguida «lo que sigue».
        await this.engine.promoteDeckBToDeckA()
        if (generation !== this.generation || !this.active) {
          this.promoting = false
          return
        }

        this.cleanDeckState(live)
        this.phase = "playing"
        this.preparing = false
        this.promoting = false
        this.idleAutoPreloaded = false

        const nowTrack = live.track
        if (nowTrack?.kind === "locucion") {
          this.songsSinceLocucion = 0
        } else {
          this.songsSinceLocucion++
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
        this.applyMixAutomation(live, next, t, this.fade.style, this.fade.baseMaster)
      }
      return
    }

    if (!live.track) return

    if (!next.track && !next.loading && !this.preloading && !this.preparing) {
      void this.ensureIdlePreloaded()
    }

    // ---- Devolver suavemente el pitch del Plato A a su tempo natural (1.0x) ----
    if (live.track.kind === "locucion") {
      if (live.rate !== 1) live.setRate(1)
    } else if (live.playing && !live.scratching && Math.abs(live.rate - 1) > 0.001) {
      live.setRate(live.rate + (1 - live.rate) * 0.02)
    } else if (live.playing && live.rate !== 1 && Math.abs(live.rate - 1) <= 0.001) {
      live.setRate(1)
    }

    const audibleRem = this.computeAudibleRemaining(live)
    const rawFileRem = Math.max(0, live.duration - live.position)
    const liveIsLoc = live.track.kind === "locucion"
    const nextIsLoc =
      next.track?.kind === "locucion" ||
      (!next.track && this.computeNextDeckKind() === "locucion")

    let mixSeconds: number
    let leadTriggerSeconds: number

    if (liveIsLoc) {
      mixSeconds = Math.min(1.3, Math.max(0.45, audibleRem > 0 ? live.duration * 0.16 : 0.6))
      leadTriggerSeconds = mixSeconds + 0.15
    } else if (nextIsLoc) {
      mixSeconds = Math.min(2.2, Math.max(0.8, live.duration * 0.12))
      leadTriggerSeconds = mixSeconds + 0.25
    } else {
      const bpm = live.effectiveBpm ?? 120
      const barSeconds = (60 / bpm) * (live.track.grid?.beatsPerBar ?? 4)
      const rawMix = this.bars * barSeconds
      const liveAudibleSpan = Math.max(
        4,
        (live.track.soundEnd ?? live.duration) - (live.track.soundStart ?? 0)
      )
      const nextAudibleSpan = next.track
        ? Math.max(4, (next.track.soundEnd ?? next.track.duration) - (next.track.soundStart ?? 0))
        : liveAudibleSpan
      mixSeconds = Math.max(1.8, Math.min(rawMix, liveAudibleSpan * 0.38, nextAudibleSpan * 0.38))
      leadTriggerSeconds = mixSeconds + Math.min(barSeconds, 1.4)
    }

    if (live.playing && !this.preparing && audibleRem <= leadTriggerSeconds) {
      const effectiveMix = Math.max(0.9, Math.min(mixSeconds, Math.max(1.2, audibleRem)))
      this.preparing = true
      void this.beginTransition(live, next, effectiveMix)
      return
    }

    if (!live.playing && !this.preparing && rawFileRem < 0.5) {
      this.preparing = true
      void this.beginTransition(live, next, 1.2)
    }
  }

  private async beginTransition(live: DeckEngine, next: DeckEngine, mixSeconds: number) {
    const generation = this.generation
    try {
      let waitLoops = 0
      while (next.loading && waitLoops < 25) {
        await new Promise((r) => setTimeout(r, 120))
        waitLoops++
        if (generation !== this.generation || !this.active) return
      }

      let track = next.track
      if (!track) {
        const preferredKind = this.computeNextDeckKind()
        track = await this.requestTrack(preferredKind)
        if (generation !== this.generation || !this.active) return
        if (!track) {
          this.preparing = false
          return
        }
        const resolvedTrack = track
        await next.prepareTrack(async () => resolvedTrack)
        if (generation !== this.generation || !this.active) return
      }

      this.cleanDeckState(live)
      this.cleanDeckState(next)
      next.setRate(1)

      const isLocucion = track.kind === "locucion"
      const liveIsLocucion = live.track?.kind === "locucion"
      const entryPoint = this.computeEntryPoint(track)

      if (next.position < entryPoint - 0.05 || next.position < 0.05) {
        next.seek(entryPoint)
      }

      if (isLocucion) {
        next.setFader(0.86)
        await next.play()
      } else {
        if (!liveIsLocucion) {
          next.setEq("low", -0.78)
          next.setFilter(0.22)
          next.setFader(0.78)
        }
        await next.play()
        if (live.playing && !liveIsLocucion) {
          await new Promise((r) => setTimeout(r, 200))
          if (generation !== this.generation || !this.active) return
          next.syncTo(live)
        }
      }
      this.onTrackPlayed?.(track)

      if (generation !== this.generation || !this.active) return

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
        baseMaster: this.engine.masterVolume,
      }

      const styleLabel: Record<MixStyle, string> = {
        "echo-swap": "Echo 1/2→1/4 + Bass Swap",
        "reverb-lpf": "Reverb + Filtro LPF",
        "flanger-rise": "Flanger + Filtro HPF",
        "dub-build": "Dub Echo Rítmico + EQ",
        "loop-roll-drop": "Loop-Roll Slip + Drop",
        "silk-3band": "Mezcla Isolator 3 Bandas",
        "voice-clean": "Entrada radial limpia",
      }

      this.onEvent?.(
        isLocucion ? "🎙️ Entrando locución" : "Auto-DJ · Mezclando siguiente pista",
        `"${track.title}" · ${styleLabel[style]}`
      )
      this.emit()
    } catch {
      if (generation === this.generation) this.preparing = false
    }
  }
}
