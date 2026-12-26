import test from "node:test";
import assert from "node:assert/strict";
import * as notes from "../netlify/functions/customer-notes.mjs";

const link = "https://ladfox.com/account?token=abc";
const when = new Date("2026-12-11T14:30:00Z");
globalThis.__LADFOX_TEST_NOW = when;

const all = () => [
  notes.signInNote({ name: "sarah", link }),
  notes.signInNote({ name: "sarah", link, kind: "start" }),
  notes.signInNote({ name: "sarah", link, kind: "sketch" }),
  notes.designSavedNote({ name: "sarah", summary: "Oval solitaire.", resumeLink: link, accountLink: link }),
  notes.enquiryReceivedNote({ name: "sarah", accountLink: link }),
  notes.designReadyNote({ name: "sarah", title: "Your engagement ring", link }),
  notes.pricedUpNote({ name: "sarah", link }),
  notes.messageNote({ name: "sarah", about: "engagement ring design", message: "Hi <b>there</b>\nSee [this](https://ladfox.com/x)", link }),
  ...[1, 2, 4, 7, 8].map((stage) => notes.stageNote({ name: "sarah", stage, title: "Kiera\u2019s engagement ring", link, estimate: "12 January", trackingUrl: "https://track.example/1" })),
  notes.orderAddedNote({ name: "sarah", title: "3ct emerald", link }),
  notes.paymentReceivedNote({ name: "sarah", title: "Your engagement ring", amountPence: 150000, link }),
  notes.shopOrderNote({ name: "sarah", title: "Classic Solitaire", link }),
  notes.followUpNote({ name: "sarah", link }),
  notes.nudgeNote({ name: "sarah", link })
];

test("every customer email is a plain Lydia note: greeting, link in the text, no logo, boxes or buttons", () => {
  for (const n of all()) {
    assert.ok(n.subject, "has a subject");
    assert.match(n.text, /^Good afternoon Sarah,\n\n/);
    assert.match(n.text, /Kindest regards,\nLydia\nLADFOX\n\nLADFOX https:\/\/ladfox\.com\//);
    assert.match(n.html, /^<div dir="ltr">Good afternoon Sarah,<br><br>/);
    assert.match(n.html, /Kindest regards,<br>Lydia<br>LADFOX<\/div>/);
    assert.doesNotMatch(n.html, /<table|<button|border-radius|ladfox-email-logo|Logo%20no%20background|background:#000/);
  }
});

test("links sit inside sentences, and messages are escaped", () => {
  const signIn = notes.signInNote({ name: "", link });
  assert.match(signIn.text, /^Good afternoon,\n\nHere's your link to sign in to your LADFOX account \(https:\/\/ladfox\.com\/account\?token=abc\)\./);
  assert.match(signIn.html, /<a href="https:\/\/ladfox\.com\/account\?token=abc">sign in to your LADFOX account<\/a>/);
  const msg = notes.messageNote({ name: "Sam", about: "ring design", message: "Hi <b>there</b>\nSee [this](https://ladfox.com/x)", link });
  assert.match(msg.html, /Hi &lt;b&gt;there&lt;\/b&gt;<br>See <a href="https:\/\/ladfox\.com\/x"/);
  assert.match(msg.text, /See this \(https:\/\/ladfox\.com\/x\)/);
});

test("stage emails only for the stages that send one, without admin notes", () => {
  for (const stage of [0, 3, 5, 6]) assert.equal(notes.stageNote({ name: "A", stage, title: "Your ring", link }), null);
  assert.equal(notes.STAGE_EMAILS.has(5), false);
  const shipped = notes.stageNote({ name: "A", stage: 7, title: "Your engagement ring", link });
  assert.match(shipped.text, /Exciting news, your engagement ring is on its way to you!/);
  assert.doesNotMatch(shipped.text, /track/i, "tracking only when given");
  const delivered = notes.stageNote({ name: "A", stage: 8, title: "Kiera\u2019s engagement ring", link });
  assert.match(delivered.text, /Kiera\u2019s engagement ring has been delivered/);
});
