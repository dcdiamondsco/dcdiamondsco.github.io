import { escapeHtml, isQuietHours } from "./account-lib.mjs";

/* Same UK clock as the old personal reply. Overnight (23:00–07:12) still says Good morning.
   After 20:00 and before 23:00 it adds the late-evening line. Sent straight away either way. */
export const ukClock = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { hour: get("hour"), minute: get("minute") };
};

const isOvernight = (date) => {
  const { hour, minute } = ukClock(date);
  return hour >= 23 || hour < 7 || (hour === 7 && minute < 12);
};

export const greetingFor = (date = new Date()) => {
  if (isOvernight(date)) return { greet: "Good morning", late: false };
  const { hour } = ukClock(date);
  if (hour < 12) return { greet: "Good morning", late: false };
  if (hour < 18) return { greet: "Good afternoon", late: false };
  if (hour < 20) return { greet: "Good evening", late: false };
  return { greet: "Good evening", late: true };
};

export const firstName = (name) => {
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
};

const detailOf = (details, label) => {
  const match = String(details || "").match(new RegExp("^" + label + ":\\s*(.+)$", "mi"));
  return match ? match[1].trim() : "";
};

/* What we'll upload for them to choose from. Diamonds unless they asked for a named gemstone. */
export const optionsFor = (details) => {
  const stone = detailOf(details, "Stone");
  const gem = detailOf(details, "Gemstone");
  if (/^(lab )?gemstone$/i.test(stone)) {
    if (gem && !/^(other|not sure yet)$/i.test(gem)) return `${gem.toLowerCase()} options`;
    return "gemstone options";
  }
  return "diamond options";
};

const SIG_IMG = "https://ci3.googleusercontent.com/mail-sig/";
export const SIGNATURE_HTML = `<div><br></div><div class="gmail_signature" data-smartmail="gmail_signature"><div dir="ltr"><a href="https://ladfox.com/" style="color:rgb(17,85,204)" target="_blank"><img width="117" height="53" alt="." src="${SIG_IMG}AIorK4x_dSBccbW3KKp8AbtWweAtmgDXBDwILwKj5ekmxPnyGM30Igr0E7aokPnkrrv_GPuprnrgT-PqVBwo" style="margin-right:0px"></a><a style="color:rgb(17,85,204)"> </a><a href="https://www.instagram.com/ladfox_london/" style="color:rgb(17,85,204)" target="_blank"><img width="53" height="53" alt="https://www.instagram.com/ladfox_london/" src="${SIG_IMG}AIorK4y_3wM7LnriZiMtU5lwN0ypg0lu0Pcw0CS749_GW1UqYQMuvN7D264CqxGUaxFQTIRAjaXagVGvuohe" style="margin-right:0px"></a> <a href="https://wa.me/447853362904" style="color:rgb(17,85,204)" target="_blank"><img width="53" height="53" alt="https://wa.me/447853362904" src="${SIG_IMG}AIorK4wDRGiu4mddthC46xZb4_mU6RvZubP6EfLw5lkO8CXo74DauUIuBxACng_OhsvjYNpRoY3kJU17_A8S" style="margin-right:0px"></a></div></div>`;
export const SIGNATURE_TEXT = "LADFOX https://ladfox.com/\nInstagram https://www.instagram.com/ladfox_london/\nWhatsApp https://wa.me/447853362904";

/* First enquiry email: plain personal note from Lydia. No Confirm button and no dashboard link:
   they reply to say which option they prefer, and once confirmed we send their sketch. */
export const buildDashboardNote = ({ name, details, when = globalThis.__LADFOX_TEST_NOW || new Date() }) => {
  // Triggered between 22:00 and 07:00 it is held until 07:00 UK time, so it opens with a plain Good morning.
  const { greet, late } = isQuietHours(when) ? { greet: "Good morning", late: false } : greetingFor(when);
  const who = firstName(name);
  const opener = `${greet}${who ? ` ${who}` : ""}`;
  const first = late
    ? `${opener}, sorry it's so late, it's a crazy time of year for us! Thank you for getting in touch with LADFOX.`
    : `${opener}, thank you for getting in touch with LADFOX.`;
  const second = `We'll upload a selection of ${optionsFor(details)} for you to look through. Just reply to this email and let us know which one you prefer, and once you've confirmed, we'll send over your sketch.`;
  const text = `${first}\n\n${second}\n\nKindest regards,\nLydia\nLADFOX\n\n${SIGNATURE_TEXT}`;
  const html = `<div dir="ltr">${escapeHtml(first)}<br><br>${escapeHtml(second)}<br><br>Kindest regards,<br>Lydia<br>LADFOX</div>${SIGNATURE_HTML}`;
  return { subject: "Your LADFOX design", text, html, hold: true };
};
