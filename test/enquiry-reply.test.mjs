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
globalThis.__LADFOX_TEST_MAIL = { async sendMail(m) { sent.push(m); } };
const drafts = [];
const sentDrafts = [];
globalThis.__LADFOX_TEST_DRAFTS = {
  async create(d) { drafts.push(d); },
  async sendIfThere({ to, messageId }) {
    const i = drafts.findIndex((d) => d.messageId === messageId);
    if (i < 0) return "gone";
    sentDrafts.push(drafts.splice(i, 1)[0]); return "sent";
  }
};

const lib = await import("../netlify/functions/enquiry-reply-lib.mjs");
const { sendDueReplies } = await import("../netlify/functions/enquiry-reply-send.mjs");
const auth = (await import("../netlify/functions/account-auth.mjs")).default;
const account = (await import("../netlify/functions/account.mjs")).default;
const { getDb } = await import("../netlify/functions/account-lib.mjs");

// UK times: December is GMT, so UTC == UK clock; July is BST (UTC+1).
const at = (iso) => new Date(iso);

test("greeting follows the UK clock", () => {
  const g = (iso) => lib.buildEnquiryReply({ name: "sarah jones", link: "https://ladfox.com/account?token=x", when: at(iso) });
  assert.match(g("2026-12-11T09:30:00Z").text, /^Good morning Sarah, thank you for getting in touch\./);
  assert.match(g("2026-12-11T14:00:00Z").text, /^Good afternoon Sarah, thank you/);
  assert.match(g("2026-12-11T17:59:00Z").text, /^Good afternoon Sarah/);
  assert.match(g("2026-12-11T18:00:00Z").text, /^Good evening Sarah, thank you/);
  assert.match(g("2026-12-11T20:15:00Z").text, /^Good evening Sarah, sorry it's so late, it's a crazy time of year for us! Thank you/);
  assert.equal(g("2026-12-11T22:59:00Z").overnight, false);
  const late = g("2026-12-11T23:05:00Z");
  assert.equal(late.overnight, true);
  assert.match(late.text, /^Good morning Sarah,/);
  assert.equal(g("2026-12-12T03:00:00Z").overnight, true);
  assert.equal(g("2026-12-12T07:11:00Z").overnight, true);
  assert.equal(g("2026-12-12T07:12:00Z").overnight, false);
  // summer time: 21:30 UTC is 22:30 in the UK (still evening, not overnight); 22:30 UTC is 23:30 UK
  assert.equal(g("2026-07-01T21:30:00Z").overnight, false);
  assert.equal(g("2026-07-01T22:30:00Z").overnight, true);
  assert.match(g("2026-12-11T14:00:00Z").text, /Kindest regards,\nLydia\n\nLADFOX https:\/\/ladfox.com\//);
  assert.match(g("2026-12-11T14:00:00Z").html, /<a href="https:\/\/ladfox.com\/account\?token=x">your dashboard<\/a> within 48 hours/);
});

test("what we promise depends on the stone they picked", () => {
  assert.equal(lib.stonePromise("Stone: Lab-grown diamond\nShape: Oval"), "take a look at some suitable diamonds");
  assert.equal(lib.stonePromise("Stone: Gemstone\nGemstone: Sapphire"), "take a look at some suitable sapphire options");
  assert.equal(lib.stonePromise("Stone: Gemstone\nGemstone: Not sure yet"), "put together a few gemstone options for you");
  assert.equal(lib.stonePromise("Stone: Not sure\nShape: Pear"), "put together a few diamond and gemstone options for you");
  assert.equal(lib.stonePromise("I'd love a big diamond"), "take a look at some suitable diamonds");
  assert.equal(lib.subjectFor("Engagement ring"), "Your Engagement Ring Enquiry");
  assert.equal(lib.subjectFor("Wedding band"), "Your Wedding Band Enquiry");
  assert.equal(lib.subjectFor(""), "Your Engagement Ring Enquiry");
});

const req = (url, method, body, headers = {}) => new Request("https://ladfox.com" + url, {
  method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined
});

test("a design request makes a Gmail draft from Lydia and sends no customer email", async () => {
  const r0 = await auth(req("/a", "POST", { action: "request", email: "amy@example.com", name: "Amy Lee" }));
  const cookie = (r0.headers.get("set-cookie") || "").split(";")[0];
  const before = sent.length;
  const r = await account(req("/x", "POST", { action: "request", title: "Oval halo", details: "Stone: Natural diamond\nShape: Oval\nStyle: Halo", ringType: "Engagement ring" }, { cookie }));
  assert.equal(r.status, 200);
  const d = drafts.at(-1);
  assert.equal(d.to, "amy@example.com");
  assert.equal(d.subject, "Your Engagement Ring Enquiry");
  assert.match(d.text, / Amy, /);
  assert.match(d.text, /some suitable diamonds/);
  assert.match(d.raw, /^From: LADFOX <hello@ladfox\.com>/m);
  assert.match(d.html, /gmail_signature/);
  assert.ok(sent.slice(before).every((m) => m.to !== "amy@example.com"), "no automatic email to the customer");
});

test("overnight replies are queued and sent at 7:12 only if the draft is still there", async () => {
  const db = await getDb();
  for (const { key } of (await db.list({ prefix: "enquiry-replies/" })).blobs) await db.delete(key); // the request test may have queued one, depending on the real clock
  const reply = lib.buildEnquiryReply({ name: "Bo", link: "https://ladfox.com/account", when: at("2026-12-11T23:30:00Z") });
  await lib.createGmailDraft({ to: "bo@example.com", ...reply, messageId: "<a@ladfox.com>" });
  await db.setJSON(lib.pendingKey("p1"), { to: "bo@example.com", messageId: "<a@ladfox.com>", sendAfter: "2026-12-11T23:30:00Z" });
  await db.setJSON(lib.pendingKey("p2"), { to: "cy@example.com", messageId: "<gone@ladfox.com>", sendAfter: "2026-12-11T23:40:00Z" });
  const results = await sendDueReplies(db, at("2026-12-12T07:12:00Z"));
  assert.deepEqual(results.sort((a, b) => a.to.localeCompare(b.to)), [{ to: "bo@example.com", result: "sent" }, { to: "cy@example.com", result: "gone" }]);
  assert.equal(sentDrafts.at(-1).to, "bo@example.com");
  assert.equal((await db.list({ prefix: "enquiry-replies/" })).blobs.length, 0, "queue cleared");
});
