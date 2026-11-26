import { Buffer } from "node:buffer";
import { createHash, timingSafeEqual } from "node:crypto";
import { stationConfig } from "#radio-runtime";
import { verifyPayment } from "@/lib/payment-server";
import { uidPattern } from "@/lib/radio-server";
import {
  storeGetReceiptStream,
  storeGetReviewPaymentMethod,
  storeListReviewPayments,
  storeRejectPayment,
} from "@/lib/supabase-store";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "no-referrer",
};
function authorize(req: Request) {
  const password = stationConfig.PAYMENT_REVIEW_PASSWORD;
  if (!password) return new Response(null, { status: 503, headers: privateHeaders });
  const hash = (value: string) => createHash("sha256").update(value).digest();
  const expected = "Basic " + Buffer.from("cabina:" + password).toString("base64");
  if (!timingSafeEqual(hash(req.headers.get("authorization") || ""), hash(expected)))
    return new Response(null, { status: 401, headers: { ...privateHeaders, "WWW-Authenticate": 'Basic realm="Cabina Cocoteo FM", charset="UTF-8"' } });
}
function escape(value: unknown) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export async function GET(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("receipt");
  if (id) {
    if (!uidPattern.test(id)) return new Response(null, { status: 400 });
    const receipt = await storeGetReceiptStream(id);
    if (!receipt) return new Response(null, { status: 404 });
    const { mime, stream } = receipt;
    const ext = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
    return new Response(stream, { headers: { ...privateHeaders, "Content-Type": mime,
      "Content-Disposition": 'attachment; filename="comprobante-' + id + '.' + ext + '"' } });
  }
  const rows = await storeListReviewPayments();
  const cards = rows.map(row => {
    const id = escape(row.id);
    const ipNote = row.ip ? ` · IP ${escape(row.ip)}` : "";
    return `<article><h2>${escape(row.song)} · ${escape(row.artist)}</h2>
      <p>${escape(row.alias)}${ipNote} · ${row.method === "yape" ? "Yape · S/ 4.00" : "Binance · 1 USDT"}</p>
      <p><a href="?receipt=${id}">Descargar comprobante</a></p>
      <form method="post"><input type="hidden" name="id" value="${id}"><input type="hidden" name="upload" value="${escape(row.upload)}">
      <label>Referencia del abono <input name="reference" required maxlength="128"></label>
      <button name="decision" value="approve">Confirmar ingreso</button>
      <button name="decision" value="reject" formnovalidate>Rechazar comprobante</button></form></article>`;
  }).join("");
  return new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Comprobantes · Cocoteo FM</title><main><h1>Comprobantes por verificar</h1>
    ${cards ? "<p>Comprueba el importe, el destinatario y la referencia en los movimientos de tu cuenta antes de confirmar el ingreso.</p>" + cards : "<p>No hay comprobantes pendientes.</p>"}</main></html>`,
    { headers: { ...privateHeaders, "Content-Type": "text/html; charset=utf-8" } });
}

export async function POST(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  const url = new URL(req.url);
  if (req.headers.get("origin") !== url.origin) return new Response(null, { status: 403 });
  const data = await req.formData();
  const id = String(data.get("id")), decision = data.get("decision");
  const reference = String(data.get("reference") || "").trim();
  const upload = String(data.get("upload") || "");
  if (!uidPattern.test(id) || !uidPattern.test(upload)) return new Response(null, { status: 400 });
  const method = await storeGetReviewPaymentMethod(id, upload);
  if (!method) return new Response("El comprobante ya fue revisado.", { status: 409 });
  if (decision === "reject") {
    await storeRejectPayment(id, upload);
  } else if (decision === "approve" && reference.length > 0 && reference.length <= 128) {
    if (!await verifyPayment(id, method, reference, upload))
      return new Response("Referencia ya utilizada o comprobante ya revisado.", { status: 409 });
  } else return new Response(null, { status: 400 });
  return Response.redirect(new URL(url.pathname, url), 303);
}
