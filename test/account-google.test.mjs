import test from "node:test";
import assert from "node:assert/strict";

const mem = new Map();
// Daytime clock: customer emails triggered 22:00-07:00 UK time are held until 07:00.
globalThis.__LADFOX_TEST_NOW = new Date("2026-12-11T12:00:00Z");
globalThis.__LADFOX_TEST_STORE = {
  async get(k, o) { const v=mem.get(k); if(v===undefined)return null; return o?.type==="json"?JSON.parse(v):v; },
  async set(k,v){mem.set(k,String(v));}, async setJSON(k,v){mem.set(k,JSON.stringify(v));},
  async delete(k){mem.delete(k);}, async list({prefix=""}={}){return{blobs:[...mem.keys()].filter((k)=>k.startsWith(prefix)).map((key)=>({key}))};}
};
process.env.GOOGLE_OAUTH_CLIENT_ID = "ladfox-google-client.apps.googleusercontent.com";
process.env.SITE_URL = "https://ladfox.com";

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (String(url).startsWith("https://oauth2.googleapis.com/tokeninfo")) return new Response(JSON.stringify({
    aud: process.env.GOOGLE_OAUTH_CLIENT_ID, email: "customer@example.com", email_verified: "true",
    name: "Casey Customer", sub: "google-123", exp: String(Math.floor(Date.now()/1000)+600)
  }), { status: 200, headers: { "content-type": "application/json" } });
  return realFetch(url, options);
};

const auth = (await import("../netlify/functions/account-auth.mjs")).default;
const googleAuth = (await import("../netlify/functions/account-google.mjs")).default;
const account = (await import("../netlify/functions/account.mjs")).default;
const req = (url, method="GET", body, headers={}) => new Request("https://ladfox.com"+url,{method,headers:{"content-type":"application/json",...headers},body:body?JSON.stringify(body):undefined});

test("Google config exposes only the public client ID", async () => {
  const response = await googleAuth(req("/.netlify/functions/account-google"));
  assert.deepEqual(await response.json(), { enabled:true, clientId:process.env.GOOGLE_OAUTH_CLIENT_ID });
});

test("Google sign-in upgrades an anonymous design session without losing its brief", async () => {
  const started = await auth(req("/auth","POST",{action:"request",anonymous:true,intent:"design"}));
  const anonCookie = started.headers.get("set-cookie").split(";")[0];
  await account(req("/account","POST",{action:"ring-for",ringFor:"A loved one",ringName:"Alex"},{cookie:anonCookie}));

  const signed = await googleAuth(req("/google","POST",{credential:"signed-google-id-token"},{cookie:anonCookie}));
  assert.equal(signed.status,200);
  const body = await signed.json();
  assert.equal(body.email,"customer@example.com");
  assert.match(signed.headers.get("set-cookie"),/HttpOnly; Secure; SameSite=Lax/);

  const googleCookie = signed.headers.get("set-cookie").split(";")[0];
  const dashboard = await account(req("/account","GET",null,{cookie:googleCookie}));
  const data = await dashboard.json();
  assert.equal(data.customer.email,"customer@example.com");
  assert.equal(data.customer.ringName,"Alex");
});
