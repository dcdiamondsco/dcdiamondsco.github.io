import { json, readJsonBody } from "./http.mjs";
import { validFollowupChoice, validFollowupProject } from "./followup-reply.mjs";
import { signInNote } from "./customer-notes.mjs";
import {
  getDb, sha, newToken, normaliseEmail, WA_ONLY_DOMAIN, validEmail, clean, siteUrl, sendEmail, plainShell, isSuppressed,
  upsertCustomer, getCustomer, sheetEvent, recordVisit, recordLinkSent, escapeHtml, sessionCookie, LOGIN_TTL_MS, FOLLOWUP_DELAY_MS, followKey, SESSION_TTL_MS, getSession, readCookie, COOKIE_NAME
} from "./account-lib.mjs";

const mainBtn = (label, url) => `<a href="${escapeHtml(url)}" style="display:inline-block;background:#dfe3ea;color:#0a0a0a;text-decoration:none;padding:16px 38px;border-radius:999px;font-size:16px;font-weight:700">${escapeHtml(label)}</a>`;
const emailShell = (heading, body, label, url) => plainShell(heading, body, mainBtn(label, url));

const GENERIC = { ok: true, message: "Welcome back. We have emailed you a sign-in link. It can take a minute, so please check your spam folder too." };

export default async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { Allow: "POST" });

  let body;
  try { body = await readJsonBody(request, 4000); } catch (e) { return json({ error: e.message }, 400); }

  const db = await getDb();

  if (body.action === "request") {
    let email = normaliseEmail(body.email);
    const waDigits = String(body.whatsapp || "").replace(/\D/g, "");
    const waOnly = !email && /^\d{9,15}$/.test(waDigits);
    // WhatsApp number but no email: a fresh account under a placeholder address (never matches an existing customer).
    if (waOnly) email = `wa-${waDigits}-${newToken().slice(0, 8).toLowerCase().replace(/[^a-z0-9]/g, "x")}@${WA_ONLY_DOMAIN}`;
    // Neither given (the start flow only asks who the ring is for and a name): a private account under a placeholder address.
    const anon = body.anonymous === true && !email && !waOnly;
    if (anon) email = `anon-${newToken().slice(0, 12).toLowerCase().replace(/[^a-z0-9]/g, "x")}@${WA_ONLY_DOMAIN}`;
    if (!validEmail(email)) return json({ error: waOnly ? "Please enter a valid WhatsApp number." : "Please enter a valid email address." }, 400);

    /* A brand-new email goes straight into its account (no inbox round-trip, so spam
       folders cannot block it). An email that already has an account still has to use the
       emailed link, so nobody can open someone else's orders by typing their address. */
    const alreadyCustomer = await getCustomer(db, email);
    const name = clean(body.name, 80);
    const whatsapp = String(body.whatsapp || "").replace(/[^\d+\s()-]/g, "").trim().slice(0, 20);
    const hasWhatsapp = /\d{6,}/.test(whatsapp.replace(/\D/g, ""));
    const replyProject = validFollowupProject(body.replyProject) && validFollowupChoice(body.followup) ? body.replyProject : "";
    if (replyProject && (!body.email || waOnly || anon)) return json({ error: "Please sign in with the email address on your enquiry." }, 400);
    const instant = !alreadyCustomer && !replyProject;

    const limitKey = `ratelimit/${sha(email)}`;
    const last = await db.get(limitKey, { type: "json" });
    if (last && Date.now() - last.at < 60_000) return json({ ok: true, message: "A link was sent a moment ago. Please check your inbox and spam folder, or wait a minute and try again." });
    await db.setJSON(limitKey, { at: Date.now() });

    if (!replyProject && (name || instant)) await upsertCustomer(db, email, { name });
    // A number typed under "Chat with us instantly on WhatsApp" is their consent to be messaged there.
    if (!replyProject && hasWhatsapp) await upsertCustomer(db, email, { phone: whatsapp, whatsapp: true, whatsappConsentAt: new Date().toISOString() });
    if (instant) await recordVisit(db, email, "login", "sign-up");
    /* Tell the owner straight away about a new sign-up that left a real way to reach them (placeholder/anonymous starts stay quiet). */
    if (instant && (!anon)) {
      try {
        const ownerTo = String(process.env.ADMIN_NOTIFY_EMAIL || "hello@ladfox.com").trim();
        const who = name || (waOnly ? "New customer" : email);
        const lines = [`Name: ${name || "not given"}`, waOnly ? `WhatsApp: ${whatsapp}` : `Email: ${email}`, hasWhatsapp && !waOnly ? `WhatsApp: ${whatsapp}` : ""].filter(Boolean);
        await sendEmail({
          to: ownerTo, subject: `New sign-up: ${who}`, text: lines.join("\n"),
          html: plainShell(`New sign-up: ${who}`, lines.map((l) => `<p style="margin:6px 0;color:#d6d9df;font-size:16px">${escapeHtml(l)}</p>`).join(""), mainBtn("Open admin", `${siteUrl(request)}/ladfox-admin`), { noSign: true })
        });
      } catch (error) { console.error("sign-up notification failed", error.message); }
    }
    if (instant) await sheetEvent({ type: "signup", email, name, whatsapp: hasWhatsapp ? whatsapp : "", intent: clean(body.intent, 20) || "login" });
    let instantHeaders = null;
    if (instant) {
      const sessionId = newToken();
      await db.setJSON(`sessions/${sha(sessionId)}`, { email, exp: Date.now() + SESSION_TTL_MS });
      instantHeaders = { "Set-Cookie": sessionCookie(sessionId, Math.floor(SESSION_TTL_MS / 1000)) };
    }

    /* New sign-ups get no email now. If they do not submit a request, a single follow-up with
       their access link goes out later (account-followup.mjs). */
    if (instantHeaders) {
      const kind = body.intent === "design" || body.intent === "price" || body.intent === "sketch" ? body.intent : "";
      await db.setJSON(followKey(email), { email, name, kind, due: Date.now() + FOLLOWUP_DELAY_MS, seen: Date.now() });
      return json({ ok: true, instant: true }, 200, instantHeaders);
    }

    if (await isSuppressed(db, { email, phone: whatsapp || alreadyCustomer?.phone })) return json(GENERIC);
    const token = newToken();
    await db.setJSON(`logins/${sha(token)}`, { email, exp: Date.now() + LOGIN_TTL_MS, ...(replyProject ? { followupSignIn: true } : {}) });
    const sketch = body.intent === "sketch";
    const startKind = body.intent === "design" || body.intent === "price" ? body.intent : "";
    const link = `${siteUrl(request)}/account?token=${encodeURIComponent(token)}${sketch ? "&new=1" : ""}${startKind ? `&start=${startKind}` : ""}${body.type === "other" ? "&type=other" : ""}${replyProject ? "&" + new URLSearchParams({ replyProject, followup: body.followup }) : ""}`;

    try {
      await sendEmail({
        to: email,
        phone: whatsapp || alreadyCustomer?.phone,
        ...signInNote({ name: name || alreadyCustomer?.name, link, kind: startKind ? "start" : sketch ? "sketch" : "" })
      });
    } catch (error) {
      console.error("sign-in email failed", error.message);
      if (instantHeaders) return json({ ok: true, instant: true }, 200, instantHeaders);
      if (error.code === "email_not_configured") return json({ error: "Sign-in email is not set up yet. Please contact hello@ladfox.com." }, 503);
      return json({ error: "We could not send the email just now. Please try again." }, 502);
    }
    if (!instantHeaders) await recordLinkSent(db, email);
    if (instantHeaders) return json({ ok: true, instant: true }, 200, instantHeaders);
    return json(GENERIC);
  }

  if (body.action === "verify") {
    const token = clean(body.token, 100);
    if (!token) return json({ error: "Missing sign-in link." }, 400);
    const key = `logins/${sha(token)}`;
    const record = await db.get(key, { type: "json" });
    if (!record) return json({ error: "This sign-in link has already been used or is not valid. Please request a new one." }, 400);
    if (!record.reusable) await db.delete(key);
    if (record.exp < Date.now()) return json({ error: "This sign-in link has expired. Please request a new one." }, 400);

    const customer = await upsertCustomer(db, record.email, {});
    if (!record.followupSignIn) await recordVisit(db, record.email, "login", "link");
    const sessionId = newToken();
    const sketchProof = record.sketchProjectId ? { sketchProjectId: record.sketchProjectId, sketchLinkExpiresAt: record.exp, sketchSource: record.sketchSource } : {};
    await db.setJSON(`sessions/${sha(sessionId)}`, { email: record.email, exp: Date.now() + SESSION_TTL_MS, ...sketchProof });
    return json({ ok: true, name: customer.name || "" }, 200, {
      "Set-Cookie": sessionCookie(sessionId, Math.floor(SESSION_TTL_MS / 1000))
    });
  }

  if (body.action === "logout") {
    const session = await getSession(db, request);
    const id = readCookie(request, COOKIE_NAME);
    if (session && id) await db.delete(`sessions/${sha(id)}`);
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
  }

  return json({ error: "Unknown action." }, 400);
};
