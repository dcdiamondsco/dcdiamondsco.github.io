import test from "node:test";
import assert from "node:assert/strict";
import optOut from "../netlify/functions/opt-out.mjs";
import account from "../netlify/functions/account.mjs";
import auth from "../netlify/functions/account-auth.mjs";
import admin from "../netlify/functions/admin.mjs";
import saveProgress from "../netlify/functions/save-progress.mjs";
import { nudgeQuietEnquiries, sendQueuedFollowUps } from "../netlify/functions/account-followup.mjs";
import { sha, upsertCustomer, createProject, loadProject, createOptOutLink, suppressContact, suppressionEmailKey, sendEmail, isSuppressed } from "../netlify/functions/account-lib.mjs";

const values = new Map();
const db = {
  get: async (key, o) => {
    const v = values.get(key);
    if (v === undefined) return null;
    return o?.type === "json" ? structuredClone(v) : v;
  },
  setJSON: async (key, value) => { values.set(key, structuredClone(value)); },
  set: async (key, value) => { values.set(key, value); },
  delete: async (key) => { values.delete(key); },
  list: async ({ prefix }) => ({ blobs: [...values.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) })
};
// Daytime clock: customer emails triggered 22:00-07:00 UK time are held until 07:00.
globalThis.__LADFOX_TEST_NOW = new Date("2026-12-11T12:00:00Z");
globalThis.__LADFOX_TEST_STORE = db;
const mail = [];
globalThis.__LADFOX_TEST_MAIL = { sendMail: async (message) => { mail.push(message); } };

const settings = {
  SMTP_USER: "test", SMTP_PASS: "test", ADMIN_NOTIFY_EMAIL: "owner@example.test",
  EMAIL_FROM: "LADFOX <hello@example.test>", ADMIN_PASSWORD: "local-test-only",
  SITE_URL: "https://ladfox.example", TELEGRAM_BOT_TOKEN: "bot", TELEGRAM_CHAT_IDS: "100",
  GOOGLE_SHEET_WEBHOOK_URL: ""
};
const previous = Object.fromEntries(Object.keys(settings).map((k) => [k, process.env[k]]));
Object.assign(process.env, settings);

const telegram = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).includes("api.telegram.org")) {
    telegram.push(JSON.parse(init.body).text);
    return Response.json({ ok: true });
  }
  return realFetch(url, init);
};

const req = (name, body, extra = {}) => new Request("https://ladfox.example/.netlify/functions/" + name, {
  method: body ? "POST" : "GET",
  headers: { "Content-Type": "application/json", ...extra },
  body: body ? JSON.stringify(body) : undefined
});

