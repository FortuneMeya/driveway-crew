import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { makeEnv, signed, caller } from "./helpers.js";

let session, refunds = 0;
globalThis.fetch = async (u, o) => {
  if (String(u).endsWith("/refunds")) { refunds++; return Response.json({ id: "re_1" }); }
  session = o.body; return Response.json({ url: "https://checkout.stripe.test/x" });
};
const person = { service: "bins", slot: "s1", name: "Ana", email: "ana@b.co", phone: "555-0100", street: "1 Main St", zip: "92101" };
const setup = () => {
  const env = makeEnv();
  env.sql.prepare("INSERT INTO slots VALUES('s1','2099-01-10T09:00'),('old','2000-01-01T09:00')").run();
  return { env, call: caller(worker, env) };
};
const paid = (type = "checkout.session.completed") => ({ type, data: { object: {
  client_reference_id: session.get("client_reference_id"), payment_status: "paid", amount_total: 1000, currency: "usd", payment_intent: "pi_1" } } });
const token = () => session.get("success_url").split("/booking/")[1];

test("book, pay, view, cancel and refund once", async () => {
  const { env, call } = setup();
  assert.deepEqual((await call("menu")).body.slots.map(s => s.id), ["s1"], "past times are hidden");
  assert.equal((await call("book", { method: "POST", data: { ...person, price: 1 } })).status, 201);
  assert.equal(session.get("line_items[0][price_data][unit_amount]"), "1000", "server sets the deposit");
  assert.ok(!env.sql.prepare("SELECT details FROM bookings").get().details.includes("Ana"));
  assert.equal((await call("book", { method: "POST", data: person })).status, 409, "no double booking");
  assert.equal((await call("stripe", signed(paid(), "forged"))).status, 400);
  assert.equal((await call("booking/" + token())).body.status, "held");
  await call("stripe", signed(paid()));
  assert.equal((await call("booking/" + token())).body.status, "paid");
  await call("booking/" + token(), { method: "POST" });
  assert.equal((await call("booking/" + token(), { method: "POST" })).status, 409);
  assert.equal(refunds, 1);
  assert.equal((await call("booking/" + token())).body.status, "refunded");
  assert.equal((await call("menu")).body.slots.length, 1, "slot is free again");
});

test("bad input, other sites and unknown links are refused", async () => {
  const { env, call } = setup();
  env.SERVICE_ZIPS = "92103";
  assert.equal((await call("book", { method: "POST", data: person })).status, 400);
  assert.equal((await call("book", { method: "POST", data: { ...person, service: "__proto__" } })).status, 400);
  assert.equal((await call("book", { method: "POST", data: person, headers: { origin: "https://evil.test" } })).status, 403);
  assert.equal((await call("booking/abc")).status, 404);
});

test("a late payment for a retaken slot is refunded", async () => {
  const { env, call } = setup();
  refunds = 0;
  await call("book", { method: "POST", data: person });
  const first = paid(), firstToken = token();
  env.sql.prepare("UPDATE bookings SET hold_expires=0").run();
  assert.equal((await call("book", { method: "POST", data: person })).status, 201);
  await call("stripe", signed(first));
  assert.equal(refunds, 1);
  assert.equal((await call("booking/" + firstToken)).body.status, "refunded");
});

test("backing out of checkout frees the time", async () => {
  const { call } = setup();
  await call("book", { method: "POST", data: person });
  await call("booking/" + token(), { method: "POST" });
  assert.equal((await call("menu")).body.slots.length, 1);
});
