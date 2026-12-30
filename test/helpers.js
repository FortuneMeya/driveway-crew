import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

// A stand-in for Cloudflare D1, built on Node's own SQLite.
export function makeEnv() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const stmt = (q, a = []) => ({
    bind: (...x) => stmt(q, x),
    first: async () => sql.prepare(q).get(...a) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...a) }),
    run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...a).changes) } })
  });
  return { sql, DB: { prepare: q => stmt(q) }, DATA_KEY: randomBytes(32).toString("base64"),
    ADMIN_TOKEN: "admintoken", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x" };
}
export const signed = (event, secret = "whsec_x") => {
  const raw = JSON.stringify(event), t = Math.floor(Date.now() / 1000);
  return { method: "POST", raw, headers: { "stripe-signature": `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}` } };
};
export const caller = (worker, env) => async (path, { method = "GET", data, headers = {}, raw } = {}) => {
  const r = await worker.fetch(new Request("https://x.test/api/" + path, { method,
    headers: { origin: "https://x.test", "content-type": "application/json", ...headers },
    body: raw ?? (data && JSON.stringify(data)) }), env);
  return { status: r.status, body: await r.json() };
};
