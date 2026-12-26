import test from "node:test";
import assert from "node:assert/strict";
import { buildDashboardNote, greetingFor, optionsFor } from "../netlify/functions/enquiry-note.mjs";

const link = "https://ladfox.com/account?token=abc";
const optOut = "https://ladfox.com/.netlify/functions/opt-out?token=stop";
const details = "Stone: Natural diamond\nShape: Oval";

const note = (when, name = "Sarah Jones") => buildDashboardNote({ name, link, details, optOutUrl: optOut, when: new Date(when) });

test("greetings follow the UK clock, with the late line only after 20:00", () => {
  assert.deepEqual(greetingFor(new Date("2026-12-11T09:30:00Z")), { greet: "Good morning", late: false });
  assert.deepEqual(greetingFor(new Date("2026-12-11T14:00:00Z")), { greet: "Good afternoon", late: false });
  assert.deepEqual(greetingFor(new Date("2026-12-11T18:30:00Z")), { greet: "Good evening", late: false });
  assert.deepEqual(greetingFor(new Date("2026-12-11T20:30:00Z")), { greet: "Good evening", late: true });
  assert.deepEqual(greetingFor(new Date("2026-12-11T23:30:00Z")), { greet: "Good morning", late: false });
  assert.deepEqual(greetingFor(new Date("2026-07-01T19:30:00Z")), { greet: "Good evening", late: true });
});

test("the first enquiry email is a plain Lydia note: reply with a preferred option, sketch after confirming", () => {
  const day = note("2026-12-11T09:30:00Z");
  assert.equal(day.subject, "Your LADFOX design");
  assert.match(day.text, /^Good morning Sarah, thank you for getting in touch with LADFOX\./);
  assert.match(day.text, /We'll upload a selection of diamond options for you to look through\. Just reply to this email and let us know which one you prefer, and once you've confirmed, we'll send over your sketch\./);
  assert.match(day.text, /Kindest regards,\nLydia\nLADFOX\n\nLADFOX https:\/\/ladfox\.com\/\nInstagram https:\/\/www\.instagram\.com\/ladfox_london\/\nWhatsApp https:\/\/wa\.me\/447853362904$/);
  assert.match(day.html, /Kindest regards,<br>Lydia<br>LADFOX/);
  assert.match(day.html, /gmail_signature/);
  assert.doesNotMatch(day.text + day.html, /Confirm|account\?token|<table/);

  const late = note("2026-12-11T20:30:00Z");
  assert.match(late.text, /^Good evening Sarah, sorry it's so late, it's a crazy time of year for us! Thank you for getting in touch with LADFOX\./);

  const unnamed = note("2026-12-11T09:30:00Z", "");
  assert.match(unnamed.text, /^Good morning, thank you for getting in touch with LADFOX\./);

  assert.equal(optionsFor("Stone: Gemstone\nGemstone: Sapphire"), "sapphire options");
  assert.equal(optionsFor("Stone: Gemstone"), "gemstone options");
  assert.equal(optionsFor("Shape: Oval"), "diamond options");
});
