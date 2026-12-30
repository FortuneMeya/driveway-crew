import { SERVICES, BUSINESS } from "./config.js";
import { fail, json } from "./lib.js";
import { openSlots, book, manage } from "./bookings.js";
import { webhook } from "./payments.js";
import { admin } from "./admin.js";

async function api(req, env, url) {
  const m = req.method, p = url.pathname.slice(5).split("/");
  const ip = req.headers.get("cf-connecting-ip") || "local";
  if (m === "POST" && p[0] === "stripe") return webhook(req, env);
  if (m !== "GET" && req.headers.get("origin") !== url.origin) fail(403, "Cross-site request blocked.");
  if (m === "GET" && p[0] === "menu") return json({ business: BUSINESS, services: SERVICES, slots: await openSlots(env) });
  if (m === "POST" && p[0] === "book") return book(req, env, url, ip);
  if (p[0] === "booking") return manage(req, env, p[1]);
  if (p[0] === "admin") return admin(req, env, p, ip);
  fail(404, "Not found.");
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try { return await api(req, env, url); }
    catch (e) {
      if (e.status) return json({ error: e.message }, e.status);
      console.error(e.message);
      return json({ error: "Something went wrong." }, 500);
    }
  }
};
