/* Google Search Console, Analytics, PageSpeed and Business Profile MCP server (Streamable HTTP, JSON responses).
   Search Console, Analytics and PageSpeed tools are read-only. The gbp_update_location and gbp_reply_review tools write.
   Connect it in claude.ai as a custom connector using:
     https://ladfox.com/.netlify/functions/gsc-mcp?key=<GSC_MCP_SECRET>
   Needs two Netlify environment variables:
     GSC_SERVICE_ACCOUNT_JSON  the Google service account key (the whole JSON file contents)
     GSC_MCP_SECRET            a long random string, used as the ?key= value
   The service account's email must be added as a user (Restricted is enough) in Search Console. */
import { createSign, timingSafeEqual } from "node:crypto";

const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/business.manage";
const DEFAULT_SITE = "sc-domain:ladfox.com";

const b64u = (b) => Buffer.from(b).toString("base64url");
let cached = { token: "", exp: 0 };

const accessToken = async () => {
  if (cached.token && Date.now() < cached.exp - 60_000) return cached.token;
  const raw = process.env.GSC_SERVICE_ACCOUNT_JSON || "";
  if (!raw) throw new Error("GSC_SERVICE_ACCOUNT_JSON is not set.");
  const key = JSON.parse(raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const sig = createSign("RSA-SHA256").update(`${head}.${claim}`).sign(key.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google sign-in failed: ${data.error_description || data.error || res.status}`);
  cached = { token: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return cached.token;
};

const g = async (url, body, method, tokenFn = accessToken) => {
  const res = await fetch(url, {
    method: method || (body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${await tokenFn()}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || `Google API error ${res.status}`);
  return data;
};

/* Business Profile calls use the owner's one-time Google sign-in (GBP_OAUTH_REFRESH_TOKEN, set up via gbp-auth)
   when present, otherwise the service account. */
let gbpCached = { token: "", exp: 0 };
const gbpToken = async () => {
  const refresh = process.env.GBP_OAUTH_REFRESH_TOKEN || "";
  if (!refresh) return accessToken();
  if (gbpCached.token && Date.now() < gbpCached.exp - 60_000) return gbpCached.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: process.env.GBP_OAUTH_CLIENT_ID || "", client_secret: process.env.GBP_OAUTH_CLIENT_SECRET || "" })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Business Profile sign-in failed: ${data.error_description || data.error || res.status}`);
  gbpCached = { token: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return gbpCached.token;
};
const gb = (url, body, method) => g(url, body, method, gbpToken);

const enc = encodeURIComponent;
const site = (a) => a.site || DEFAULT_SITE;
const day = (offset) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);

const ga = (a) => {
  const id = String(a.propertyId || process.env.GA4_PROPERTY_ID || "").replace(/^properties\//, "");
  if (!id) throw new Error("Give a GA4 propertyId (numbers only) or set GA4_PROPERTY_ID in Netlify.");
  return `https://analyticsdata.googleapis.com/v1beta/properties/${id}`;
};

const TOOLS = [
  {
    name: "pagespeed",
    description: "Google PageSpeed Insights / Lighthouse for a page: performance, SEO and accessibility scores plus Core Web Vitals. strategy is mobile or desktop.",
    inputSchema: { type: "object", properties: { url: { type: "string" }, strategy: { type: "string", enum: ["mobile", "desktop"] } }, required: ["url"] },
    run: async (a) => {
      const u = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
      u.searchParams.set("url", a.url);
      u.searchParams.set("strategy", a.strategy || "mobile");
      if (process.env.PAGESPEED_API_KEY) u.searchParams.set("key", process.env.PAGESPEED_API_KEY);
      for (const c of ["performance", "seo", "accessibility", "best-practices"]) u.searchParams.append("category", c);
      const res = await fetch(u);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error?.message || `PageSpeed error ${res.status}`);
      const L = d.lighthouseResult || {};
      const pick = (id) => L.audits?.[id]?.displayValue;
      return {
        scores: Object.fromEntries(Object.entries(L.categories || {}).map(([k, v]) => [k, Math.round((v.score || 0) * 100)])),
        lab: { fcp: pick("first-contentful-paint"), lcp: pick("largest-contentful-paint"), tbt: pick("total-blocking-time"), cls: pick("cumulative-layout-shift"), speedIndex: pick("speed-index") },
        field: d.loadingExperience?.metrics ? Object.fromEntries(Object.entries(d.loadingExperience.metrics).map(([k, v]) => [k, `${v.percentile} (${v.category})`])) : "no field data yet"
      };
    }
  },
  {
    name: "ga_run_report",
    description: "Google Analytics 4 report. Example dimensions: date, pagePath, sessionSource, sessionMedium, sessionDefaultChannelGroup, country, deviceCategory, eventName. Example metrics: sessions, activeUsers, newUsers, screenPageViews, engagementRate, conversions, eventCount. Dates default to the last 28 days.",
    inputSchema: {
      type: "object",
      properties: {
        propertyId: { type: "string", description: "GA4 property ID (numbers). Optional if GA4_PROPERTY_ID is set." },
        startDate: { type: "string", description: "YYYY-MM-DD or 28daysAgo" },
        endDate: { type: "string", description: "YYYY-MM-DD or today" },
        dimensions: { type: "array", items: { type: "string" } },
        metrics: { type: "array", items: { type: "string" } },
        limit: { type: "integer", description: "default 50, max 1000" }
      }
    },
    run: async (a) => g(`${ga(a)}:runReport`, {
      dateRanges: [{ startDate: a.startDate || "28daysAgo", endDate: a.endDate || "today" }],
      dimensions: (a.dimensions || ["sessionDefaultChannelGroup"]).map((name) => ({ name })),
      metrics: (a.metrics || ["sessions", "activeUsers"]).map((name) => ({ name })),
      limit: Math.min(Math.max(a.limit || 50, 1), 1000)
    })
  },
  {
    name: "ga_realtime",
    description: "Google Analytics 4 realtime report (last 30 minutes): active users by country, device or page.",
    inputSchema: { type: "object", properties: { propertyId: { type: "string" }, dimensions: { type: "array", items: { type: "string" } }, metrics: { type: "array", items: { type: "string" } } } },
    run: async (a) => g(`${ga(a)}:runRealtimeReport`, {
      dimensions: (a.dimensions || ["country"]).map((name) => ({ name })),
      metrics: (a.metrics || ["activeUsers"]).map((name) => ({ name }))
    })
  },
  {
    name: "list_sites",
    description: "List the Search Console properties this connector can read.",
    inputSchema: { type: "object", properties: {} },
    run: async () => g("https://www.googleapis.com/webmasters/v3/sites")
  },
  {
    name: "search_analytics",
    description: "Search performance (clicks, impressions, CTR, position). Dimensions can be query, page, country, device, date. Dates default to the last 28 days (Search Console data lags about 2 days).",
    inputSchema: {
      type: "object",
      properties: {
        site: { type: "string", description: `Property, default ${DEFAULT_SITE}` },
        startDate: { type: "string", description: "YYYY-MM-DD" },
        endDate: { type: "string", description: "YYYY-MM-DD" },
        dimensions: { type: "array", items: { type: "string", enum: ["query", "page", "country", "device", "date"] } },
        rowLimit: { type: "integer", description: "1 to 1000, default 50" },
        pageContains: { type: "string", description: "Only pages whose URL contains this" },
        queryContains: { type: "string", description: "Only queries containing this" }
      }
    },
    run: async (a) => {
      const filters = [];
      if (a.pageContains) filters.push({ dimension: "page", operator: "contains", expression: a.pageContains });
      if (a.queryContains) filters.push({ dimension: "query", operator: "contains", expression: a.queryContains });
      return g(`https://www.googleapis.com/webmasters/v3/sites/${enc(site(a))}/searchAnalytics/query`, {
        startDate: a.startDate || day(30),
        endDate: a.endDate || day(2),
        dimensions: a.dimensions || ["query"],
        rowLimit: Math.min(Math.max(a.rowLimit || 50, 1), 1000),
        ...(filters.length ? { dimensionFilterGroups: [{ groupType: "and", filters }] } : {})
      });
    }
  },
  {
    name: "inspect_url",
    description: "URL Inspection: is a page indexed, last crawl, canonical, mobile usability, and any errors.",
    inputSchema: { type: "object", properties: { url: { type: "string" }, site: { type: "string" } }, required: ["url"] },
    run: async (a) => g("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", { inspectionUrl: a.url, siteUrl: site(a) })
  },
  {
    name: "list_sitemaps",
    description: "List submitted sitemaps with their status, errors and indexed counts.",
    inputSchema: { type: "object", properties: { site: { type: "string" } } },
    run: async (a) => g(`https://www.googleapis.com/webmasters/v3/sites/${enc(site(a))}/sitemaps`)
  },

  /* ---- Google Business Profile (needs the service account added as a Manager on each profile,
          and the Business Profile APIs enabled in the Google Cloud project) ---- */
  {
    name: "gbp_list_locations",
    description: "List the Google Business Profile accounts and locations this connector manages (name, address, phone, website, hours, categories, description). Use the returned location id with the other gbp_ tools.",
    inputSchema: { type: "object", properties: {} },
    run: async () => {
      const { accounts = [] } = await gb("https://mybusinessaccountmanagement.googleapis.com/v1/accounts");
      const readMask = "name,title,storefrontAddress,serviceArea,phoneNumbers,websiteUri,regularHours,categories,profile,openInfo";
      const out = [];
      for (const acc of accounts) {
        const d = await gb(`https://mybusinessbusinessinformation.googleapis.com/v1/${acc.name}/locations?readMask=${readMask}&pageSize=100`);
        out.push({ account: acc.name, accountName: acc.accountName, locations: d.locations || [] });
      }
      return out;
    }
  },
  {
    name: "gbp_list_invitations",
    description: "List pending Business Profile invitations (manager invites sent to this connector's service account). Pass the account (accounts/<id>) shown by gbp_list_locations.",
    inputSchema: { type: "object", properties: { account: { type: "string" } }, required: ["account"] },
    run: async (a) => gb(`https://mybusinessaccountmanagement.googleapis.com/v1/${a.account}/invitations`)
  },
  {
    name: "gbp_accept_invitation",
    description: "Accept a pending Business Profile invitation by its full name (accounts/<id>/invitations/<id>) as returned by gbp_list_invitations. Only accept invitations the owner has confirmed they sent.",
    inputSchema: { type: "object", properties: { invitation: { type: "string" } }, required: ["invitation"] },
    run: async (a) => {
      if (!/^accounts\/[^/]+\/invitations\/[^/]+$/.test(a.invitation || "")) throw new Error("invitation must look like accounts/<id>/invitations/<id>");
      return gb(`https://mybusinessaccountmanagement.googleapis.com/v1/${a.invitation}:accept`, {});
    }
  },
  {
    name: "gbp_update_location",
    description: "EDIT a Business Profile location. Pass location (e.g. locations/1234567890) and only the fields to change: description, websiteUri, primaryPhone, regularHours (Business Information API periods array). Changes may go through Google review. Confirm the wording with the owner before calling.",
    inputSchema: {
      type: "object",
      properties: {
        location: { type: "string", description: "locations/<id>" },
        description: { type: "string", description: "Business description, max 750 characters" },
        websiteUri: { type: "string" },
        primaryPhone: { type: "string" },
        regularHours: { type: "object", description: "{ periods: [{ openDay: 'MONDAY', openTime: {hours: 9}, closeDay: 'MONDAY', closeTime: {hours: 17} }] }" }
      },
      required: ["location"]
    },
    run: async (a) => {
      if (!/^locations\/\d+$/.test(a.location || "")) throw new Error("location must look like locations/1234567890");
      const body = {}, mask = [];
      if (a.description !== undefined) {
        if (a.description.length > 750) throw new Error("description is over 750 characters");
        body.profile = { description: a.description }; mask.push("profile.description");
      }
      if (a.websiteUri !== undefined) { body.websiteUri = a.websiteUri; mask.push("websiteUri"); }
      if (a.primaryPhone !== undefined) { body.phoneNumbers = { primaryPhone: a.primaryPhone }; mask.push("phoneNumbers.primaryPhone"); }
      if (a.regularHours !== undefined) { body.regularHours = a.regularHours; mask.push("regularHours"); }
      if (!mask.length) throw new Error("Nothing to change: pass at least one field.");
      return gb(`https://mybusinessbusinessinformation.googleapis.com/v1/${a.location}?updateMask=${mask.join(",")}`, body, "PATCH");
    }
  },
  {
    name: "gbp_list_reviews",
    description: "List Google reviews for a location. Pass account (accounts/<id>) and location (locations/<id>) as returned by gbp_list_locations.",
    inputSchema: { type: "object", properties: { account: { type: "string" }, location: { type: "string" }, pageSize: { type: "integer" } }, required: ["account", "location"] },
    run: async (a) => gb(`https://mybusiness.googleapis.com/v4/${a.account}/${a.location}/reviews?pageSize=${Math.min(a.pageSize || 50, 50)}`)
  },
  {
    name: "gbp_reply_review",
    description: "Post or replace the owner's public reply to a review. Public and visible immediately: show the owner the exact reply text and get a clear yes before calling.",
    inputSchema: { type: "object", properties: { account: { type: "string" }, location: { type: "string" }, reviewId: { type: "string" }, comment: { type: "string" } }, required: ["account", "location", "reviewId", "comment"] },
    run: async (a) => gb(`https://mybusiness.googleapis.com/v4/${a.account}/${a.location}/reviews/${enc(a.reviewId)}/reply`, { comment: a.comment }, "PUT")
  }
];

const reply = (id, result) => new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200, headers: { "Content-Type": "application/json" } });
const fail = (id, code, message) => new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), { status: 200, headers: { "Content-Type": "application/json" } });

