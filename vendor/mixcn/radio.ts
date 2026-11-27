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
    const engine = getEngine();
    const { decks } = engine;
    const a = decks.A;
    const b = decks.B;
    const levelA = a.track ? a.audibleLevel : 0;
    const levelB = b.track ? b.audibleLevel : 0;
    let track = null as typeof a.track;
    if (levelA > 0.001 || levelB > 0.001) {
      if (Math.abs(levelA - levelB) > 0.05) {
        track = levelB > levelA ? b.track : a.track;
      } else {
        track = b.startedAt > a.startedAt ? b.track : a.track;
      }
    } else if (a.playing && a.track) {
      track = a.track;
    } else if (b.playing && b.track) {
      track = b.track;
    }
    if (!track && engine.activeOneShotMeta) {
      return engine.activeOneShotMeta;
    }
    return {
      title: track?.title || "Mezcla en directo",
      artist: track?.artist || "Cabina Cocoteo FM",
    };
  },
};
