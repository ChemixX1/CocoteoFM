// Cocoteo FM adapter for the self-hosted MixCN console.
import { getEngine } from "./lib/dj/audio-engine";
import type { MixerBridge, MixerTrack } from "../../lib/mixcn-bridge";

let catalog: MixerTrack[] = [];
const subscribers = new Set<() => void>();
export const getCatalog = () => catalog;
export function subscribeCatalog(fn: () => void) {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}
export const radio: MixerBridge = {
  setCatalog(tracks) {
    catalog = tracks;
    subscribers.forEach(fn => fn());
  },
  async loadTrack() { throw new Error("La biblioteca todavía está cargando."); },
  async getMaster() {
    const engine = getEngine();
    await engine.resume();
    return engine.broadcastStream;
  },
  nowPlaying() {
    const { decks, crossfade } = getEngine();
    const preferred = crossfade > 0 ? decks.B : decks.A;
    const other = preferred === decks.A ? decks.B : decks.A;
    const track = preferred.playing ? preferred.track : other.playing && Math.abs(crossfade) < 1 ? other.track : null;
    return { title: track?.title || "Mezcla en directo", artist: track?.artist || "Cabina Cocoteo FM" };
  },
};
