import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { SALE_ENDS_AT, saleIsOn } from "./sale.mjs";

export const STAGES = [
  "Enquiry received",
  "Initial design created",
  "Payment received",
  "CAD in progress",
  "CAD approved",
  "In production",
  "Quality check",
  "Dispatched",
  "Delivered"
];

// Stage positions (keep in step with STAGES above and the list in account.html).
export const STAGE_PAID = 2;
export const STAGE_DESIGN = 3;
export const STAGE_DISPATCHED = 7;
export const STAGE_APPROVED = 4;

export const LOGIN_TTL_MS = 365 * 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const COOKIE_NAME = "lfx_session";

export const getDb = async () => {
  if (globalThis.__LADFOX_TEST_STORE) return globalThis.__LADFOX_TEST_STORE;
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "ladfox-accounts", consistency: "strong" });
};

export const sha = (value) => createHash("sha256").update(String(value)).digest("hex");
export const newToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const normaliseEmail = (value) => String(value || "").trim().toLowerCase();
export const validEmail = (value) => value.length <= 254 && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(value);
export const MIN_BUDGET_GBP = 1999;
// Budgets below the minimum (e.g. an old cached form sending "£999") are lifted to the minimum.
export const cleanBudget = (value) => {
  const text = clean(value, 80);
  const m = text.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  if (!m) return text;
  const n = Number(m[0]);
  return n > 0 && n < MIN_BUDGET_GBP ? "\u00a3" + MIN_BUDGET_GBP.toLocaleString("en-GB") : text;
};
export const clean = (value, max) => String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);

export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

export const siteUrl = (request) => {
  const configured = String(process.env.SITE_URL || "").trim();
  return new URL(configured || new URL(request.url).origin).origin;
};

export const readCookie = (request, name) => {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return "";
};

