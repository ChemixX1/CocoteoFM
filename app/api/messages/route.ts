import {
  clientIp,
  invalidateSnapshotCache,
  json,
  sameOrigin,
  visitorId,
  uidPattern,
} from "@/lib/radio-server";
import { storeChatMessage } from "@/lib/supabase-store";

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return json({ error: "Vuelve a conectar con la sala." }, 403);
  if (Number(request.headers.get("content-length")) > 8192)
    return json({}, 413);
  const data = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (
    !data ||
    data.kind !== "chat" ||
    typeof data.nonce !== "string" ||
    !uidPattern.test(data.nonce)
  )
    return json({}, 400);
  const currentVisitor = visitorId(request);
  const visitor = currentVisitor || crypto.randomUUID();
  const { nonce } = data;
  const clean = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const body = clean(data.body),
    alias = clean(data.alias),
    character = clean(data.character) || "perfil-1";
  if (
    !alias ||
    alias.length > 24 ||
    !body ||
    body.length > 360
  )
    return json({ error: "Revisa los campos antes de enviar." }, 400);

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") || "";
  const result = await storeChatMessage({
    nonce,
    visitor,
    alias,
    character,
    ip,
    userAgent,
    kind: "chat",
    body,
  });

  if (!result.ok)
    return json({ error: "Espera un momento para volver a enviar" }, 429);

  invalidateSnapshotCache();
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const cookieHeader: Record<string, string> = currentVisitor
    ? {}
    : {
        "Set-Cookie":
          "cocoteo_guest=" +
          visitor +
          "; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000" +
          secure,
      };
  return json({ ok: true, message: result.message }, 201, cookieHeader);
}
