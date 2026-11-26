import { Buffer } from "node:buffer";
import { receiptPartSize, maxReceiptSize } from "@/lib/payment";
import { json, sameOrigin, uidPattern, visitorId } from "@/lib/radio-server";
import { storeReceiptChunk } from "@/lib/supabase-store";

function imageOrPdf(bytes: Buffer) {
  if (bytes.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "image/png";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

export async function PUT(req: Request) {
  const visitor = visitorId(req);
  if (!visitor || !sameOrigin(req)) return json({}, 403);
  const query = new URL(req.url).searchParams;
  const id = query.get("id") || "", upload = query.get("upload") || "";
  const part = Number(query.get("part")), size = Number(query.get("size"));
  const count = Math.ceil(size / receiptPartSize);
  if (!uidPattern.test(id) || !uidPattern.test(upload) || !Number.isSafeInteger(size) ||
      size <= 0 || size > maxReceiptSize || !query.has("part") || !Number.isInteger(part) ||
      part < 0 || part >= count || Number(req.headers.get("content-length")) > receiptPartSize) return json({}, 400);
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length !== Math.min(receiptPartSize, size - part * receiptPartSize)) return json({}, 400);
  let mime: string | undefined;
  if (part === 0) {
    const detected = imageOrPdf(data);
    if (!detected) return json({}, 415);
    mime = detected;
  }
  const state = await storeReceiptChunk({
    id,
    visitor,
    upload,
    part,
    count,
    mime,
    base64: data.toString("base64"),
  });
  return state ? json({ status: state }) : json({}, 409);
}