export const sessionCookie = (value, maxAgeSeconds) =>
  `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;

export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* Clickable links in customer messages: [label](https://...) or a bare https:// URL. Input is escaped first, so only https links ever become anchors. */
export const linkifyHtml = (value) => {
  const safe = escapeHtml(value);
  const a = (url, label) => `<a href="${url}" style="color:#dfe3ea;text-decoration:underline" target="_blank" rel="noopener noreferrer">${label}</a>`;
  return safe
    .replace(/\[([^\]\n]{1,200})\]\((https:\/\/[^\s)<>"']{4,500})\)/g, (_, label, url) => a(url, label))
    .replace(/(^|[\s>(])(https:\/\/[^\s<>"']{4,500})/g, (_, pre, url) => `${pre}${a(url, url)}`);
};

/* ---------- email: Google Workspace SMTP (preferred) or Resend ---------- */
const emailError = (message, code) => { const e = new Error(message); e.code = code; return e; };

/* A visitor who gives only a WhatsApp number gets an account under a placeholder address that can never receive mail. */
export const WA_ONLY_DOMAIN = "whatsapp.ladfox.invalid";
export const isWhatsAppOnly = (email) => String(email || "").toLowerCase().endsWith("@" + WA_ONLY_DOMAIN);

export const phoneDigits = (phone) => String(phone || "").replace(/\D/g, "");
export const suppressionEmailKey = (email) => `suppress/email/${sha(normaliseEmail(email))}`;
export const suppressionPhoneKey = (phone) => `suppress/phone/${sha(phoneDigits(phone))}`;

/* True when this email or phone has asked us to stop. The stored record is only a timestamp, keyed by a hash. */
export const isSuppressed = async (db, { email, phone } = {}) => {
  if (!db) return false;
  const address = normaliseEmail(email);
  if (validEmail(address)) {
    const row = await db.get(suppressionEmailKey(address), { type: "json" }).catch(() => null);
    if (row) return true;
  }
  const digits = phoneDigits(phone);
  if (digits.length >= 7) {
    const row = await db.get(suppressionPhoneKey(digits), { type: "json" }).catch(() => null);
    if (row) return true;
  }
  return false;
};

export const suppressContact = async (db, { email, phone }) => {
  const at = new Date().toISOString();
  const address = normaliseEmail(email);
  if (validEmail(address)) await db.setJSON(suppressionEmailKey(address), { at, kind: "email" });
  const digits = phoneDigits(phone);
  if (digits.length >= 7) await db.setJSON(suppressionPhoneKey(digits), { at, kind: "phone" });
  return at;
};

export const OPT_OUT_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const optOutKey = (token) => `optouts/${sha(token)}`;

/* A private link that can only stop contact for this customer. Opening it does not opt them out. */
export const createOptOutLink = async (request, email) => {
  const db = await getDb();
  const token = newToken();
  await db.setJSON(optOutKey(token), { email: normaliseEmail(email), exp: Date.now() + OPT_OUT_TTL_MS });
  return `${siteUrl(request)}/.netlify/functions/opt-out?token=${encodeURIComponent(token)}`;
};

/* Quiet hours (David, 20 Dec 2026): no automatic customer email between 22:00 and 07:00 UK time.
   A note marked hold: true (customer-notes.mjs, the first enquiry email) is queued instead and
   mail-queue-send.mjs sends it at 07:00 UK time. Sign-in and saved-design links are not held. */
export const ukHour = (date = new Date()) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(date));
export const isQuietHours = (date = new Date()) => { const h = ukHour(date); return h >= 22 || h < 7; };
export const MAIL_QUEUE = "mail-queue/";

export const sendEmail = async ({ to, subject, text, html, phone, hold = false } = {}) => {
  if (isWhatsAppOnly(to)) return; // nothing to send to: we talk to them on WhatsApp
  if (hold && isQuietHours(globalThis.__LADFOX_TEST_NOW || new Date())) {
    const store = globalThis.__LADFOX_TEST_STORE || await getDb();
    await store.setJSON(`${MAIL_QUEUE}${Date.now()}-${newToken(6)}`, { to, subject, text, html, phone, queuedAt: new Date().toISOString() });
    return { held: true };
  }
  try {
    const store = globalThis.__LADFOX_TEST_STORE || await getDb();
    if (await isSuppressed(store, { email: to, phone })) return;
  } catch { /* if the suppression check cannot run, mail continues */ }
  // customer emails carry the same sign-off in the plain-text copy as in the HTML one
  if (text && html && /Kindest regards/.test(html) && !/Kindest regards/.test(text)) text = `${text}\n\nKindest regards,\nLydia, LADFOX`;
  const smtpUser = String(process.env.SMTP_USER || "").trim();
  const smtpPass = String(process.env.SMTP_PASS || "").replace(/\s+/g, "");
  const resendKey = String(process.env.RESEND_API_KEY || "").trim();
  const replyTo = "hello@ladfox.com";

  if (smtpUser && smtpPass) {
    const from = String(process.env.EMAIL_FROM || "LADFOX <hello@ladfox.com>").trim();
    let transport = globalThis.__LADFOX_TEST_MAIL;
    if (!transport) {
      const mod = await import("nodemailer");
      const nodemailer = mod.default || mod;
      transport = nodemailer.createTransport({
        host: String(process.env.SMTP_HOST || "smtp.gmail.com").trim(),
        port: 465,
        secure: true,
        auth: { user: smtpUser, pass: smtpPass }
      });
    }
    await transport.sendMail({ from, to, subject, text, html, replyTo });
    return;
  }

  if (resendKey) {
    const from = String(process.env.EMAIL_FROM || "LADFOX <hello@ladfox.com>").trim();
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text, html, reply_to: replyTo })
    });
    if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}.`);
    return;
  }

  throw emailError("Email is not configured.", "email_not_configured");
};

