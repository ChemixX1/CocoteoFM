export type MixerTrack = {
  id: string;
  title: string;
  artist: string;
  kind?: "music" | "locucion";
  audio_url: string;
  duration_sec: number;
  active?: boolean;
};

export type SongRequestItem = {
  id: number;
  alias: string;
  body: string;
  artist: string;
};

export type DeckSide = "A" | "B";
export type MixTitle = { title: string; artist: string };
export type MixerBridge = {
  setCatalog(tracks: MixerTrack[]): void;
  setRequests?(requests: SongRequestItem[]): void;
  setLocucionEvery?(every: number): void;
  onLocucionEveryChange?(handler: ((every: number) => void) | null): void;
  loadTrack(id: string, deck: DeckSide): Promise<void>;
  getMaster(): Promise<MediaStream>;
  nowPlaying(): MixTitle;
};

declare global {
  interface Window { cocoteoMixer?: MixerBridge }
}
