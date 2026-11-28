import { z } from "zod";
import { authorizeCabina } from "@/lib/cabina-auth";
import { json, sameOrigin } from "@/lib/radio-server";
import { readDjState, saveDjState, type Broadcast } from "@/lib/dj-session-store";

export const dynamic = "force-dynamic";
const uuid = z.string().uuid();
const sdp = z.string().min(8).max(20_000).startsWith("v=0");
const title = z.object({ title: z.string().max(180), artist: z.string().max(180) });
const commands = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), owner: uuid, ...title.shape }),
  z.object({ action: z.literal("pulse"), owner: uuid, ...title.shape }),
  z.object({ action: z.literal("stop"), owner: uuid }),
  z.object({ action: z.literal("join"), id: uuid, peer: uuid, offer: sdp }),
  z.object({ action: z.literal("answer"), owner: uuid, peer: uuid, answer: sdp }),
]);
export async function GET(req: Request) {
  const {live:session} = await readDjState();
  const params = new URL(req.url).searchParams;
  const peer = params.get("peer");
  if (peer) {
    const slot = uuid.safeParse(peer).success && session?.id === params.get("id") ? session?.peers[peer] : null;
    return slot ? json({ answer: slot.answer ?? null }) : json({}, 404);
  }
  return json({ live: session && { id: session.id, title: session.title, artist: session.artist } });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({}, 403);
  const parsed = commands.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Señal inválida." }, 400);
  const msg = parsed.data;
  if (msg.action !== "join") {
    const denied = authorizeCabina(req);
    if (denied) return denied;
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const snapshot = await readDjState();
    const result = change(snapshot, msg);
    if (!result.ok || await saveDjState(snapshot.revision, snapshot.live)) return result;
  }
  return json({error:"Cabina ocupada. Reintenta."},503);
}

function change(snapshot:{live:Broadcast|null}, msg:z.infer<typeof commands>) {
  const session = snapshot.live;
  if (msg.action === "join") {
    if (!session || session.id !== msg.id) return json({}, 410);
    if (session.peers[msg.peer]) return json({}, 409);
    if (Object.keys(session.peers).length >= 128) return json({}, 429);
    session.peers[msg.peer] = { offer: msg.offer, created: Date.now() };
    return json({ ok: true });
  }
  if (msg.action === "start") {
    if (session && session.owner !== msg.owner) return json({error:"Otra cabina está emitiendo."}, 409);
    snapshot.live = session
      ? { ...session, title: msg.title, artist: msg.artist, expires: Date.now() + 45_000 }
      : { id: crypto.randomUUID(), owner: msg.owner, title: msg.title,
          artist: msg.artist, expires: Date.now() + 45_000, peers: {} };
    return json({ id: snapshot.live.id });
  }
  if (msg.action === "pulse" && !session) {
    snapshot.live = {
      id: crypto.randomUUID(),
      owner: msg.owner,
      title: msg.title,
      artist: msg.artist,
      expires: Date.now() + 45_000,
      peers: {},
    };
    return json({ offers: [] });
  }
  if (!session || session.owner !== msg.owner) {
    if (msg.action === "stop") return json({ ok: true });
    return json({error:"La emisión ha terminado."}, 410);
  }
  if (msg.action === "stop") {
    snapshot.live = null;
  } else if (msg.action === "pulse") {
    session.expires = Date.now() + 45_000;
    session.title = msg.title;
    session.artist = msg.artist;
    return json({ offers: Object.entries(session.peers).filter(([, p]) => !p.answer)
      .map(([peer, p]) => ({ peer, offer: p.offer })) });
  } else {
    const peer = session.peers[msg.peer];
    if (!peer) return json({}, 404);
    peer.answer = msg.answer;
  }
  return json({ ok: true });
}
