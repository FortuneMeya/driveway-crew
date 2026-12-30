import { fail, json, rand, open, limit, readJson, safeEqual, localTime } from "./lib.js";
import { openSlots } from "./bookings.js";
import { refund } from "./payments.js";

export async function admin(req, env, p, ip) {
  await limit(env, "admin:" + ip, 120, 900);
  if (!env.ADMIN_TOKEN || !safeEqual(req.headers.get("authorization") || "", "Bearer " + env.ADMIN_TOKEN)) fail(401, "Not allowed.");
  const db = env.DB, m = req.method, [, what, id, action] = p;

  if (m === "GET" && !what) {
    const { results } = await db.prepare("SELECT * FROM bookings WHERE status IN ('paid','refund_due') OR (status='done' AND starts>=?) ORDER BY starts")
      .bind(localTime(env, Date.now() - 7 * 864e5)).all();
    const bookings = await Promise.all(results.map(async b => ({ id: b.id, starts: b.starts, service: b.service, status: b.status, ...await open(env, b.details) })));
    return json({ bookings, slots: await openSlots(env) });
  }
  if (m === "POST" && what === "slots") {
    const { date, times } = await readJson(req);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(times) || times.length > 20
        || !times.every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))) fail(400, "Use a date and times like 09:00, 11:00.");
    let added = 0;
    for (const t of times) added += (await db.prepare("INSERT OR IGNORE INTO slots VALUES(?,?)").bind(rand(), `${date}T${t}`).run()).meta.changes;
    return json({ added }, 201);
  }
  if (m === "DELETE" && what === "slots") {
    await db.prepare("DELETE FROM slots WHERE id=? AND id NOT IN (SELECT slot_id FROM bookings WHERE status IN ('held','paid','done'))").bind(id || "").run();
    return json({});
  }
  if (m === "POST" && what === "booking") {
    const b = await db.prepare("SELECT * FROM bookings WHERE id=?").bind(id || "").first() || fail(404, "Booking not found.");
    if (action === "done") await db.prepare("UPDATE bookings SET status='done' WHERE id=? AND status='paid'").bind(b.id).run();
    else if (action === "cancel") { // also retries a refund that failed earlier
      await db.prepare("UPDATE bookings SET status='refund_due' WHERE id=? AND status='paid'").bind(b.id).run();
      if (["paid", "refund_due"].includes(b.status)) await refund(env, b);
    } else fail(404, "Not found.");
    return json({});
  }
  fail(404, "Not found.");
}
