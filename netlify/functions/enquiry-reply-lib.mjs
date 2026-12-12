import { escapeHtml, isWhatsAppOnly } from "./account-lib.mjs";

/* The reply to a new enquiry is no longer sent automatically (David, 11 Dec 2026).
   It is written as a normal-looking Gmail draft that David reads and sends himself.
   Enquiries between 11pm and 7:12am get a "Good morning" draft straight away, and the
   scheduled enquiry-reply-send function sends it at 7:12am if it is still in Drafts. */

export const SEND_HOUR = 7, SEND_MINUTE = 12;
export const pendingKey = (id) => `enquiry-replies/${id}`;

/* Hour and minute on the clock in the UK, whatever the server's own time zone. */
export const ukClock = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
  return { hour: get("hour"), minute: get("minute") };
};

/* 11pm up to 7:12am is "too late": the reply waits for the morning. */
export const isOvernight = (date = new Date()) => {
  const { hour, minute } = ukClock(date);
  return hour >= 23 || hour < SEND_HOUR || (hour === SEND_HOUR && minute < SEND_MINUTE);
};

export const greetingFor = (date = new Date()) => {
  if (isOvernight(date)) return { greet: "Good morning", late: false };
  const { hour } = ukClock(date);
  if (hour < 12) return { greet: "Good morning", late: false };
  if (hour < 18) return { greet: "Good afternoon", late: false };
  if (hour < 20) return { greet: "Good evening", late: false };
  return { greet: "Good evening", late: true };
};

const firstName = (name) => {
  const f = String(name || "").trim().split(/\s+/)[0] || "";
  return f ? f.charAt(0).toUpperCase() + f.slice(1) : "";
};

const detailOf = (details, label) => { const m = String(details || "").match(new RegExp("^" + label + ":\\s*(.+)$", "mi")); return m ? m[1].trim() : ""; };

/* What we promise to look at, from what they picked for the stone. Someone who has not chosen yet gets options to choose from. */
export const stonePromise = (details) => {
  const stone = detailOf(details, "Stone"), gem = detailOf(details, "Gemstone");
  const free = String(details || "").split("\n").filter((x) => !/^\s*[\w ]{1,24}:\s/.test(x)).join(" ");
  if (/diamond/i.test(stone)) return "take a look at some suitable diamonds";
  if (/^gemstone$/i.test(stone)) {
    if (gem && !/^(other|not sure yet)$/i.test(gem)) return `take a look at some suitable ${gem.toLowerCase()} options`;
    return "put together a few gemstone options for you";
  }
  if (/diamond/i.test(free)) return "take a look at some suitable diamonds";
  return "put together a few diamond and gemstone options for you";
};

const TYPE_SUBJECT = { "engagement ring": "Engagement Ring", "wedding band": "Wedding Band", "other ring": "Ring", necklace: "Necklace", bracelet: "Bracelet", earrings: "Earrings", pendant: "Pendant", "something else": "" };
export const subjectFor = (ringType) => {
  const key = String(ringType || "").trim().toLowerCase();
  const word = key in TYPE_SUBJECT ? TYPE_SUBJECT[key] : "Engagement Ring";
  return word ? `Your ${word} Enquiry` : "Your LADFOX Enquiry";
};

export const buildEnquiryReply = ({ name, link, ringType, details, when = new Date() }) => {
  const { greet, late } = greetingFor(when);
  const who = firstName(name);
  const opener = `${greet}${who ? ` ${who}` : ""}`;
  const first = late
    ? `${opener}, sorry it's so late, it's a crazy time of year for us! Thank you for getting in touch.`
    : `${opener}, thank you for getting in touch.`;
  const second = `I'll ${stonePromise(details)} and get an initial sketch uploaded to your dashboard within 48 hours.`;
  const text = `${first}\n\n${second.replace("your dashboard", `your dashboard (${link})`)}\n\nKindest regards,\nLydia\n\n${SIGNATURE_TEXT}`;
  const secondHtml = escapeHtml(second).replace("your dashboard", `<a href="${escapeHtml(link)}">your dashboard</a>`);
  const html = `<div dir="ltr">${escapeHtml(first)}<br><br>${secondHtml}<br><br>Kindest regards,<br>Lydia</div>${SIGNATURE_HTML}`;
  return { subject: subjectFor(ringType), text, html, overnight: isOvernight(when) };
};

/* ---------- Gmail over IMAP, using the same Google Workspace login as the SMTP mail ---------- */
const login = () => ({
  user: String(process.env.SMTP_USER || "").trim(),
  pass: String(process.env.SMTP_PASS || "").replace(/\s+/g, "")
});
const mailbox = () => { const f = String(process.env.EMAIL_FROM || "hello@ladfox.com"); return (f.match(/<([^>]+)>/) || [, f])[1].trim(); };
/* Sent from hello@ladfox.com under the same name as David's own Gmail replies; signed by Lydia in the body. */
const fromAddress = () => String(process.env.DRAFT_FROM || "LADFOX <hello@ladfox.com>").trim();

