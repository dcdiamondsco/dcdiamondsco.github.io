import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formQuote, ladderPrice, FORM_PRICE_LADDER, FORM_STYLE_ADDONS, FORM_METAL_ADDONS, FORM_SALE_ENDS_AT } from "../netlify/functions/form-pricing.mjs";

const mem = new Map();
globalThis.__LADFOX_TEST_STORE = {
  async get(k, o) { const v = mem.get(k); if (v === undefined) return null; return o?.type === "json" ? JSON.parse(v) : v; },
  async set(k, v) { mem.set(k, String(v)); },
  async setJSON(k, v) { mem.set(k, JSON.stringify(v)); },
  async delete(k) { mem.delete(k); },
  async list({ prefix = "" } = {}) { return { blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; }
};
process.env.SMTP_USER = "david@ladfox.com";
process.env.SMTP_PASS = "abcd efgh ijkl mnop";
process.env.SITE_URL = "https://ladfox.com";
globalThis.__LADFOX_TEST_MAIL = { async sendMail() {} };
globalThis.__LADFOX_TEST_DRAFTS = { drafts: [], async create() {}, async sendIfThere() { return "gone"; } };

// The form's slider notches.
const SIZES = []; for (let v = 3; v <= 30; v++) SIZES.push(v / 10); for (let v = 3.5; v <= 10; v += 0.5) SIZES.push(v);

test("the ladder starts at £1,999 on the smallest stone, then the agreed points", () => {
  assert.equal(ladderPrice(0.3), 1999);
  assert.equal(ladderPrice(1), 2099);
  assert.equal(ladderPrice(1.5), 2299);
  assert.equal(ladderPrice(2), 2599);
  assert.equal(ladderPrice(3), 2795);
  assert.equal(ladderPrice(5), 3999);
  assert.equal(ladderPrice(4), 3399);
  assert.equal(ladderPrice(9.5), 6699);
});

test("every notch moves the price up, never below £1,999", () => {
  let last = 0;
  for (const c of SIZES.filter((s) => s < 10)) {
    const q = formQuote({ carat: c, stone: "Lab-grown diamond", type: "Engagement ring" });
    assert.ok(q.priced, `${c}ct is priced`);
    assert.ok(q.priceGbp >= 1999);
    if (!FORM_PRICE_LADDER.some(([lc]) => Math.abs(lc - c) < 1e-9)) assert.equal(q.priceGbp % 10, 9, "in-between notches end in 9");
    if (c > 0.3) assert.ok(q.priceGbp > last, `${c}ct is dearer than the notch before`);
    assert.equal(q.wasGbp, Math.round(q.priceGbp / 0.8), "was price is a true 20% off");
    last = q.priceGbp;
  }
  assert.equal(formQuote({ carat: 0.3 }).wasGbp, 2499);
});

test("natural, gemstone, 10ct+ and non-rings get a personal quote but can still start the design", () => {
  for (const q of [formQuote({ carat: 1, stone: "Natural diamond" }), formQuote({ carat: 1, stone: "Gemstone" }), formQuote({ carat: 10 }), formQuote({ carat: 1, type: "Necklace" }), formQuote({ carat: "" })]) {
    assert.equal(q.priced, false);
  }
  assert.equal(formQuote({ carat: 1, stone: "Not sure" }).priced, true, "not sure is shown the lab-grown price");
  assert.equal(formQuote({ carat: 1.5, stone: "Lab gemstone" }).priceGbp, formQuote({ carat: 1.5, stone: "Lab-grown diamond" }).priceGbp, "lab gemstones match lab diamonds");
});

test("pave band +£200, three-stone, halo and hidden halo +£350 each, was price still a true 20% off", () => {
  const pave = formQuote({ carat: 1, styles: "Classic solitaire, Pave band" });
  assert.equal(pave.priceGbp, 2299);
  const trio = formQuote({ carat: 1, styles: "Three-stone, Pave band" });
  assert.equal(trio.priceGbp, 2649);
  assert.equal(trio.wasGbp, Math.round(2649 / 0.8));
  assert.equal(formQuote({ carat: 1, styles: "Hidden halo" }).priceGbp, 2449);
  assert.equal(formQuote({ carat: 1, styles: "Three-stone, Halo" }).priceGbp, 2799, "three-stone and halo stack");
  assert.equal(formQuote({ carat: 1, styles: "Halo" }).priceGbp, 2449);
  assert.equal(formQuote({ carat: 1, styles: "Halo, Hidden halo" }).priceGbp, 2799, "halo and hidden halo both count");
  assert.equal(formQuote({ carat: 1, styles: "Vintage" }).priceGbp, 2099);
  assert.equal(formQuote({ carat: 1, metal: "Platinum" }).priceGbp, 2349, "platinum +£250");
  assert.equal(formQuote({ carat: 1, metal: "Rose gold" }).priceGbp, 2099);
});

test("the 20% off ends at midnight on New Year's Eve, then the full price is charged", () => {
  const before = formQuote({ carat: 1, now: new Date("2026-12-31T23:59:59Z") });
  assert.equal(before.saleActive, true);
  assert.equal(before.priceGbp, 2099);
  const after = formQuote({ carat: 1, now: new Date("2027-01-01T00:00:00Z") });
  assert.equal(after.saleActive, false);
  assert.equal(after.priceGbp, Math.round(2099 / 0.8));
  assert.equal(after.wasGbp, null);
});

test("the account page shows the same ladder as the server", () => {
  const html = readFileSync(new URL("../account.html", import.meta.url), "utf8");
  const ladder = JSON.parse(html.match(/const FORM_PRICE_LADDER = (\[[^;]+\]);/)[1]);
  assert.deepEqual(ladder, FORM_PRICE_LADDER.map((p) => [...p]));
  assert.equal(html.match(/const FORM_SALE_ENDS_AT = "([^"]+)";/)[1], FORM_SALE_ENDS_AT);
  assert.deepEqual(JSON.parse(html.match(/const FORM_METAL_ADDONS = (\{[^}]+\});/)[1]), { ...FORM_METAL_ADDONS });
  assert.deepEqual(JSON.parse(html.match(/const FORM_STYLE_ADDONS = (\[.+?\]);\r?\n/)[1]), JSON.parse(JSON.stringify(FORM_STYLE_ADDONS)));
});

