"use client"

import * as React from "react"
import {
  ArrowDown,
  ArrowUp,
  FolderOpen,
  Loader2,
  MessageSquare,
  Mic,
  Music,
  Play,
  Search,
  Square,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/vendor/mixcn/components/ui/badge"
import { Button } from "@/vendor/mixcn/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/vendor/mixcn/components/ui/card"
import { Input } from "@/vendor/mixcn/components/ui/input"
import { ScrollArea } from "@/vendor/mixcn/components/ui/scroll-area"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/vendor/mixcn/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/vendor/mixcn/components/ui/tabs"
import { useDeckVersion } from "@/vendor/mixcn/hooks/use-deck-state"
import type { AudioEngine } from "@/vendor/mixcn/lib/dj/audio-engine"
import type { AutoDj } from "@/vendor/mixcn/lib/dj/auto-dj"
import { analyzeAudioOffThread, decodeAudioIsolated } from "@/vendor/mixcn/lib/dj/analyzer-client"
import { keysCompatible } from "@/vendor/mixcn/lib/dj/key"
import { deleteStoredTrack, loadStoredTracks, saveStoredTrack } from "@/vendor/mixcn/lib/dj/library-db"
import { formatBpm, formatDuration } from "@/vendor/mixcn/lib/dj/format"
import type { BeatGrid, DeckId, KeyInfo, Track, TrackKind } from "@/vendor/mixcn/lib/dj/types"
import { cn } from "@/vendor/mixcn/lib/utils"
import {
  getCatalog,
  getLocucionEvery,
  getRequests,
  notifyHostLocucionEvery,
  radio,
  subscribeCatalog,
  subscribeLocucionEvery,
  subscribeRequests,
} from "../../radio"

type LibraryTab = TrackKind | "pedidos"

const normalizeRequestText = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

interface TrackLibraryProps {
  engine: AudioEngine
  autoDj?: AutoDj | null
  className?: string
}

/** Library row: everything except the decoded audio (decoded on demand). */
interface LibraryRow {
  id: string
  title: string
  artist: string
  kind: TrackKind
  duration: number
  bpm: number | null
  grid: BeatGrid | null
  key: KeyInfo | null
  gain: number
  soundStart?: number
  soundEnd?: number
  peaks: Float32Array
  bytes: ArrayBuffer | null
  url?: string
  addedAt: number
}

type SortKey = "added" | "title" | "artist" | "bpm" | "key" | "duration"

// Monotonic insertion stamp (module scope keeps render pure).
let addedSeq = Date.now()

function SortHeader({
  label,
  k,
  sortKey,
  sortAsc,
  onToggle,
  className,
}: {
  label: string
  k: SortKey
  sortKey: SortKey
  sortAsc: boolean
  onToggle: (k: SortKey) => void
  className?: string
}) {
  return (
    <TableHead className={className}>
      <button
        className="inline-flex items-center gap-1 hover:text-foreground"
        onClick={() => onToggle(k)}
      >
        {label}
        {sortKey === k &&
          (sortAsc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </TableHead>
  )
}

export function TrackLibrary({ engine, autoDj, className }: TrackLibraryProps) {
  const [activeTab, setActiveTab] = React.useState<LibraryTab>("music")
  const [localRows, setRows] = React.useState<LibraryRow[]>([])
  const catalog = React.useSyncExternalStore(subscribeCatalog, getCatalog)
  const requests = React.useSyncExternalStore(subscribeRequests, getRequests)
  const [selectedRequestId, setSelectedRequestId] = React.useState("")
  const [requestTrackChoice, setRequestTrackChoice] = React.useState("")
  const [requestLoading, setRequestLoading] = React.useState(false)

  // Subscribe to engine version so the one-shot locución play/stop button reflects live state.
  React.useSyncExternalStore(
    engine.subscribe,
    () => engine.version,
    () => 0
  )

  const rows = React.useMemo<LibraryRow[]>(() => [
    ...catalog
      .filter((t) => t.active !== false)
      .map((t, index) => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        kind: (t.kind === "locucion" ? "locucion" : "music") as TrackKind,
        duration: t.duration_sec,
        bytes: null,
        url: t.audio_url,
        addedAt: index,
        bpm: null,
        grid: null,
        key: null,
        gain: 1,
        peaks: new Float32Array(0),
      })),
    ...localRows,
  ], [catalog, localRows])

  const musicCount = React.useMemo(
    () => rows.filter((r) => r.kind === "music").length,
    [rows]
  )
  const locucionCount = React.useMemo(
    () => rows.filter((r) => r.kind === "locucion").length,
    [rows]
  )

  const [busy, setBusy] = React.useState(false)
  const [playingOneShotLoading, setPlayingOneShotLoading] = React.useState<string | null>(null)
  const [restoring, setRestoring] = React.useState(true)
  const [dragOver, setDragOver] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [sortKey, setSortKey] = React.useState<SortKey>("added")
  const [sortAsc, setSortAsc] = React.useState(true)
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const decodedRef = React.useRef(new Map<string, Track>())

  // Key-compatibility highlighting follows whatever is loaded on the decks.
  useDeckVersion(engine.decks.A)
  useDeckVersion(engine.decks.B)

  // Restore the persisted library (metadata only; audio decodes on demand).
  React.useEffect(() => {
    let cancelled = false
    loadStoredTracks().then((stored) => {
      if (cancelled) return
      setRows(
        stored.map((s) => ({
          ...s,
          kind: s.kind === "locucion" ? "locucion" : "music",
          peaks: new Float32Array(s.peaks),
        }))
      )
      setRestoring(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const addFiles = async (
    files: FileList | File[],
    targetKind: TrackKind = activeTab === "locucion" ? "locucion" : "music"
  ) => {
    const audioFiles = Array.from(files).filter(
      (f) => f.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i.test(f.name)
    )
    if (audioFiles.length === 0) {
      toast.error("No se encontraron archivos de audio", {
        description: "Suelta archivos MP3, WAV, OGG, M4A, FLAC o AAC.",
      })
      return
    }
    setBusy(true)
    await engine.resume()
    for (const file of audioFiles) {
      try {
        // Keep the original bytes: decodeAudioData detaches what you pass it.
        const bytes = await file.arrayBuffer()
        const buffer = await decodeAudioIsolated(bytes.slice(0), engine.ctx.sampleRate)
        const name = file.name.replace(/\.[^.]+$/, "")
        // "Artist - Title" convention for music; default cabina label for locuciones.
        const dashIdx = name.indexOf(" - ")
        const artist =
          targetKind === "locucion"
            ? dashIdx > 0
              ? name.slice(0, dashIdx)
              : "Cabina Cocoteo FM"
            : dashIdx > 0
              ? name.slice(0, dashIdx)
              : "Artista desconocido"
        const title = dashIdx > 0 ? name.slice(dashIdx + 3) : name
        const analyzed = await analyzeAudioOffThread(buffer, targetKind === "locucion")
        const { grid, key, gain, soundStart, soundEnd, peaks } = analyzed
        const row: LibraryRow = {
          id: `${file.name}-${file.size}-${crypto.randomUUID().slice(0, 8)}`,
          title,
          artist,
          kind: targetKind,
          duration: buffer.duration,
          bpm: grid?.bpm ?? null,
          grid,
          key,
          gain,
          soundStart,
          soundEnd,
          peaks,
          bytes,
          addedAt: addedSeq++,
        }
        decodedRef.current.set(row.id, {
          id: row.id,
          title,
          artist,
          kind: targetKind,
          duration: buffer.duration,
          bpm: row.bpm,
          grid,
          key,
          gain,
          soundStart,
          soundEnd,
          buffer,
          zoomPeaks: analyzed.zoomPeaks,
          peaks,
        })
        setRows((prev) => [...prev, row])
        const persisted = await saveStoredTrack({
          id: row.id,
          title,
          artist,
          kind: targetKind,
          duration: row.duration,
          bpm: row.bpm,
          grid,
          key,
          gain,
          soundStart,
          soundEnd,
          peaks: peaks.slice().buffer,
          bytes,
          addedAt: row.addedAt,
        })
        toast.success(
          targetKind === "locucion" ? `Locución "${title}" añadida` : `Música "${title}" añadida`,
          {
            description: [
              targetKind === "locucion"
                ? formatDuration(row.duration)
                : grid
                  ? `${formatBpm(grid.bpm)} BPM · grid locked`
                  : "BPM no detectado",
              key ? `${key.camelot} ${key.name}` : null,
              persisted ? null : "sin persistencia local",
            ]
              .filter(Boolean)
              .join(" · "),
          }
        )
      } catch {
        toast.error(`No se pudo decodificar "${file.name}"`)
      }
    }
    setBusy(false)
  }

  const materialize = React.useCallback(
    async (row: LibraryRow, signal?: AbortSignal): Promise<Track> => {
      signal?.throwIfAborted()
      const cached = decodedRef.current.get(row.id)
      if (cached) return cached
      let bytes = row.bytes?.slice(0)
      if (row.url) {
        const response = await fetch(row.url, { signal })
        if (!response.ok) throw new Error("El audio no está disponible.")
        bytes = await response.arrayBuffer()
      }
      if (!bytes) throw new Error("Falta el audio.")
      const buffer = await decodeAudioIsolated(bytes, engine.ctx.sampleRate)
      signal?.throwIfAborted()
      const skipMusical = row.kind === "locucion"
      let grid = row.grid
      let key = row.key
      let gain = row.gain
      let soundStart = row.soundStart
      let soundEnd = row.soundEnd
      let peaks = row.peaks
      let preparedChannels: ArrayBuffer[] | undefined
      let zoomPeaks: Float32Array | undefined
      if (row.url || skipMusical || soundEnd === undefined) {
        const analyzed = await analyzeAudioOffThread(buffer, skipMusical, signal)
        signal?.throwIfAborted()
        grid = analyzed.grid
        key = analyzed.key
        gain = analyzed.gain
        soundStart = analyzed.soundStart
        soundEnd = analyzed.soundEnd
        preparedChannels = analyzed.channels
        zoomPeaks = analyzed.zoomPeaks
        peaks = analyzed.peaks
      }
      const track: Track = {
        id: row.id,
        title: row.title,
        artist: row.artist,
        kind: row.kind,
        duration: buffer.duration,
        bpm: grid?.bpm ?? row.bpm,
        grid,
        key,
        gain,
        soundStart,
        soundEnd,
        buffer,
        preparedChannels,
        zoomPeaks,
        peaks,
      }
      // Keep recent decoded PCM buffers bounded in memory.
      if (decodedRef.current.size >= 6) {
        const oldest = decodedRef.current.keys().next().value
        if (oldest !== undefined) decodedRef.current.delete(oldest)
      }
      decodedRef.current.set(row.id, track)
      return track
    },
    [engine]
  )

  // Sincronizar la regla de frecuencia de locución configurada en Cabina hacia el Auto-DJ.
  const cabinaLocucionEvery = React.useSyncExternalStore(
    subscribeLocucionEvery,
    getLocucionEvery,
    () => 3
  )
  React.useEffect(() => {
    if (!autoDj) return
    autoDj.setLocucionEvery(cabinaLocucionEvery, true)
    autoDj.setLocucionChangeHandler((every) => {
      notifyHostLocucionEvery(every)
    })
    return () => {
      autoDj.setLocucionChangeHandler(null)
    }
  }, [autoDj, cabinaLocucionEvery])

  // Alimentar al Auto-DJ siempre en orden aleatorio estricto (Fisher-Yates por ciclos completos):
  // ninguna canción ni locución puede repetirse hasta que hayan salido TODAS las de su categoría.
  const rowsRef = React.useRef<LibraryRow[]>([])
  React.useEffect(() => {
    rowsRef.current = rows
  }, [rows])

  React.useEffect(() => {
    if (!autoDj) return
    const played = { music: new Set<string>(), locucion: new Set<string>() }
    const lastPlayed: Record<TrackKind, string | null> = { music: null, locucion: null }
    const retryAfter = new Map<string, number>()
    const available = (kind: TrackKind) =>
      rowsRef.current.filter(row => row.kind === kind && (retryAfter.get(row.id) ?? 0) <= Date.now())

    autoDj.setCountsProvider(() => ({
      music: available("music").length,
      locucion: available("locucion").length,
    }))

    autoDj.setProvider(async ({ kind, excludeIds, maxDurationSec, signal }) => {
      const all = available(kind)
      const filtered = all.filter(row => !excludeIds.includes(row.id))
      const remaining = filtered.length > 0 ? filtered : all
      const history = played[kind]
      const rankForContinuity = (row: LibraryRow) => {
        const liveTrack = engine.decks.A.track
        if (kind !== "music" || !liveTrack) return 0
        const cached = decodedRef.current.get(row.id)
        const candKey = cached?.key ?? row.key
        const candBpm = cached?.bpm ?? row.bpm
        let score = 0
        if (candKey && liveTrack.key && keysCompatible(candKey, liveTrack.key)) {
          score += 2
        }
        const refBpm = liveTrack.grid?.bpm ?? liveTrack.bpm
        if (candBpm && refBpm) {
          let ratio = candBpm / refBpm
          while (ratio > 1.5) ratio /= 2
          while (ratio < 0.66) ratio *= 2
          if (Math.abs(ratio - 1) <= 0.1) score += 1
        }
        return score
      }
      // Try every unplayed track before falling back to a completed round.
      // Decode errors are retried later, and aborted preloads never count as plays.
      for (const unplayed of [true, false]) {
        const choices = remaining.filter(row => !history.has(row.id) === unplayed)
        for (let i = choices.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[choices[i], choices[j]] = [choices[j], choices[i]]
        }
        if (typeof maxDurationSec === "number" && choices.length > 1) {
          const shortPicks = choices.filter(row => row.duration <= maxDurationSec)
          const longPicks = choices.filter(row => row.duration > maxDurationSec)
          choices.splice(0, choices.length, ...shortPicks, ...longPicks)
        } else if (kind === "music" && choices.length > 1 && engine.decks.A.track) {
          const head = choices.slice(0, 6).sort((a, b) => rankForContinuity(b) - rankForContinuity(a))
          choices.splice(0, head.length, ...head)
        }
        const lastIndex = choices.findIndex(row => row.id === lastPlayed[kind])
        if (lastIndex >= 0) choices.push(...choices.splice(lastIndex, 1))
        for (const row of choices) {
          signal.throwIfAborted()
          try {
            return await materialize(row, signal)
          } catch {
            signal.throwIfAborted()
            retryAfter.set(row.id, Date.now() + 30_000)
          }
        }
      }
      return null
    }, track => {
      const kind = track.kind ?? "music"
      if (track.id === lastPlayed[kind]) return
      const history = played[kind]
      if (available(kind).every(row => history.has(row.id))) history.clear()
      history.add(track.id)
      lastPlayed[kind] = track.id
    })

    return () => {
      autoDj.setProvider(null)
      autoDj.setCountsProvider(null)
    }
  }, [autoDj, engine, materialize])

  React.useEffect(() => {
    autoDj?.notifyLibraryReady(catalog.length > 0)
  }, [autoDj, catalog.length])

  const loadTrack = React.useCallback(async (row: LibraryRow, deckId: DeckId) => {
    autoDj?.notifyManualLoad(deckId)
    await engine.decks[deckId].prepareTrack(async signal => {
      await engine.resume()
      return materialize(row, signal)
    })
    toast(`"${row.title}" cargada en plato ${deckId}`)
  }, [engine, materialize, autoDj])

  React.useEffect(() => {
    radio.loadTrack = async (id, side) => {
      const row = rows.find((item) => item.id === id)
      if (!row) throw new Error("La pista ya no está en la biblioteca.")
      await loadTrack(row, side)
    }
  }, [rows, loadTrack])

  const loadToDeck = (row: LibraryRow, side: DeckId) => {
    void loadTrack(row, side).catch(error => {
      if (error.name !== "AbortError") toast.error(`No se pudo cargar "${row.title}"`)
    })
  }

  const triggerLocucionOneShot = async (row: LibraryRow) => {
    if (engine.activeOneShotId === row.id) {
      engine.stopOneShot()
      return
    }
    setPlayingOneShotLoading(row.id)
    try {
      const track = await materialize(row)
      await engine.playOneShot(row.id, track.buffer, track.gain, {
        title: row.title,
        artist: row.artist || "Cabina Cocoteo FM",
      })
      toast(`Locución al aire: "${row.title}"`)
    } catch {
      toast.error(`No se pudo reproducir "${row.title}"`)
    } finally {
      setPlayingOneShotLoading((prev) => (prev === row.id ? null : prev))
    }
  }

  const removeRow = (row: LibraryRow) => {
    if (engine.activeOneShotId === row.id) engine.stopOneShot()
    setRows((prev) => prev.filter((r) => r.id !== row.id))
    decodedRef.current.delete(row.id)
    void deleteStoredTrack(row.id)
    toast(`"${row.title}" eliminada de la biblioteca local`)
  }

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((a) => !a)
    else {
      setSortKey(key)
      setSortAsc(true)
    }
  }

  const visibleRows = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = rows.filter((r) => r.kind === activeTab)
    if (q) {
      list = list.filter(
        (r) => r.title.toLowerCase().includes(q) || r.artist.toLowerCase().includes(q)
      )
    }
    const dir = sortAsc ? 1 : -1
    return [...list].sort((a, b) => {
      switch (sortKey) {
        case "title":
          return a.title.localeCompare(b.title) * dir
        case "artist":
          return a.artist.localeCompare(b.artist) * dir
        case "bpm":
          return ((a.bpm ?? 0) - (b.bpm ?? 0)) * dir
        case "duration":
          return (a.duration - b.duration) * dir
        case "key":
          return (a.key?.camelot ?? "").localeCompare(b.key?.camelot ?? "") * dir
        default:
          return (a.addedAt - b.addedAt) * dir
      }
    })
  }, [rows, activeTab, query, sortKey, sortAsc])

  const deckKeys = [engine.decks.A.track?.key ?? null, engine.decks.B.track?.key ?? null]
  const isCompatible = (key: KeyInfo | null) =>
    deckKeys.some((dk) => keysCompatible(key, dk))

  const sortProps = { sortKey, sortAsc, onToggle: toggleSort }
  const tabCount =
    activeTab === "music"
      ? musicCount
      : activeTab === "locucion"
        ? locucionCount
        : requests.length

  const findMatchedRow = React.useCallback(
    (req: { body: string; artist: string }) => {
      const candidates = rows.filter(
        (r) => normalizeRequestText(r.title) === normalizeRequestText(req.body)
      )
      return (
        candidates.find(
          (r) => normalizeRequestText(r.artist) === normalizeRequestText(req.artist)
        ) ?? (candidates.length === 1 ? candidates[0] : undefined)
      )
    },
    [rows]
  )

  const selectedRequest = requests.find((r) => String(r.id) === selectedRequestId)
  const matchedRequestRow = selectedRequest ? findMatchedRow(selectedRequest) : undefined
  const activeRequestTrackId = requestTrackChoice || matchedRequestRow?.id || ""

  const visibleRequests = React.useMemo(() => {
    const ordered = [...requests].reverse()
    const q = query.trim().toLowerCase()
    if (!q) return ordered
    return ordered.filter(
      (r) =>
        r.body.toLowerCase().includes(q) ||
        r.artist.toLowerCase().includes(q) ||
        r.alias.toLowerCase().includes(q)
    )
  }, [requests, query])

  const loadRequestToDeck = async (side: DeckId, rowOverride?: LibraryRow) => {
    const targetRow = rowOverride ?? rows.find((r) => r.id === activeRequestTrackId)
    if (!targetRow) return
    setRequestLoading(true)
    try {
      await loadTrack(targetRow, side)
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        toast.error(`No se pudo cargar "${targetRow.title}"`)
      }
    } finally {
      setRequestLoading(false)
    }
  }

  return (
    <Card
      className={cn("h-full gap-2 py-3", dragOver && "ring-2 ring-ring/50", className)}
      onDragOver={(e) => {
        if (activeTab === "pedidos") return
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        if (activeTab === "pedidos") return
        e.preventDefault()
        setDragOver(false)
        void addFiles(e.dataTransfer.files, activeTab)
      }}
    >
      <CardHeader className="flex shrink-0 flex-row flex-wrap items-center justify-between gap-3 px-4">
        <div className="flex items-center gap-3">
          <CardTitle className="sr-only">Biblioteca</CardTitle>
          <Tabs
            value={activeTab}
            onValueChange={(value) => {
              if (value === "music" || value === "locucion" || value === "pedidos") {
                setActiveTab(value)
              }
            }}
          >
            <TabsList>
              <TabsTrigger value="music" className="gap-1.5 px-3 text-xs">
                <Music className="size-3.5" />
                Library
                <Badge variant="secondary" className="ml-0.5 h-4 px-1.5 text-[10px]">
                  {musicCount}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="locucion" className="gap-1.5 px-3 text-xs">
                <Mic className="size-3.5" />
                Locución
                <Badge variant="secondary" className="ml-0.5 h-4 px-1.5 text-[10px]">
                  {locucionCount}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="pedidos" className="gap-1.5 px-3 text-xs">
                <MessageSquare className="size-3.5" />
                Pedidos
                <Badge variant="secondary" className="ml-0.5 h-4 px-1.5 text-[10px]">
                  {requests.length}
                </Badge>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div className="relative max-w-64 min-w-40 flex-1">
          <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              activeTab === "pedidos"
                ? "Buscar pedido u oyente…"
                : activeTab === "locucion"
                  ? "Buscar locución o cabina…"
                  : "Buscar título o artista…"
            }
            className="h-8 pl-8"
          />
        </div>
        {activeTab !== "pedidos" && (
          <div className="flex shrink-0 gap-2">
            <Button size="sm" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <FolderOpen />}
              {activeTab === "locucion" ? "Agregar locución" : "Agregar música"}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) void addFiles(e.target.files)
                e.target.value = ""
              }}
            />
          </div>
        )}
      </CardHeader>
      <CardContent className="min-h-0 flex-1 px-4">
        {activeTab === "pedidos" ? (
          requests.length === 0 ? (
            <div className="flex h-full min-h-28 flex-col items-center justify-center gap-1 rounded-md border border-dashed py-6 text-center px-4">
              <p className="text-sm font-medium">No hay pedidos de los oyentes todavía.</p>
              <p className="text-xs text-muted-foreground max-w-md">
                Cuando un oyente envíe una petición desde la radio en vivo, aparecerá aquí para cargarla directo en el plato A o B.
              </p>
            </div>
          ) : (
            <div className="flex h-full flex-col gap-2">
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-44 flex-1 flex-col gap-1 text-[11px] font-medium text-muted-foreground">
                  Pedidos de los oyentes
                  <select
                    className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring"
                    value={selectedRequestId}
                    onChange={(e) => {
                      setSelectedRequestId(e.target.value)
                      setRequestTrackChoice("")
                    }}
                  >
                    <option value="">Selecciona un pedido</option>
                    {[...requests].reverse().map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.body} · {r.artist} — {r.alias}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-w-44 flex-1 flex-col gap-1 text-[11px] font-medium text-muted-foreground">
                  Pista del repertorio
                  <select
                    className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring"
                    value={activeRequestTrackId}
                    onChange={(e) => setRequestTrackChoice(e.target.value)}
                  >
                    <option value="">Selecciona una pista</option>
                    {rows.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.kind === "locucion" ? "[Locución] " : ""}
                        {t.title} · {t.artist}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex shrink-0 items-center gap-1.5">
                  {(["A", "B"] as const).map((side) => (
                    <Button
                      key={side}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 px-2.5 text-xs"
                      disabled={!activeRequestTrackId || requestLoading}
                      onClick={() => void loadRequestToDeck(side)}
                    >
                      Cargar en {side}
                    </Button>
                  ))}
                </div>
              </div>
              {selectedRequest && !matchedRequestRow && !requestTrackChoice && (
                <p className="text-[11px] text-muted-foreground">
                  Elige la pista correspondiente o añade el audio al repertorio.
                </p>
              )}
              <ScrollArea className="h-64 min-h-0 flex-1">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-card">
                    <TableRow>
                      <TableHead>Pedido</TableHead>
                      <TableHead>Artista</TableHead>
                      <TableHead>Oyente</TableHead>
                      <TableHead className="w-28 text-right">Plato</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleRequests.map((r) => {
                      const matched = findMatchedRow(r)
                      const isSelected = String(r.id) === selectedRequestId
                      return (
                        <TableRow
                          key={r.id}
                          data-state={isSelected ? "selected" : undefined}
                          className="cursor-pointer"
                          onClick={() => {
                            setSelectedRequestId(String(r.id))
                            setRequestTrackChoice("")
                          }}
                        >
                          <TableCell className="max-w-52 truncate font-medium">
                            {r.body}
                          </TableCell>
                          <TableCell className="max-w-40 truncate text-muted-foreground">
                            {r.artist}
                          </TableCell>
                          <TableCell className="max-w-32 truncate text-muted-foreground">
                            {r.alias}
                          </TableCell>
                          <TableCell
                            className="text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {matched ? (
                              <div className="flex justify-end gap-1">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2 font-mono"
                                  disabled={requestLoading}
                                  onClick={() => void loadRequestToDeck("A", matched)}
                                >
                                  A
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2 font-mono"
                                  disabled={requestLoading}
                                  onClick={() => void loadRequestToDeck("B", matched)}
                                >
                                  B
                                </Button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">
                                Elegir arriba
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </ScrollArea>
            </div>
          )
        ) : tabCount === 0 ? (
          <div className="flex h-full min-h-28 flex-col items-center justify-center gap-1 rounded-md border border-dashed py-6 text-center px-4">
            <p className="text-sm font-medium">
              {restoring
                ? "Cargando biblioteca…"
                : activeTab === "locucion"
                  ? "Arrastra aquí tus audios de locución o pulsa «Agregar locución»"
                  : "Arrastra archivos de audio aquí o pulsa «Agregar música»"}
            </p>
            <p className="text-xs text-muted-foreground max-w-md">
              {activeTab === "locucion"
                ? "Las locuciones subidas en Cabina también aparecen aquí automáticamente. Puedes lanzarlas directo al aire sobre la música con ▶ o cargarlas en plato A / B."
                : "Los archivos locales se guardan en tu navegador y también se muestran las pistas del repertorio de Supabase."}
            </p>
          </div>
        ) : (
          <ScrollArea className="h-80 lg:h-full">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  <SortHeader
                    label={activeTab === "locucion" ? "Locución" : "Título"}
                    k="title"
                    {...sortProps}
                  />
                  <SortHeader
                    label={activeTab === "locucion" ? "Cabina / Origen" : "Artista"}
                    k="artist"
                    {...sortProps}
                  />
                  {activeTab === "music" && (
                    <>
                      <SortHeader label="Key" k="key" className="text-right" {...sortProps} />
                      <SortHeader label="BPM" k="bpm" className="text-right" {...sortProps} />
                    </>
                  )}
                  <SortHeader label="Duración" k="duration" className="text-right" {...sortProps} />
                  <TableHead className="w-40 text-right">
                    {activeTab === "locucion" ? "Al aire / Plato" : "Cargar"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row) => {
                  const isOneShotPlaying = engine.activeOneShotId === row.id
                  const isOneShotLoading = playingOneShotLoading === row.id
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="max-w-48 truncate font-medium">
                        {row.title}
                      </TableCell>
                      <TableCell className="max-w-36 truncate text-muted-foreground">
                        {row.artist}
                      </TableCell>
                      {activeTab === "music" && (
                        <>
                          <TableCell
                            className={cn(
                              "text-right font-mono tabular-nums",
                              isCompatible(row.key)
                                ? "font-semibold text-emerald-500"
                                : "text-muted-foreground"
                            )}
                            title={
                              row.key
                                ? isCompatible(row.key)
                                  ? `${row.key.name} — armónicamente compatible`
                                  : row.key.name
                                : undefined
                            }
                          >
                            {row.key?.camelot ?? "—"}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatBpm(row.bpm)}
                          </TableCell>
                        </>
                      )}
                      <TableCell className="text-right font-mono tabular-nums">
                        {formatDuration(row.duration)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {activeTab === "locucion" && (
                            <Button
                              variant={isOneShotPlaying ? "destructive" : "default"}
                              size="sm"
                              className="h-7 px-2"
                              disabled={isOneShotLoading}
                              onClick={() => void triggerLocucionOneShot(row)}
                              title={
                                isOneShotPlaying
                                  ? "Detener locución"
                                  : "Disparar locución directo al Master (al aire)"
                              }
                            >
                              {isOneShotLoading ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : isOneShotPlaying ? (
                                <Square className="size-3 fill-current" />
                              ) : (
                                <Play className="size-3 fill-current" />
                              )}
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 font-mono"
                            onClick={() => loadToDeck(row, "A")}
                          >
                            A
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 font-mono"
                            onClick={() => loadToDeck(row, "B")}
                          >
                            B
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-muted-foreground hover:text-destructive"
                            disabled={Boolean(row.url)}
                            onClick={() => removeRow(row)}
                            title={
                              row.url
                                ? "Se elimina desde la sección Repertorio de Cabina"
                                : "Quitar de la biblioteca local"
                            }
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  )
}
