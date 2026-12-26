import { escapeHtml, linkifyHtml, isQuietHours } from "./account-lib.mjs";
import { greetingFor, firstName, SIGNATURE_HTML, SIGNATURE_TEXT } from "./enquiry-note.mjs";

/* Every customer email is a plain, personal note from Lydia, like the first enquiry email:
   a greeting for the time of day, a few short lines, any link inside a sentence, then
   "Kindest regards, Lydia, LADFOX" and the usual Gmail signature. No logo, boxes or buttons.

   A paragraph is a string, or an array of pieces: a string, or { text, href } for a link.
   In the plain-text copy a link reads "text (url)". { html, text } passes pre-built pieces through. */
const WA = "https://wa.me/447853362904";

const pieceHtml = (p) => {
  if (typeof p === "string") return escapeHtml(p);
  if (p.href) return `<a href="${escapeHtml(p.href)}">${escapeHtml(p.text)}</a>`;
  return p.html;
};
const pieceText = (p) => (typeof p === "string" ? p : p.href ? `${p.text} (${p.href})` : p.text);
const parts = (para) => (Array.isArray(para) ? para : [para]);

/* hold: true (the default) means the email waits until 07:00 UK time if it is triggered between 22:00 and 07:00,
   so a held note always opens with "Good morning". Sign-in and saved-design links pass hold: false. */
export const plainNote = ({ subject, name, paras, hold = true, when = globalThis.__LADFOX_TEST_NOW || new Date() }) => {
  const { greet } = hold && isQuietHours(when) ? { greet: "Good morning" } : greetingFor(when);
  const who = firstName(name);
  const opener = `${greet}${who ? ` ${who}` : ""},`;
  const body = paras.filter(Boolean);
  const html = `<div dir="ltr">${escapeHtml(opener)}<br><br>${body.map((para) => parts(para).map(pieceHtml).join("")).join("<br><br>")}<br><br>Kindest regards,<br>Lydia<br>LADFOX</div>${SIGNATURE_HTML}`;
  const text = `${opener}\n\n${body.map((para) => parts(para).map(pieceText).join("")).join("\n\n")}\n\nKindest regards,\nLydia\nLADFOX\n\n${SIGNATURE_TEXT}`;
  return { subject, text, html, hold };
};

const ignoreLine = "If you didn't ask for this, you can just ignore this email.";
/* "Your engagement ring" -> "your engagement ring"; "Kiera’s engagement ring" stays; a product name becomes "your <name>". */
export const ringName = (title) => {
  const t = String(title || "").trim();
  if (!t) return "your ring";
  if (/^your\s/i.test(t)) return "your" + t.slice(4);
  if (/[\u2019']s\s/.test(t)) return t;
  return `your ${t}`;
};
const RingName = (title) => { const t = ringName(title); return t.charAt(0).toUpperCase() + t.slice(1); };
const pounds = (pence) => `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: pence % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/* ---------- sign-in links (account-auth.mjs) ---------- */
export const signInNote = ({ name, link, kind = "" }) => {
  if (kind === "start") return plainNote({
    subject: "Your LADFOX ring is waiting", name, hold: false,
    paras: [
      "Thank you for choosing LADFOX, your design page is ready for you.",
      ["It only takes a couple of minutes to ", { text: "tell us about your ring", href: link }, ", and we'll then send over an initial design and a quote, with no obligation."],
      ignoreLine
    ]
  });
  if (kind === "sketch") return plainNote({
    subject: "Start your LADFOX sketch", name, hold: false,
    paras: [
      "Thank you for your interest in LADFOX.",
      ["You can ", { text: "tell us about the ring you have in mind here", href: link }, ", and we'll put together an initial sketch and a quote for you."],
      ignoreLine
    ]
  });
  return plainNote({
    subject: "Your LADFOX sign-in link", name, hold: false,
    paras: [["Here's your link to ", { text: "sign in to your LADFOX account", href: link }, "."], ignoreLine]
  });
};

/* ---------- saved designs (save-design.mjs, save-progress.mjs) ---------- */
export const designSavedNote = ({ name, summary, resumeLink, accountLink, oneTime = false }) => plainNote({
  subject: "Your LADFOX ring design is saved", name, hold: false,
  paras: [
    summary ? `Your ring design is saved: ${String(summary).replace(/[.\s]+$/, "")}.` : "Your ring design is saved, so you can finish it whenever you like.",
    resumeLink ? ["You can ", { text: "pick up where you left off here", href: resumeLink }, "."] : "",
    accountLink ? ["You can also ", { text: "see it in your LADFOX account", href: accountLink }, oneTime ? " (that link works once, for 20 minutes)." : "."] : "",
    ignoreLine
  ]
});

export const enquiryReceivedNote = ({ name, accountLink }) => plainNote({
  subject: "We have your LADFOX ring enquiry", name,
  paras: [
    "Thank you, we have your ring enquiry and we'll be in touch shortly with your sketch and quote.",
    ["You can follow its progress in ", { text: "your LADFOX account", href: accountLink }, "."]
  ]
});

/* ---------- from admin (admin.mjs) ---------- */
export const designReadyNote = ({ name, title, link }) => plainNote({
  subject: "Your design is ready to view", name,
  paras: [
    `We've uploaded the design for ${ringName(title)}.`,
    ["You can ", { text: "take a look in your account here", href: link }, ". Just reply to this email and let us know what you think, or if you'd like any changes."]
  ]
});

