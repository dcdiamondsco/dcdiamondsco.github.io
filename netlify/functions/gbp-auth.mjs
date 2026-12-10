/* One-time Google sign-in for the Business Profile tools.
   1. Open https://ladfox.com/.netlify/functions/gbp-auth?key=<GSC_MCP_SECRET>
   2. Sign in with the Google account that manages the profiles and approve access.
   3. Copy the refresh token shown into the Netlify secret variable GBP_OAUTH_REFRESH_TOKEN.
   Needs GBP_OAUTH_CLIENT_ID, GBP_OAUTH_CLIENT_SECRET and GSC_MCP_SECRET in Netlify. */
import { createHmac, timingSafeEqual } from "node:crypto";

const REDIRECT = "https://ladfox.com/.netlify/functions/gbp-auth";
const SCOPE = "https://www.googleapis.com/auth/business.manage";

const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const sign = (secret) => createHmac("sha256", secret).update("gbp-auth-state").digest("hex");
const page = (body, status = 200) => new Response(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>LADFOX Google sign-in</title><body style="font:16px system-ui;max-width:640px;margin:40px auto;padding:0 16px">${body}</body>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export default async (request) => {
  const secret = process.env.GSC_MCP_SECRET || "";
  const id = process.env.GBP_OAUTH_CLIENT_ID || "";
  const clientSecret = process.env.GBP_OAUTH_CLIENT_SECRET || "";
  if (secret.length < 24 || !id || !clientSecret) return new Response("Not found", { status: 404 });

  const url = new URL(request.url);
  const code = url.searchParams.get("code");

  if (!code) {
    if (!same(url.searchParams.get("key") || "", secret)) return new Response("Not found", { status: 404 });
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({ client_id: id, redirect_uri: REDIRECT, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", state: sign(secret) }).toString();
    return Response.redirect(u.toString(), 302);
  }

  if (!same(url.searchParams.get("state") || "", sign(secret))) return page("<p>Sign-in link not valid. Start again from the original address.</p>", 400);

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: id, client_secret: clientSecret, redirect_uri: REDIRECT, grant_type: "authorization_code" })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.refresh_token) return page(`<p>Google did not return a refresh token (${esc(data.error_description || data.error || res.status)}). Remove LADFOX connector access at myaccount.google.com/permissions and try again.</p>`, 400);
  return page(`<h2>Signed in</h2><p>Copy this value into the Netlify <b>secret</b> variable <code>GBP_OAUTH_REFRESH_TOKEN</code>, then close this page. Do not share it.</p><textarea readonly rows="5" style="width:100%;font:13px monospace">${esc(data.refresh_token)}</textarea>`);
};
