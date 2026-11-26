import {
  database,
  json,
  sameOrigin,
  visitorId,
  uidPattern,
} from "@/lib/radio-server";
export async function POST(request: Request) {
  const visitor = visitorId(request);
  if (!sameOrigin(request) || !visitor)
    return json({ error: "Vuelve a conectar con la sala." }, 403);
  if (Number(request.headers.get("content-length")) > 8192)
    return json({}, 413);
  const data = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (
    !data ||
    (data.kind !== "chat" && data.kind !== "request") ||
    typeof data.nonce !== "string" ||
    !uidPattern.test(data.nonce)
  )
    return json({}, 400);
  const { kind, nonce } = data;
  const clean = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const body = clean(data.body),
    artist = kind === "request" ? clean(data.artist) : "",
    alias = clean(data.alias);
  if (
    !alias ||
    alias.length > 24 ||
    !body ||
    body.length > (kind === "chat" ? 360 : 100) ||
    artist.length > 100 ||
    (kind === "request" && !artist)
  )
    return json({ error: "Revisa los campos antes de enviar." }, 400);
  const now = Date.now(),
    db = database();
  const result = await db
    .prepare(
      "INSERT INTO messages (nonce, visitor, alias, kind, body, artist, sent) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM messages WHERE visitor=? AND sent>?) ON CONFLICT(nonce) DO NOTHING",
    )
    .bind(nonce, visitor, alias, kind, body, artist, now, visitor, now - 1500)
    .run();
  if (
    !result.meta.changes &&
    !(await db
      .prepare("SELECT id FROM messages WHERE nonce=? AND visitor=?")
      .bind(nonce, visitor)
      .first())
  )
    return json({ error: "Espera un momento para volver a enviar" }, 429);
  return json({ ok: true }, 201);
}
