import { paypalSettings, verifyPayment } from "@/lib/payment-server";
import { uidPattern } from "@/lib/radio-server";

export async function POST(request: Request) {
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > 65536) return new Response(null, { status: 413 });
  const ipn = new URLSearchParams(new TextDecoder().decode(bytes));
  const { sandbox, business } = paypalSettings();
  const id = ipn.get("custom") || "";
  const txn = ipn.get("txn_id") || "";
  if (!uidPattern.test(id) || !txn || txn.length > 128 || !business ||
      (ipn.get("test_ipn") === "1") !== sandbox || ipn.get("payment_status") !== "Completed" ||
      ipn.get("txn_type") !== "web_accept" || ipn.get("mc_currency") !== "USD" ||
      !/^1(?:\.0{1,2})?$/.test(ipn.get("mc_gross") || "") ||
      ipn.get("receiver_email")?.trim().toLowerCase() !== business.toLowerCase()) return new Response(null);

  // PayPal authenticates the original bytes, including order, escaping and encoding.
  const prefix = new TextEncoder().encode("cmd=_notify-validate&");
  const body = new Uint8Array(prefix.length + bytes.length);
  body.set(prefix);
  body.set(bytes, prefix.length);
  const url = sandbox ? "https://ipnpb.sandbox.paypal.com/cgi-bin/webscr" : "https://ipnpb.paypal.com/cgi-bin/webscr";
  const result = await fetch(url, { method: "POST", body, redirect: "error",
    headers: { "Content-Type": "application/x-www-form-urlencoded" }, cache: "no-store" });
  if (!result.ok) return new Response(null, { status: 503 });
  const verdict = (await result.text()).trim();
  if (verdict === "VERIFIED") await verifyPayment(id, "paypal", txn);
  else if (verdict !== "INVALID") return new Response(null, { status: 503 });
  return new Response(null);
}
