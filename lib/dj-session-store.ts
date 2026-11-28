type Offer = { offer: string; answer?: string; created: number };
export type Broadcast = {
  id: string; owner: string; title: string; artist: string; expires: number;
  peers: Record<string, Offer>;
};
type Snapshot = { revision: number; live: Broadcast | null };
const globalStore = globalThis as typeof globalThis & { __cocoteoDjLocal?: Snapshot };
function getLocal(): Snapshot {
  if (!globalStore.__cocoteoDjLocal) {
    globalStore.__cocoteoDjLocal = { revision: 0, live: null };
  }
  return globalStore.__cocoteoDjLocal;
}

function sharedStore() {
  const key = process.env.SUPABASE_ANON_KEY;
  const token = process.env.DJ_SIGNAL_TOKEN;
  const base = process.env.SUPABASE_URL;
  if (!process.env.VERCEL && (!key || !token || !base)) return null;
  if (!key || !token || !base) throw new Error("Falta configurar la señal de cabina en Vercel.");
  return {
    url: new URL("/rest/v1/station_dj_state?id=eq.1&select=revision,live", base),
    headers: { apikey: key, Authorization: "Bearer " + key, "X-Radio-Key": token,
      "Content-Type": "application/json", Prefer: "return=representation" },
  };
}
export async function readDjState(): Promise<Snapshot> {
  const store = sharedStore();
  let snapshot = structuredClone(getLocal());
  if (store) {
    const res = await fetch(store.url, { headers:store.headers, cache:"no-store" });
    if (!res.ok) throw new Error("No se pudo leer el estado de emisión.");
    [snapshot] = await res.json() as Snapshot[];
    if (!snapshot) throw new Error("La señal de cabina no está inicializada.");
  }
  const now = Date.now();
  if (snapshot.live && snapshot.live.expires <= now) snapshot.live = null;
  if (snapshot.live) for (const [id, peer] of Object.entries(snapshot.live.peers)) {
    if (now - peer.created > 30_000) delete snapshot.live.peers[id];
  }
  return snapshot;
}

export type PublicDjLive = { id: string; title: string; artist: string } | null;

let cachedPublicDj: { value: PublicDjLive; at: number } | null = null;
let inflightPublicDj: Promise<PublicDjLive> | null = null;

export async function readPublicDjLive(): Promise<PublicDjLive> {
  const now = Date.now();
  if (cachedPublicDj && now - cachedPublicDj.at < 2000) return cachedPublicDj.value;
  if (inflightPublicDj) return inflightPublicDj;
  inflightPublicDj = readDjState()
    .then(({ live }) => {
      const value = live ? { id: live.id, title: live.title, artist: live.artist } : null;
      cachedPublicDj = { value, at: Date.now() };
      return value;
    })
    .catch(() => null)
    .finally(() => {
      inflightPublicDj = null;
    });
  return inflightPublicDj;
}

export async function saveDjState(revision:number, live:Broadcast|null) {
  const store = sharedStore();
  const next = {revision: revision+1, live};
  if (!store) {
    const current = getLocal();
    if (revision !== current.revision) return false;
    globalStore.__cocoteoDjLocal = next;
    cachedPublicDj = {
      value: live ? { id: live.id, title: live.title, artist: live.artist } : null,
      at: Date.now(),
    };
    return true;
  }
  store.url.searchParams.set("revision","eq."+revision);
  const res = await fetch(store.url, {method:"PATCH",headers:store.headers,body:JSON.stringify(next),cache:"no-store"});
  if (!res.ok) throw new Error("No se pudo guardar el estado de emisión.");
  const ok = (await res.json() as Snapshot[]).length === 1;
  if (ok) {
    cachedPublicDj = {
      value: live ? { id: live.id, title: live.title, artist: live.artist } : null,
      at: Date.now(),
    };
  }
  return ok;
}
