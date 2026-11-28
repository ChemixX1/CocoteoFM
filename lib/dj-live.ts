import type { MixerBridge, MixTitle } from "./mixcn-bridge";
export type LiveSession = MixTitle & { id: string };
export const djEndpoint = "/api/station/dj";

async function post<T>(body: object, password?: string, signal?: AbortSignal): Promise<T> {
  const headers: Record<string,string> = { "Content-Type":"application/json" };
  if (password) headers.Authorization = "Bearer " + password;
  const res = await fetch(djEndpoint, { method:"POST", headers, body:JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(6000), cache:"no-store" });
  if (!res.ok) {
    const data = await res.json() as {error?:string};
    throw new Error(data.error || "La emisión no está disponible.");
  }
  return await res.json() as T;
}

async function localSdp(pc: RTCPeerConnection, description: RTCSessionDescriptionInit) {
  await pc.setLocalDescription(description);
  if (pc.iceGatheringState !== "complete") await new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); pc.removeEventListener("icegatheringstatechange", check); resolve(); };
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    const timer = setTimeout(done, 1800);
    pc.addEventListener("icegatheringstatechange", check);
    check();
  });
  if (!pc.localDescription) throw new Error("La conexión se cerró.");
  return pc.localDescription.sdp;
}
// Opus defaults to mono for many browser connections even with a stereo input.
function stereoAnswer(sdp: string) {
  const id = sdp.match(/a=rtpmap:(\d+) opus\/48000\/2/i)?.[1];
  if (!id) return sdp;
  return sdp.replace(new RegExp("a=fmtp:" + id + " ([^\\r\\n]+)"), (match) =>
    match.includes("stereo=1") ? match : `${match};stereo=1;sprop-stereo=1`,
  );
}
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
function openPeer() {
  return new RTCPeerConnection({iceServers: location.protocol === "https:"
    ? [{urls:"stun:stun.cloudflare.com:3478"}] : []});
}

export type BroadcastStatus = MixTitle & { peers: number };

export async function broadcastMix(
  mixer: MixerBridge,
  password: string,
  signal: AbortSignal,
  _onLost?: (message: string) => void,
  onStatus?: (status: BroadcastStatus) => void,
) {
  const stream = await mixer.getMaster();
  const owner = crypto.randomUUID();
  signal.throwIfAborted();
  const initial = mixer.nowPlaying();
  await post({ action:"start", owner, ...initial }, password, signal);
  onStatus?.({ ...initial, peers: 0 });
  const peers = new Map<string,RTCPeerConnection>();
  const close = () => {
    for (const pc of peers.values()) pc.close();
    peers.clear();
    void fetch(djEndpoint, { method:"POST", keepalive:true,
      headers:{"Content-Type":"application/json", Authorization:"Bearer "+password},
      body:JSON.stringify({action:"stop",owner}) }).catch(() => {});
  };
  signal.addEventListener("abort", close, {once:true});
  if (signal.aborted) { close(); return; }
  async function answer({ peer, offer }: {peer:string; offer:string}) {
    if (peers.has(peer) || signal.aborted) return;
    const pc = openPeer();
    peers.set(peer, pc);
    const drop = () => { pc.close(); peers.delete(peer); };
    pc.onconnectionstatechange = () => {
      if (["failed","disconnected"].includes(pc.connectionState)) drop();
    };
    try {
      await pc.setRemoteDescription({type:"offer",sdp:offer});
      for (const track of stream.getAudioTracks()) pc.addTrack(track,stream);
      const answer = await pc.createAnswer();
      const sdp = await localSdp(pc,{type:"answer",sdp:stereoAnswer(answer.sdp!)});
      await post({action:"answer",owner,peer,answer:sdp},password,signal);
    } catch { drop(); }
  }
  void (async () => {
    while (!signal.aborted) {
      const meta = mixer.nowPlaying();
      try {
        const {offers} = await post<{offers:{peer:string;offer:string}[]}>(
          {action:"pulse", owner,...meta},password,AbortSignal.any([signal,AbortSignal.timeout(6000)]));
        onStatus?.({ ...meta, peers: peers.size });
        for (const item of offers) void answer(item);
      } catch {
        if (signal.aborted) return;
        // Auto-recover session silently if lease expired or server reloaded
        await post(
          { action: "start", owner, ...meta },
          password,
          AbortSignal.any([signal, AbortSignal.timeout(6000)]),
        ).catch(() => {});
      }
      await delay(650);
    }
  })();
}

export async function receiveMix(id:string, signal:AbortSignal, onAudio:(stream:MediaStream)=>void, onLost:()=>void) {
  const pc = openPeer();
  signal.addEventListener("abort", () => pc.close(), {once:true});
  try {
    signal.throwIfAborted();
    pc.addTransceiver("audio", { direction:"recvonly" });
    pc.ontrack = e => { if (!signal.aborted) onAudio(new MediaStream([e.track])); };
    pc.onconnectionstatechange = () => {
      if (!signal.aborted && ["failed","disconnected"].includes(pc.connectionState)) onLost();
    };
    const peer = crypto.randomUUID();
    const desc = await pc.createOffer();
    const offer = await localSdp(pc, {type:"offer",sdp:stereoAnswer(desc.sdp!)});
    await post({action:"join",id,peer,offer},undefined,signal);
    const deadline = Date.now()+12_000;
    while (Date.now()<deadline) {
      signal.throwIfAborted();
      const r = await fetch(djEndpoint+"?"+new URLSearchParams({id,peer}),{cache:"no-store",signal});
      if (!r.ok) throw new Error("Emisión finalizada.");
      const {answer} = await r.json() as {answer:string | null};
      if (answer) { await pc.setRemoteDescription({type:"answer",sdp:answer}); return; }
      await delay(350);
    }
    throw new Error("La cabina no respondió.");
  } catch (e) { pc.close(); throw e; }
}
