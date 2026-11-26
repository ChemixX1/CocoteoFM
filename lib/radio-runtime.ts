import { createClient } from "@libsql/client/web";

export type RadioStatement = [sql: string, args?: (string | number | null)[]];
export const stationConfig = process.env;

let client: ReturnType<typeof createClient> | undefined;

export async function radioBatch(statements: RadioStatement[], mode: "read" | "write") {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("Falta la base de datos de la emisora.");
  client ??= createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  const results = await client.batch(statements, mode);
  return results.map(result => result.rows);
}