/* hello@ladfox.com's Gmail signature (logo, Instagram, WhatsApp), copied from a reply sent from Gmail on 10 Dec 2026.
   Gmail only adds the signature when you compose in Gmail, so a draft made by the site has to carry it itself. */
const SIG_IMG = "https://ci3.googleusercontent.com/mail-sig/";
export const SIGNATURE_HTML = `<div><br></div><div class="gmail_signature" data-smartmail="gmail_signature"><div dir="ltr"><a href="https://ladfox.com/" style="color:rgb(17,85,204)" target="_blank"><img width="117" height="53" alt="." src="${SIG_IMG}AIorK4x_dSBccbW3KKp8AbtWweAtmgDXBDwILwKj5ekmxPnyGM30Igr0E7aokPnkrrv_GPuprnrgT-PqVBwo" style="margin-right:0px"></a><a style="color:rgb(17,85,204)"> </a><a href="https://www.instagram.com/ladfox_london/" style="color:rgb(17,85,204)" target="_blank"><img width="53" height="53" alt="https://www.instagram.com/ladfox_london/" src="${SIG_IMG}AIorK4y_3wM7LnriZiMtU5lwN0ypg0lu0Pcw0CS749_GW1UqYQMuvN7D264CqxGUaxFQTIRAjaXagVGvuohe" style="margin-right:0px"></a> <a href="https://wa.me/447853362904" style="color:rgb(17,85,204)" target="_blank"><img width="53" height="53" alt="https://wa.me/447853362904" src="${SIG_IMG}AIorK4wDRGiu4mddthC46xZb4_mU6RvZubP6EfLw5lkO8CXo74DauUIuBxACng_OhsvjYNpRoY3kJU17_A8S" style="margin-right:0px"></a></div></div>`;
const SIGNATURE_TEXT = "LADFOX https://ladfox.com/\nInstagram https://www.instagram.com/ladfox_london/\nWhatsApp https://wa.me/447853362904";

const openImap = async () => {
  const { user, pass } = login();
  if (!user || !pass) throw new Error("Email is not configured.");
  const { ImapFlow } = await import("imapflow");
  const client = new ImapFlow({ host: String(process.env.IMAP_HOST || "imap.gmail.com").trim(), port: 993, secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  return client;
};

const draftsPath = async (client) => {
  const boxes = await client.list();
  const box = boxes.find((b) => b.specialUse === "\\Drafts") || boxes.find((b) => /drafts$/i.test(b.path));
  if (!box) throw new Error("Could not find the Gmail Drafts folder.");
  return box.path;
};

const rawMessage = async ({ to, subject, text, html, messageId }) => {
  const { default: MailComposer } = await import("nodemailer/lib/mail-composer/index.js");
  return new MailComposer({ from: fromAddress(), to, replyTo: "hello@ladfox.com", subject, text, html, messageId }).compile().build();
};

/* Puts a draft in the Gmail Drafts folder. Returns its Message-ID so it can be found again later. */
export const createGmailDraft = async ({ to, subject, text, html, messageId }) => {
  if (isWhatsAppOnly(to)) return null;
  const raw = await rawMessage({ to, subject, text, html, messageId });
  const test = globalThis.__LADFOX_TEST_DRAFTS;
  if (test) { await test.create({ to, subject, text, html, messageId, raw: raw.toString() }); return messageId; }
  const client = await openImap();
  try {
    await client.append(await draftsPath(client), raw, ["\\Draft", "\\Seen"]);
    return messageId;
  } finally {
    await client.logout().catch(() => {});
  }
};

/* At 7:12am: if our draft is still in Drafts (David has not sent, edited or deleted it), send it and remove the draft.
   Returns "sent" or "gone". */
export const sendDraftIfStillThere = async ({ to, messageId }) => {
  const test = globalThis.__LADFOX_TEST_DRAFTS;
  if (test) return test.sendIfThere({ to, messageId });
  const client = await openImap();
  try {
    const lock = await client.getMailboxLock(await draftsPath(client));
    try {
      const uids = await client.search({ header: { "message-id": messageId } }, { uid: true });
      if (!uids || !uids.length) return "gone";
      const msg = await client.fetchOne(String(uids[0]), { source: true }, { uid: true });
      const { user, pass } = login();
      const mod = await import("nodemailer");
      const nodemailer = mod.default || mod;
      const transport = nodemailer.createTransport({ host: String(process.env.SMTP_HOST || "smtp.gmail.com").trim(), port: 465, secure: true, auth: { user, pass } });
      await transport.sendMail({ envelope: { from: mailbox(), to: [to] }, raw: msg.source });
      await client.messageDelete(uids, { uid: true });
      return "sent";
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
};
