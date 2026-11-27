import { Buffer } from "node:buffer";
import { createHash, timingSafeEqual } from "node:crypto";
import { stationConfig } from "#radio-runtime";
import { json } from "./radio-server";

export const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function getCabinPassword(): string {
  const runtimeEnv = (stationConfig || {}) as Record<string, string | undefined>;
  const nodeEnv =
    typeof process !== "undefined" && process.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  return (
    runtimeEnv.CABINA_PASSWORD ||
    runtimeEnv.PAYMENT_REVIEW_PASSWORD ||
    nodeEnv.CABINA_PASSWORD ||
    nodeEnv.PAYMENT_REVIEW_PASSWORD ||
    ""
  ).trim();
}

export function authorizeCabina(req: Request): Response | null {
  const password = getCabinPassword();
  if (!password) {
    return json(
      { error: "Falta configurar PAYMENT_REVIEW_PASSWORD o CABINA_PASSWORD." },
      503,
      privateHeaders,
    );
  }
  const authHeader = (req.headers.get("authorization") || "").trim();
  const hash = (value: string) => createHash("sha256").update(value).digest();
  const expectedBearer = "Bearer " + password;
  const expectedBasic =
    "Basic " + Buffer.from("cabina:" + password).toString("base64");
  const isBearerValid = timingSafeEqual(hash(authHeader), hash(expectedBearer));
  const isBasicValid = timingSafeEqual(hash(authHeader), hash(expectedBasic));
  if (!isBearerValid && !isBasicValid) {
    return json({ error: "Contraseña de cabina incorrecta." }, 401, privateHeaders);
  }
  return null;
}
