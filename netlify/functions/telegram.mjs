/* Phone pings via a Telegram bot. The token and chat ids live only in Netlify env vars:
   TELEGRAM_BOT_TOKEN  - from @BotFather
   TELEGRAM_CHAT_IDS   - comma-separated chat ids that get the pings (David, later Lydia)
   TELEGRAM_SKIP_EMAILS - optional, comma-separated customer emails that never trigger a ping (our own test accounts)
   With no token or chat id set, nothing is sent. */
const list = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);

export const telegramReady = () => Boolean(String(process.env.TELEGRAM_BOT_TOKEN || "").trim() && list(process.env.TELEGRAM_CHAT_IDS).length);

export const skipPingFor = (email) => list(process.env.TELEGRAM_SKIP_EMAILS).map((e) => e.toLowerCase()).includes(String(email || "").toLowerCase());

export const sendTelegram = async (text) => {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const chats = list(process.env.TELEGRAM_CHAT_IDS);
  if (!token || !chats.length) {
    console.warn("telegram send skipped: bot token or chat ID not configured");
    return false;
  }
  const results = await Promise.allSettled(chats.map(async (chat_id) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id, text, disable_web_page_preview: true }),
        signal: controller.signal
      });
      if (!res.ok) {
        console.error("telegram send failed", res.status);
        return false;
      }
      const result = await res.json();
      if (result.ok !== true) console.error("telegram send failed: API did not confirm delivery");
      return result.ok === true;
    } catch (error) {
      console.error("telegram send failed", error.name);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }));
  return results.some((result) => result.status === "fulfilled" && result.value === true);
};
