import { Buffer } from "node:buffer";
import { radioBatch, stationConfig } from "#radio-runtime";
import type { RadioStatement } from "./radio-runtime";
import type { Payment, PaymentMethod, PaymentStatus } from "./payment";
import type {
  StationSchedule,
  StationTrack,
  TrackKind,
} from "./radio-schedule";

export const MAX_MESSAGES = 50;

export const VALID_CHARACTERS = ["perfil-1", "perfil-2", "perfil-3", "perfil-4"] as const;
export type CharacterProfileId = (typeof VALID_CHARACTERS)[number];

export function normalizeCharacter(value?: unknown): CharacterProfileId {
  return typeof value === "string" && (VALID_CHARACTERS as readonly string[]).includes(value.trim())
    ? (value.trim() as CharacterProfileId)
    : "perfil-1";
}

function buildAvatarUrl(creds: SupabaseCredentials | null, character: CharacterProfileId): string {
  return creds
    ? `${creds.url}/storage/v1/object/public/avatars/${character}.webp`
    : `/art/profiles/${character}.webp`;
}

export type StoredMessage = {
  id: number;
  nonce?: string;
  alias: string;
  character: CharacterProfileId;
  avatar_url?: string;
  kind: "chat" | "request";
  body: string;
  artist: string;
  sent: number;
};

type SupabaseCredentials = {
  url: string;
  key: string;
};

function getSupabaseCredentials(): SupabaseCredentials | null {
  const runtimeEnv = (stationConfig || {}) as Record<string, string | undefined>;
  const nodeEnv =
    typeof process !== "undefined" && process.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  const url = (
    runtimeEnv.SUPABASE_URL ||
    runtimeEnv.NEXT_PUBLIC_SUPABASE_URL ||
    nodeEnv.SUPABASE_URL ||
    nodeEnv.NEXT_PUBLIC_SUPABASE_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const key = (
    runtimeEnv.SUPABASE_SERVICE_ROLE_KEY ||
    runtimeEnv.SUPABASE_SECRET_KEY ||
    runtimeEnv.SUPABASE_KEY ||
    runtimeEnv.SUPABASE_ANON_KEY ||
    runtimeEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    runtimeEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    nodeEnv.SUPABASE_SERVICE_ROLE_KEY ||
    nodeEnv.SUPABASE_SECRET_KEY ||
    nodeEnv.SUPABASE_KEY ||
    nodeEnv.SUPABASE_ANON_KEY ||
    nodeEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    nodeEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    ""
  ).trim();
  if (!url || !key) return null;
  return { url, key };
}

async function sbRest<T = unknown>(
  creds: SupabaseCredentials,
  path: string,
  init: RequestInit & { prefer?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    apikey: creds.key,
    Authorization: `Bearer ${creds.key}`,
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(init.prefer ? { Prefer: init.prefer } : {}),
  };
  const res = await fetch(`${creds.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      ...headers,
      ...((init.headers as Record<string, string>) || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Supabase REST ${res.status}: ${errText}`);
  }
  if (res.status === 204) return [] as unknown as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : []) as T;
}

async function sbRpc<T = unknown>(
  creds: SupabaseCredentials,
  fnName: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  return sbRest<T>(creds, `rpc/${fnName}`, {
    method: "POST",
    body: JSON.stringify(args),
  });
}

