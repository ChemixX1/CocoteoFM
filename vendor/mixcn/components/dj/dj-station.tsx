"use client"

import * as React from "react"
import { Circle, Disc3, Mic, Radio, SkipForward, Square } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/vendor/mixcn/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/vendor/mixcn/components/ui/select"
import { Toaster } from "@/vendor/mixcn/components/ui/sonner"
import { Deck } from "@/vendor/mixcn/components/dj/deck"
import { Mixer } from "@/vendor/mixcn/components/dj/mixer"
import { TrackLibrary } from "@/vendor/mixcn/components/dj/track-library"
import { getEngine, type AudioEngine } from "@/vendor/mixcn/lib/dj/audio-engine"
import { AutoDj } from "@/vendor/mixcn/lib/dj/auto-dj"
import type { DeckId } from "@/vendor/mixcn/lib/dj/types"
import { computeAutoGain } from "@/vendor/mixcn/lib/dj/autogain"
import { analyzeBeatGrid } from "@/vendor/mixcn/lib/dj/beatgrid"
import { detectKey } from "@/vendor/mixcn/lib/dj/key"
import { useRaf } from "@/vendor/mixcn/hooks/use-deck-state"

const noopSubscribe = () => () => {}

export function DjStation() {
  // AudioContext is browser-only; the server snapshot renders a placeholder.
  const engine = React.useSyncExternalStore(
    noopSubscribe,
    getEngine,
    () => null
  )

  const autoDj = React.useMemo(() => (engine ? new AutoDj(engine) : null), [engine])

  React.useSyncExternalStore(
    autoDj ? autoDj.subscribe : noopSubscribe,
    () => autoDj?.version ?? 0,
    () => 0
  )

  // Auto-DJ narrates what it's doing via toasts.
  React.useEffect(() => {
    if (!autoDj) return
    autoDj.setEventHandler((message, description) => toast(message, { description }))
    return () => {
      autoDj.setEventHandler(null)
    }
  }, [autoDj])

  // Expose the engine and analyzer in dev for debugging from the console.
  React.useEffect(() => {
    if (engine && process.env.NODE_ENV !== "production") {
      const w = window as unknown as Record<string, unknown>
      w.__engine = engine
      w.__analyzeBeatGrid = analyzeBeatGrid
      w.__detectKey = detectKey
      w.__computeAutoGain = computeAutoGain
      w.__autoDj = autoDj
    }
  }, [engine, autoDj])

  const rootRef = React.useRef<HTMLDivElement>(null)
  const toolbarScrollRef = React.useRef<HTMLDivElement>(null)
  const dragStateRef = React.useRef({
    down: false,
    dragging: false,
    startX: 0,
    startScrollLeft: 0,
  })

  // Bass-reactive glow: read the silent low-passed master tap and drive a
  // single `--glow` CSS variable; the cards' outlines pick it up via CSS.
  React.useEffect(() => {
    if (!engine) return
    const analyser = engine.glowAnalyser
    const data = new Float32Array(analyser.fftSize)
    let level = 0
    let peak = 0.05
    let raf = 0
    let last = performance.now()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const now = performance.now()
      const dt = Math.min(now - last, 100)
      last = now
      analyser.getFloatTimeDomainData(data)
      let sum = 0
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i]
      const rms = Math.sqrt(sum / data.length)
      peak = Math.max(peak * Math.exp(-dt / 4000), rms, 0.04)
      const target = Math.pow(Math.min(rms / peak, 1), 1.6)
      const tau = target > level ? 25 : 130
      level += (target - level) * (1 - Math.exp(-dt / tau))
      const glowValue = level.toFixed(3)
      rootRef.current?.style.setProperty("--glow", glowValue)
      try {
        if (window.parent && window.parent !== window) {
          window.parent.document.documentElement.style.setProperty("--cabina-glow", glowValue)
        }
      } catch {
        /* ignore cross-origin */
      }
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      try {
        if (window.parent && window.parent !== window) {
          window.parent.document.documentElement.style.removeProperty("--cabina-glow")
        }
      } catch {
        /* ignore cross-origin */
      }
    }
  }, [engine])

  if (!engine) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Disc3 className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const clearDeck = (side: DeckId) => {
    autoDj?.stop()
    engine.decks[side].clearTrack()
  }

  const onToolbarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return
    const el = toolbarScrollRef.current
    if (!el || el.scrollWidth <= el.clientWidth) return
    dragStateRef.current = {
      down: true,
      dragging: false,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
    }
  }

  const onToolbarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current
    if (!st.down || e.pointerType !== "mouse") return
    const el = toolbarScrollRef.current
    if (!el) return
    const dx = e.clientX - st.startX
    if (!st.dragging && Math.abs(dx) > 5) {
      st.dragging = true
      el.setPointerCapture(e.pointerId)
    }
    if (st.dragging) {
      el.scrollLeft = st.startScrollLeft - dx
    }
  }

  const onToolbarPointerUp = () => {
    dragStateRef.current.down = false
    setTimeout(() => {
      dragStateRef.current.dragging = false
    }, 0)
  }

  const autoDjActive = Boolean(autoDj?.active)

  return (
    <div
      ref={rootRef}
      className="console-glow flex min-h-svh w-full flex-col bg-background lg:[@media(min-height:860px)]:h-svh lg:[@media(min-height:860px)]:overflow-hidden"
    >
      <header className="grid min-w-0 shrink-0 grid-cols-[minmax(0,1fr)] gap-2 border-b px-3 py-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3 sm:px-4 sm:py-2">
        <h1 className="sr-only text-sm leading-tight font-bold tracking-tight sm:not-sr-only sm:mr-auto">MixCN</h1>
        <div
          ref={toolbarScrollRef}
          onPointerDown={onToolbarPointerDown}
          onPointerMove={onToolbarPointerMove}
          onPointerUp={onToolbarPointerUp}
          onPointerCancel={onToolbarPointerUp}
          onClickCapture={(event) => {
            if (dragStateRef.current.dragging) event.stopPropagation()
          }}
          role="group"
          aria-label="Opciones de Auto-DJ"
          className="flex min-w-0 items-center gap-2 overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:overflow-visible sm:py-0"
        >
          {autoDj && <AutoDjControls autoDj={autoDj} />}
        </div>
        <div className="row-start-1 flex items-center justify-center gap-2">
          {autoDj && (
            <Button
              variant={autoDj.active ? "default" : "outline"}
              size="sm"
              aria-pressed={autoDj.active}
              onClick={() => (autoDj.active ? autoDj.stop() : void autoDj.start())}
              className={MOBILE_PILL_BUTTON}
              title="Mezclar automáticamente el repertorio"
            >
              <Radio className={autoDj.active ? "animate-pulse" : undefined} /> Auto-DJ
            </Button>
          )}
          <RecordButton engine={engine} />
        </div>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_clamp(220px,19vw,300px)_minmax(0,1fr)]">
        <Deck
          deckId="A"
          deck={engine.decks.A}
          otherDeck={engine.decks.B}
          autoDjRole={autoDjActive ? "current" : undefined}
          onClear={clearDeck}
          className="min-h-0"
        />
        <Mixer engine={engine} className="order-first min-h-0 lg:order-none" />
        <Deck
          deckId="B"
          deck={engine.decks.B}
          otherDeck={engine.decks.A}
          autoDjRole={autoDjActive ? "next" : undefined}
          onClear={clearDeck}
          className="min-h-0"
        />
      </main>

      <div className="shrink-0 px-3 pb-3 lg:h-[clamp(440px,38vh,560px)]">
        <TrackLibrary engine={engine} autoDj={autoDj} className="h-full" />
      </div>

      <Toaster position="bottom-right" />
    </div>
  )
}

