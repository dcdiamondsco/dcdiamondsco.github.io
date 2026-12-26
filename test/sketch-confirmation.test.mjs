import test from "node:test";
import assert from "node:assert/strict";
import account from "../netlify/functions/account.mjs";
import auth from "../netlify/functions/account-auth.mjs";
import admin from "../netlify/functions/admin.mjs";
import oldSchedule, { sendDueReplies } from "../netlify/functions/enquiry-reply-send.mjs";
import { sha, upsertCustomer, accountLink, createProject, loadProject } from "../netlify/functions/account-lib.mjs";

const base = "https://ladfox.example";
function req(name, body, extra = {}) {
  return new Request(base + "/.netlify/functions/" + name, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...extra },
    body: body ? JSON.stringify(body) : undefined
  });
}

test("a new enquiry gets one dashboard email; only explicit confirmation makes it ready", async (t) => {
  const values = new Map();
  const db = {
    get: async (key) => structuredClone(values.get(key) ?? null),
    setJSON: async (key, value) => { values.set(key, structuredClone(value)); },
    delete: async (key) => values.delete(key),
    list: async ({ prefix }) => ({ blobs: [...values.keys()].filter((k) => k.startsWith(prefix)).map(key => ({ key })) })
  };
  const mail = [];
  const settings = {
    SMTP_USER: "test", SMTP_PASS: "test", ADMIN_NOTIFY_EMAIL: "owner@example.test",
    EMAIL_FROM: "LADFOX <hello@example.test>", ADMIN_PASSWORD: "local-test-only",
    SITE_URL: base, GOOGLE_SHEET_WEBHOOK_URL: "", TELEGRAM_BOT_TOKEN: "", TELEGRAM_CHAT_IDS: ""
  };
  const previous = Object.fromEntries(Object.keys(settings).map(k => [k, process.env[k]]));
  Object.assign(process.env, settings);
  globalThis.__LADFOX_TEST_STORE = db;
  globalThis.__LADFOX_TEST_MAIL = { sendMail: async (message) => { mail.push(message); } };
  t.after(() => {
    delete globalThis.__LADFOX_TEST_STORE;
    delete globalThis.__LADFOX_TEST_MAIL;
    for (const [k,v] of Object.entries(previous)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });

  const email = "customer@example.test";
  await upsertCustomer(db, email, { name: "Test Customer" });
  await db.setJSON("sessions/" + sha("form-session"), { email, exp: Date.now() + 60000 });
  const form = { cookie: "lfx_session=form-session" };
  const formBody = { action: "request", contactMode: "email", contactEmail: email, title: "Test ring", details: "Please show a pear diamond option.", ringType: "Engagement ring" };
  const response = await account(req("account", formBody, form));
  assert.equal(response.status, 200);
  const { project, confirmationChannel } = await response.json();
  assert.equal(confirmationChannel, "email");
  assert.equal(project.sketchConfirmed, false);
  assert.equal(mail.filter(m => m.to === email).length, 1);
  const customerMail = mail.find(m => m.to === email);
  assert.equal(customerMail.subject, "Your LADFOX design");
  assert.match(customerMail.text, /Once you confirm, I'll take a look at some suitable diamonds and get an initial sketch uploaded to your dashboard \(https:\/\/.+\) within 48 hours\./);
  assert.match(customerMail.text, /You can just reply to this email if that's easier\./);
  assert.match(customerMail.text, /Kindest regards,\nLydia/);
  assert.match(customerMail.text, /Stop contacting me about this enquiry: https:\/\//);
  assert.match(customerMail.html, /<a href="https:\/\/[^"]+\?token=[^"]+">your dashboard<\/a>/);
  assert.doesNotMatch(customerMail.html, /Open my dashboard|Lifetime warranty/);
  assert.doesNotMatch(customerMail.text, /I'll take a look at some suitable diamonds and get an initial sketch uploaded to your dashboard within 48 hours\.(?! You can)/);
  assert.equal((await account(req("account", formBody, form))).status, 200);
  assert.equal(mail.filter(m => m.to === email).length, 1);

  const confirm = { action: "confirm-sketch", id: project.id };
  assert.equal((await account(req("account", confirm, form))).status, 403);
  const verify = async (url) => {
    const token = new URL(url).searchParams.get("token");
    const r = await auth(req("account-auth", { action: "verify", token }));
    assert.equal(r.status, 200);
    return { cookie: r.headers.get("set-cookie").split(";")[0] };
  };
  const normal = await verify(await accountLink(req("account"), email));
  assert.equal((await account(req("account", confirm, normal))).status, 403);

  const link = customerMail.text.match(/https:\/\/[^\s]+\?token=[A-Za-z0-9_-]+/)[0];
  const customer = await verify(link);
  const visit = await (await account(req("account", undefined, customer))).json();
  assert.equal(visit.projects[0].canConfirmSketch, true);
  assert.equal(visit.projects[0].sketchConfirmed, false);
  assert.equal((await loadProject(db, email, project.id)).sketchConfirmedAt, undefined);
  const other = await createProject(db, { email, type: "design-request", title: "Other design", sketchConfirmationRequired: true });
  assert.equal((await account(req("account", { ...confirm, id: other.id }, customer))).status, 403);
  const done = await account(req("account", confirm, customer));
  assert.equal(done.status, 200);
  assert.equal((await done.json()).project.sketchConfirmed, true);
  const at = (await loadProject(db, email, project.id)).sketchConfirmedAt;
  assert.equal((await account(req("account", confirm, customer))).status, 200);
  assert.equal((await loadProject(db, email, project.id)).sketchConfirmedAt, at);
  assert.equal((await loadProject(db, email, project.id)).sketchConfirmedBy, "email-link");

  const mark = { action: "set-sketch-ready", email, id: other.id, ready: true };
  const adminHeaders = { Authorization: "Bearer local-test-only" };
  assert.equal((await admin(req("admin", mark, adminHeaders))).status, 200);
  assert.equal((await loadProject(db, email, other.id)).sketchConfirmedBy, "manual");
  assert.equal((await admin(req("admin", { ...mark, ready: false }, adminHeaders))).status, 200);
  assert.equal((await loadProject(db, email, other.id)).sketchConfirmedAt, "");
  const waEmail = "wa-test@whatsapp.ladfox.invalid";
  await upsertCustomer(db, waEmail, { name: "WhatsApp Customer", phone: "+447000000001" });
  await db.setJSON("sessions/" + sha("wa-form-session"), { email: waEmail, exp: Date.now() + 60000 });
  const wa = await account(req("account", { ...formBody, contactMode: "whatsapp", contactEmail: "", phone: "+447000000001", title: "WhatsApp ring" }, { cookie: "lfx_session=wa-form-session" }));
  assert.equal(wa.status, 200);
  const waData = await wa.json();
  assert.equal(waData.confirmationChannel, "whatsapp");
  assert.equal(mail.filter(m => m.to === waEmail).length, 0);
  const owner = mail.find(m => m.to === settings.ADMIN_NOTIFY_EMAIL && m.text.includes("Dashboard confirmation link:"));
  assert.ok(owner);
  const linkFromAdmin = await admin(req("admin", { action: "login-link", email: waEmail, sketchProjectId: waData.project.id }, adminHeaders));
  assert.equal(linkFromAdmin.status, 200);
  const waSession = await verify((await linkFromAdmin.json()).url);
  assert.equal((await loadProject(db, waEmail, waData.project.id)).sketchConfirmedAt, undefined);
  assert.equal((await account(req("account", { action: "confirm-sketch", id: waData.project.id }, waSession))).status, 200);
  assert.equal((await loadProject(db, waEmail, waData.project.id)).sketchConfirmedBy, "shared-link");
  assert.equal((await oldSchedule()).status, 204);
  assert.deepEqual(await sendDueReplies(db), []);
  assert.equal(mail.filter(m => m.to === email).length, 1);
});