let bucketChecked = false;
async function sbUploadReceipt(
  creds: SupabaseCredentials,
  paymentId: string,
  uploadId: string,
  mime: string,
  bytes: Buffer,
): Promise<string | null> {
  try {
    if (!bucketChecked) {
      bucketChecked = true;
      await fetch(`${creds.url}/storage/v1/bucket`, {
        method: "POST",
        headers: {
          apikey: creds.key,
          Authorization: `Bearer ${creds.key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: "receipts", name: "receipts", public: false }),
      }).catch(() => null);
    }
    const ext =
      mime === "image/jpeg"
        ? "jpg"
        : mime === "application/pdf"
          ? "pdf"
          : mime.split("/")[1] || "bin";
    const objectPath = `${paymentId}/${uploadId}.${ext}`;
    const res = await fetch(
      `${creds.url}/storage/v1/object/receipts/${objectPath}`,
      {
        method: "POST",
        headers: {
          apikey: creds.key,
          Authorization: `Bearer ${creds.key}`,
          "Content-Type": mime,
          "x-upsert": "true",
        },
        body: new Uint8Array(bytes),
      },
    );
    if (!res.ok) return null;
    return `supabase://receipts/${objectPath}`;
  } catch {
    return null;
  }
}

// Local SQLite / D1 schema initialization for seamless development fallback
let sqlSchemaReady = false;
async function ensureLocalSqlSchema() {
  if (sqlSchemaReady) return;
  try {
    await radioBatch(
      [
        [
          `CREATE TABLE IF NOT EXISTS users (
            visitor TEXT PRIMARY KEY NOT NULL,
            alias TEXT NOT NULL,
            character TEXT DEFAULT 'perfil-1' NOT NULL,
            ip TEXT DEFAULT '' NOT NULL,
            user_agent TEXT DEFAULT '' NOT NULL,
            first_seen INTEGER NOT NULL,
            last_seen INTEGER NOT NULL
          )`,
        ],
        [
          `CREATE TABLE IF NOT EXISTS station_likes (
            visitor TEXT PRIMARY KEY NOT NULL,
            ip TEXT DEFAULT '' NOT NULL,
            liked INTEGER DEFAULT 1 NOT NULL,
            updated_at INTEGER NOT NULL
          )`,
        ],
        [
          `CREATE TABLE IF NOT EXISTS station_counters (
            station TEXT PRIMARY KEY NOT NULL,
            likes_base INTEGER DEFAULT 1200 NOT NULL,
            likes_real INTEGER DEFAULT 0 NOT NULL,
            likes_count INTEGER DEFAULT 1200 NOT NULL,
            online_base INTEGER DEFAULT 342 NOT NULL,
            online_min INTEGER DEFAULT 300 NOT NULL,
            online_max INTEGER DEFAULT 450 NOT NULL,
            online_real INTEGER DEFAULT 0 NOT NULL,
            online_count INTEGER DEFAULT 342 NOT NULL,
            online_updated_at INTEGER DEFAULT 0 NOT NULL,
            updated_at INTEGER DEFAULT 0 NOT NULL
          )`,
        ],
        [
          `INSERT OR IGNORE INTO station_counters (
            station, likes_base, likes_real, likes_count,
            online_base, online_min, online_max, online_real, online_count, online_updated_at, updated_at
          ) VALUES ('cocoteo-fm', 1200, 0, 1200, 342, 300, 450, 0, 342, 0, 0)`,
        ],
        [
          `CREATE TABLE IF NOT EXISTS station_tracks (
            id TEXT PRIMARY KEY NOT NULL,
            title TEXT NOT NULL,
            artist TEXT DEFAULT '' NOT NULL,
            kind TEXT DEFAULT 'music' NOT NULL,
            audio_url TEXT NOT NULL,
            storage_path TEXT DEFAULT '' NOT NULL,
            artwork_url TEXT DEFAULT '' NOT NULL,
            duration_sec INTEGER NOT NULL,
            position INTEGER DEFAULT 0 NOT NULL,
            active INTEGER DEFAULT 1 NOT NULL,
            created_at INTEGER NOT NULL
          )`,
        ],
        [
          `CREATE TABLE IF NOT EXISTS station_schedule (
            station TEXT PRIMARY KEY NOT NULL,
            locucion_every INTEGER DEFAULT 3 NOT NULL,
            epoch_ms INTEGER DEFAULT 1795700000000 NOT NULL,
            updated_at INTEGER DEFAULT 0 NOT NULL
          )`,
        ],
        [
          `INSERT OR IGNORE INTO station_schedule (station, locucion_every, epoch_ms, updated_at)
           VALUES ('cocoteo-fm', 3, 1795700000000, 0)`,
        ],
      ],
      "write",
    );
    const alterStatements = [
      "ALTER TABLE messages ADD COLUMN ip TEXT DEFAULT '' NOT NULL",
      "ALTER TABLE messages ADD COLUMN character TEXT DEFAULT 'perfil-1' NOT NULL",
      "ALTER TABLE messages ADD COLUMN avatar_url TEXT DEFAULT '' NOT NULL",
      "ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT '' NOT NULL",
      "ALTER TABLE presence ADD COLUMN ip TEXT DEFAULT '' NOT NULL",
      "ALTER TABLE payments ADD COLUMN ip TEXT DEFAULT '' NOT NULL",
      "ALTER TABLE payments ADD COLUMN receipt_url TEXT",
    ];
    for (const sql of alterStatements) {
      await radioBatch([[sql]], "write").catch(() => null);
    }
    sqlSchemaReady = true;
  } catch {
    // Ignore if already initialized
  }
}

const syncedUsersCache = new Map<string, { alias: string; character: string; at: number }>();
let lastPresenceCleanupAt = 0;

export async function storeUpsertUser(params: {
  visitor: string;
  alias?: string;
  character?: string;
  ip: string;
  userAgent?: string;
  now?: number;
}): Promise<{ alias: string; character: CharacterProfileId }> {
  const now = params.now ?? Date.now();
  const defaultAlias = "Oyente " + params.visitor.slice(0, 4).toUpperCase();
  const hasExplicitAlias = Boolean(params.alias?.trim());
  const hasExplicitChar = Boolean(params.character?.trim());
  const cleanAlias = params.alias?.trim() || defaultAlias;
  const cleanChar = normalizeCharacter(params.character);
  const cachedUser = syncedUsersCache.get(params.visitor);
  if (
    cachedUser &&
    now - cachedUser.at < 300_000 &&
    (!hasExplicitAlias || cachedUser.alias === cleanAlias) &&
    (!hasExplicitChar || cachedUser.character === cleanChar)
  ) {
    return {
      alias: hasExplicitAlias ? cleanAlias : cachedUser.alias,
      character: normalizeCharacter(hasExplicitChar ? cleanChar : cachedUser.character),
    };
  }
  const cleanUa = (params.userAgent || "").slice(0, 255);
  const creds = getSupabaseCredentials();

  const rememberUser = (aliasVal: string, charVal: CharacterProfileId) => {
    if (syncedUsersCache.size > 2000) syncedUsersCache.clear();
    syncedUsersCache.set(params.visitor, { alias: aliasVal, character: charVal, at: now });
  };

  if (creds) {
    try {
      const existing = await sbRest<
        { visitor: string; alias: string; character: string; first_seen: number }[]
      >(
        creds,
        `users?visitor=eq.${encodeURIComponent(params.visitor)}&select=visitor,alias,character,first_seen&limit=1`,
      );
      if (existing.length > 0) {
        const row = existing[0];
        const prevChar = normalizeCharacter(row.character);
        const nextAlias = hasExplicitAlias ? cleanAlias : row.alias || cleanAlias;
        const nextChar = hasExplicitChar ? cleanChar : prevChar;
        const avatarUrl = buildAvatarUrl(creds, nextChar);
        const tasks: Promise<unknown>[] = [
          sbRest(
            creds,
            `users?visitor=eq.${encodeURIComponent(params.visitor)}`,
            {
              method: "PATCH",
              body: JSON.stringify({
                alias: nextAlias,
                character: nextChar,
                avatar_url: avatarUrl,
                ip: params.ip,
                user_agent: cleanUa,
                last_seen: now,
              }),
            },
          ),
        ];
        if ((hasExplicitChar && nextChar !== prevChar) || (hasExplicitAlias && nextAlias !== row.alias)) {
          tasks.push(
            sbRest(
              creds,
              `messages?visitor=eq.${encodeURIComponent(params.visitor)}`,
              {
                method: "PATCH",
                body: JSON.stringify({
                  character: nextChar,
                  avatar_url: avatarUrl,
                }),
              },
            ).catch(() => null),
          );
        }
        await Promise.all(tasks);
        rememberUser(nextAlias, nextChar);
        return { alias: nextAlias, character: nextChar };
      } else {
        const avatarUrl = buildAvatarUrl(creds, cleanChar);
        await sbRest(creds, "users?on_conflict=visitor", {
          method: "POST",
          prefer: "resolution=merge-duplicates,return=minimal",
          body: JSON.stringify({
            visitor: params.visitor,
            alias: cleanAlias,
            character: cleanChar,
            avatar_url: avatarUrl,
            ip: params.ip,
            user_agent: cleanUa,
            first_seen: now,
            last_seen: now,
          }),
        });
        rememberUser(cleanAlias, cleanChar);
        return { alias: cleanAlias, character: cleanChar };
      }
    } catch {
      // Fallback to SQL database if Supabase fails
    }
  }

  await ensureLocalSqlSchema();
  const localAvatar = buildAvatarUrl(null, cleanChar);
  await radioBatch(
    [
      [
        `INSERT INTO users (visitor, alias, character, avatar_url, ip, user_agent, first_seen, last_seen)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(visitor) DO UPDATE SET
           alias = CASE WHEN ? != '' THEN excluded.alias ELSE users.alias END,
           character = CASE WHEN ? != '' THEN excluded.character ELSE users.character END,
           avatar_url = CASE WHEN ? != '' THEN excluded.avatar_url ELSE users.avatar_url END,
           ip = excluded.ip,
           user_agent = excluded.user_agent,
           last_seen = excluded.last_seen`,
        [
          params.visitor,
          cleanAlias,
          cleanChar,
          localAvatar,
          params.ip,
          cleanUa,
          now,
          now,
          hasExplicitAlias ? cleanAlias : "",
          hasExplicitChar ? cleanChar : "",
          hasExplicitChar ? localAvatar : "",
        ],
      ],
      ...(hasExplicitChar
        ? ([
            [
              "UPDATE messages SET character=?, avatar_url=? WHERE visitor=?",
              [cleanChar, localAvatar, params.visitor],
            ],
          ] as RadioStatement[])
        : []),
    ],
    "write",
  ).catch(() => null);
  rememberUser(cleanAlias, cleanChar);
  return { alias: cleanAlias, character: cleanChar };
}

async function sbPruneMessages(creds: SupabaseCredentials, kind: "chat" | "request") {
  const rows = await sbRest<{ id: number }[]>(
    creds,
    `messages?kind=eq.${kind}&select=id&order=id.desc&offset=${MAX_MESSAGES - 1}&limit=1`,
  );
  if (rows.length > 0 && rows[0]?.id) {
    const cutoffId = rows[0].id;
    await sbRest(
      creds,
      `messages?kind=eq.${kind}&id=lt.${cutoffId}`,
      { method: "DELETE" },
    );
  }
}

export async function storeListSongRequests() {
  const creds = getSupabaseCredentials();
  const fields = "id,alias,body,artist";
  if (creds) {
    const rows = await sbRest<Pick<StoredMessage,"id"|"alias"|"body"|"artist">[]>(
      creds, `messages?kind=eq.request&select=${fields}&order=id.desc&limit=${MAX_MESSAGES}`,
    );
    return rows.reverse();
  }
  await ensureLocalSqlSchema();
  const [rows] = await radioBatch([[`SELECT ${fields} FROM messages WHERE kind='request' ORDER BY id DESC LIMIT ${MAX_MESSAGES}`]], "read");
  return [...rows].reverse();
}

export async function storeSnapshot() {
  const cutoff = Date.now() - 45000;
  const creds = getSupabaseCredentials();

  if (creds) {
    try {
      const [chat, requests, statsRows] = await Promise.all([
        sbRest<StoredMessage[]>(
          creds,
          `messages?kind=eq.chat&select=id,nonce,alias,character,avatar_url,kind,body,artist,sent&order=id.desc&limit=${MAX_MESSAGES}`,
        ),
        sbRest<StoredMessage[]>(
          creds,
          `messages?kind=eq.request&select=id,nonce,alias,character,avatar_url,kind,body,artist,sent&order=id.desc&limit=${MAX_MESSAGES}`,
        ),
        sbRpc<{
          real_connected: number;
          real_listeners: number;
          online_base: number;
          online_min: number;
          online_max: number;
          connected: number;
          likes_count: number;
        }[]>(creds, "get_station_live_stats", { cutoff_ms: cutoff }),
      ]);
      const stats = statsRows[0];
      return {
        messages: chat.reverse().map((m) => ({ ...m, character: normalizeCharacter(m.character) })),
        requests: requests.reverse().map((m) => ({ ...m, character: normalizeCharacter(m.character) })),
        connected: Math.max(1, Number(stats?.connected ?? ONLINE_DEFAULT_BASE)),
        listeners: Number(stats?.real_listeners ?? 0),
        likes: Number(stats?.likes_count ?? BASE_STATION_LIKES),
      };
    } catch (err) {
      console.error("[supabase-store] storeSnapshot error:", err);
      // Fallback to SQL database
    }
  }

  await ensureLocalSqlSchema();
  const columns = "id, nonce, alias, character, avatar_url, kind, body, artist, sent";
  const recent = `SELECT ${columns} FROM messages WHERE kind=? ORDER BY id DESC LIMIT ${MAX_MESSAGES}`;
  const [chat, requests, online, counterRows] = await radioBatch(
    [
      [recent, ["chat"]],
      [recent, ["request"]],
      [
        "SELECT COUNT(DISTINCT visitor) AS connected, COUNT(DISTINCT CASE WHEN listening=1 THEN visitor END) AS listeners FROM presence WHERE seen > ?",
        [cutoff],
      ],
      [
        "SELECT online_base, online_min, online_max, likes_count FROM station_counters WHERE station='cocoteo-fm'",
      ],
    ],
    "read",
  );
  const realConnected = Number((online[0] as Record<string, unknown>)?.connected ?? 0);
  const realListeners = Number((online[0] as Record<string, unknown>)?.listeners ?? 0);
  const counter = counterRows[0] as Record<string, unknown> | undefined;
  const onlineMin = Number(counter?.online_min ?? ONLINE_MIN);
  const onlineMax = Number(counter?.online_max ?? ONLINE_MAX);
  const upperBase = Math.max(onlineMin, onlineMax - 20);
  const onlineBase = Math.min(upperBase, Math.max(onlineMin, Number(counter?.online_base ?? ONLINE_DEFAULT_BASE)));
  const likesCount = Number(counter?.likes_count ?? BASE_STATION_LIKES);
  return {
    messages: (chat as unknown as StoredMessage[])
      .reverse()
      .map((m) => ({ ...m, character: normalizeCharacter(m.character) })),
    requests: (requests as unknown as StoredMessage[])
      .reverse()
      .map((m) => ({ ...m, character: normalizeCharacter(m.character) })),
    connected: onlineBase + realConnected,
    listeners: realListeners,
    likes: likesCount,
  };
}

export async function storePresence(params: {
  tab: string;
  visitor: string;
  ip: string;
  userAgent?: string;
  listening: boolean;
  alias?: string;
  character?: string;
  leave?: boolean;
}): Promise<{ alias: string; character: CharacterProfileId } | null> {
  const now = Date.now();
  const creds = getSupabaseCredentials();

  if (creds) {
    try {
      if (params.leave) {
        await sbRest(
          creds,
          `presence?connection=eq.${encodeURIComponent(params.tab)}&visitor=eq.${encodeURIComponent(params.visitor)}`,
          { method: "DELETE" },
        );
        return null;
      }
      const shouldCleanup = now - lastPresenceCleanupAt >= 15_000;
      if (shouldCleanup) lastPresenceCleanupAt = now;
      const [, , profile] = await Promise.all([
        shouldCleanup
          ? sbRest(creds, `presence?seen=lt.${now - 45000}`, { method: "DELETE" })
          : Promise.resolve(),
        sbRest(creds, "presence?on_conflict=connection", {
          method: "POST",
          prefer: "resolution=merge-duplicates,return=minimal",
          body: JSON.stringify({
            connection: params.tab,
            visitor: params.visitor,
            ip: params.ip,
            listening: params.listening ? 1 : 0,
            seen: now,
          }),
        }),
        storeUpsertUser({
          visitor: params.visitor,
          alias: params.alias,
          character: params.character,
          ip: params.ip,
          userAgent: params.userAgent,
          now,
        }),
      ]);
      return profile;
    } catch (err) {
      console.error("[supabase-store] storePresence error:", err);
      // Fallback to SQL database
    }
  }

  await ensureLocalSqlSchema();
  if (params.leave) {
    await radioBatch(
      [
        [
          "DELETE FROM presence WHERE connection=? AND visitor=?",
          [params.tab, params.visitor],
        ],
      ],
      "write",
    );
    await syncLocalOnlineCounter(now);
    return null;
  }

  await radioBatch(
    [
      ["DELETE FROM presence WHERE seen < ?", [now - 45000]],
      [
        "INSERT INTO presence (connection,visitor,ip,listening,seen) VALUES (?,?,?,?,?) ON CONFLICT(connection) DO UPDATE SET ip=excluded.ip,listening=excluded.listening,seen=excluded.seen WHERE visitor=excluded.visitor",
        [params.tab, params.visitor, params.ip, params.listening ? 1 : 0, now],
      ],
    ],
    "write",
  );
  const [, profile] = await Promise.all([
    syncLocalOnlineCounter(now),
    storeUpsertUser({
      visitor: params.visitor,
      alias: params.alias,
      character: params.character,
      ip: params.ip,
      userAgent: params.userAgent,
      now,
    }),
  ]);
  return profile;
}

export async function storeChatMessage(params: {
  nonce: string;
  visitor: string;
  alias: string;
  character?: string;
  ip: string;
  userAgent?: string;
  kind: "chat";
  body: string;
  artist?: string;
}): Promise<{ ok: true; message: StoredMessage } | { ok: false; rateLimited: boolean }> {
  const now = Date.now();
  const artist = params.artist || "";
  const cleanChar = normalizeCharacter(params.character);
  const creds = getSupabaseCredentials();
  const avatarUrl = buildAvatarUrl(creds, cleanChar);

  if (creds) {
    try {
      const existing = await sbRest<StoredMessage[]>(
        creds,
        `messages?nonce=eq.${encodeURIComponent(params.nonce)}&visitor=eq.${encodeURIComponent(params.visitor)}&select=id,nonce,alias,character,avatar_url,kind,body,artist,sent&limit=1`,
      );
      if (existing.length > 0) {
        return {
          ok: true,
          message: { ...existing[0], character: normalizeCharacter(existing[0].character) },
        };
      }
      const recentFromVisitor = await sbRest<{ id: number }[]>(
        creds,
        `messages?visitor=eq.${encodeURIComponent(params.visitor)}&sent=gt.${now - 1500}&select=id&limit=1`,
      );
      if (recentFromVisitor.length > 0) {
        return { ok: false, rateLimited: true };
      }
      const inserted = await sbRest<StoredMessage[]>(
        creds,
        "messages?select=id,nonce,alias,character,avatar_url,kind,body,artist,sent",
        {
          method: "POST",
          prefer: "return=representation",
          body: JSON.stringify({
            nonce: params.nonce,
            visitor: params.visitor,
            alias: params.alias,
            character: cleanChar,
            avatar_url: avatarUrl,
            ip: params.ip,
            kind: params.kind,
            body: params.body,
            artist,
            sent: now,
          }),
        },
      );
      void Promise.all([
        sbPruneMessages(creds, params.kind),
        storeUpsertUser({
          visitor: params.visitor,
          alias: params.alias,
          character: cleanChar,
          ip: params.ip,
          userAgent: params.userAgent,
          now,
        }),
      ]).catch(() => null);
      const saved = inserted[0]
        ? { ...inserted[0], character: normalizeCharacter(inserted[0].character) }
        : {
            id: now,
            nonce: params.nonce,
            alias: params.alias,
            character: cleanChar,
            avatar_url: avatarUrl,
            kind: params.kind,
            body: params.body,
            artist,
            sent: now,
          };
      return { ok: true, message: saved };
    } catch {
      // Fallback to SQL database
    }
  }

  await ensureLocalSqlSchema();
  const localAvatar = buildAvatarUrl(null, cleanChar);
  const [, matching] = await radioBatch(
    [
      [
        "INSERT INTO messages (nonce, visitor, alias, character, avatar_url, ip, kind, body, artist, sent) SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM messages WHERE visitor=? AND sent>?) ON CONFLICT(nonce) DO NOTHING",
        [
          params.nonce,
          params.visitor,
          params.alias,
          cleanChar,
          localAvatar,
          params.ip,
          params.kind,
          params.body,
          artist,
          now,
          params.visitor,
          now - 1500,
        ],
      ],
      [
        "SELECT id, nonce, alias, character, avatar_url, kind, body, artist, sent FROM messages WHERE nonce=? AND visitor=?",
        [params.nonce, params.visitor],
      ],
      [
        `DELETE FROM messages WHERE kind=? AND id NOT IN (SELECT id FROM messages WHERE kind=? ORDER BY id DESC LIMIT ${MAX_MESSAGES})`,
        [params.kind, params.kind],
      ],
    ],
    "write",
  );
  if (!matching.length) {
    return { ok: false, rateLimited: true };
  }
  await storeUpsertUser({
    visitor: params.visitor,
    alias: params.alias,
    character: params.character,
    ip: params.ip,
    userAgent: params.userAgent,
    now,
  });
  return {
    ok: true,
    message: matching[0] as unknown as StoredMessage,
  };
}

export async function storeGetPayment(
  id: string,
  visitor: string,
): Promise<Payment | null> {
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const rows = await sbRest<Payment[]>(
        creds,
        `payments?id=eq.${encodeURIComponent(id)}&visitor=eq.${encodeURIComponent(visitor)}&select=id,method,status,song,artist&limit=1`,
      );
      return rows[0] || null;
    } catch {
      // Fallback to SQL
    }
  }
  await ensureLocalSqlSchema();
  const [rows] = await radioBatch(
    [
      [
        "SELECT id, method, status, song, artist FROM payments WHERE id=? AND visitor=?",
        [id, visitor],
      ],
    ],
    "read",
  );
  return rows.length ? (rows[0] as unknown as Payment) : null;
}

export async function storeCreatePayment(params: {
  id: string;
  visitor: string;
  alias: string;
  ip: string;
  userAgent?: string;
  song: string;
  artist: string;
  method: PaymentMethod;
}): Promise<boolean> {
  const now = Date.now();
  const creds = getSupabaseCredentials();

  await storeUpsertUser({
    visitor: params.visitor,
    alias: params.alias,
    ip: params.ip,
    userAgent: params.userAgent,
    now,
  });

  if (creds) {
    try {
      const existing = await sbRest<{ id: string }[]>(
        creds,
        `payments?id=eq.${encodeURIComponent(params.id)}&select=id&limit=1`,
      );
      if (existing.length > 0) return true;

      const recent = await sbRest<{ id: string }[]>(
        creds,
        `payments?visitor=eq.${encodeURIComponent(params.visitor)}&created=gt.${now - 3600000}&select=id`,
      );
      if (recent.length >= 15) return false;

      await sbRest(creds, "payments?on_conflict=id", {
        method: "POST",
        prefer: "resolution=ignore-duplicates,return=minimal",
        body: JSON.stringify({
          id: params.id,
          visitor: params.visitor,
          alias: params.alias,
          ip: params.ip,
          song: params.song,
          artist: params.artist,
          method: params.method,
          status: "pending",
          created: now,
        }),
      });
      return true;
    } catch {
      // Fallback to SQL
    }
  }

  await ensureLocalSqlSchema();
  await radioBatch(
    [
      [
        `INSERT INTO payments (id,visitor,alias,ip,song,artist,method,created)
         SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM payments WHERE visitor=? AND created>?) < 15
         ON CONFLICT(id) DO NOTHING`,
        [
          params.id,
          params.visitor,
          params.alias,
          params.ip,
          params.song,
          params.artist,
          params.method,
          now,
          params.visitor,
          now - 3600000,
        ],
      ],
    ],
    "write",
  );
  return true;
}

export async function storeReceiptChunk(params: {
  id: string;
  visitor: string;
  upload: string;
  part: number;
  count: number;
  mime?: string;
  base64: string;
}): Promise<PaymentStatus | null> {
  const creds = getSupabaseCredentials();

  if (creds) {
    try {
      const payments = await sbRest<
        {
          id: string;
          visitor: string;
          method: PaymentMethod;
          status: PaymentStatus;
          upload: string | null;
          mime: string | null;
        }[]
      >(
        creds,
        `payments?id=eq.${encodeURIComponent(params.id)}&visitor=eq.${encodeURIComponent(params.visitor)}&select=id,visitor,method,status,upload,mime&limit=1`,
      );
      const payment = payments[0];
      if (!payment || !["yape", "binance"].includes(payment.method)) return null;

      if (params.part === 0) {
        if (!["pending", "rejected"].includes(payment.status)) return null;
        if (payment.upload && payment.upload !== params.upload) {
          await sbRest(
            creds,
            `receipt_parts?payment=eq.${encodeURIComponent(params.id)}`,
            { method: "DELETE" },
          );
        }
        await sbRest(
          creds,
          `payments?id=eq.${encodeURIComponent(params.id)}&visitor=eq.${encodeURIComponent(params.visitor)}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              upload: params.upload,
              mime: params.mime,
              status: "pending",
            }),
          },
        );
      } else if (payment.status !== "pending" || payment.upload !== params.upload) {
        return null;
      }

      await sbRest(creds, "receipt_parts?on_conflict=payment,part", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: JSON.stringify({
          payment: params.id,
          part: params.part,
          content: params.base64,
        }),
      });

      const uploadedParts = await sbRest<{ part: number; content: string }[]>(
        creds,
        `receipt_parts?payment=eq.${encodeURIComponent(params.id)}&select=part,content&order=part.asc`,
      );

      if (uploadedParts.length === params.count) {
        const fullBuffer = Buffer.concat(
          uploadedParts.map((p) => Buffer.from(p.content, "base64")),
        );
        const finalMime = params.mime || payment.mime || "image/jpeg";
        const storageUrl = await sbUploadReceipt(
          creds,
          params.id,
          params.upload,
          finalMime,
          fullBuffer,
        );
        await sbRest(
          creds,
          `payments?id=eq.${encodeURIComponent(params.id)}&visitor=eq.${encodeURIComponent(params.visitor)}&upload=eq.${encodeURIComponent(params.upload)}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              status: "review",
              ...(storageUrl ? { receipt_url: storageUrl } : {}),
            }),
          },
        );
        return "review";
      }
      return "pending";
    } catch {
      // Fallback to SQL
    }
  }

  await ensureLocalSqlSchema();
  const statements: RadioStatement[] = [];
  if (params.part === 0 && params.mime) {
    statements.push(
      [
        `DELETE FROM receipt_parts WHERE payment=? AND EXISTS
          (SELECT 1 FROM payments WHERE id=? AND visitor=? AND method IN ('yape','binance')
           AND status IN ('pending','rejected') AND upload IS NOT ?)`,
        [params.id, params.id, params.visitor, params.upload],
      ],
      [
        `UPDATE payments SET upload=?, mime=?, status='pending' WHERE id=? AND visitor=?
          AND method IN ('yape','binance') AND status IN ('pending','rejected')`,
        [params.upload, params.mime, params.id, params.visitor],
      ],
    );
  }
  statements.push(
    [
      `INSERT INTO receipt_parts (payment,part,content) SELECT id,?,? FROM payments
        WHERE id=? AND visitor=? AND upload=? AND status='pending'
        ON CONFLICT(payment,part) DO UPDATE SET content=excluded.content`,
      [params.part, params.base64, params.id, params.visitor, params.upload],
    ],
    [
      `UPDATE payments SET status='review', receipt_url=? WHERE id=? AND visitor=? AND status='pending' AND upload=?
        AND (SELECT count(*) FROM receipt_parts WHERE payment=?)=?`,
      [
        `/api/payments/review?receipt=${params.id}`,
        params.id,
        params.visitor,
        params.upload,
        params.id,
        params.count,
      ],
    ],
    [
      "SELECT status FROM payments WHERE id=? AND visitor=? AND upload=?",
      [params.id, params.visitor, params.upload],
    ],
  );
  const result = await radioBatch(statements, "write");
  const state = (result.at(-1)?.[0] as { status?: PaymentStatus } | undefined)
    ?.status;
  return state || null;
}

