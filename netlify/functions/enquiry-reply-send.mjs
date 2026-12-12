import { getDb } from "./account-lib.mjs";
import { sendDraftIfStillThere, ukClock, SEND_HOUR } from "./enquiry-reply-lib.mjs";

/* Sends the overnight enquiry replies at 7:12am UK time.
   Netlify schedules run in UTC, so this runs at 06:12 and 07:12 UTC and only acts when it is 7am in the UK
   (06:12 UTC in summer time, 07:12 UTC in winter). A reply is sent only if its draft is still in Gmail Drafts:
   if David has already sent, edited or deleted it, it is left alone. */
export const config = { schedule: "12 6,7 * * *" };

export const sendDueReplies = async (db, now = new Date()) => {
  const { blobs } = await db.list({ prefix: "enquiry-replies/" });
  const results = [];
  for (const b of blobs) {
    try {
      const rec = await db.get(b.key, { type: "json" });
      if (!rec || !rec.to || !rec.messageId) { await db.delete(b.key); continue; }
      if (Date.parse(rec.sendAfter) > now.getTime()) continue;
      await db.delete(b.key); // remove first so a failure can never send twice
      results.push({ to: rec.to, result: await sendDraftIfStillThere(rec) });
    } catch (error) {
      console.error("overnight enquiry reply failed", b.key, error.message);
    }
  }
  return results;
};

export default async () => {
  if (ukClock().hour !== SEND_HOUR) return;
  await sendDueReplies(await getDb());
};

