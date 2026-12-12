import { escapeHtml, isWhatsAppOnly } from "./account-lib.mjs";

export const SEND_HOUR = 7, SEND_MINUTE = 12;
export const pendingKey = (id) => `enquiry-replies/${id}`;

export const ukClock = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { hour: get("hour"), minute: get("minute") };
};

export const isOvernight = (date = new Date()) => {
  const { hour, minute } = ukClock(date);
  return hour >= 23 || hour < SEND_HOUR || (hour === SEND_HOUR && minute < SEND_MINUTE);
};

const firstName = (name) => {
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
};

const SIG_IMG = "https://ci3.googleusercontent.com/mail-sig/";
export const SIGNATURE_HTML = `<div><br></div><div class="gmail_signature" data-smartmail="gmail_signature"><div dir="ltr"><a href="https://ladfox.com/" style="color:rgb(17,85,204)" target="_blank"><img width="117" height="53" alt="LADFOX" src="${SIG_IMG}AIorK4x_dSBccbW3KKp8AbtWweAtmgDXBDwILwKj5ekmxPnyGM30Igr0E7aokPnkrrv_GPuprnrgT-PqVBwo" style="margin-right:0px"></a><a style="color:rgb(17,85,204)"> </a><a href="https://www.instagram.com/ladfox_london/" style="color:rgb(17,85,204)" target="_blank"><img width="53" height="53" alt="Instagram" src="${SIG_IMG}AIorK4y_3wM7LnriZiMtU5lwN0ypg0lu0Pcw0CS749_GW1UqYQMuvN7D264CqxGUaxFQTIRAjaXagVGvuohe" style="margin-right:0px"></a> <a href="https://wa.me/447853362904" style="color:rgb(17,85,204)" target="_blank"><img width="53" height="53" alt="WhatsApp" src="${SIG_IMG}AIorK4wDRGiu4mddthC46xZb4_mU6RvZubP6EfLw5lkO8CXo74DauUIuBxACng_OhsvjYNpRoY3kJU17_A8S" style="margin-right:0px"></a></div></div>`;
const SIGNATURE_TEXT = "LADFOX https://ladfox.com/\nInstagram https://www.instagram.com/ladfox_london/\nWhatsApp https://wa.me/447853362904";

export const buildEnquiryConfirmation = ({ name, link, when = new Date() }) => {
  const who = firstName(name);
  const hello = `Hi${who ? ` ${who}` : ""},`;
  const message = "Thank you for your enquiry. Your design request is waiting for you in your private LADFOX dashboard. Sign in below to see it and follow its progress.";
  const personal = "I'll be in touch personally when I have something to show you.";
  const safeLink = escapeHtml(link);
  return {
    subject: "Your design is waiting in your LADFOX dashboard",
    text: `${hello}\n\n${message}\n\nSign in to your dashboard: ${link}\n\n${personal}\n\nKindest regards,\nLydia\n\n${SIGNATURE_TEXT}`,
    html: `<div dir="ltr">${escapeHtml(hello)}<br><br>${escapeHtml(message)}<br><br><a href="${safeLink}">Sign in to your dashboard</a><br><br>${escapeHtml(personal)}<br><br>Kindest regards,<br>Lydia</div>${SIGNATURE_HTML}`,
    overnight: isOvernight(when)
  };
};

const login = () => ({
  user: String(process.env.SMTP_USER || "").trim(),
  pass: String(process.env.SMTP_PASS || "").replace(/\s+/g, "")
});
const mailbox = () => { const from = String(process.env.EMAIL_FROM || "hello@ladfox.com"); return (from.match(/<([^>]+)>/) || [, from])[1].trim(); };
const fromAddress = () => String(process.env.DRAFT_FROM || "LADFOX <hello@ladfox.com>").trim();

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
  const box = boxes.find((entry) => entry.specialUse === "\\Drafts") || boxes.find((entry) => /drafts$/i.test(entry.path));
  if (!box) throw new Error("Could not find the Gmail Drafts folder.");
  return box.path;
};

const rawMessage = async ({ to, subject, text, html, messageId }) => {
  const { default: MailComposer } = await import("nodemailer/lib/mail-composer/index.js");
  return new MailComposer({ from: fromAddress(), to, replyTo: "hello@ladfox.com", subject, text, html, messageId }).compile().build();
};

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

export const sendDraftIfStillThere = async ({ to, messageId }) => {
  const test = globalThis.__LADFOX_TEST_DRAFTS;
  if (test) return test.sendIfThere({ to, messageId });
  const client = await openImap();
  try {
    const lock = await client.getMailboxLock(await draftsPath(client));
    try {
      const uids = await client.search({ header: { "message-id": messageId } }, { uid: true });
      if (!uids || !uids.length) return "gone";
      const message = await client.fetchOne(String(uids[0]), { source: true }, { uid: true });
      const { user, pass } = login();
      const mod = await import("nodemailer");
      const nodemailer = mod.default || mod;
      const transport = nodemailer.createTransport({ host: String(process.env.SMTP_HOST || "smtp.gmail.com").trim(), port: 465, secure: true, auth: { user, pass } });
      await transport.sendMail({ envelope: { from: mailbox(), to: [to] }, raw: message.source });
      await client.messageDelete(uids, { uid: true });
      return "sent";
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
};
