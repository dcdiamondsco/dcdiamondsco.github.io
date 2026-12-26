import { getFollowupReply } from "./followup-reply.mjs";
import { followUpNote, nudgeNote } from "./customer-notes.mjs";
import {
  getDb, sha, newToken, escapeHtml, sendEmail, plainShell, getCustomer, listProjects, saveProject, followKey, LOGIN_TTL_MS
} from "./account-lib.mjs";

/* Runs every 10 minutes. Sends ONE follow-up to anyone who signed up on the site,
   then left without submitting a design request. Skips anyone who has submitted
   or who has been on their account page in the last 15 minutes. */
export const config = { schedule: "*/10 * * * *" };

const SITE = "https://ladfox.com";

export const buildFollowUp = (name, link) => followUpNote({ name, link });

/* One friendly nudge, 3 days after a design request, if we have not heard back (and we have not started on it). */
const NUDGE_AFTER_MS = 72 * 3600_000, NUDGE_WINDOW_MS = 14 * 24 * 3600_000;
export const buildNudge = (name, link) => nudgeNote({ name, link });

const nudgeQuietEnquiries = async (db) => {
  const projects = await listProjects(db);
  for (const p of projects) {
    try {
      if (p.type !== "design-request" || p.stage !== 0 || p.replied || p.nudgedAt) continue;
      // Only for people who have heard nothing from us: skip anyone already messaged personally (admin message, or ticked as responded).
      if (p.responded || (p.updates || []).some((u) => u.by === "ladfox" && u.kind === "msg")) continue;
      const age = Date.now() - Date.parse(p.createdAt);
      if (!(age >= NUDGE_AFTER_MS && age <= NUDGE_WINDOW_MS)) continue;
      const customer = (await getCustomer(db, p.email)) || {};
      const token = newToken();
      await db.setJSON(`logins/${sha(token)}`, { email: p.email, exp: Date.now() + LOGIN_TTL_MS });
      const link = `${SITE}/account?token=${encodeURIComponent(token)}`;
      const mail = buildNudge(customer.name || p.name, link);
      if (await getFollowupReply(db, p)) continue;
      p.nudgedAt = new Date().toISOString();
      await saveProject(db, p); // mark first so a send failure can never produce a second nudge
      await sendEmail({ to: p.email, ...mail });
    } catch (error) {
      console.error("nudge failed", p && p.id, error.message);
    }
  }
};

/* Automatic chasing is OFF (David, 9 Nov 2026). Set to true to send the nudge and sign-up follow-ups again. */
const CHASING_ENABLED = false;

export default async () => {
  if (!CHASING_ENABLED) return;
  const db = await getDb();
  await nudgeQuietEnquiries(db);
  const { blobs } = await db.list({ prefix: "followups/" });
  for (const b of blobs) {
    try {
      const rec = await db.get(b.key, { type: "json" });
      if (!rec || !rec.email) { await db.delete(b.key); continue; }
      if (rec.due > Date.now()) continue;
      if (Date.now() - (rec.seen || 0) < 15 * 60_000) continue;

      const projects = await listProjects(db, rec.email);
      if (projects.length) { await db.delete(b.key); continue; }

      const customer = (await getCustomer(db, rec.email)) || {};
      const token = newToken();
      await db.setJSON(`logins/${sha(token)}`, { email: rec.email, exp: Date.now() + LOGIN_TTL_MS });
      const start = rec.kind === "design" || rec.kind === "price" ? `&start=${rec.kind}` : "";
      const link = `${SITE}/account?token=${encodeURIComponent(token)}${rec.kind === "sketch" ? "&new=1" : ""}${start}`;
      const mail = buildFollowUp(rec.name || customer.name, link);
      await sendEmail({ to: rec.email, ...mail });
      await db.delete(b.key);
    } catch (error) {
      console.error("follow-up failed", b.key, error.message);
    }
  }
};