export const pricedUpNote = ({ name, link }) => plainNote({
  subject: "We have priced up your ring", name,
  paras: [
    ["Good news, we've priced up your ring and the details are ready for you in ", { text: "your account", href: link }, "."],
    ["If you'd like to talk anything through, just reply to this email or message us on ", { text: "WhatsApp", href: WA }, "."]
  ]
});

export const messageNote = ({ name, about, message, link }) => plainNote({
  subject: `You have a new message about your ${about}`, name,
  paras: [
    `You have a new message from us about your ${about}:`,
    [{ html: linkifyHtml(message).replace(/\n/g, "<br>"), text: String(message).replace(/\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/g, "$1 ($2)") }],
    ["You can ", { text: "reply in your account here", href: link }, ", or just reply to this email."]
  ]
});

/* Order-stage emails. No email for Enquiry received, CAD in progress, In production or Quality check,
   and never the admin's note (that stays in the thread on their design page). */
export const STAGE_EMAILS = new Set([1, 2, 4, 7, 8]);
export const stageNote = ({ name, stage, title, link, estimate = "", trackingUrl = "" }) => {
  const account = { text: "your account", href: link };
  const byStage = {
    1: ["Your initial design is ready", [
      `The initial design for ${ringName(title)} is ready.`,
      ["You can take a look in ", account, ". Just reply and let us know what you think."]
    ]],
    2: ["Thank you for your payment", [
      `Thank you, we've received your payment for ${ringName(title)}.`,
      ["We'll get started on your CAD and keep you updated, and you can follow every step in ", account, "."]
    ]],
    4: ["Your ring is going into production", [
      `Thank you for approving your CAD, ${ringName(title)} is now going into production.`,
      estimate ? `We expect it to be ready around ${estimate}, and we'll let you know as soon as it's on its way.` : "We'll let you know as soon as it's on its way.",
    ]],
    7: ["Your ring is on its way", [
      `Exciting news, ${ringName(title)} is on its way to you!`,
      trackingUrl ? ["You can ", { text: "track your parcel here", href: trackingUrl }, "."] : ""
    ]],
    8: ["Your ring has arrived", [
      `${RingName(title)} has been delivered, we hope you love it as much as we loved making it!`,
      "We'd love to hear what you think when you open it, and if you get a chance, a photo of it on would make our day."
    ]]
  };
  const entry = byStage[stage];
  if (!entry) return null;
  return plainNote({ subject: entry[0], name, paras: entry[1] });
};

export const orderAddedNote = ({ name, title, link }) => plainNote({
  subject: "Your ring is in your LADFOX account", name,
  paras: [
    `We've added ${ringName(title)} to your LADFOX account.`,
    ["You can follow its progress and message us any time in ", { text: "your account", href: link }, "."]
  ]
});

/* ---------- payments (stripe-webhook.mjs) ---------- */
export const paymentReceivedNote = ({ name, title, amountPence, link }) => plainNote({
  subject: "Payment received, thank you", name,
  paras: [
    `Thank you, we've received your payment of ${pounds(amountPence)} for ${ringName(title)}.`,
    ["We'll keep you updated as it progresses, and you can follow every step in ", { text: "your account", href: link }, "."]
  ]
});

export const shopOrderNote = ({ name, title, link }) => plainNote({
  subject: "Thank you for your LADFOX order", name,
  paras: [
    `Thank you for your order, we've received your payment for ${ringName(title)}.`,
    ["You can follow its progress and message us any time from ", { text: "your LADFOX account", href: link }, " (just sign in with this email address)."]
  ]
});

/* ---------- chasers (account-followup.mjs, switched off) ---------- */
export const followUpNote = ({ name, link }) => plainNote({
  subject: "Your LADFOX design is waiting", name,
  paras: [
    ["Your account is all set up for whenever you'd like to continue, and ", { text: "your design page", href: link }, " is ready to pick up exactly where you left off."],
    ["If you'd rather talk it through, just reply to this email or message us on ", { text: "WhatsApp", href: WA }, "."]
  ]
});

export const nudgeNote = ({ name, link }) => plainNote({
  subject: "A quick question about your ring", name,
  paras: [
    ["We'd love to get started on your design, and it would help to hear a little more from you. You can add anything on ", { text: "your design page", href: link }, ", or just reply to this email."],
    "No pressure at all. If now isn't the right time, just let us know and we'll pop it aside until you're ready."
  ]
});
