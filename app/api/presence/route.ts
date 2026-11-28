import {
  clientIp,
  invalidateSnapshotCache,
  json,
  sameOrigin,
  snapshotFrame,
  uidPattern,
  visitorId,
} from "@/lib/radio-server";
import { storeGetVisitorLiked, storePresence } from "@/lib/supabase-store";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({}, 403);
  const data = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!data || typeof data.tab !== "string" || !uidPattern.test(data.tab))
    return json({}, 400);
  const current = visitorId(request);
  if (data.leave && !current) return json({});
  const visitor = current || crypto.randomUUID();
  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") || "";
  const alias = typeof data.alias === "string" ? data.alias.trim().slice(0, 24) : "";
  const character = typeof data.character === "string" ? data.character.trim().slice(0, 24) : "";
  const profileUpdated = data.profileUpdated === true;

  const wantSnapshot = data.includeSnapshot !== false && !data.leave;
  if (profileUpdated) {
    const profile = await storePresence({
      tab: data.tab,
      visitor,
      ip,
      userAgent,
      listening: data.listening === true,
      alias,
      character,
      leave: false,
    });
    invalidateSnapshotCache();
    const [frame, liked] = await Promise.all([
      wantSnapshot ? snapshotFrame().catch(() => null) : Promise.resolve(null),
      wantSnapshot && current
        ? storeGetVisitorLiked(current).catch(() => false)
        : Promise.resolve(wantSnapshot ? false : undefined),
    ]);
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    return json(
      {
        alias: profile?.alias || alias || "Oyente " + visitor.slice(0, 4).toUpperCase(),
        ...(profile?.character ? { character: profile.character } : {}),
        ...(typeof liked === "boolean" ? { liked } : {}),
        ...(frame ? { ...frame.data, snapshotId: frame.id } : {}),
      },
      200,
      current
        ? {}
        : {
            "Set-Cookie":
              "cocoteo_guest=" +
              visitor +
              "; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000" +
              secure,
          },
    );
  }

  const [profile, frame, liked] = await Promise.all([
    storePresence({
      tab: data.tab,
      visitor,
      ip,
      userAgent,
      listening: data.listening === true,
      alias,
      character,
      leave: Boolean(data.leave),
    }),
    wantSnapshot ? snapshotFrame().catch(() => null) : Promise.resolve(null),
    wantSnapshot && current
      ? storeGetVisitorLiked(current).catch(() => false)
      : Promise.resolve(wantSnapshot ? false : undefined),
  ]);

  if (data.leave) return json({});

  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return json(
    {
      alias: profile?.alias || alias || "Oyente " + visitor.slice(0, 4).toUpperCase(),
      ...(profile?.character ? { character: profile.character } : {}),
      ...(typeof liked === "boolean" ? { liked } : {}),
      ...(frame ? { ...frame.data, snapshotId: frame.id } : {}),
    },
    200,
    current
      ? {}
      : {
          "Set-Cookie":
            "cocoteo_guest=" +
            visitor +
            "; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000" +
            secure,
        },
  );
}
