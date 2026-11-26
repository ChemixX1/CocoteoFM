import { env } from "cloudflare:workers";
import type { RadioStatement } from "./radio-runtime";

export const stationConfig = env as Cloudflare.Env & {
  RADIO_STREAM_URL?: string;
  RADIO_NOW_PLAYING_URL?: string;
};

export async function radioBatch(statements: RadioStatement[]) {
  const db = env.DB;
  if (!db) throw new Error("Falta la base de datos de la emisora.");
  const prepared = statements.map(([sql, args]) => {
    const query = db.prepare(sql);
    return args?.length ? query.bind(...args) : query;
  });
  const results = await db.batch(prepared);
  return results.map(result => result.results);
}
