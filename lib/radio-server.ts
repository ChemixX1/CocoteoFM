import { env } from "cloudflare:workers";

export const uidPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function visitorId(request: Request) {
  const token = request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)cocoteo_guest=([^;]+)/)?.[1];
  return token && uidPattern.test(token) ? token : null;
}
export function database() {
  if (!env.DB) throw new Error("Falta la base de datos de la emisora.");
  return env.DB;
}
export function json(
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}
export function sameOrigin(req: Request) {
  const origin = req.headers.get("Origin");
  return !origin || origin === new URL(req.url).origin;
}
export async function snapshot() {
  const db = database();
  const columns = "id, alias, kind, body, artist, sent";
  const [chat, requests, online] = await db.batch([
    db.prepare(
      "SELECT " +
        columns +
        " FROM messages WHERE kind='chat' ORDER BY id DESC LIMIT 80",
    ),
    db.prepare(
      "SELECT " +
        columns +
        " FROM messages WHERE kind='request' ORDER BY id DESC LIMIT 80",
    ),
    db
      .prepare(
        "SELECT COUNT(DISTINCT visitor) AS connected, COUNT(DISTINCT CASE WHEN listening=1 THEN visitor END) AS listeners FROM presence WHERE seen > ?",
      )
      .bind(Date.now() - 45000),
  ]);
  const counts = online.results[0] as { connected: number; listeners: number };
  return {
    messages: chat.results.reverse(),
    requests: requests.results.reverse(),
    ...counts,
  };
}
