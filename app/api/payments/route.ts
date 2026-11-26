import { z } from "zod";
import { visitorPayment } from "@/lib/payment-server";
import { clientIp, json, sameOrigin, uidPattern, visitorId } from "@/lib/radio-server";
import { storeCreatePayment } from "@/lib/supabase-store";

const requestDetails = z.object({
  id: z.string().regex(uidPattern),
  method: z.enum(["paypal", "binance", "yape"]),
  alias: z.string().trim().min(1).max(24),
  song: z.string().trim().min(1).max(100),
  artist: z.string().trim().min(1).max(100),
});

export async function GET(req: Request) {
  const visitor = visitorId(req);
  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "";
  if (!visitor || !uidPattern.test(id)) return json({}, 403);
  const payment = await visitorPayment(id, visitor, url.origin);
  return payment ? json(payment) : json({}, 404);
}

export async function POST(req: Request) {
  const visitor = visitorId(req);
  if (!visitor || !sameOrigin(req)) return json({}, 403);
  const parsed = requestDetails.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({}, 400);
  const { id, method, alias, song, artist } = parsed.data;
  const ip = clientIp(req);
  const userAgent = req.headers.get("user-agent") || "";
  const allowed = await storeCreatePayment({
    id,
    visitor,
    alias,
    ip,
    userAgent,
    song,
    artist,
    method,
  });
  if (!allowed) return json({}, 429);
  const payment = await visitorPayment(id, visitor, new URL(req.url).origin);
  if (!payment) return json({}, 429);
  if (payment.method !== method || payment.song !== song || payment.artist !== artist) return json({}, 409);
  return json(payment, 201);
}
