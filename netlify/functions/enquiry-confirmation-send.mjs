import { getDb } from "./account-lib.mjs";
import { sendDraftIfStillThere, ukClock, SEND_HOUR } from "./enquiry-confirmation.mjs";

/* Netlify schedules run in UTC. Running at 06:12 and 07:12 UTC covers British Summer Time
   and Greenwich Mean Time; only the invocation that lands in the UK's 7am hour acts. */
export const config = { schedule: "12 6,7 * * *" };

export const sendDueConfirmations = async (db, now = new Date()) => {
  const { blobs } = await db.list({ prefix: "enquiry-replies/" });
  const results = [];
  for (const blob of blobs) {
    try {
      const record = await db.get(blob.key, { type: "json" });
      if (!record || !record.to || !record.messageId) { await db.delete(blob.key); continue; }
      if (Date.parse(record.sendAfter) > now.getTime()) continue;
      await db.delete(blob.key);
      results.push({ to: record.to, result: await sendDraftIfStillThere(record) });
    } catch (error) {
      console.error("overnight enquiry confirmation failed", blob.key, error.message);
    }
  }
  return results;
};

export default async () => {
  if (ukClock().hour !== SEND_HOUR) return;
  await sendDueConfirmations(await getDb());
};
