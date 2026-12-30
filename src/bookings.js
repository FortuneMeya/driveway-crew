import { SERVICES, HOLD_MINUTES, CANCEL_HOURS } from "./config.js";
import { fail, json, rand, sha, seal, open, limit, readJson, text, localTime } from "./lib.js";
import { stripe, refund } from "./payments.js";

export async function releaseStaleHolds(env) {
  await env.DB.prepare("UPDATE bookings SET status='expired' WHERE status='held' AND hold_expires<?").bind(Date.now()).run();
}
export async function openSlots(env) {
  await releaseStaleHolds(env);
  const { results } = await env.DB.prepare(
    "SELECT id,starts FROM slots WHERE starts>? AND id NOT IN (SELECT slot_id FROM bookings WHERE status IN ('held','paid','done')) ORDER BY starts LIMIT 60"
  ).bind(localTime(env)).all();
  return results;
}

export async function book(req, env, url, ip) {
  await limit(env, "book:" + ip, 5, 3600); // stops one visitor from holding every slot
  const b = await readJson(req);
  const service = Object.hasOwn(SERVICES, b.service) ? SERVICES[b.service] : fail(400, "Pick a service.");
  const who = { name: text(b.name, "name", 60), email: text(b.email, "email", 120), phone: text(b.phone, "phone", 20),
    street: text(b.street, "street", 100), zip: text(b.zip, "ZIP", 5), notes: typeof b.notes === "string" ? b.notes.slice(0, 300) : "" };
  if (!/^\S+@\S+\.\S+$/.test(who.email) || !/^\d{5}$/.test(who.zip)) fail(400, "Check the email and ZIP.");
  const zips = (env.SERVICE_ZIPS || "").split(",").map(z => z.trim()).filter(Boolean);
  if (zips.length && !zips.includes(who.zip)) fail(400, "Sorry, we don't serve that ZIP yet.");

  const slot = (await openSlots(env)).find(s => s.id === b.slot) || fail(409, "That time was just taken. Pick another.");
  const id = rand(), token = rand(24), expires = Date.now() + HOLD_MINUTES * 60000;
  try {
    await env.DB.prepare("INSERT INTO bookings VALUES(?,?,?,?,?,?,'held',?,NULL,?)")
      .bind(id, slot.id, slot.starts, b.service, await seal(env, who), await sha(token), expires, Date.now()).run();
  } catch { fail(409, "That time was just taken. Pick another."); }

  try {
    const session = await stripe(env, "checkout/sessions", {
      mode: "payment", client_reference_id: id, customer_email: who.email, "payment_method_types[0]": "card",
      expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
      success_url: `${url.origin}/#/booking/${token}`, cancel_url: `${url.origin}/#/booking/${token}`,
      "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(service.deposit),
      "line_items[0][price_data][product_data][name]": `Deposit: ${service.name}` });
    return json({ url: session.url }, 201);
  } catch (e) {
    await env.DB.prepare("UPDATE bookings SET status='expired' WHERE id=?").bind(id).run(); // free the slot again
    throw e;
  }
}

// The customer's private link is their login: only its hash is stored.
export async function manage(req, env, token) {
  const b = await env.DB.prepare("SELECT * FROM bookings WHERE manage_hash=?").bind(await sha(token || "")).first() || fail(404, "Booking not found.");
  const s = SERVICES[b.service];
  const cancellable = b.status === "paid" && b.starts > localTime(env, Date.now() + CANCEL_HOURS * 3600e3);
  if (req.method === "GET") {
    const who = await open(env, b.details);
    return json({ status: b.status, starts: b.starts, service: s?.name || b.service, balance: s ? s.price - s.deposit : null, name: who.name, cancellable });
  }
  if (req.method === "POST") {
    // Backing out of checkout frees the time. A payment that still arrives is handled by the webhook.
    if (b.status === "held") {
      await env.DB.prepare("UPDATE bookings SET status='expired' WHERE id=? AND status='held'").bind(b.id).run();
      return json({});
    }
    if (!cancellable) fail(409, `Online cancellation closes ${CANCEL_HOURS} hours before. Please contact us.`);
    // Claim the cancellation first so two clicks can't refund twice.
    const r = await env.DB.prepare("UPDATE bookings SET status='refund_due' WHERE id=? AND status='paid'").bind(b.id).run();
    if (r.meta.changes) await refund(env, b);
    return json({});
  }
  fail(404, "Not found.");
}