export async function storeVerifyPayment(
  id: string,
  method: string,
  transaction: string,
  upload = "",
): Promise<boolean> {
  const reference = method + ":" + transaction;
  const expected = method === "paypal" ? "pending" : "review";
  const now = Date.now();
  const creds = getSupabaseCredentials();

  if (creds) {
    try {
      const dupRef = await sbRest<{ id: string }[]>(
        creds,
        `payments?reference=eq.${encodeURIComponent(reference)}&select=id&limit=1`,
      );
      if (dupRef.length > 0) return false;

      const filter =
        method === "paypal"
          ? `id=eq.${encodeURIComponent(id)}&method=eq.paypal&status=eq.${expected}`
          : `id=eq.${encodeURIComponent(id)}&method=eq.${encodeURIComponent(method)}&status=eq.${expected}&upload=eq.${encodeURIComponent(upload)}`;

      const updated = await sbRest<
        {
          id: string;
          visitor: string;
          alias: string;
          ip?: string;
          song: string;
          artist: string;
        }[]
      >(creds, `payments?${filter}&select=id,visitor,alias,ip,song,artist`, {
        method: "PATCH",
        prefer: "return=representation",
        body: JSON.stringify({
          status: "verified",
          reference,
        }),
      });
      if (!updated.length) return false;
      const payment = updated[0];

      const userRows = await sbRest<{ character: string }[]>(
        creds,
        `users?visitor=eq.${encodeURIComponent(payment.visitor)}&select=character&limit=1`,
      ).catch(() => []);
      const reqChar = normalizeCharacter(userRows[0]?.character);
      const reqAvatar = buildAvatarUrl(creds, reqChar);

      // Note: We intentionally keep receipt_parts and receipt_url stored in Supabase
      await sbRest(creds, "messages?on_conflict=nonce", {
        method: "POST",
        prefer: "resolution=ignore-duplicates,return=minimal",
        body: JSON.stringify({
          nonce: "payment:" + payment.id,
          visitor: payment.visitor,
          alias: payment.alias,
          character: reqChar,
          avatar_url: reqAvatar,
          ip: payment.ip || "",
          kind: "request",
          body: payment.song,
          artist: payment.artist,
          sent: now,
        }),
      });
      await sbPruneMessages(creds, "request").catch(() => null);
      return true;
    } catch {
      // Fallback to SQL
    }
  }

  await ensureLocalSqlSchema();
  // Keep receipt_parts intact when verifying payments so receipt images are preserved!
  const statements: RadioStatement[] = [
    [
      `UPDATE payments SET status='verified', reference=? WHERE id=? AND method=? AND status=?
       AND (method='paypal' OR upload=?) AND NOT EXISTS (SELECT 1 FROM payments WHERE reference=?)`,
      [reference, id, method, expected, upload, reference],
    ],
    [
      `INSERT INTO messages (nonce, visitor, alias, character, ip, kind, body, artist, sent)
       SELECT 'payment:' || id, visitor, alias, COALESCE((SELECT character FROM users WHERE users.visitor = payments.visitor), 'perfil-1'), COALESCE(ip, ''), 'request', song, artist, ? FROM payments
       WHERE id=? AND status='verified' AND reference=? ON CONFLICT(nonce) DO NOTHING`,
      [now, id, reference],
    ],
    [
      `DELETE FROM messages WHERE kind='request' AND id NOT IN (SELECT id FROM messages WHERE kind='request' ORDER BY id DESC LIMIT ${MAX_MESSAGES})`,
    ],
    [
      "SELECT id FROM payments WHERE id=? AND reference=? AND status='verified'",
      [id, reference],
    ],
  ];
  const results = await radioBatch(statements, "write");
  return results[3].length > 0;
}