test("request stores the server's price; ordering the design is free and marks it ready to sketch", async () => {
  const auth = (await import("../netlify/functions/account-auth.mjs")).default;
  const account = (await import("../netlify/functions/account.mjs")).default;
  const req = (body, headers = {}) => new Request("https://ladfox.com/x", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  let r = await auth(req({ action: "request", email: "price@example.com", name: "Pat" }));
  const cookie = r.headers.get("set-cookie").split(";")[0];

  r = await account(req({ action: "request", title: "Oval solitaire", details: "Stone: Lab-grown diamond\nSize: 1.5ct", contactMode: "email", contactEmail: "price@example.com", carat: 1.5, stone: "Lab-grown diamond", pieceType: "Engagement ring", priceGbp: 1 }, { cookie }));
  assert.equal(r.status, 200);
  const project = (await r.json()).project;
  assert.equal(project.formPrice.priceGbp, 2299, "browser-sent prices are ignored");

  globalThis.__LADFOX_TEST_STRIPE = { checkout: { sessions: { create: async () => { throw new Error("ordering must not open a checkout"); } } } };
  const load = () => JSON.parse([...mem.entries()].find(([k, v]) => k.includes(project.id) && v.includes('"formPrice"'))[1]);
  r = await account(req({ action: "order-design", id: project.id }, { cookie }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).project.sketchConfirmed, true);
  const first = load();
  assert.equal(first.sketchConfirmedBy, "order-button");
  assert.equal((first.payments || []).length, 0);
  await account(req({ action: "order-design", id: project.id }, { cookie }));
  assert.equal(load().updates.length, first.updates.length, "pressing again changes nothing");
  assert.equal((await account(req({ action: "order-design", id: "nope" }, { cookie }))).status, 404);

  r = await account(req({ action: "request", title: "Natural pear", details: "Stone: Natural diamond\nSize: 2.0ct", contactMode: "email", contactEmail: "price@example.com", carat: 2, stone: "Natural diamond", pieceType: "Engagement ring" }, { cookie }));
  const natural = (await r.json()).project;
  assert.equal(natural.formPrice.priced, false);
  assert.equal((await account(req({ action: "order-design", id: natural.id }, { cookie }))).status, 200);
  delete globalThis.__LADFOX_TEST_STRIPE;
});
