// Cocoteo FM adapter for the self-hosted MixCN console.
import { getEngine } from "./lib/dj/audio-engine";
import type { MixerBridge, MixerTrack, SongRequestItem } from "../../lib/mixcn-bridge";

let catalog: MixerTrack[] = [];
let requests: SongRequestItem[] = [];
let locucionEvery = 3;
let hostLocucionChangeHandler: ((every: number) => void) | null = null;
const subscribers = new Set<() => void>();
const requestSubscribers = new Set<() => void>();
const locucionSubscribers = new Set<() => void>();
export const getCatalog = () => catalog;
export function subscribeCatalog(fn: () => void) {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}
export const getRequests = () => requests;
export function subscribeRequests(fn: () => void) {
  requestSubscribers.add(fn);
  return () => { requestSubscribers.delete(fn); };
}
export const getLocucionEvery = () => locucionEvery;
export function subscribeLocucionEvery(fn: () => void) {
  locucionSubscribers.add(fn);
  return () => { locucionSubscribers.delete(fn); };
}
export function notifyHostLocucionEvery(every: number) {
  const normalized = Math.max(0, Math.min(50, Math.trunc(Number(every) || 0)));
  locucionEvery = normalized;
  hostLocucionChangeHandler?.(normalized);
}
export const radio: MixerBridge = {
  setCatalog(tracks) {
    catalog = tracks;
    subscribers.forEach(fn => fn());
  },
  setRequests(next) {
    requests = next;
    requestSubscribers.forEach(fn => fn());
  },
  setLocucionEvery(every) {
    const normalized = Math.max(0, Math.min(50, Math.trunc(Number(every) || 0)));
    if (normalized === locucionEvery) return;
    locucionEvery = normalized;
    locucionSubscribers.forEach(fn => fn());
  },
  onLocucionEveryChange(handler) {
    hostLocucionChangeHandler = handler;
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