export async function storeRejectPayment(
  id: string,
  upload: string,
): Promise<string | null> {
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const rows = await sbRest<{ method: string }[]>(
        creds,
        `payments?id=eq.${encodeURIComponent(id)}&upload=eq.${encodeURIComponent(upload)}&status=eq.review&select=method&limit=1`,
      );
      if (!rows.length) return null;
      await sbRest(
        creds,
        `payments?id=eq.${encodeURIComponent(id)}&upload=eq.${encodeURIComponent(upload)}&status=eq.review`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: "rejected" }),
        },
      );
      return rows[0].method;
    } catch {
      // Fallback to SQL
    }
  }

  await ensureLocalSqlSchema();
  const [rows] = await radioBatch(
    [
      [
        "SELECT method FROM payments WHERE id=? AND upload=? AND status='review'",
        [id, upload],
      ],
    ],
    "read",
  );
  if (!rows.length) return null;
  await radioBatch(
    [
      [
        "UPDATE payments SET status='rejected' WHERE id=? AND upload=? AND status='review'",
        [id, upload],
      ],
    ],
    "write",
  );
  return String((rows[0] as Record<string, unknown>).method);
}

export async function storeGetReviewPaymentMethod(
  id: string,
  upload: string,
): Promise<string | null> {
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const rows = await sbRest<{ method: string }[]>(
        creds,
        `payments?id=eq.${encodeURIComponent(id)}&upload=eq.${encodeURIComponent(upload)}&status=eq.review&select=method&limit=1`,
      );
      return rows[0]?.method || null;
    } catch {
      // Fallback to SQL
    }
  }
  await ensureLocalSqlSchema();
  const [rows] = await radioBatch(
    [
      [
        "SELECT method FROM payments WHERE id=? AND upload=? AND status='review'",
        [id, upload],
      ],
    ],
    "read",
  );
  return rows.length ? String((rows[0] as Record<string, unknown>).method) : null;
}

