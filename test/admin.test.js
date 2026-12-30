import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { makeEnv, signed, caller } from "./helpers.js";

test("owner adds times, sees bookings, finishes jobs and refunds", async () => {
  let session, down = true;
  globalThis.fetch = async (u, o) => {
    if (String(u).endsWith("/refunds")) return down ? new Response("", { status: 500 }) : Response.json({});
    session = o.body; return Response.json({ url: "https://checkout.stripe.test/x" });
  };
  const env = makeEnv(), call = caller(worker, env), auth = { authorization: "Bearer admintoken" };
  assert.equal((await call("admin")).status, 401);
  const add = times => call("admin/slots", { method: "POST", headers: auth, data: { date: "2099-02-01", times } });
  assert.equal((await add(["09:00", "11:00"])).body.added, 2);
  assert.equal((await add(["09:00"])).body.added, 0, "no duplicate times");
  assert.equal((await add(["25:00"])).status, 400);

  const slot = (await call("menu")).body.slots[0].id;
  await call("book", { method: "POST", data: { service: "yard", slot, name: "Ana", email: "a@b.co", phone: "1", street: "1 Main", zip: "92101" } });
  await call("stripe", signed({ type: "checkout.session.completed", data: { object: { client_reference_id: session.get("client_reference_id"),
    payment_status: "paid", amount_total: 1500, currency: "usd", payment_intent: "pi_2" } } }));
  const list = async () => (await call("admin", { headers: auth })).body;
  const [b] = (await list()).bookings;
  assert.equal(b.name, "Ana");
  await call("admin/slots/" + slot, { method: "DELETE", headers: auth });
  assert.equal(env.sql.prepare("SELECT COUNT(*) n FROM slots").get().n, 2, "booked times can't be removed");

  const cancel = () => call(`admin/booking/${b.id}/cancel`, { method: "POST", headers: auth });
  await cancel();
  assert.equal((await list()).bookings[0].status, "refund_due", "failed refunds stay visible");
  down = false; await cancel();
  assert.equal((await list()).bookings.length, 0);
});
