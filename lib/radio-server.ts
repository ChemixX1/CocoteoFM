import { radioBatch } from "#radio-runtime";

export const uidPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function visitorId(request: Request) {
  const token = request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)cocoteo_guest=([^;]+)/)?.[1];
  return token && uidPattern.test(token) ? token : null;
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
  const columns = "id, alias, kind, body, artist, sent";
  const recent = `SELECT ${columns} FROM messages WHERE kind=? ORDER BY id DESC LIMIT 80`;
  const [chat, requests, online] = await radioBatch([
    [recent, ["chat"]],
    [recent, ["request"]],
    [
      "SELECT COUNT(DISTINCT visitor) AS connected, COUNT(DISTINCT CASE WHEN listening=1 THEN visitor END) AS listeners FROM presence WHERE seen > ?",
      [Date.now() - 45000],
    ],
  ], "read");
  return {
    messages: chat.reverse(),
    requests: requests.reverse(),
    ...online[0],
  };
}
