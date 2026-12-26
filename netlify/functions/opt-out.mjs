import { getDb, getCustomer, optOutKey, isSuppressed, suppressContact, normaliseEmail, clean } from "./account-lib.mjs";
import { sendTelegram } from "./telegram.mjs";

const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="margin:0;background:#000;color:#fff;font-family:Arial,Helvetica,sans-serif"><main style="max-width:32rem;margin:0 auto;padding:48px 20px"><h1 style="font-size:1.6rem;line-height:1.3">${title}</h1>${body}</main></body></html>`, {
  status,
  headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" }
});

const firstName = (name) => {
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  if (!first || first.includes("@")) return "";
  return first.charAt(0).toUpperCase() + first.slice(1);
};

const loadToken = async (db, token) => {
  const value = clean(token, 200);
  if (!value) return null;
  const record = await db.get(optOutKey(value), { type: "json" }).catch(() => null);
  if (!record || !record.email || !Number.isFinite(record.exp) || record.exp < Date.now()) return null;
  return record;
};

const readToken = async (request) => {
  const type = (request.headers.get("content-type") || "").toLowerCase();
  if (type.includes("application/json")) {
    const body = await request.json().catch(() => ({}));
    return String(body?.token || "");
  }
  if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
    const form = await request.formData();
    return String(form.get("token") || "");
  }
  return "";
};

const confirmHtml = (token) => {
  const safe = String(token).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return `<p>Press the button below to confirm. This stops LADFOX emailing you about this enquiry.</p><form method="POST"><input type="hidden" name="token" value="${safe}"><button type="submit" style="margin-top:18px;padding:14px 22px;border:0;border-radius:999px;background:#fff;color:#000;font-weight:700;cursor:pointer">Stop contacting me</button></form>`;
};

const SUCCESS = "You won't hear from us again about this enquiry. If you change your mind, just message us.";

export default async (request) => {
  const db = await getDb();
  if (request.method === "GET") {
    const token = new URL(request.url).searchParams.get("token") || "";
    const record = await loadToken(db, token);
    if (!record) return page("This link is not valid", "<p>This link is not valid or has expired.</p>", 400);
    return page("Stop contacting you about this enquiry?", confirmHtml(token));
  }
  if (request.method !== "POST") return page("This link is not valid", "<p>This link is not valid or has expired.</p>", 405);

  const record = await loadToken(db, await readToken(request));
  if (!record) return page("This link is not valid", "<p>This link is not valid or has expired.</p>", 400);

  const email = normaliseEmail(record.email);
  const customer = await getCustomer(db, email).catch(() => null);
  const phone = customer?.phone || "";
  const already = await isSuppressed(db, { email, phone });
  await suppressContact(db, { email, phone });
  if (!already) {
    const who = firstName(customer?.name);
    await sendTelegram(`${who || "A customer"} opted out of contact and has been removed from the dashboard.`);
  }
  return page("You're opted out", `<p>${SUCCESS}</p>`);
};
