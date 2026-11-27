import { storeSnapshot } from "./supabase-store";
import { boothUrl } from "./site-url";

export const uidPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function visitorId(request: Request) {
  const token = request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)cocoteo_guest=([^;]+)/)?.[1];
  return token && uidPattern.test(token) ? token : null;
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return (
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "127.0.0.1"
  );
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
  const url = new URL(req.url);
  return !origin || origin === url.origin ||
    (origin === boothUrl && (url.pathname.startsWith("/api/station/") || url.pathname.startsWith("/api/payments/")));
}

export async function snapshot() {
  return storeSnapshot();
}