/* Plain black layout: logo, text, buttons. No card, no borders. Used for customer-facing emails. */
const BLACK_IMG = "https://ladfox.com/Images/email-black.png";
const SIGN_OFF = `<p style="margin:22px 0 0">Kindest regards,<br>Lydia, LADFOX</p>`;
export const plainShell = (heading, bodyHtml, buttons, opts = {}) => `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><meta name="supported-color-schemes" content="dark light"></head>
<body style="margin:0;padding:0;background:#000000;font-family:Arial,Helvetica,sans-serif;color:#ffffff" bgcolor="#000000">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#000000" background="${BLACK_IMG}" style="background:#000000 url(${BLACK_IMG});background-color:#000000"><tr><td align="center" bgcolor="#000000" background="${BLACK_IMG}" style="padding:40px 22px 36px;background:#000000 url(${BLACK_IMG});background-color:#000000">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%">
<tr><td align="center" style="padding:0 0 34px"><img src="https://ladfox.com/Images/ladfox-email-logo.png" width="140" alt="LADFOX" style="display:block;border:0;height:auto;width:140px;max-width:60%"></td></tr>
${heading ? `<tr><td align="center" style="font-size:26px;line-height:1.3;font-weight:700;color:#ffffff;padding:0 0 14px">${escapeHtml(heading)}</td></tr>` : ""}
<tr><td align="center" style="font-size:17px;line-height:1.65;color:#d6d9df">${bodyHtml}${opts.noSign ? "" : SIGN_OFF}</td></tr>
${buttons ? `<tr><td align="center" style="padding:30px 0 0">${buttons}</td></tr>` : ""}
<tr><td align="center" style="font-size:12px;color:#8b9099;padding:44px 10px 0">LADFOX Ltd &middot; <a href="mailto:hello@ladfox.com" style="color:#8b9099;text-decoration:none">hello@ladfox.com</a></td></tr>
</table></td></tr></table></body></html>`;

export const emailShell = (heading, bodyHtml, buttonLabel, buttonUrl, opts = {}) => `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"></head>
<body style="margin:0;padding:0;background:#000000;font-family:Arial,Helvetica,sans-serif;color:#ffffff" bgcolor="#000000">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#000000" style="background:#000000"><tr><td align="center" style="padding:32px 14px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%">
<tr><td align="center" bgcolor="#000000" style="padding:6px 0 26px;background:#000000"><img src="https://ladfox.com/Images/Logo%20no%20background.png?v=3" width="150" alt="LADFOX" style="display:block;border:0;height:auto;width:150px;max-width:60%"></td></tr>
<tr><td bgcolor="#111113" style="background:#111113;border-radius:20px;padding:36px 30px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="font-size:26px;line-height:1.25;font-weight:700;color:#ffffff;padding:0 0 14px">${escapeHtml(heading)}</td></tr>
<tr><td align="center" style="font-size:16px;line-height:1.65;color:#d6d9df">${bodyHtml}${opts.noSign ? "" : SIGN_OFF}</td></tr>
${buttonUrl ? `<tr><td align="center" style="padding:30px 0 8px"><a href="${escapeHtml(buttonUrl)}" style="background:#dfe3ea;color:#0a0a0a;text-decoration:none;padding:16px 38px;border-radius:999px;font-size:16px;font-weight:700;display:inline-block">${escapeHtml(buttonLabel)}</a></td></tr>
${opts.hideLink ? "" : `<tr><td align="center" style="font-size:12px;line-height:1.5;color:#8b9099;padding:14px 0 0">Button not working? Copy this link into your browser:<br><a href="${escapeHtml(buttonUrl)}" style="color:#c8ccd4;word-break:break-all">${escapeHtml(buttonUrl)}</a></td></tr>`}` : ""}
${opts.extraHtml ? `<tr><td align="center" style="padding:22px 0 0">${opts.extraHtml}</td></tr>` : ""}
</table></td></tr>
<tr><td align="center" style="font-size:13px;line-height:1.7;color:#c8ccd4;padding:26px 10px 4px">&#10003; Lifetime warranty &nbsp;&nbsp; &#10003; Insured UK delivery &nbsp;&nbsp; &#10003; Free engraving</td></tr>
<tr><td align="center" style="font-size:14px;line-height:1.7;color:#d6d9df;padding:12px 10px 0">Questions? Message us on <a href="https://wa.me/447853362904" style="color:#ffffff;font-weight:600">WhatsApp</a> or reply to this email.</td></tr>
<tr><td align="center" style="font-size:12px;color:#8b9099;padding:20px 10px 0">LADFOX Ltd &middot; <a href="mailto:hello@ladfox.com" style="color:#8b9099">hello@ladfox.com</a></td></tr>
</table></td></tr></table></body></html>`;