export type ReviewPaymentRow = {
  id: string;
  alias: string;
  ip?: string;
  song: string;
  artist: string;
  method: string;
  status: string;
  reference?: string | null;
  upload: string | null;
};

export async function storeListReviewPayments(): Promise<ReviewPaymentRow[]> {
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      return await sbRest<ReviewPaymentRow[]>(
        creds,
        "payments?status=eq.review&select=id,alias,ip,song,artist,method,status,reference,upload&order=created.asc&limit=80",
      );
    } catch {
      // Fallback to SQL
    }
  }
  await ensureLocalSqlSchema();
  const [rows] = await radioBatch(
    [
      [
        "SELECT id,alias,ip,song,artist,method,status,reference,upload FROM payments WHERE status='review' ORDER BY created LIMIT 80",
      ],
    ],
    "read",
  );
  return rows as unknown as ReviewPaymentRow[];
}

export async function storeGetReceiptStream(
  id: string,
): Promise<{ mime: string; stream: ReadableStream<Uint8Array> } | null> {
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const rows = await sbRest<{ mime: string | null }[]>(
        creds,
        `payments?id=eq.${encodeURIComponent(id)}&select=mime&limit=1`,
      );
      if (!rows.length || !rows[0].mime) return null;
      const mime = rows[0].mime;
      let part = 0;
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const parts = await sbRest<{ content: string }[]>(
            creds,
            `receipt_parts?payment=eq.${encodeURIComponent(id)}&part=eq.${part++}&select=content&limit=1`,
          );
          if (parts.length) {
            controller.enqueue(Buffer.from(String(parts[0].content), "base64"));
          } else {
            controller.close();
          }
        },
      });
      return { mime, stream };
    } catch {
      // Fallback to SQL
    }
  }

  await ensureLocalSqlSchema();
  // Allow downloading receipts for review, verified, and rejected payments (since receipts are preserved)
  const [rows] = await radioBatch(
    [["SELECT mime FROM payments WHERE id=? AND mime IS NOT NULL", [id]]],
    "read",
  );
  if (!rows.length) return null;
  const mime = String((rows[0] as Record<string, unknown>).mime);
  let part = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const [parts] = await radioBatch(
        [
          [
            "SELECT content FROM receipt_parts WHERE payment=? AND part=?",
            [id, part++],
          ],
        ],
        "read",
      );
      if (parts.length) {
        controller.enqueue(
          Buffer.from(
            String((parts[0] as Record<string, unknown>).content),
            "base64",
          ),
        );
      } else {
        controller.close();
      }
    },
  });
  return { mime, stream };
}

