import test from "node:test";
import assert from "node:assert/strict";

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

const sent = [];
globalThis.__LADFOX_TEST_MAIL = { async sendMail(message) { sent.push(message); } };
const drafts = [];
const sentDrafts = [];
globalThis.__LADFOX_TEST_DRAFTS = {
  async create(draft) { drafts.push(draft); },
  async sendIfThere({ messageId }) {
    const index = drafts.findIndex((draft) => draft.messageId === messageId);
    if (index < 0) return "gone";
    sentDrafts.push(drafts.splice(index, 1)[0]);
    return "sent";
  }
};

const { buildEnquiryConfirmation } = await import("../netlify/functions/enquiry-confirmation.mjs");
const { sendDueConfirmations } = await import("../netlify/functions/enquiry-confirmation-send.mjs");
const auth = (await import("../netlify/functions/account-auth.mjs")).default;
const account = (await import("../netlify/functions/account.mjs")).default;
const { getDb } = await import("../netlify/functions/account-lib.mjs");

test("the confirmation is a normal Lydia email with a dashboard link and no stone promise", () => {
  const message = buildEnquiryConfirmation({ name: "sarah jones", link: "https://ladfox.com/account?token=x", details: "Stone: Natural diamond" });
  assert.equal(message.subject, "Your design is waiting in your LADFOX dashboard");
  assert.match(message.text, /^Hi Sarah,/);
  assert.match(message.text, /design request is waiting for you in your private LADFOX dashboard/);
  assert.match(message.text, /Sign in to your dashboard: https:\/\/ladfox\.com\/account\?token=x/);
  assert.match(message.text, /Kindest regards,\nLydia/);
  assert.doesNotMatch(message.text, /suitable diamonds|diamond videos|within 48 hours/i);
  assert.match(message.html, /<a href="https:\/\/ladfox\.com\/account\?token=x">Sign in to your dashboard<\/a>/);
  assert.match(message.html, /gmail_signature/);
  assert.equal(buildEnquiryConfirmation({ link: "https://ladfox.com/account", when: new Date("2026-12-11T23:30:00Z") }).overnight, true);
  assert.equal(buildEnquiryConfirmation({ link: "https://ladfox.com/account", when: new Date("2026-12-12T07:12:00Z") }).overnight, false);
});

const req = (url, method, body, headers = {}) => new Request("https://ladfox.com" + url, {
  method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined
});

test("a design request sends the dashboard confirmation immediately and creates no delayed reply", async () => {
  globalThis.__LADFOX_TEST_NOW = new Date("2026-12-11T14:00:00Z");
  const r0 = await auth(req("/a", "POST", { action: "request", email: "amy@example.com", name: "Amy Lee" }));
  const cookie = (r0.headers.get("set-cookie") || "").split(";")[0];
  const before = sent.length;
  const r = await account(req("/x", "POST", { action: "request", title: "Oval halo", details: "Stone: Natural diamond\nShape: Oval\nStyle: Halo", ringType: "Engagement ring" }, { cookie }));
  assert.equal(r.status, 200);
  const customerEmails = sent.slice(before).filter((m) => m.to === "amy@example.com");
  assert.equal(customerEmails.length, 1);
  assert.equal(customerEmails[0].subject, "Your design is waiting in your LADFOX dashboard");
  assert.match(customerEmails[0].text, /Hi Amy,/);
  assert.match(customerEmails[0].text, /Kindest regards,\nLydia/);
  assert.doesNotMatch(customerEmails[0].text, /suitable diamonds|within 48 hours/i);
  const db = await getDb();
  assert.equal((await db.list({ prefix: "enquiry-replies/" })).blobs.length, 0);
});

test("a late-night dashboard confirmation waits and sends at 7:12 the next morning", async () => {
  const db = await getDb();
  const confirmation = buildEnquiryConfirmation({ name: "Bo", link: "https://ladfox.com/account?token=morning", when: new Date("2026-12-11T23:30:00Z") });
  const { createGmailDraft, pendingKey } = await import("../netlify/functions/enquiry-confirmation.mjs");
  await createGmailDraft({ to: "bo@example.com", ...confirmation, messageId: "<morning@ladfox.com>" });
  await db.setJSON(pendingKey("p1"), { to: "bo@example.com", messageId: "<morning@ladfox.com>", sendAfter: "2026-12-11T23:30:00Z" });
  const results = await sendDueConfirmations(db, new Date("2026-12-12T07:12:00Z"));
  assert.deepEqual(results, [{ to: "bo@example.com", result: "sent" }]);
  assert.equal(sentDrafts.at(-1).to, "bo@example.com");
  assert.match(sentDrafts.at(-1).text, /design request is waiting for you/);
  assert.match(sentDrafts.at(-1).text, /Kindest regards,\nLydia/);
  assert.doesNotMatch(sentDrafts.at(-1).text, /suitable diamonds|within 48 hours/i);
});
