import { Buffer } from "node:buffer";
import { radioBatch, stationConfig } from "#radio-runtime";
import type { RadioStatement } from "./radio-runtime";
import type { Payment, PaymentMethod, PaymentStatus } from "./payment";

export const MAX_MESSAGES = 50;

export type StoredMessage = {
  id: number;
  nonce?: string;
  alias: string;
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
      ],
      "write",
    );
    const alterStatements = [
      "ALTER TABLE messages ADD COLUMN ip TEXT DEFAULT '' NOT NULL",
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

export async function storeUpsertUser(params: {
  visitor: string;
  alias?: string;
  character?: string;
  ip: string;
  userAgent?: string;
  now?: number;
}) {
  const now = params.now ?? Date.now();
  const defaultAlias = "Oyente " + params.visitor.slice(0, 4).toUpperCase();
  const cleanAlias = params.alias?.trim() || defaultAlias;
  const cleanChar = params.character?.trim() || "perfil-1";
  const cleanUa = (params.userAgent || "").slice(0, 255);
  const creds = getSupabaseCredentials();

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
        const nextAlias = params.alias?.trim() ? cleanAlias : row.alias || cleanAlias;
        const nextChar = params.character?.trim() ? cleanChar : row.character || cleanChar;
        await sbRest(
          creds,
          `users?visitor=eq.${encodeURIComponent(params.visitor)}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              alias: nextAlias,
              character: nextChar,
              ip: params.ip,
              user_agent: cleanUa,
              last_seen: now,
            }),
          },
        );
      } else {
        await sbRest(creds, "users?on_conflict=visitor", {
          method: "POST",
          prefer: "resolution=merge-duplicates,return=minimal",
          body: JSON.stringify({
            visitor: params.visitor,
            alias: cleanAlias,
            character: cleanChar,
            ip: params.ip,
            user_agent: cleanUa,
            first_seen: now,
            last_seen: now,
          }),
        });
      }
      return;
    } catch {
      // Fallback to SQL database if Supabase fails
    }
  }

  await ensureLocalSqlSchema();
  await radioBatch(
    [
      [
        `INSERT INTO users (visitor, alias, character, ip, user_agent, first_seen, last_seen)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(visitor) DO UPDATE SET
           alias = CASE WHEN ? != '' THEN excluded.alias ELSE users.alias END,
           character = CASE WHEN ? != '' THEN excluded.character ELSE users.character END,
           ip = excluded.ip,
           user_agent = excluded.user_agent,
           last_seen = excluded.last_seen`,
        [
          params.visitor,
          cleanAlias,
          cleanChar,
          params.ip,
          cleanUa,
          now,
          now,
          params.alias?.trim() || "",
          params.character?.trim() || "",
        ],
      ],
    ],
    "write",
  ).catch(() => null);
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

export async function storeSnapshot() {
  const cutoff = Date.now() - 45000;
  const creds = getSupabaseCredentials();

  if (creds) {
    try {
      const [chat, requests, activePresence] = await Promise.all([
        sbRest<StoredMessage[]>(
          creds,
          `messages?kind=eq.chat&select=id,nonce,alias,kind,body,artist,sent&order=id.desc&limit=${MAX_MESSAGES}`,
        ),
        sbRest<StoredMessage[]>(
          creds,
          `messages?kind=eq.request&select=id,nonce,alias,kind,body,artist,sent&order=id.desc&limit=${MAX_MESSAGES}`,
        ),
        sbRest<{ visitor: string; listening: number }[]>(
          creds,
          `presence?seen=gt.${cutoff}&select=visitor,listening`,
        ),
      ]);
      const visitors = new Set<string>();
      const listeningVisitors = new Set<string>();
      for (const row of activePresence) {
        visitors.add(row.visitor);
        if (Number(row.listening) === 1) listeningVisitors.add(row.visitor);
      }
      return {
        messages: chat.reverse(),
        requests: requests.reverse(),
        connected: visitors.size,
        listeners: listeningVisitors.size,
      };
    } catch {
      // Fallback to SQL database
    }
  }

  await ensureLocalSqlSchema();
  const columns = "id, nonce, alias, kind, body, artist, sent";
  const recent = `SELECT ${columns} FROM messages WHERE kind=? ORDER BY id DESC LIMIT ${MAX_MESSAGES}`;
  const [chat, requests, online] = await radioBatch(
    [
      [recent, ["chat"]],
      [recent, ["request"]],
      [
        "SELECT COUNT(DISTINCT visitor) AS connected, COUNT(DISTINCT CASE WHEN listening=1 THEN visitor END) AS listeners FROM presence WHERE seen > ?",
        [cutoff],
      ],
    ],
    "read",
  );
  return {
    messages: (chat as unknown as StoredMessage[]).reverse(),
    requests: (requests as unknown as StoredMessage[]).reverse(),
    connected: Number((online[0] as Record<string, unknown>)?.connected ?? 0),
    listeners: Number((online[0] as Record<string, unknown>)?.listeners ?? 0),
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
}) {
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
        return;
      }
      await Promise.all([
        sbRest(creds, `presence?seen=lt.${now - 45000}`, { method: "DELETE" }),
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
      return;
    } catch {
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
    return;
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
  await storeUpsertUser({
    visitor: params.visitor,
    alias: params.alias,
    character: params.character,
    ip: params.ip,
    userAgent: params.userAgent,
    now,
  });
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
  const creds = getSupabaseCredentials();

  if (creds) {
    try {
      const existing = await sbRest<StoredMessage[]>(
        creds,
        `messages?nonce=eq.${encodeURIComponent(params.nonce)}&visitor=eq.${encodeURIComponent(params.visitor)}&select=id,nonce,alias,kind,body,artist,sent&limit=1`,
      );
      if (existing.length > 0) {
        return { ok: true, message: existing[0] };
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
        "messages?select=id,nonce,alias,kind,body,artist,sent",
        {
          method: "POST",
          prefer: "return=representation",
          body: JSON.stringify({
            nonce: params.nonce,
            visitor: params.visitor,
            alias: params.alias,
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
          character: params.character,
          ip: params.ip,
          userAgent: params.userAgent,
          now,
        }),
      ]).catch(() => null);
      const saved = inserted[0] || {
        id: now,
        nonce: params.nonce,
        alias: params.alias,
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
  const [, matching] = await radioBatch(
    [
      [
        "INSERT INTO messages (nonce, visitor, alias, ip, kind, body, artist, sent) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM messages WHERE visitor=? AND sent>?) ON CONFLICT(nonce) DO NOTHING",
        [
          params.nonce,
          params.visitor,
          params.alias,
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
        "SELECT id, nonce, alias, kind, body, artist, sent FROM messages WHERE nonce=? AND visitor=?",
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

      // Note: We intentionally keep receipt_parts and receipt_url stored in Supabase
      await sbRest(creds, "messages?on_conflict=nonce", {
        method: "POST",
        prefer: "resolution=ignore-duplicates,return=minimal",
        body: JSON.stringify({
          nonce: "payment:" + payment.id,
          visitor: payment.visitor,
          alias: payment.alias,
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
      `INSERT INTO messages (nonce, visitor, alias, ip, kind, body, artist, sent)
       SELECT 'payment:' || id, visitor, alias, COALESCE(ip, ''), 'request', song, artist, ? FROM payments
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

const BASE_STATION_LIKES = 1204;

export async function storeGetStationLikes(
  visitor: string | null,
): Promise<{ count: number; liked: boolean }> {
  const creds = getSupabaseCredentials();
  if (creds) {
    try {
      const [allLiked, mine] = await Promise.all([
        sbRest<{ visitor: string }[]>(
          creds,
          "station_likes?liked=eq.true&select=visitor",
        ),
        visitor
          ? sbRest<{ liked: boolean }[]>(
              creds,
              `station_likes?visitor=eq.${encodeURIComponent(visitor)}&select=liked&limit=1`,
            )
          : Promise.resolve([]),
      ]);
      return {
        count: BASE_STATION_LIKES + allLiked.length,
        liked: Boolean(mine[0]?.liked),
      };
    } catch {
      // Fallback to SQL
    }
  }

  await ensureLocalSqlSchema();
  const [totalRows] = await radioBatch(
    [["SELECT COUNT(*) AS cnt FROM station_likes WHERE liked=1"]],
    "read",
  );
  const count =
    BASE_STATION_LIKES +
    Number((totalRows[0] as Record<string, unknown>)?.cnt ?? 0);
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
    } catch {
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
    ],
    "write",
  );
  return storeGetStationLikes(params.visitor);
}
