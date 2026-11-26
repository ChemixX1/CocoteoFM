import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

export const messages = sqliteTable(
  "messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    nonce: text("nonce").notNull().unique(),
    visitor: text("visitor").notNull(),
    alias: text("alias").notNull(),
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
    listening: integer("listening").notNull(),
    seen: integer("seen").notNull(),
  },
  (table) => [index("active_connections").on(table.seen)],
);
