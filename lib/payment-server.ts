import { stationConfig } from "#radio-runtime";
import type { Payment } from "./payment";
import { invalidateSnapshotCache } from "./radio-server";
import { storeGetPayment, storeVerifyPayment } from "./supabase-store";

export function paypalSettings() {
  const sandbox = stationConfig.PAYPAL_SANDBOX === "1";
  const business = (stationConfig.PAYPAL_BUSINESS || process.env.NEXT_PUBLIC_PAYPAL_BUSINESS ||
    (sandbox ? "" : "jose.1manuel2k@gmail.com")).trim();
  return { sandbox, business };
}

export async function visitorPayment(id: string, visitor: string, origin: string): Promise<Payment | null> {
  const payment = await storeGetPayment(id, visitor);
  if (!payment) return null;
  if (payment.method === "paypal" && payment.status === "pending") {
    const { sandbox, business } = paypalSettings();
    if (!business) throw new Error("Configura la cuenta receptora de PayPal.");
    const checkout = new URL(sandbox ? "https://www.sandbox.paypal.com/cgi-bin/webscr" : "https://www.paypal.com/cgi-bin/webscr");
    checkout.search = new URLSearchParams({
      cmd: "_xclick", business, amount: "1.00", currency_code: "USD", no_shipping: "1",
      item_name: ("Cocoteo FM · " + payment.song + " — " + payment.artist).slice(0, 127),
      custom: id, notify_url: origin + "/api/payments/ipn",
      return: origin + "/?payment=" + id, cancel_return: origin + "/?payment=" + id, rm: "1",
    }).toString();
    payment.checkout = checkout.href;
  }
  return payment;
}

export async function verifyPayment(id: string, method: string, transaction: string, upload = "") {
  const verified = await storeVerifyPayment(id, method, transaction, upload);
  if (verified) invalidateSnapshotCache();
  return verified;
}
