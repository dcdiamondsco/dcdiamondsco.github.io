(() => {
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll('form[action*="thank-you"]').forEach((form) => {
      form.addEventListener("submit", () => {
        sessionStorage.setItem("ladfox_pending_lead", String(Date.now()));
      });
    });
  });
})();

// LADFOX lead conversion: fires the Google Ads "Website lead" conversion once
// whenever a site form (Netlify form or account-auth enquiry) is accepted by the server.
(() => {
  const LABELS = {
    enquiry: "AW-18572715513/53DJCMWnn7gdEPnLlJhF",
    callback: "AW-18572715513/tljbCMunn7gdEPnLlJhF",
    signup: "AW-18572715513/o60OCM6nn7gdEPnLlJhF"
  };
  const pickLabel = (kind) => {
    if (kind && LABELS[kind]) return LABELS[kind];
    return /consultation/i.test(window.location.pathname) ? LABELS.callback : LABELS.enquiry;
  };
  const isLeadRequest = (url, method) => {
    try {
      const u = new URL(url, window.location.origin);
      if (u.origin !== window.location.origin) return false;
      if (String(method || "GET").toUpperCase() !== "POST") return false;
      return u.pathname === "/" || u.pathname === "/.netlify/functions/account-auth";
    } catch (e) { return false; }
  };
  window.lfxFireLead = (source, kind) => {
    try {
      const key = "ladfox_lead_fired_" + (kind || "default");
      const last = Number(sessionStorage.getItem(key) || 0);
      if (Date.now() - last < 60000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch (e) { /* ignore */ }
    try {
      if (typeof window.gtag === "function") {
        window.gtag("event", "conversion", { send_to: pickLabel(kind), value: 1, currency: "GBP", transport_type: "beacon" });
        window.gtag("event", "generate_lead", { form_name: source || "site-form" });
      }
    } catch (e) { /* ignore */ }
  };
  if (typeof window.fetch === "function" && !window.__lfxFetchWrapped) {
    window.__lfxFetchWrapped = true;
    const original = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      const method = (init && init.method) || (input && input.method) || "GET";
      let anon = false;
      try { const b = init && init.body; anon = typeof b === "string" && /"anonymous"\s*:\s*true/.test(b); } catch (e) { /* ignore */ }
      /* A plain click through to the enquiry page creates an anonymous account: that is not a lead. */
      const lead = isLeadRequest(url, method) && !anon;
      const p = original(input, init);
      if (lead) {
        p.then((res) => { if (res && res.ok) window.lfxFireLead("fetch-form", /account-auth/.test(url) ? "signup" : undefined); }).catch(() => {});
      }
      return p;
    };
  }
})();

/* Google Ads: count a click on any WhatsApp link as a "Contact" conversion (label created 24 Oct 2026). */
(function () {
  "use strict";
  const WA_LABEL = "AW-18572715513/Dn_RCMinn7gdEPnLlJhF";
  document.addEventListener("click", function (ev) {
    try {
      const a = ev.target && ev.target.closest ? ev.target.closest('a[href*="wa.me"], a[href*="api.whatsapp.com"], a[href*="whatsapp.com/send"]') : null;
      if (!a || typeof window.gtag !== "function") return;
      window.gtag("event", "conversion", { send_to: WA_LABEL, value: 1, currency: "GBP", transport_type: "beacon" });
      window.gtag("event", "whatsapp_click", { link_url: "wa.me" });
    } catch (e) { /* never block the link */ }
  }, true);
})();
