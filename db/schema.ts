import { sqliteTable, text, integer, index, primaryKey } from "drizzle-orm/sqlite-core";

export const users = sqliteTable(
  "users",
  {
    visitor: text("visitor").primaryKey(),
    alias: text("alias").notNull(),
    character: text("character").notNull().default("perfil-1"),
    ip: text("ip").notNull().default(""),
    userAgent: text("user_agent").notNull().default(""),
    firstSeen: integer("first_seen").notNull(),
    lastSeen: integer("last_seen").notNull(),
  },
  (table) => [
    index("users_last_seen_idx").on(table.lastSeen),
    index("users_ip_idx").on(table.ip),
  ],
);

export const messages = sqliteTable(
  "messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    nonce: text("nonce").notNull().unique(),
    visitor: text("visitor").notNull(),
    alias: text("alias").notNull(),
    ip: text("ip").notNull().default(""),
    kind: text("kind").notNull(),
    body: text("body").notNull(),
    artist: text("artist").notNull(),
    sent: integer("sent").notNull(),
  },
  (table) => [
    index("recent_by_visitor").on(table.visitor, table.sent),
    index("recent_by_kind").on(table.kind, table.id),
  ],
);

export const presence = sqliteTable(
  "presence",
  {
    connection: text("connection").primaryKey(),
    visitor: text("visitor").notNull(),
    ip: text("ip").notNull().default(""),
    listening: integer("listening").notNull(),
    seen: integer("seen").notNull(),
  },
  (table) => [index("active_connections").on(table.seen)],
);

export const payments = sqliteTable("payments", {
  id: text("id").primaryKey(),
  visitor: text("visitor").notNull(),
  alias: text("alias").notNull(),
  ip: text("ip").notNull().default(""),
  song: text("song").notNull(),
  artist: text("artist").notNull(),
  method: text("method").notNull(),
  status: text("status").notNull().default("pending"),
  reference: text("reference").unique(),
  upload: text("upload"),
  mime: text("mime"),
  receiptUrl: text("receipt_url"),
  created: integer("created").notNull(),
}, table => [index("payments_by_visitor").on(table.visitor, table.created),
  index("payments_by_status").on(table.status, table.created)]);

// Persistent receipt parts store payment proof images alongside Supabase Storage.
export const receiptParts = sqliteTable("receipt_parts", {
  payment: text("payment").notNull().references(() => payments.id, { onDelete: "cascade" }),
  part: integer("part").notNull(),
  content: text("content").notNull(),
}, table => [primaryKey({ columns: [table.payment, table.part] })]);

export const stationLikes = sqliteTable(
  "station_likes",
  {
    visitor: text("visitor").primaryKey(),
    ip: text("ip").notNull().default(""),
    liked: integer("liked").notNull().default(1),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("station_likes_liked_idx").on(table.liked)],
);