const BASE_STATION_LIKES = 1200;
const ONLINE_MIN = 300;
const ONLINE_MAX = 450;
const ONLINE_DEFAULT_BASE = 342;

async function syncLocalOnlineCounter(now: number) {
  const cutoff = now - 45000;
  const [onlineRows, counterRows] = await radioBatch(
    [
      ["SELECT COUNT(DISTINCT visitor) AS connected FROM presence WHERE seen > ?", [cutoff]],
      ["SELECT online_base, online_min, online_max, online_real, online_updated_at FROM station_counters WHERE station='cocoteo-fm'"],
    ],
    "read",
  );
  const realConnected = Number((onlineRows[0] as Record<string, unknown>)?.connected ?? 0);
  const row = counterRows[0] as Record<string, unknown> | undefined;
  const onlineMin = Number(row?.online_min ?? ONLINE_MIN);
  const onlineMax = Number(row?.online_max ?? ONLINE_MAX);
  const upperBase = Math.max(onlineMin, onlineMax - 20);
  const prevBase = Math.min(upperBase, Math.max(onlineMin, Number(row?.online_base ?? ONLINE_DEFAULT_BASE)));
  const prevUpdatedAt = Number(row?.online_updated_at ?? 0);
  const shouldStep = now - prevUpdatedAt >= 25000;
  let nextBase = prevBase;
  if (shouldStep) {
    const mid = (onlineMin + upperBase) / 2;
    const bias = prevBase > mid + 20 ? -0.35 : prevBase < mid - 20 ? 0.35 : 0;
    const step = Math.round((Math.random() * 2 - 1) + bias);
    nextBase = Math.min(upperBase, Math.max(onlineMin, prevBase + step));
  }
  await radioBatch(
    [
      [
        `UPDATE station_counters
         SET online_base = ?, online_real = ?, online_count = ?, online_updated_at = ?, updated_at = ?
         WHERE station = 'cocoteo-fm'`,
        [nextBase, realConnected, nextBase + realConnected, shouldStep ? now : prevUpdatedAt, now],
      ],
    ],
    "write",
  ).catch(() => null);
}

export async function storeGetVisitorLiked(visitor: string | null): Promise<boolean> {
  if (!visitor) return false;
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const mineRows = await sbRest<{ liked: boolean }[]>(
        creds,
        `station_likes?visitor=eq.${encodeURIComponent(visitor)}&select=liked&limit=1`,
      );
      return Boolean(mineRows[0]?.liked);
    } catch {
      // Fallback to SQL
    }
  }
  await ensureLocalSqlSchema();
  const [mineRows] = await radioBatch(
    [["SELECT liked FROM station_likes WHERE visitor=?", [visitor]]],
    "read",
  );
  return Boolean((mineRows[0] as Record<string, unknown>)?.liked);
}

export async function storeGetStationLikes(
  visitor: string | null,
): Promise<{ count: number; liked: boolean }> {
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const [counterRows, mineRows] = await Promise.all([
        sbRest<{ likes_count: number }[]>(
          creds,
          "station_counters?station=eq.cocoteo-fm&select=likes_count&limit=1",
        ),
        visitor
          ? sbRest<{ liked: boolean }[]>(
              creds,
              `station_likes?visitor=eq.${encodeURIComponent(visitor)}&select=liked&limit=1`,
            )
          : Promise.resolve([]),
      ]);
      const count = Number(counterRows[0]?.likes_count ?? BASE_STATION_LIKES);
      return {
        count,
        liked: Boolean(mineRows[0]?.liked),
      };
    } catch (err) {
      console.error("[supabase-store] storeGetStationLikes error:", err);
      // Fallback to SQL
    }
  }

  await ensureLocalSqlSchema();
  const [totalRows, counterRows] = await radioBatch(
    [
      ["SELECT COUNT(*) AS cnt FROM station_likes WHERE liked=1"],
      ["SELECT likes_base, likes_count FROM station_counters WHERE station='cocoteo-fm'"],
    ],
    "read",
  );
  const realCount = Number((totalRows[0] as Record<string, unknown>)?.cnt ?? 0);
  const likesBase = Number((counterRows[0] as Record<string, unknown>)?.likes_base ?? BASE_STATION_LIKES);
  const count = likesBase + realCount;
  if (!visitor) return { count, liked: false };
  const [mineRows] = await radioBatch(
    [["SELECT liked FROM station_likes WHERE visitor=?", [visitor]]],
    "read",
  );
  return {
    count,
    liked: Boolean((mineRows[0] as Record<string, unknown>)?.liked),
  };
}