test("opening an opt-out link does not opt anyone out; confirming does, hides them, and alerts David", async () => {
  const email = "sarah.jones@example.test";
  await upsertCustomer(db, email, { name: "Sarah Jones", phone: "+447911000111" });
  const project = await createProject(db, { email, name: "Sarah Jones", type: "design-request", title: "Oval", details: "Please show a pear diamond option." });
  const link = await createOptOutLink(req("opt-out"), email);
  const token = new URL(link).searchParams.get("token");
  const before = mail.length;
  const viewed = await optOut(new Request(link));
  assert.equal(viewed.status, 200);
  assert.match(await viewed.text(), /Stop contacting me/);
  assert.equal(await isSuppressed(db, { email }), false);
  assert.equal(telegram.length, 0);

  const done = await optOut(req("opt-out", { token, email: "other@example.test" }));
  assert.equal(done.status, 200);
  assert.match(await done.text(), /You won't hear from us again about this enquiry\. If you change your mind, just message us\./);
  assert.equal(await isSuppressed(db, { email }), true);
  assert.equal(await isSuppressed(db, { phone: "+447911000111" }), true);
  assert.equal(await isSuppressed(db, { email: "other@example.test" }), false);
  const stored = await db.get(suppressionEmailKey(email), { type: "json" });
  assert.equal(JSON.stringify(stored).includes(email), false);
  assert.ok(await loadProject(db, email, project.id), "the enquiry is kept");
  assert.deepEqual(telegram, ["Sarah opted out of contact and has been removed from the dashboard."]);
  assert.equal(mail.slice(before).some((m) => m.to === "owner@example.test" || m.to === email), false);

  const listed = await admin(req("admin", undefined, { Authorization: "Bearer local-test-only" }));
  const data = await listed.json();
  assert.equal(data.projects.some((p) => p.email === email), false);
  assert.equal(data.customers.some((c) => c.email === email), false);
  const hidden = await admin(req("admin", { action: "login-link", email }, { Authorization: "Bearer local-test-only" }));
  assert.equal(hidden.status, 404);
});

test("a later enquiry from a suppressed email or phone is hidden and not emailed", async () => {
  await upsertCustomer(db, "kept@example.test", { name: "Kept Customer" });
  await createProject(db, { email: "kept@example.test", type: "design-request", title: "Visible ring", details: "A visible enquiry for the control customer." });
  const session = "suppressed-session";
  await db.setJSON("sessions/" + sha(session), { email: "sarah.jones@example.test", exp: Date.now() + 60_000 });
  const before = mail.length;
  const again = await account(req("account", {
    action: "request", contactMode: "email", contactEmail: "sarah.jones@example.test",
    title: "Second ring", details: "Another pear diamond please.", ringType: "Engagement ring"
  }, { cookie: "lfx_session=" + session }));
  assert.equal(again.status, 200);
  assert.equal(mail.slice(before).some((m) => m.to === "sarah.jones@example.test" || m.to === "owner@example.test"), false);
  const listed = await (await admin(req("admin", undefined, { Authorization: "Bearer local-test-only" }))).json();
  assert.equal(listed.projects.some((p) => p.email === "sarah.jones@example.test"), false);
  assert.equal(listed.projects.some((p) => p.email === "kept@example.test"), true);

  await suppressContact(db, { phone: "+447911000222" });
  await upsertCustomer(db, "new-phone@example.test", { name: "Pat Phone", phone: "+447911000222" });
  await db.setJSON("sessions/" + sha("phone-session"), { email: "new-phone@example.test", exp: Date.now() + 60_000 });
  const phoneMail = mail.length;
  const phoneReq = await account(req("account", {
    action: "request", contactMode: "email", contactEmail: "new-phone@example.test", phone: "+447911000222",
    title: "Phone ring", details: "Please use the same phone number.", ringType: "Engagement ring"
  }, { cookie: "lfx_session=phone-session" }));
  assert.equal(phoneReq.status, 200);
  assert.equal(mail.slice(phoneMail).some((m) => m.to === "new-phone@example.test"), false);
  const afterPhone = await (await admin(req("admin", undefined, { Authorization: "Bearer local-test-only" }))).json();
  assert.equal(afterPhone.projects.some((p) => p.email === "new-phone@example.test"), false);
  assert.equal(afterPhone.customers.some((c) => c.email === "new-phone@example.test"), false);
});

test("automatic customer emails are not sent once a contact is suppressed", async () => {
  const before = mail.length;
  await sendEmail({ to: "sarah.jones@example.test", subject: "Should not send", text: "no", html: "<p>no</p>" });
  await sendEmail({ to: "open@example.test", subject: "Should send", text: "yes", html: "<p>yes</p>" });
  assert.equal(mail.slice(before).some((m) => m.to === "sarah.jones@example.test"), false);
  assert.equal(mail.slice(before).some((m) => m.to === "open@example.test"), true);

  const quiet = "quiet@example.test";
  const loud = "loud@example.test";
  await upsertCustomer(db, quiet, { name: "Quiet" });
  await upsertCustomer(db, loud, { name: "Loud" });
  const old = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();
  await createProject(db, { email: quiet, type: "design-request", title: "Quiet ring", details: "A quiet enquiry that should not be nudged.", createdAt: old });
  await createProject(db, { email: loud, type: "design-request", title: "Loud ring", details: "A loud enquiry that can still be nudged.", createdAt: old });
  const projects = await db.list({ prefix: "projects/" });
  for (const blob of projects.blobs) {
    const row = await db.get(blob.key, { type: "json" });
    if (row && (row.email === quiet || row.email === loud)) {
      row.createdAt = old;
      await db.setJSON(blob.key, row);
    }
  }
  await suppressContact(db, { email: quiet });
  const nudgeBefore = mail.length;
  await nudgeQuietEnquiries(db);
  const nudged = mail.slice(nudgeBefore);
  assert.equal(nudged.some((m) => m.to === quiet), false);
  assert.equal(nudged.some((m) => m.to === loud), true);

  await suppressContact(db, { email: "silent@example.test" });
  await db.setJSON("followups/open-person", { email: "open@example.test", name: "Open", due: Date.now() - 1000, seen: 0 });
  await db.setJSON("followups/silent-person", { email: "silent@example.test", name: "Silent", due: Date.now() - 1000, seen: 0 });
  const queueBefore = mail.length;
  await sendQueuedFollowUps(db);
  const queued = mail.slice(queueBefore);
  assert.equal(queued.some((m) => m.to === "silent@example.test"), false);
  assert.equal(queued.some((m) => m.to === "open@example.test"), true);

  await upsertCustomer(db, "returning@example.test", { name: "Returning" });
  await suppressContact(db, { email: "returning@example.test" });
  const authBefore = mail.length;
  const signIn = await auth(req("account-auth", { action: "request", email: "returning@example.test" }));
  assert.equal(signIn.status, 200);
  assert.equal(mail.slice(authBefore).some((m) => m.to === "returning@example.test"), false);

  const progressBefore = mail.length;
  const saved = await saveProgress(req("save-progress", {
    action: "complete", email: "returning@example.test", name: "Returning", answers: { phone: "+447911000111", ring_metal: "Platinum" }
  }));
  assert.equal(saved.status, 200);
  assert.equal(mail.slice(progressBefore).some((m) => m.to === "returning@example.test"), false);
});

test.after(() => {
  globalThis.fetch = realFetch;
  delete globalThis.__LADFOX_TEST_STORE;
  delete globalThis.__LADFOX_TEST_MAIL;
  for (const [k, v] of Object.entries(previous)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});
