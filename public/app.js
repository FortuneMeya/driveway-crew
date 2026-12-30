const app = document.getElementById("app"), msg = document.getElementById("msg");
// User text is only ever added as text, never as HTML.
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k != null && k !== false)); return n;
}
const money = c => "$" + c / 100;
const when = s => new Date(s).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
async function api(path, method = "GET", data, headers = {}) {
  const r = await fetch("/api/" + path, { method, headers: { ...(data && { "content-type": "application/json" }), ...headers }, body: data && JSON.stringify(data) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j;
}
const run = fn => async (...a) => { try { msg.textContent = ""; await fn(...a); } catch (e) { msg.textContent = e.message; } };
const button = (label, fn, quiet) => el("button", { type: "button", className: quiet ? "quiet" : "", onclick: run(fn) }, label);
const field = (label, name, props = {}, tag = "input") => el("label", {}, label, el(tag, { name, required: true, ...props }));
const radio = (name, value, label) => el("label", { className: "pick" }, el("input", { type: "radio", name, value, required: true }), el("span", {}, label));

async function home() {
  const d = await api("menu");
  const form = el("form", {},
    el("fieldset", {}, el("legend", {}, "1. What do you need?"),
      ...Object.entries(d.services).map(([k, s]) => radio("service", k, `${s.name}: ${money(s.price)} (${money(s.deposit)} deposit now)`))),
    el("fieldset", {}, el("legend", {}, "2. Pick a time"),
      ...(d.slots.length ? d.slots.map(s => radio("slot", s.id, when(s.starts))) : [el("p", {}, "No open times right now. Check back soon.")])),
    el("fieldset", {}, el("legend", {}, "3. Where and who"),
      field("Name", "name", { maxLength: 60, autocomplete: "name" }), field("Email", "email", { type: "email", autocomplete: "email" }),
      field("Phone", "phone", { type: "tel", maxLength: 20, autocomplete: "tel" }), field("Street address", "street", { maxLength: 100, autocomplete: "street-address" }),
      field("ZIP", "zip", { pattern: "\\d{5}", inputMode: "numeric", autocomplete: "postal-code" }),
      field("Notes (gate, parking...)", "notes", { required: false, maxLength: 300 }, "textarea")));
  const pay = el("button", { disabled: !d.slots.length }, "Book and pay deposit");
  form.append(pay, el("p", {}, el("small", {}, "Free cancellation up to 24 hours before. The rest is due when the job is done. Keep the page you return to after paying: it is your booking link.")));
  form.onsubmit = run(async e => {
    e.preventDefault(); pay.disabled = true;
    try { location.href = (await api("book", "POST", Object.fromEntries(new FormData(form)))).url; }
    finally { pay.disabled = false; }
  });
  app.replaceChildren(el("h1", {}, "Chores done. Pick a time."), el("p", {}, "Local help for your driveway, bins and yard."), form);
}

function calendarFile(b) {
  const t = b.starts.replace(/[-:]/g, "") + "00";
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:driveway-crew", "BEGIN:VEVENT", `UID:${t}@driveway-crew`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`, `DTSTART:${t}`, "DURATION:PT1H", `SUMMARY:${b.service}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = el("a", { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: "booking.ics" });
  a.click(); URL.revokeObjectURL(a.href);
}
const STATUS = { held: "Waiting for payment", paid: "Confirmed", done: "Completed", refund_due: "Cancelled, refund pending", refunded: "Cancelled and refunded", expired: "Not booked: this time was released" };
async function booking(token) {
  const b = await api("booking/" + token);
  app.replaceChildren(el("h1", {}, STATUS[b.status] || b.status),
    el("div", { className: "box" }, el("p", {}, `${b.name}: ${b.service}`), el("p", {}, when(b.starts)),
      b.status === "paid" && el("p", {}, `Due when done: ${money(b.balance)}`), el("small", {}, "Bookmark this page. It is your private booking link.")),
    b.status === "held" && button("Check payment again", () => booking(token)),
    b.status === "held" && button("Release this time", async () => { await api("booking/" + token, "POST", {}); location.hash = "#/"; }, true),
    b.status === "paid" && button("Add to calendar", () => calendarFile(b)),
    b.cancellable && button("Cancel booking", async () => { if (confirm("Cancel and refund the deposit?")) { await api("booking/" + token, "POST", {}); await booking(token); } }, true),
    el("p", {}, el("a", { href: "#/" }, "Book another job")));
}

function admin() {
  let auth;
  const out = el("div", {});
  const load = async () => {
    const d = await api("admin", "GET", null, auth);
    const add = el("form", { className: "box" }, el("h2", {}, "Add open times"), field("Date", "date", { type: "date" }),
      field("Times (24-hour, comma separated)", "times", { value: "09:00, 11:00, 14:00" }), el("button", {}, "Add times"));
    add.onsubmit = run(async e => {
      e.preventDefault();
      const f = new FormData(add);
      await api("admin/slots", "POST", { date: f.get("date"), times: f.get("times").split(",").map(t => t.trim()) }, auth);
      await load();
    });
    const act = (b, action) => async () => {
      if (action === "cancel" && !confirm("Cancel and refund this deposit?")) return;
      await api(`admin/booking/${b.id}/${action}`, "POST", {}, auth); await load();
    };
    out.replaceChildren(el("h2", {}, `Jobs (${d.bookings.length})`),
      ...d.bookings.map(b => el("div", { className: "box" }, el("strong", {}, `${when(b.starts)}: ${b.service} (${b.status})`),
        el("p", {}, `${b.name}, ${b.phone}, ${b.email}`), el("p", {}, `${b.street} ${b.zip}`), b.notes && el("p", {}, b.notes),
        b.status === "paid" && button("Mark done", act(b, "done")),
        b.status !== "done" && button(b.status === "paid" ? "Cancel and refund" : "Retry refund", act(b, "cancel"), true))),
      add, el("h2", {}, "Open times"),
      ...d.slots.map(s => el("p", {}, when(s.starts) + " ", button("Remove", async () => { await api("admin/slots/" + s.id, "DELETE", null, auth); await load(); }, true))));
  };
  const login = el("form", { className: "box" }, field("Admin token", "token", { type: "password" }), el("button", {}, "Open dashboard"));
  login.onsubmit = run(async e => { e.preventDefault(); auth = { authorization: "Bearer " + new FormData(login).get("token") }; await load(); login.remove(); });
  app.replaceChildren(el("h1", {}, "Owner dashboard"), login, out);
}

const route = run(async () => {
  const [, page, id] = location.hash.split("/");
  if (page === "booking") await booking(id);
  else if (page === "admin") admin();
  else await home();
});
addEventListener("hashchange", route); route();
