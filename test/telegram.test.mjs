import test from "node:test";
import assert from "node:assert/strict";
import { sendTelegram } from "../netlify/functions/telegram.mjs";

test("Telegram reports delivery only when at least one chat accepts the message", async (t) => {
  const keys = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_IDS"];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  delete process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_CHAT_IDS = "1,2";
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 401 }));
  assert.equal(await sendTelegram("test"), false);
  assert.equal(fetch.mock.callCount(), 0);
  process.env.TELEGRAM_BOT_TOKEN = "test";
  assert.equal(await sendTelegram("test"), false);
  assert.equal(fetch.mock.callCount(), 2);
  fetch.mock.mockImplementation(async () => { throw new Error("network failure"); });
  assert.equal(await sendTelegram("test"), false);
  fetch.mock.mockImplementation(async () => Response.json({ ok: false }));
  assert.equal(await sendTelegram("test"), false);
  fetch.mock.mockImplementation(async (_url, request) => JSON.parse(request.body).chat_id === "1"
    ? Response.json({ ok: true })
    : new Response(null, { status: 400 }));
  assert.equal(await sendTelegram("test"), true);
});