/* Follow-up questions for the confirmation email, based on what the request form left out. */
const detailOf = (details, label) => { const m = String(details || "").match(new RegExp("^" + label + ":\\s*(.+)$", "mi")); return m ? m[1].trim() : ""; };
const STYLE_WORDS = /solitaire|halo|three[- ]?stone|trilogy|trilogie|pav[eé]|vintage|toi et moi|bezel|cluster|eternity/i;
const STONE_WORDS = /diamond|lab[- ]?grown|natural|moissanite|sapphire|emerald|ruby|morganite|aquamarine|tourmaline|opal|spinel|alexandrite|amethyst|topaz|garnet|peridot|tanzanite|agate|zircon|citrine|pearl|onyx|turquoise|jade/i;
const GEM_WORDS = /moissanite|sapphire|emerald|ruby|morganite|aquamarine|tourmaline|opal|spinel|alexandrite|amethyst|topaz|garnet|peridot|tanzanite|agate|zircon|citrine|pearl|onyx|turquoise|jade/i;
export const followUpQuestions = (details) => {
  const text = String(details || "").split("\n").filter((x) => !/^\s*[\w ]{1,24}:\s/.test(x) && !/^\[.*\]$/.test(x.trim())).join(" ");
  const style = detailOf(details, "Style"), stone = detailOf(details, "Stone"), shape = detailOf(details, "Shape");
  const out = [];
  if ((!shape || /^not sure$/i.test(shape)) && !/round|oval|emerald|cushion|pear|radiant|marquise|princess|heart|asscher/i.test(text)) {
    out.push("Is there a shape you are drawn to, such as round, oval, pear or emerald? If you are not sure, just tell us the look you love and we will suggest a few.");
  }
  if ((!style || /^not sure$/i.test(style)) && !STYLE_WORDS.test(text)) {
    out.push("Have you seen a ring you like? If so, please feel free to send us a picture or a link and we will take inspiration from it. Or, if you would rather, we are very happy to put together a fresh design for you from scratch.");
  }
  if (/^(lab )?gemstone$/i.test(stone)) {
    const gem = detailOf(details, "Gemstone");
    if (!(gem && !/^(other|not sure yet)$/i.test(gem)) && !GEM_WORDS.test(text)) out.push("If you have seen a particular stone, or a colour you love, tell us and we will take it from there. If you are not sure yet, describe the colour and feel you are after and we will suggest a few.");
  } else if ((!stone || /^not sure$/i.test(stone)) && !STONE_WORDS.test(text)) {
    out.push("Are you leaning towards a diamond or a gemstone? If it is a diamond, we can show you both lab-grown and natural options and talk you through the difference.");
  }
  return out;
};

/* ---------- Google Sheet logging (Apps Script web app) ---------- */
export const sheetEvent = async (payload) => {
  const url = String(process.env.GOOGLE_SHEET_WEBHOOK_URL || "").trim();
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ secret: String(process.env.GOOGLE_SHEET_SECRET || ""), createdAt: new Date().toISOString(), ...payload }),
      signal: AbortSignal.timeout(7000)
    });
    return res.ok;
  } catch (error) {
    console.error("sheet event failed", error.message);
    return false;
  }
};

/* ---------- data access ---------- */
export const customerKey = (email) => `customers/${sha(email)}`;
export const draftKey = (email) => `drafts/${sha(email)}`;
export const projectPrefix = (email) => `projects/${sha(email)}/`;

export const getCustomer = async (db, email) => db.get(customerKey(email), { type: "json" });

export const upsertCustomer = async (db, email, fields = {}) => {
  const existing = (await getCustomer(db, email)) || { email, createdAt: new Date().toISOString() };
  const next = { ...existing, email };
  for (const [k, v] of Object.entries(fields)) if (v) next[k] = v;
  await db.setJSON(customerKey(email), next);
  return next;
};

