import { clientIp, invalidateSnapshotCache, json, sameOrigin, uidPattern, visitorId } from "@/lib/radio-server";
import { storeGetStationLikes, storeSetStationLike } from "@/lib/supabase-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const visitor = visitorId(request);
  const state = await storeGetStationLikes(visitor);
  return json(state);
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({}, 403);
  const data = (await request.json().catch(() => null)) as { liked?: unknown } | null;
  if (!data || typeof data.liked !== "boolean") return json({}, 400);

  const current = visitorId(request);
  const visitor = current && uidPattern.test(current) ? current : crypto.randomUUID();
  const ip = clientIp(request);
  const state = await storeSetStationLike({
    visitor,
    ip,
    liked: data.liked,
  });
  invalidateSnapshotCache();

  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const headers: Record<string, string> = current
    ? {}
    : {
        "Set-Cookie":
          "cocoteo_guest=" +
          visitor +
          "; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000" +
          secure,
      };
  return json(state, 200, headers);
}