export async function storeSetStationLike(params: {
  visitor: string;
  ip: string;
  liked: boolean;
}): Promise<{ count: number; liked: boolean }> {
  const now = Date.now();
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      await sbRest(creds, "station_likes?on_conflict=visitor", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: JSON.stringify({
          visitor: params.visitor,
          ip: params.ip,
          liked: params.liked,
          updated_at: now,
        }),
      });
      return storeGetStationLikes(params.visitor);
    } catch (err) {
      console.error("[supabase-store] storeSetStationLike error:", err);
      // Fallback to SQL
    }
  }

  await ensureLocalSqlSchema();
  await radioBatch(
    [
      [
        `INSERT INTO station_likes (visitor, ip, liked, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(visitor) DO UPDATE SET
           ip = excluded.ip,
           liked = excluded.liked,
           updated_at = excluded.updated_at`,
        [params.visitor, params.ip, params.liked ? 1 : 0, now],
      ],
      [
        `UPDATE station_counters
         SET likes_real = (SELECT COUNT(*) FROM station_likes WHERE liked=1),
             likes_count = likes_base + (SELECT COUNT(*) FROM station_likes WHERE liked=1),
             updated_at = ?
         WHERE station = 'cocoteo-fm'`,
        [now],
      ],
    ],
    "write",
  );
  return storeGetStationLikes(params.visitor);
}

const DEFAULT_SCHEDULE: StationSchedule = {
  station: "cocoteo-fm",
  locucion_every: 3,
  epoch_ms: 1795700000000,
  updated_at: 0,
};

function normalizeTrackRow(row: Record<string, unknown>): StationTrack {
  return {
    id: String(row.id),
    title: String(row.title ?? ""),
    artist: String(row.artist ?? ""),
    kind: row.kind === "locucion" ? "locucion" : "music",
    audio_url: String(row.audio_url ?? ""),
    storage_path: String(row.storage_path ?? ""),
    artwork_url: String(row.artwork_url ?? ""),
    duration_sec: Math.max(1, Number(row.duration_sec) || 1),
    position: Number(row.position) || 0,
    active: row.active === true || row.active === 1 || row.active === "true",
    created_at: Number(row.created_at) || 0,
  };
}

export function storeGetAudioStorageConfig(): {
  supabaseUrl: string;
  bucket: string;
  apiKey: string;
} | null {
  const creds = getSupabaseCredentials();
  if (!creds) return null;
  const runtimeEnv = (stationConfig || {}) as Record<string, string | undefined>;
  const nodeEnv =
    typeof process !== "undefined" && process.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  // Prefer public/anon key for direct browser uploads (never leak service_role key to browser)
  const publicKey = (
    runtimeEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    runtimeEnv.SUPABASE_ANON_KEY ||
    runtimeEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    nodeEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    nodeEnv.SUPABASE_ANON_KEY ||
    nodeEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    ""
  ).trim();
  if (!publicKey) return null;
  return {
    supabaseUrl: creds.url,
    bucket: "station-audio",
    apiKey: publicKey,
  };
}

async function sbDeleteStationAudioObject(
  creds: SupabaseCredentials,
  storagePath: string,
) {
  const clean = storagePath.replace(/^\/+/, "");
  if (!clean || clean.includes("..")) return;
  const encoded = clean
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  await fetch(`${creds.url}/storage/v1/object/station-audio/${encoded}`, {
    method: "DELETE",
    headers: {
      apikey: creds.key,
      Authorization: `Bearer ${creds.key}`,
    },
  }).catch(() => null);
}

export async function storeListStationTracks(options?: {
  activeOnly?: boolean;
}): Promise<StationTrack[]> {
  const activeOnly = options?.activeOnly === true;
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const filter = activeOnly ? "active=eq.true&" : "";
      const rows = await sbRest<Record<string, unknown>[]>(
        creds,
        `station_tracks?${filter}select=id,title,artist,kind,audio_url,storage_path,artwork_url,duration_sec,position,active,created_at&order=position.asc,created_at.asc`,
      );
      return rows.map(normalizeTrackRow);
    } catch (err) {
      console.error("[supabase-store] storeListStationTracks error:", err);
    }
  }

  await ensureLocalSqlSchema();
  const sql = activeOnly
    ? "SELECT id, title, artist, kind, audio_url, storage_path, artwork_url, duration_sec, position, active, created_at FROM station_tracks WHERE active=1 ORDER BY position ASC, created_at ASC"
    : "SELECT id, title, artist, kind, audio_url, storage_path, artwork_url, duration_sec, position, active, created_at FROM station_tracks ORDER BY position ASC, created_at ASC";
  const [rows] = await radioBatch([[sql]], "read");
  return (rows as unknown as Record<string, unknown>[]).map(normalizeTrackRow);
}

export async function storeGetStationSchedule(): Promise<StationSchedule> {
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const rows = await sbRest<Record<string, unknown>[]>(
        creds,
        "station_schedule?station=eq.cocoteo-fm&select=station,locucion_every,epoch_ms,updated_at&limit=1",
      );
      const row = rows[0];
      if (!row) return { ...DEFAULT_SCHEDULE };
      return {
        station: String(row.station || "cocoteo-fm"),
        locucion_every: Math.max(0, Number(row.locucion_every ?? 3)),
        epoch_ms: Number(row.epoch_ms) || DEFAULT_SCHEDULE.epoch_ms,
        updated_at: Number(row.updated_at) || 0,
      };
    } catch (err) {
      console.error("[supabase-store] storeGetStationSchedule error:", err);
    }
  }

  await ensureLocalSqlSchema();
  const [rows] = await radioBatch(
    [
      [
        "SELECT station, locucion_every, epoch_ms, updated_at FROM station_schedule WHERE station='cocoteo-fm'",
      ],
    ],
    "read",
  );
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) return { ...DEFAULT_SCHEDULE };
  return {
    station: String(row.station || "cocoteo-fm"),
    locucion_every: Math.max(0, Number(row.locucion_every ?? 3)),
    epoch_ms: Number(row.epoch_ms) || DEFAULT_SCHEDULE.epoch_ms,
    updated_at: Number(row.updated_at) || 0,
  };
}

let cachedPlaylistState: {
  tracks: StationTrack[];
  schedule: StationSchedule;
  at: number;
} | null = null;
let inflightPlaylistState: Promise<{
  tracks: StationTrack[];
  schedule: StationSchedule;
}> | null = null;

export function invalidatePlaylistCache() {
  cachedPlaylistState = null;
}

export async function storeGetStationPlaylistState(): Promise<{
  tracks: StationTrack[];
  schedule: StationSchedule;
}> {
  const now = Date.now();
  if (cachedPlaylistState && now - cachedPlaylistState.at < 3000) {
    return cachedPlaylistState;
  }
  if (inflightPlaylistState) return inflightPlaylistState;
  inflightPlaylistState = Promise.all([
    storeListStationTracks({ activeOnly: true }),
    storeGetStationSchedule(),
  ])
    .then(([tracks, schedule]) => {
      const next = { tracks, schedule, at: Date.now() };
      cachedPlaylistState = next;
      return next;
    })
    .finally(() => {
      inflightPlaylistState = null;
    });
  return inflightPlaylistState;
}

export async function storeUpdateStationSchedule(params: {
  locucionEvery: number;
  resetEpoch?: boolean;
  epochMs?: number;
}): Promise<StationSchedule> {
  const now = Date.now();
  const every = Math.max(0, Math.min(50, Math.trunc(params.locucionEvery)));
  const resolveEpoch = (currentEpoch: number) =>
    typeof params.epochMs === "number" && Number.isFinite(params.epochMs)
      ? Math.trunc(params.epochMs)
      : params.resetEpoch
        ? now
        : currentEpoch || now;
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const current = await storeGetStationSchedule();
      const nextEpoch = resolveEpoch(current.epoch_ms);
      await sbRest(creds, "station_schedule?on_conflict=station", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: JSON.stringify({
          station: "cocoteo-fm",
          locucion_every: every,
          epoch_ms: nextEpoch,
          updated_at: now,
        }),
      });
      invalidatePlaylistCache();
      return {
        station: "cocoteo-fm",
        locucion_every: every,
        epoch_ms: nextEpoch,
        updated_at: now,
      };
    } catch (err) {
      console.error("[supabase-store] storeUpdateStationSchedule error:", err);
    }
  }

  await ensureLocalSqlSchema();
  const current = await storeGetStationSchedule();
  const nextEpoch = resolveEpoch(current.epoch_ms);
  await radioBatch(
    [
      [
        `INSERT INTO station_schedule (station, locucion_every, epoch_ms, updated_at)
         VALUES ('cocoteo-fm', ?, ?, ?)
         ON CONFLICT(station) DO UPDATE SET
           locucion_every = excluded.locucion_every,
           epoch_ms = excluded.epoch_ms,
           updated_at = excluded.updated_at`,
        [every, nextEpoch, now],
      ],
    ],
    "write",
  );
  invalidatePlaylistCache();
  return {
    station: "cocoteo-fm",
    locucion_every: every,
    epoch_ms: nextEpoch,
    updated_at: now,
  };
}

