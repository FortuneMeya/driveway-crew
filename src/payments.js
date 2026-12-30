import { SERVICES } from "./config.js";
import { fail, json, hex, safeEqual } from "./lib.js";

export async function stripe(env, path, params, headers = {}) {
  const r = await fetch("https://api.stripe.com/v1/" + path, { method: "POST",
    headers: { authorization: "Bearer " + env.STRIPE_SECRET_KEY, "content-type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams(params) });
  if (!r.ok) fail(502, "The payment service is unavailable. Please try again.");
  return r.json();
}

// Leaves the booking as 'refund_due' if Stripe can't be reached, so the owner sees it.
export async function refund(env, booking) {
  if (!booking.payment_intent) return;
  try {
    await stripe(env, "refunds", { payment_intent: booking.payment_intent }, { "idempotency-key": "refund-" + booking.id });
    await env.DB.prepare("UPDATE bookings SET status='refunded' WHERE id=?").bind(booking.id).run();
  } catch (e) { console.error("refund failed", booking.id, e.message); }
}

async function verify(env, raw, header) {
  const parts = header.split(",").map(p => p.split("="));
  const t = parts.find(p => p[0] === "t")?.[1];
  if (!t || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(env.STRIPE_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hex(await crypto.subtle.sign("HMAC", k, enc.encode(`${t}.${raw}`)));
  return parts.some(p => p[0] === "v1" && safeEqual(p[1] || "", want));
}

export async function webhook(req, env) {
  const raw = await req.text();
  if (!await verify(env, raw, req.headers.get("stripe-signature") || "")) fail(400, "Bad signature.");
  const event = JSON.parse(raw), s = event.data.object;
  const b = s.client_reference_id && await env.DB.prepare("SELECT * FROM bookings WHERE id=?").bind(s.client_reference_id).first();
  if (!b) return json({ received: true });

  if (event.type === "checkout.session.expired") {
    await env.DB.prepare("UPDATE bookings SET status='expired' WHERE id=? AND status='held'").bind(b.id).run();
  }
  if (event.type === "checkout.session.completed" && s.payment_status === "paid"
      && s.amount_total === SERVICES[b.service]?.deposit && s.currency === "usd" && ["held", "expired"].includes(b.status)) {
    try {
      await env.DB.prepare("UPDATE bookings SET status='paid', payment_intent=? WHERE id=?").bind(s.payment_intent, b.id).run();
    } catch {
      // Paid late and someone else now has the slot: give the money back.
      await env.DB.prepare("UPDATE bookings SET status='refund_due', payment_intent=? WHERE id=?").bind(s.payment_intent, b.id).run();
      await refund(env, { ...b, payment_intent: s.payment_intent });
    }
  }
  return json({ received: true });
}
