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

const encoder = new TextEncoder();
type SnapshotData = Awaited<ReturnType<typeof storeSnapshot>>;
export type SnapshotFrame = {
  data: SnapshotData;
  text: string;
  id: string;
  readAt: number;
};

let cachedFrame: SnapshotFrame | undefined;
let inflightFrame: Promise<SnapshotFrame> | undefined;

export function invalidateSnapshotCache() {
  cachedFrame = undefined;
}

export async function snapshotFrame(): Promise<SnapshotFrame> {
  const now = Date.now();
  if (cachedFrame && now - cachedFrame.readAt < 1500) return cachedFrame;
  if (inflightFrame) return inflightFrame;
  inflightFrame = (async () => {
    const readAt = Date.now();
    const data = await storeSnapshot();
    const text = JSON.stringify(data);
    const id =
      cachedFrame?.text === text
        ? cachedFrame.id
        : Array.from(
            new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))),
            (byte) => byte.toString(16).padStart(2, "0"),
          ).join("");
    const next: SnapshotFrame = { data, text, id, readAt };
    if (!cachedFrame || readAt >= cachedFrame.readAt) cachedFrame = next;
    return cachedFrame;
  })().finally(() => {
    inflightFrame = undefined;
  });
  return inflightFrame;
}

export async function snapshot() {
  const frame = await snapshotFrame();
  return frame.data;
}