const MOBILE_PILL_TRIGGER =
  "shrink-0 max-sm:data-[size=sm]:h-11 max-sm:rounded-lg max-sm:px-3.5 max-sm:text-[13px]"
const MOBILE_PILL_BUTTON =
  "shrink-0 max-sm:h-11 max-sm:rounded-lg max-sm:px-4 max-sm:text-[13px]"

/** Controles del Auto-DJ: locuciones en platos, compases, salto y encendido. */
function AutoDjControls({ autoDj }: { autoDj: AutoDj }) {
  React.useSyncExternalStore(
    autoDj.subscribe,
    () => autoDj.version,
    () => 0
  )

  const formatLocLabel = (n: number) => (n === 0 ? "Sin loc." : `Loc. c/${n}`)
  const parseLocLabel = (label: string) => {
    if (label === "Sin loc.") return 0
    const m = label.match(/(\d+)/)
    return m ? parseInt(m[1], 10) : 3
  }
  const formatBarsLabel = (b: number) => `${b} comp.`

  const locOptions = React.useMemo(() => {
    const base = [0, 1, 2, 3, 4, 5, 8, 10]
    if (!base.includes(autoDj.locucionEvery)) {
      base.push(autoDj.locucionEvery)
      base.sort((a, b) => a - b)
    }
    return base
  }, [autoDj.locucionEvery])

  return (
    <div className="mx-auto flex shrink-0 flex-nowrap items-center gap-2 sm:gap-1.5">
      <Select
        value={formatLocLabel(autoDj.locucionEvery)}
        onValueChange={(v) => autoDj.setLocucionEvery(parseLocLabel(String(v)))}
      >
        <SelectTrigger
          size="sm"
          className={`w-28 gap-1.5 text-xs max-sm:w-auto max-sm:min-w-[7.5rem] ${MOBILE_PILL_TRIGGER}`}
          aria-label="Frecuencia de locución en Auto-DJ"
          title="Cada cuántas canciones entra una locución en platos"
        >
          <Mic className="size-3.5 shrink-0 text-muted-foreground max-sm:size-4" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {locOptions.map((n) => {
            const label = formatLocLabel(n)
            return (
              <SelectItem key={n} value={label}>
                {label}
              </SelectItem>
            )
          })}
        </SelectContent>
      </Select>

      <Select
        value={formatBarsLabel(autoDj.bars)}
        onValueChange={(v) => {
          const m = String(v).match(/(\d+)/)
          if (m) autoDj.setBars(parseInt(m[1], 10))
        }}
      >
        <SelectTrigger
          size="sm"
          className={`w-22 font-mono text-xs max-sm:w-auto max-sm:min-w-[6.5rem] ${MOBILE_PILL_TRIGGER}`}
          aria-label="Duración de transición en compases"
          title="Duración de mezcla entre canciones (compases)"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {[4, 8, 16].map((b) => {
            const label = formatBarsLabel(b)
            return (
              <SelectItem key={b} value={label}>
                {label}
              </SelectItem>
            )
          })}
        </SelectContent>
      </Select>

      {autoDj.active && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={autoDj.phase !== "playing"}
          onClick={() => void autoDj.skipNow()}
          aria-label="Mezclar ahora la siguiente pista"
          title="Mezclar ahora la pista siguiente (Plato B → Plato A)"
          className={`gap-1.5 px-2.5 text-xs ${MOBILE_PILL_BUTTON}`}
        >
          <SkipForward className="size-3.5 max-sm:size-4" />
          <span>Siguiente</span>
        </Button>
      )}

    </div>
  )
}