export async function storeCreateStationTrack(params: {
  id?: string;
  title: string;
  artist: string;
  kind: TrackKind;
  audioUrl: string;
  storagePath?: string;
  artworkUrl?: string;
  durationSec: number;
  position?: number;
  active?: boolean;
}): Promise<StationTrack> {
  const now = Date.now();
  const id = params.id || crypto.randomUUID();
  const existing = await storeListStationTracks().catch(() => []);
  const sameKind = existing.filter((t) => t.kind === params.kind);
  const nextPos =
    typeof params.position === "number"
      ? params.position
      : sameKind.reduce((max, t) => Math.max(max, t.position), -1) + 1;

  const track: StationTrack = {
    id,
    title: params.title.trim().slice(0, 120),
    artist: params.artist.trim().slice(0, 120),
    kind: params.kind,
    audio_url: params.audioUrl.trim(),
    storage_path: (params.storagePath || "").trim().slice(0, 300),
    artwork_url: (params.artworkUrl || "").trim(),
    duration_sec: Math.max(1, Math.min(7200, Math.round(params.durationSec))),
    position: nextPos,
    active: params.active !== false,
    created_at: now,
  };

  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const inserted = await sbRest<Record<string, unknown>[]>(
        creds,
        "station_tracks?select=id,title,artist,kind,audio_url,storage_path,artwork_url,duration_sec,position,active,created_at",
        {
          method: "POST",
          prefer: "return=representation",
          body: JSON.stringify(track),
        },
      );
      invalidatePlaylistCache();
      return inserted[0] ? normalizeTrackRow(inserted[0]) : track;
    } catch (err) {
      console.error("[supabase-store] storeCreateStationTrack error:", err);
    }
  }

  await ensureLocalSqlSchema();
  await radioBatch(
    [
      [
        `INSERT INTO station_tracks
          (id, title, artist, kind, audio_url, storage_path, artwork_url, duration_sec, position, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          track.id,
          track.title,
          track.artist,
          track.kind,
          track.audio_url,
          track.storage_path,
          track.artwork_url,
          track.duration_sec,
          track.position,
          track.active ? 1 : 0,
          track.created_at,
        ],
      ],
    ],
    "write",
  );
  invalidatePlaylistCache();
  return track;
}

export async function storeUpdateStationTrack(
  id: string,
  patch: Partial<{
    title: string;
    artist: string;
    kind: TrackKind;
    artworkUrl: string;
    durationSec: number;
    position: number;
    active: boolean;
  }>,
): Promise<StationTrack | null> {
  const payload: Record<string, unknown> = {};
  if (typeof patch.title === "string") payload.title = patch.title.trim().slice(0, 120);
  if (typeof patch.artist === "string") payload.artist = patch.artist.trim().slice(0, 120);
  if (patch.kind === "music" || patch.kind === "locucion") payload.kind = patch.kind;
  if (typeof patch.artworkUrl === "string") payload.artwork_url = patch.artworkUrl.trim();
  if (typeof patch.durationSec === "number") {
    payload.duration_sec = Math.max(1, Math.min(7200, Math.round(patch.durationSec)));
  }
  if (typeof patch.position === "number") payload.position = Math.trunc(patch.position);
  if (typeof patch.active === "boolean") payload.active = patch.active;

  if (!Object.keys(payload).length) return null;

  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const updated = await sbRest<Record<string, unknown>[]>(
        creds,
        `station_tracks?id=eq.${encodeURIComponent(id)}&select=id,title,artist,kind,audio_url,storage_path,artwork_url,duration_sec,position,active,created_at`,
        {
          method: "PATCH",
          prefer: "return=representation",
          body: JSON.stringify(payload),
        },
      );
      invalidatePlaylistCache();
      return updated[0] ? normalizeTrackRow(updated[0]) : null;
    } catch (err) {
      console.error("[supabase-store] storeUpdateStationTrack error:", err);
    }
  }

  await ensureLocalSqlSchema();
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  for (const [k, v] of Object.entries(payload)) {
    sets.push(`${k}=?`);
    args.push(typeof v === "boolean" ? (v ? 1 : 0) : (v as string | number));
  }
  args.push(id);
  await radioBatch(
    [[`UPDATE station_tracks SET ${sets.join(", ")} WHERE id=?`, args]],
    "write",
  );
  invalidatePlaylistCache();
  const [rows] = await radioBatch(
    [
      [
        "SELECT id, title, artist, kind, audio_url, storage_path, artwork_url, duration_sec, position, active, created_at FROM station_tracks WHERE id=?",
        [id],
      ],
    ],
    "read",
  );
  return rows[0] ? normalizeTrackRow(rows[0] as unknown as Record<string, unknown>) : null;
}

export async function storeReorderStationTracks(orderedIds: string[]): Promise<void> {
  const uniqueIds = [...new Set(orderedIds.filter(Boolean))];
  if (!uniqueIds.length) return;
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      await Promise.all(
        uniqueIds.map((id, index) =>
          sbRest(creds, `station_tracks?id=eq.${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: JSON.stringify({ position: index }),
          }),
        ),
      );
      invalidatePlaylistCache();
      return;
    } catch (err) {
      console.error("[supabase-store] storeReorderStationTracks error:", err);
    }
  }

  await ensureLocalSqlSchema();
  await radioBatch(
    uniqueIds.map((id, index) => [
      "UPDATE station_tracks SET position=? WHERE id=?",
      [index, id],
    ]),
    "write",
  );
  invalidatePlaylistCache();
}

export async function storeDeleteStationTrack(id: string): Promise<boolean> {
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const existing = await sbRest<
        { id: string; storage_path: string; artwork_url: string }[]
      >(
        creds,
        `station_tracks?id=eq.${encodeURIComponent(id)}&select=id,storage_path,artwork_url&limit=1`,
      );
      if (!existing.length) return false;
      await sbRest(creds, `station_tracks?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const storagePath = existing[0].storage_path;
      if (storagePath) {
        await sbDeleteStationAudioObject(creds, storagePath);
      }
      // Also clean up uploaded cover art if stored inside station-audio/covers/
      const coverPrefix = `${creds.url}/storage/v1/object/public/station-audio/`;
      const artUrl = existing[0].artwork_url || "";
      if (artUrl.startsWith(coverPrefix)) {
        const artPath = decodeURIComponent(artUrl.slice(coverPrefix.length));
        if (artPath.startsWith("covers/")) {
          await sbDeleteStationAudioObject(creds, artPath);
        }
      }
      invalidatePlaylistCache();
      return true;
    } catch (err) {
      console.error("[supabase-store] storeDeleteStationTrack error:", err);
    }
  }

  await ensureLocalSqlSchema();
  await radioBatch([["DELETE FROM station_tracks WHERE id=?", [id]]], "write");
  invalidatePlaylistCache();
  return true;
}
