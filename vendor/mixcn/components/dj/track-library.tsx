"use client"

import * as React from "react"
import {
  ArrowDown,
  ArrowUp,
  FolderOpen,
  Loader2,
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
import { computeAutoGain } from "@/vendor/mixcn/lib/dj/autogain"
import { analyzeBeatGrid } from "@/vendor/mixcn/lib/dj/beatgrid"
import { detectKey, keysCompatible } from "@/vendor/mixcn/lib/dj/key"
import { deleteStoredTrack, loadStoredTracks, saveStoredTrack } from "@/vendor/mixcn/lib/dj/library-db"
import { formatBpm, formatDuration } from "@/vendor/mixcn/lib/dj/format"
import { computePeaks } from "@/vendor/mixcn/lib/dj/peaks"
import type { BeatGrid, DeckId, KeyInfo, Track, TrackKind } from "@/vendor/mixcn/lib/dj/types"
import { cn } from "@/vendor/mixcn/lib/utils"
import { getCatalog, radio, subscribeCatalog } from "../../radio"

interface TrackLibraryProps {
  engine: AudioEngine
  autoDj?: AutoDj | null
  onChoicesChange: (tracks: LibraryChoice[]) => void
  className?: string
}

export type LibraryChoice = Pick<Track, "id" | "title" | "artist">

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

export function TrackLibrary({ engine, autoDj, onChoicesChange, className }: TrackLibraryProps) {
  const [activeTab, setActiveTab] = React.useState<TrackKind>("music")
  const [localRows, setRows] = React.useState<LibraryRow[]>([])
  const catalog = React.useSyncExternalStore(subscribeCatalog, getCatalog)

  // Subscribe to engine version so the one-shot locución play/stop button reflects live state.
  React.useSyncExternalStore(
    engine.subscribe,
    () => engine.version,
    () => 0
  )

  const rows = React.useMemo<LibraryRow[]>(() => [
    ...catalog.map((t, index) => ({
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

  React.useEffect(() => {
    onChoicesChange(rows.filter(row => row.kind === "music").map(({ id, title, artist }) => ({ id, title, artist })))
  }, [rows, onChoicesChange])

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

  const addFiles = async (files: FileList | File[], targetKind: TrackKind = activeTab) => {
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
        const buffer = await engine.ctx.decodeAudioData(bytes.slice(0))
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
        const [grid, key] =
          targetKind === "locucion"
            ? [null, null]
            : await Promise.all([analyzeBeatGrid(buffer), detectKey(buffer)])
        const gain = computeAutoGain(buffer)
        const peaks = computePeaks(buffer)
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
          buffer,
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
    async (row: LibraryRow): Promise<Track> => {
      const cached = decodedRef.current.get(row.id)
      if (cached) return cached
      let bytes = row.bytes?.slice(0)
      if (row.url) {
        const response = await fetch(row.url)
        if (!response.ok) throw new Error("El audio no está disponible.")
        bytes = await response.arrayBuffer()
      }
      if (!bytes) throw new Error("Falta el audio.")
      const buffer = await engine.ctx.decodeAudioData(bytes)
      const [grid, key] =
        row.kind === "locucion"
          ? [null, null]
          : row.url
            ? await Promise.all([analyzeBeatGrid(buffer), detectKey(buffer)])
            : [row.grid, row.key]
      const track: Track = {
        id: row.id,
        title: row.title,
        artist: row.artist,
        kind: row.kind,
        duration: row.duration,
        bpm: grid?.bpm ?? row.bpm,
        grid,
        key,
        gain: row.url ? computeAutoGain(buffer) : row.gain,
        buffer,
        peaks: row.url ? computePeaks(buffer) : row.peaks,
      }
      // Keep recent decoded PCM buffers bounded in memory.
      if (decodedRef.current.size >= 4) {
        const oldest = decodedRef.current.keys().next().value
        if (oldest !== undefined) decodedRef.current.delete(oldest)
      }
      decodedRef.current.set(row.id, track)
      return track
    },
    [engine]
  )

  // Feed Auto-DJ with music tracks (keeping locución voiceovers out of beatmatched Auto-DJ).
  const rowsRef = React.useRef<LibraryRow[]>([])
  React.useEffect(() => {
    rowsRef.current = rows
  }, [rows])
  const lastAutoId = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!autoDj) return
    autoDj.setProvider(async () => {
      const all = rowsRef.current
      const list = all.filter((r) => r.kind === "music")
      if (list.length === 0) return null
      const loaded = [engine.decks.A.track?.id, engine.decks.B.track?.id].filter(Boolean)
      const startIdx = lastAutoId.current
        ? list.findIndex((r) => r.id === lastAutoId.current)
        : -1
      for (let k = 1; k <= list.length; k++) {
        const row = list[(startIdx + k + list.length) % list.length]
        if (loaded.includes(row.id) && list.length > loaded.length) continue
        lastAutoId.current = row.id
        try {
          return await materialize(row)
        } catch {
          continue
        }
      }
      return null
    })
    return () => {
      autoDj.setProvider(null)
    }
  }, [autoDj, engine, materialize])

  const loads = React.useRef({ A: 0, B: 0 })
  const loadTrack = React.useCallback(async (row: LibraryRow, deckId: DeckId) => {
    const version = ++loads.current[deckId]
    await engine.resume()
    const track = await materialize(row)
    if (version !== loads.current[deckId]) throw new Error("Selección reemplazada.")
    autoDj?.stop()
    engine.decks[deckId].loadTrack(track)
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
    void loadTrack(row, side).catch(() => toast.error(`No se pudo cargar "${row.title}"`))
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
  const tabCount = activeTab === "music" ? musicCount : locucionCount

  return (
    <Card
      className={cn("h-full gap-2 py-3", dragOver && "ring-2 ring-ring/50", className)}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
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
              if (value === "music" || value === "locucion") setActiveTab(value)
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
            </TabsList>
          </Tabs>
        </div>
        <div className="relative max-w-64 min-w-40 flex-1">
          <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              activeTab === "locucion"
                ? "Buscar locución o cabina…"
                : "Buscar título o artista…"
            }
            className="h-8 pl-8"
          />
        </div>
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
              if (e.target.files) void addFiles(e.target.files, activeTab)
              e.target.value = ""
            }}
          />
        </div>
      </CardHeader>
      <CardContent className="min-h-0 flex-1 px-4">
        {tabCount === 0 ? (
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
          <ScrollArea className="h-48 lg:h-full">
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