function RecordButton({ engine }: { engine: AudioEngine }) {
  const [recording, setRecording] = React.useState(false)
  const timerRef = React.useRef<HTMLSpanElement>(null)

  useRaf(() => {
    if (!timerRef.current) return
    if (engine.recordingStartedAt !== null) {
      const s = (performance.now() - engine.recordingStartedAt) / 1000
      const m = Math.floor(s / 60)
      timerRef.current.textContent = `${m}:${Math.floor(s % 60)
        .toString()
        .padStart(2, "0")}`
    } else {
      timerRef.current.textContent = ""
    }
  })

  const toggle = async () => {
    if (!recording) {
      await engine.resume()
      engine.startRecording()
      setRecording(true)
      toast("Recording started", { description: "Capturing the master output." })
    } else {
      const blob = await engine.stopRecording()
      setRecording(false)
      if (blob && blob.size > 0) {
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        const ext = blob.type.includes("mp4") ? "m4a" : "webm"
        a.href = url
        a.download = `mixdeck-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.${ext}`
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
        toast.success("Mix saved", { description: "Your recording has been downloaded." })
      }
    }
  }

  return (
      <Button
        variant={recording ? "destructive" : "outline"}
        aria-pressed={recording}
        size="sm"
        onClick={toggle}
        className={`gap-1.5 max-sm:px-4 ${MOBILE_PILL_BUTTON}`}
      >
        {recording ? (
          <>
            <Square className="fill-current max-sm:size-4" /> Stop &amp; save
            <span ref={timerRef} className="font-mono tabular-nums" />
          </>
        ) : (
          <>
            <Circle className="fill-destructive stroke-destructive max-sm:size-4" /> Record mix
          </>
        )}
      </Button>
  )
}
