import {
  database,
  json,
  sameOrigin,
  uidPattern,
  visitorId,
} from "@/lib/radio-server";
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
  const db = database();
  if (data.leave) {
    await db
      .prepare("DELETE FROM presence WHERE connection=? AND visitor=?")
      .bind(data.tab, visitor)
      .run();
  } else {
    await db.batch([
      db
        .prepare("DELETE FROM presence WHERE seen < ?")
        .bind(Date.now() - 45000),
      db
        .prepare(
          "INSERT INTO presence (connection,visitor,listening,seen) VALUES (?,?,?,?) ON CONFLICT(connection) DO UPDATE SET listening=excluded.listening,seen=excluded.seen WHERE visitor=excluded.visitor",
        )
        .bind(data.tab, visitor, data.listening === true ? 1 : 0, Date.now()),
    ]);
  }
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return json(
    { alias: "Oyente " + visitor.slice(0, 4).toUpperCase() },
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
