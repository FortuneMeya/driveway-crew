const enc = new TextEncoder(), dec = new TextDecoder();
export const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
export const rand = (n = 16) => hex(crypto.getRandomValues(new Uint8Array(n)));
export const sha = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const fail = (status, msg) => { throw new HttpError(status, msg); };
export const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
// Customer names, phones and addresses are AES-GCM encrypted in the database.
const aesKey = env => crypto.subtle.importKey("raw", unb64(env.DATA_KEY), "AES-GCM", false, ["encrypt", "decrypt"]);
export async function seal(env, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), enc.encode(JSON.stringify(obj)));
  return b64(iv) + "." + b64(ct);
}
export async function open(env, s) {
  const [iv, ct] = s.split(".").map(unb64);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await aesKey(env), ct)));
}
export async function limit(env, key, max, seconds) {
  const now = Date.now();
  const r = await env.DB.prepare(
    "INSERT INTO hits(k,n,reset) VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN reset<?3 THEN 1 ELSE n+1 END, reset=CASE WHEN reset<?3 THEN ?2 ELSE reset END RETURNING n"
  ).bind(await sha(key), now + seconds * 1000, now).first();
  if (r.n > max) fail(429, "Too many tries. Please wait a little.");
}
export async function readJson(req) {
  if (!(req.headers.get("content-type") || "").startsWith("application/json")) fail(415, "Send JSON.");
  const t = await req.text();
  if (t.length > 5000) fail(413, "That's too long.");
  try { return JSON.parse(t) || {}; } catch { fail(400, "Bad request."); }
}
export function text(v, name, max) {
  if (typeof v !== "string" || !v.trim() || v.trim().length > max) fail(400, `Check the ${name}.`);
  return v.trim();
}
// Wall-clock time where the business is, as "YYYY-MM-DDTHH:MM", so it compares with slot times.
export const localTime = (env, ms = Date.now()) => new Intl.DateTimeFormat("sv-SE", {
  timeZone: env.TIMEZONE || "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms)).replace(" ", "T");
