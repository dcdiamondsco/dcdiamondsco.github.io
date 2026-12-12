import { json, readJsonBody } from "./http.mjs";
import {
  COOKIE_NAME, SESSION_TTL_MS, customerKey, draftKey, followKey, getCustomer, getDb, getSession,
  moveProjects, newToken, normaliseEmail, recordVisit, readCookie, sessionCookie, sha, sheetEvent,
  upsertCustomer, validEmail
} from "./account-lib.mjs";

const clientId = () => String(process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim();

const verifiedProfile = async (credential) => {
  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`, {
    headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Google could not verify this sign-in.");
  const profile = await response.json();
  if (profile.aud !== clientId() || String(profile.email_verified) !== "true") throw new Error("Google sign-in was not valid for LADFOX.");
  if (!validEmail(normaliseEmail(profile.email)) || Number(profile.exp || 0) * 1000 <= Date.now()) throw new Error("Google sign-in has expired.");
  return { email: normaliseEmail(profile.email), name: String(profile.name || "").trim().slice(0, 80), sub: String(profile.sub || "").slice(0, 80) };
};

export default async (request) => {
  if (request.method === "GET") return json({ enabled: Boolean(clientId()), clientId: clientId() });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { Allow: "GET, POST" });
  if (!clientId()) return json({ error: "Google sign-in is not configured yet." }, 503);

  let body;
  try { body = await readJsonBody(request, 5000); } catch (error) { return json({ error: error.message }, 400); }
  const credential = String(body.credential || "").trim();
  if (!credential || credential.length > 5000) return json({ error: "Google did not provide a valid sign-in." }, 400);

  let profile;
  try { profile = await verifiedProfile(credential); } catch (error) { return json({ error: error.message || "Google sign-in could not be verified." }, 401); }

  const db = await getDb();
  const session = await getSession(db, request);
  const fromEmail = session && normaliseEmail(session.email);
  const existing = await getCustomer(db, profile.email);
  const source = fromEmail && fromEmail !== profile.email ? await getCustomer(db, fromEmail) : null;
  const wasNew = !existing;

  const merged = {
    ...(source || {}), ...(existing || {}), email: profile.email,
    name: (existing && existing.name) || profile.name || (source && source.name) || "",
    googleSub: profile.sub, googleVerifiedAt: new Date().toISOString()
  };
  await db.setJSON(customerKey(profile.email), merged);

  if (fromEmail && fromEmail !== profile.email) {
    await moveProjects(db, fromEmail, profile.email, merged.name);
    const oldDraft = await db.get(draftKey(fromEmail), { type: "json" }).catch(() => null);
    const targetDraft = await db.get(draftKey(profile.email), { type: "json" }).catch(() => null);
    if (oldDraft && !targetDraft) await db.setJSON(draftKey(profile.email), { ...oldDraft, email: profile.email });
    await Promise.all([
      db.delete(draftKey(fromEmail)).catch(() => {}), db.delete(customerKey(fromEmail)).catch(() => {}),
      db.delete(followKey(fromEmail)).catch(() => {})
    ]);
    const oldSessionId = readCookie(request, COOKIE_NAME);
    if (oldSessionId) await db.delete(`sessions/${sha(oldSessionId)}`).catch(() => {});
  } else {
    await upsertCustomer(db, profile.email, { name: merged.name, googleSub: profile.sub, googleVerifiedAt: merged.googleVerifiedAt });
  }

  await recordVisit(db, profile.email, "login", "google");
  if (wasNew) await sheetEvent({ type: "signup", email: profile.email, name: merged.name, intent: "google" });
  const sessionId = newToken();
  await db.setJSON(`sessions/${sha(sessionId)}`, { email: profile.email, exp: Date.now() + SESSION_TTL_MS });
  return json({ ok: true, email: profile.email, name: merged.name, newCustomer: wasNew }, 200, {
    "Set-Cookie": sessionCookie(sessionId, Math.floor(SESSION_TTL_MS / 1000))
  });
};
