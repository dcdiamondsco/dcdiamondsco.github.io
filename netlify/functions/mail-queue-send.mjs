import { getDb, sendEmail, isQuietHours, MAIL_QUEUE } from "./account-lib.mjs";

/* Sends the customer emails that were held overnight (22:00–07:00 UK time, see sendEmail in account-lib.mjs).
   Runs at 06:00, 07:00 and 08:00 UTC: 07:00 UK time is 07:00 UTC in winter (GMT) and 06:00 UTC in summer (BST).
   The 06:00 UTC run in winter is still quiet hours, so it waits; the 08:00 run is a catch-up. */
export const config = { schedule: "0 6,7,8 * * *" };

export const sendHeldEmails = async (now = globalThis.__LADFOX_TEST_NOW || new Date()) => {
  if (isQuietHours(now)) return 0;
  const db = await getDb();
  const { blobs } = await db.list({ prefix: MAIL_QUEUE });
  let sent = 0;
  for (const b of blobs.sort((x, y) => x.key.localeCompare(y.key))) {
    try {
      const mail = await db.get(b.key, { type: "json" });
      await db.delete(b.key); // delete first so a slow or failed send can never go out twice
      if (!mail || !mail.to) continue;
      await sendEmail({ to: mail.to, subject: mail.subject, text: mail.text, html: mail.html, phone: mail.phone });
      sent += 1;
    } catch (error) {
      console.error("held email failed", b.key, error.message);
    }
  }
  return sent;
};

export default async () => {
  await sendHeldEmails();
  return new Response(null, { status: 204 });
};
