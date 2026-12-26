import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("the enquiry budget slider starts at the £1,999 minimum", () => {
  const html = read("account.html");
  assert.match(html, /id="rq-budget-out"[^>]*>&pound;1,999</);
  assert.match(html, /id="rq-budget" type="range" min="0" max="32" step="1" value="0"/);
  assert.match(html, /const VALS = \[1999\]; for \(let v = 2250; v <= 10000; v \+= 250\)/);
  assert.equal(html.includes("&pound;999<"), false);
  const vals = [1999];
  for (let v = 2250; v <= 10000; v += 250) vals.push(v);
  assert.equal(vals.at(-1), 10000);
  assert.equal(vals.length - 1, 32);
});

test("the server lifts budgets below £1,999 to the minimum", async () => {
  const { cleanBudget } = await import("../netlify/functions/account-lib.mjs");
  assert.equal(cleanBudget("\u00a3999"), "\u00a31,999");
  assert.equal(cleanBudget("500"), "\u00a31,999");
  assert.equal(cleanBudget("\u00a31,999"), "\u00a31,999");
  assert.equal(cleanBudget("\u00a310,000+"), "\u00a310,000+");
  assert.equal(cleanBudget(""), "");
});

test("the account page does not show an opt-out link above the form", () => {
  const html = read("account.html");
  assert.equal(html.includes("Stop contacting me about this enquiry"), false);
  assert.equal(html.includes('id="optOut"'), false);
});

test("the design request button says Submit and waits as Submitting", () => {
  const html = read("account.html");
  assert.equal(html.includes("Get my design"), false);
  assert.match(html, /<button class="btn" type="submit">Submit<\/button>/);
  assert.match(html, /busy\(btn, true, "Submitting…"/);
});

test("old Not sure choices are gone and Need help is now the Not sure button", () => {
  const html = read("account.html");
  assert.equal(html.includes("Need help"), false);
  assert.equal(html.includes("Not sure yet"), false);
  assert.equal(html.includes("rq-rs-unsure"), false);
  assert.equal(html.includes('class="chip" data-v="Not sure"'), false);
  assert.equal((html.match(/class="chip need-help" data-v="Not sure">Not sure</g) || []).length, 5);
  for (const file of ["lab-emerald-ring.html", "green-diamond-trilogy.html", "tantalum-ring.html"]) {
    assert.equal(read(file).includes(">Not sure<"), false, file);
  }
  const emerald = read("lab-emerald-ring.html");
  assert.match(emerald, /max="5"/);
  assert.match(emerald, /Natural Jardin Accepted"/);
  assert.equal(emerald.includes("Not sure"), false);
});

test("a selected Perfect Ring metal fills the button with that metal colour", () => {
  const html = read("the-perfect-ring.html");
  assert.match(html, /input\[data-img=gold\]:checked\+span\{background:linear-gradient\(135deg,#f6d57a,#c89a2c\);border-color:#c89a2c;color:#2a1c00\}/);
  assert.match(html, /input\[data-img=rose\]:checked\+span\{background:linear-gradient\(135deg,#f3c3b0,#c98974\)/);
  assert.match(html, /input\[value="18k White Gold"\]:checked\+span,[\s\S]*?background:linear-gradient\(135deg,#f4f4f4,#a9adb3\);border-color:#a9adb3;color:#1c1f26\}/);
  assert.equal(html.includes("rgba(224,176,74,.22)"), false);
});