const authorised = (request) => {
  const secret = process.env.GSC_MCP_SECRET || "";
  const given = new URL(request.url).searchParams.get("key") || "";
  if (secret.length < 24) return false;
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
};

export default async (request) => {
  if (!authorised(request)) return new Response("Not found", { status: 404 });
  if (request.method === "GET") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
  if (request.method !== "POST") return new Response(null, { status: 405 });

  let msg;
  try { msg = await request.json(); } catch { return fail(null, -32700, "Parse error"); }
  const { id, method, params } = msg || {};

  if (id === undefined) return new Response(null, { status: 202 }); // notifications

  if (method === "initialize") {
    return reply(id, {
      protocolVersion: params?.protocolVersion || "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "ladfox-search-console", version: "1.0.0" }
    });
  }
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") return reply(id, { tools: TOOLS.map(({ run, ...t }) => t) });
  if (method === "tools/call") {
    const tool = TOOLS.find((t) => t.name === params?.name);
    if (!tool) return fail(id, -32602, "Unknown tool");
    try {
      const out = await tool.run(params.arguments || {});
      return reply(id, { content: [{ type: "text", text: JSON.stringify(out, null, 1).slice(0, 60000) }] });
    } catch (e) {
      return reply(id, { isError: true, content: [{ type: "text", text: String(e.message || e) }] });
    }
  }
  return fail(id, -32601, "Method not found");
};