export const listProjects = async (db, email) => {
  const { blobs } = await db.list({ prefix: email ? projectPrefix(email) : "projects/" });
  const rows = await Promise.all(blobs.map((b) => db.get(b.key, { type: "json" })));
  return rows.filter(Boolean).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
};

export const saveProject = (db, project) => db.setJSON(`${projectPrefix(project.email)}${project.id}`, project);
export const loadProject = (db, email, id) => db.get(`${projectPrefix(email)}${id}`, { type: "json" });

export const cleanAttribution = (raw) => {
  const out = {};
  if (raw && typeof raw === "object") {
    for (const k of ["gclid", "gbraid", "wbraid", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"]) {
      const v = clean(raw[k], 200).replace(/[^\w.\-~%+:/ ]/g, "");
      if (v) out[k] = v;
    }
  }
  return out;
};

export const createProject = async (db, fields) => {
  const now = new Date().toISOString();
  const project = {
    id: newToken(9),
    email: fields.email,
    name: fields.name || "",
    type: fields.type || "design-request",
    title: clean(fields.title, 140) || "Your ring",
    details: clean(fields.details, 3000),
    ringType: clean(fields.ringType, 80),
    budget: cleanBudget(fields.budget),
    orderReference: clean(fields.orderReference, 80),
    attribution: cleanAttribution(fields.attribution),
    standard: fields.standard === true,
    ...(fields.sketchConfirmationRequired === true && fields.type === "design-request" ? { sketchConfirmationRequired: true, sketchContactChannel: fields.sketchContactChannel || "" } : {}),
    files: [],
    payments: [],
    amountTotal: Number.isFinite(fields.amountTotal) ? fields.amountTotal : null,
    stage: Number.isInteger(fields.stage) ? fields.stage : 0,
    estimate: "",
    createdAt: now,
    updatedAt: now,
    updates: [{ at: now, by: "ladfox", text: fields.firstUpdate || "We have received your enquiry and will be in touch shortly.", stage: Number.isInteger(fields.stage) ? fields.stage : 0 }]
  };
  await saveProject(db, project);
  return project;
};

/* What the customer sees as the ring's name. Design requests read "Kiera's engagement ring" (or
   "Your engagement ring"); the title typed in admin (e.g. "1ct pear white gold") stays admin-only.
   Shop orders keep their product name. */
const PIECE_RE = /engagement ring|wedding ring|wedding band|eternity ring|necklace|bracelet|earrings?|pendant|ring/i;
export const clientTitle = (p, c) => {
  if (!p || p.type === "order") return (p && p.title) || "Your ring";
  const piece = ((String(p.details || "").match(/^Piece:\s*(.+)$/mi) || [])[1] || "").trim();
  const kind = ((piece.match(PIECE_RE) || String(p.ringType || "").match(PIECE_RE) || String(p.title || "").match(PIECE_RE) || ["ring"])[0]).toLowerCase();
  const partner = c && typeof c === "object" && c.ringFor === "A loved one" ? String(c.ringName || "").trim() : "";
  return partner ? `${partner}\u2019s ${kind}` : `Your ${kind}`;
};

/* Only the email-confirmation link grants permission to confirm this specific enquiry. */
export const canConfirmSketch = (project, session, now = Date.now()) =>
  Boolean(project?.type === "design-request" && project.stage === 0 && project.sketchConfirmationRequired === true &&
    project.email === session?.email && session.sketchProjectId === project.id &&
    Number.isFinite(session.sketchLinkExpiresAt) && session.sketchLinkExpiresAt > now);

export const publicProject = (p, c) => ({
  id: p.id, type: p.type, title: clientTitle(p, c), details: p.details, ringType: p.ringType, budget: p.budget,
  orderReference: p.orderReference, standard: p.standard === true,
  ...(p.sketchConfirmationRequired || p.sketchConfirmedAt ? { sketchConfirmed: Boolean(p.sketchConfirmedAt) } : {}),
  files: p.files || [], payments: (p.payments || []).filter((x) => !(x.fromForm && x.status === "requested")).map(withPricing), amountTotal: p.amountTotal, stage: p.stage, estimate: p.estimate, trackingUrl: p.trackingUrl || "", videoUrl: p.videoUrl || "",
  videos: videosOf(p).map((v) => ({ id: v.id, name: v.name, type: v.type, size: v.size })),
  createdAt: p.createdAt, updatedAt: p.updatedAt, updates: p.updates,
  ...(p.formPrice ? { formPrice: p.formPrice } : {})
});

/* ---------- sessions ---------- */
export const getSession = async (db, request) => {
  const id = readCookie(request, COOKIE_NAME);
  if (!id || id.length > 100) return null;
  const record = await db.get(`sessions/${sha(id)}`, { type: "json" });
  if (!record || record.exp < Date.now()) return null;
  return record;
};

/* ---------- design files and payments ---------- */
export const FILE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_FILES_PER_PROJECT = 30;
/* A sale payment request holds its price until the sale ends (see sale.mjs); after that it reverts to the higher
   price (the sale price is 20% off it, whole pounds). One made after the sale has ended is charged as entered. */
export const wasPence = (pence) => Math.round(pence / 0.8 / 100) * 100;
export const paymentPricing = (pay, now = Date.now()) => {
  if (pay.applySale === false) return { sale: false, saleEndsAt: "", payPence: pay.amountPence, wasPence: pay.amountPence };
  const created = Date.parse(pay.createdAt);
  if (!Number.isFinite(created) || !saleIsOn(created)) return { sale: false, saleEndsAt: "", payPence: pay.amountPence, wasPence: pay.amountPence };
  const sale = saleIsOn(now);
  return { sale, saleEndsAt: SALE_ENDS_AT, payPence: sale ? pay.amountPence : wasPence(pay.amountPence), wasPence: wasPence(pay.amountPence) };
};
export const withPricing = (pay) => (pay.status === "paid" ? pay : { ...pay, ...paymentPricing(pay) });

export const VIDEO_CHUNK = 3 * 1024 * 1024;
export const VIDEO_MAX_CHUNKS = 20; // 60 MB
export const videoPrefix = (email, projectId, vid) => `videos/${sha(email)}/${projectId}/${vid}/`;
export const sniffVideo = (buf) => {
  if (buf.length > 12 && buf.slice(4, 8).toString("latin1") === "ftyp") return buf.slice(8, 12).toString("latin1").startsWith("qt") ? "video/quicktime" : "video/mp4";
  if (buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "video/webm";
  return "";
};
export const VIDEOS_MAX = 6;
export const videosOf = (p) => (Array.isArray(p.videos) ? p.videos : p.video ? [p.video] : []);
export const dropVideo = async (db, email, project, onlyId) => {
  const all = videosOf(project);
  for (const v of all) {
    if (onlyId && v.id !== onlyId) continue;
    const { blobs } = await db.list({ prefix: videoPrefix(email, project.id, v.id) });
    await Promise.all(blobs.map((b) => db.delete(b.key).catch(() => {})));
  }
  project.videos = onlyId ? all.filter((v) => v.id !== onlyId) : [];
  project.video = null;
};
export const fileKey = (email, projectId, fileId) => `files/${sha(email)}/${projectId}/${fileId}`;

// Checks the real bytes, not just the name or declared type the browser sent.
export const sniffType = (buf) => {
  if (buf.length > 4 && buf.slice(0, 4).toString("latin1") === "%PDF") return "application/pdf";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length > 12 && buf.slice(0, 4).toString("latin1") === "RIFF" && buf.slice(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return "";
};

export const PAYMENT_MIN_PENCE = 100;
export const PAYMENT_MAX_PENCE = 5_000_000;

export const getStripe = async () => {
  if (globalThis.__LADFOX_TEST_STRIPE) return globalThis.__LADFOX_TEST_STRIPE;
  const key = String(process.env.STRIPE_SECRET_KEY || "").trim();
  if (!key) return null;
  const { default: Stripe } = await import("stripe");
  return new Stripe(key);
};

/* A one-tap sign-in link for the button in customer emails: opens their account straight away on any device,
   and the visit shows in admin ("Last online" / sign-in count) so you can see they have read it. */
export const accountLink = async (request, email, { sketchProjectId = "", sketchSource = "email-link" } = {}) => {
  const plain = `${siteUrl(request)}/account`;
  try {
    const db = await getDb();
    const token = newToken();
    const exp = Date.now() + (sketchProjectId ? 30 : 90) * 24 * 60 * 60 * 1000;
    await db.setJSON(`logins/${sha(token)}`, { email, exp, reusable: true, ...(sketchProjectId ? { sketchProjectId, sketchSource } : {}) });
    return `${plain}?token=${encodeURIComponent(token)}`;
  } catch (e) { return plain; }
};

/* Sends a plain Lydia note (see customer-notes.mjs) with a one-tap sign-in link to their account.
   build(link) returns { subject, text, html }, or null for no email. */
export const emailCustomerNote = async (request, project, build) => {
  const link = await accountLink(request, project.email);
  const note = build(link);
  if (!note) return false;
  await sendEmail({ to: project.email, ...note });
  return true;
};

/* ---------- delayed "continue your design" follow-up ---------- */
export const FOLLOWUP_DELAY_MS = 30 * 60 * 1000;
export const followKey = (email) => `followups/${sha(email)}`;

export const recordLinkSent = async (db, email) => {
  try {
    const c = await getCustomer(db, email);
    if (!c) return;
    await db.setJSON(customerKey(email), { ...c, lastLinkSentAt: new Date().toISOString() });
  } catch (error) { console.error("link-sent record failed", error.message); }
};

/* ---------- who is on the site (read by the admin page) ---------- */
export const recordVisit = async (db, email, kind, method = "") => {
  try {
    const c = await getCustomer(db, email);
    if (!c) return;
    const now = Date.now(), iso = new Date(now).toISOString();
    const last = c.lastSeenAt ? Date.parse(c.lastSeenAt) : 0;
    if (kind === "login") {
      await db.setJSON(customerKey(email), { ...c, lastLoginAt: iso, lastLoginMethod: method || c.lastLoginMethod || "", linkLoginCount: (c.linkLoginCount || 0) + (method === "link" ? 1 : 0), lastSeenAt: iso, loginCount: (c.loginCount || 0) + 1, logins: [...(c.logins || []).slice(-19), iso] });
    } else if (now - last > 120000) {
      await db.setJSON(customerKey(email), { ...c, lastSeenAt: iso });
    }
  } catch (error) { console.error("visit record failed", error.message); }
};

/* ---------- move everything from one customer address to another ---------- */
// Moves projects with their files and videos (used by the admin merge and when an email sign-up
// started under a placeholder address). The old customer record is left for the caller to remove.
export const moveProjects = async (db, from, to, name = "") => {
  const now = new Date().toISOString();
  let moved = 0;
  for (const p of await listProjects(db, from)) {
    for (const f of p.files || []) {
      const buf = await db.get(fileKey(from, p.id, f.id), { type: "arrayBuffer" }).catch(() => null);
      if (buf) await db.set(fileKey(to, p.id, f.id), buf);
    }
    for (const v of videosOf(p)) {
      const { blobs } = await db.list({ prefix: videoPrefix(from, p.id, v.id) });
      for (const b of blobs) {
        const buf = await db.get(b.key, { type: "arrayBuffer" }).catch(() => null);
        if (buf) await db.set(videoPrefix(to, p.id, v.id) + b.key.slice(videoPrefix(from, p.id, v.id).length), buf);
      }
    }
    const oldFiles = (p.files || []).map((f) => fileKey(from, p.id, f.id));
    const oldVideoPrefixes = videosOf(p).map((v) => videoPrefix(from, p.id, v.id));
    p.email = to; p.name = name || p.name || ""; p.updatedAt = now;
    await saveProject(db, p);
    await db.delete(`${projectPrefix(from)}${p.id}`);
    for (const k of oldFiles) await db.delete(k).catch(() => {});
    for (const pre of oldVideoPrefixes) { const { blobs } = await db.list({ prefix: pre }); for (const b of blobs) await db.delete(b.key).catch(() => {}); }
    moved++;
  }
  return moved;
};
