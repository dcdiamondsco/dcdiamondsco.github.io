import test from "node:test";
import assert from "node:assert/strict";

const mem = new Map();
// Daytime clock: customer emails triggered 22:00-07:00 UK time are held until 07:00.
globalThis.__LADFOX_TEST_NOW = new Date("2026-12-11T12:00:00Z");
globalThis.__LADFOX_TEST_STORE = {
  async get(k, o) {
    const v = mem.get(k); if (v === undefined) return null;
    if (o?.type === "json") return JSON.parse(v);
    if (o?.type === "arrayBuffer") { const b = Buffer.from(v); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
    return v;
  },
  async set(k, v) { mem.set(k, Buffer.isBuffer(v) ? Buffer.from(v) : String(v)); },
  async setJSON(k, v) { mem.set(k, JSON.stringify(v)); },
  async delete(k) { mem.delete(k); },
  async list({ prefix = "" } = {}) { return { blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; }
};
process.env.SMTP_USER = "david@ladfox.com";
process.env.SMTP_PASS = "abcd efgh ijkl mnop";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.SITE_URL = "https://ladfox.com";

const sent = [];
globalThis.__LADFOX_TEST_MAIL = { async sendMail(m) { sent.push({ body: { ...m, to: [m.to] } }); } };

const admin = (await import("../netlify/functions/admin.mjs")).default;
const lib = await import("../netlify/functions/account-lib.mjs");
const A = { authorization: "Bearer correct-horse-battery" };
const post = (b) => admin(new Request("https://ladfox.com/x", { method: "POST", headers: { "content-type": "application/json", ...A }, body: JSON.stringify(b) }));
const get = async () => (await admin(new Request("https://ladfox.com/x", { method: "GET", headers: A }))).json();

test("Change customer details updates the customer, their projects and the dashboard data", async () => {
  const anon = "anon-abc@whatsapp.ladfox.invalid";
  const db = globalThis.__LADFOX_TEST_STORE;
  await lib.upsertCustomer(db, anon, {});
  const pr = await lib.createProject(db, { email: anon, name: "", title: "Engagement ring", details: "Old", type: "design-request" });
  const r = await post({ action: "update-customer", email: anon, name: "Poppy Smith", partner: "Poppy", projectId: pr.id, title: "Vintage marquise", details: "New details" });
  assert.equal(r.status, 200);
  const d = await get();
  const c = d.customers.find((x) => x.email === anon);
  assert.equal(c.name, "Poppy Smith"); assert.equal(c.ringFor, "A loved one"); assert.equal(c.ringName, "Poppy");
  const p = d.projects.find((x) => x.id === pr.id);
  assert.equal(p.name, "Poppy Smith"); assert.equal(p.title, "Vintage marquise"); assert.equal(p.details, "New details");
});

test("Merge moves projects to the other customer and removes the duplicate", async () => {
  const db = globalThis.__LADFOX_TEST_STORE;
  const from = "anon-dup@whatsapp.ladfox.invalid", to = "mark@example.com";
  await lib.upsertCustomer(db, to, { name: "Mark Hutchinson" });
  await lib.upsertCustomer(db, from, {});
  const pr = await lib.createProject(db, { email: from, name: "", title: "Sapphire ring", details: "x" });
  const r = await post({ action: "merge-customer", from, to });
  assert.equal((await r.json()).moved, 1);
  const d = await get();
  assert.ok(!d.customers.some((x) => x.email === from));
  const p = d.projects.find((x) => x.id === pr.id);
  assert.equal(p.email, to); assert.equal(p.name, "Mark Hutchinson");
  assert.equal((await lib.listProjects(db, from)).length, 0);
});
