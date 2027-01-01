(function () {
  "use strict";
  // First-party Google Ads click IDs, kept so an enquiry can be matched to the ad click.
  // The cookie policy treats attribution needed to complete an enquiry as essential storage.
  // This does not load or change Google Ads tags or conversion events.
  var KEYS = ["gclid", "gbraid", "wbraid"];
  var STORE = "lfx_ads";
  var MAX_AGE = 90 * 24 * 60 * 60;

  var clean = function (value) {
    var text = String(value || "").trim().slice(0, 200);
    if (!text || /[\s<>;,]/.test(text)) return "";
    return text;
  };

  var readCookie = function () {
    try {
      var match = document.cookie.match(/(?:^|; )lfx_ads=([^;]*)/);
      if (!match) return {};
      var parsed = JSON.parse(decodeURIComponent(match[1]));
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) {
      return {};
    }
  };

  var readLocal = function () {
    try {
      var parsed = JSON.parse(localStorage.getItem(STORE) || "null");
      if (!parsed || !parsed.exp || Date.now() > parsed.exp) return { ids: {}, exp: 0 };
      return { ids: parsed.ids && typeof parsed.ids === "object" ? parsed.ids : {}, exp: parsed.exp };
    } catch (e) {
      return { ids: {}, exp: 0 };
    }
  };

  var write = function (ids, maxAge) {
    var payload = {};
    KEYS.forEach(function (key) {
      if (ids[key]) payload[key] = ids[key];
    });
    if (!Object.keys(payload).length) return;
    var age = Math.max(1, Math.floor(maxAge || MAX_AGE));
    var secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = STORE + "=" + encodeURIComponent(JSON.stringify(payload)) + "; Max-Age=" + age + "; Path=/; SameSite=Lax" + secure;
    try {
      localStorage.setItem(STORE, JSON.stringify({ exp: Date.now() + age * 1000, ids: payload }));
    } catch (e) { /* private mode can block storage */ }
  };

  var current = function () {
    var ids = {};
    var cookie = readCookie();
    var local = readLocal();
    KEYS.forEach(function (key) {
      var value = clean(cookie[key]) || clean(local.ids[key]);
      if (value) ids[key] = value;
    });
    var arrived = false;
    try {
      var params = new URLSearchParams(location.search);
      KEYS.forEach(function (key) {
        var value = clean(params.get(key));
        if (value) {
          ids[key] = value;
          arrived = true;
        }
      });
    } catch (e) { /* ignore a bad query string */ }
    if (arrived) write(ids, MAX_AGE);
    else if (Object.keys(ids).length && !clean(cookie.gclid) && !clean(cookie.gbraid) && !clean(cookie.wbraid)) {
      var left = local.exp ? Math.ceil((local.exp - Date.now()) / 1000) : MAX_AGE;
      write(ids, left);
    }
    return ids;
  };

  window.lfxClickIds = current;

  var enquiryForm = function (form) {
    if (!form || form.tagName !== "FORM") return false;
    var name = String(form.getAttribute("name") || form.id || "");
    return form.hasAttribute("data-netlify") || /quick-enquiry|consultation|contact-us|diamond-sourcing|beat-price-quote|requestForm/.test(name);
  };

  var fillForm = function (form) {
    if (!enquiryForm(form)) return;
    var ids = current();
    KEYS.forEach(function (key) {
      if (!ids[key]) return;
      var input = form.querySelector('input[name="' + key + '"]');
      if (!input) {
        input = document.createElement("input");
        input.type = "hidden";
        input.name = key;
        form.appendChild(input);
      }
      if (!input.value) input.value = ids[key];
    });
  };

  var fillAll = function () {
    document.querySelectorAll("form").forEach(fillForm);
  };

  document.addEventListener("submit", function (event) {
    fillForm(event.target);
  }, true);

  var attachBody = function (body) {
    var ids = current();
    if (!ids.gclid && !ids.gbraid && !ids.wbraid) return body;
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      KEYS.forEach(function (key) {
        if (ids[key] && !body.get(key)) body.set(key, ids[key]);
      });
      return body;
    }
    if (typeof body === "string" && /(?:^|&)form-name=/.test(body)) {
      var params = new URLSearchParams(body);
      KEYS.forEach(function (key) {
        if (ids[key] && !params.get(key)) params.set(key, ids[key]);
      });
      return params.toString();
    }
    return body;
  };

  if (typeof window.fetch === "function" && !window.__lfxClickFetch) {
    window.__lfxClickFetch = true;
    var original = window.fetch.bind(window);
    window.fetch = function (input, init) {
      try {
        var url = typeof input === "string" ? input : (input && input.url) || "";
        var method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
        var path = new URL(url, location.origin).pathname;
        if (method === "POST" && path === "/" && init && init.body) {
          init = Object.assign({}, init, { body: attachBody(init.body) });
        }
      } catch (e) { /* never block the enquiry */ }
      return original(input, init);
    };
  }

  current();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fillAll);
  else fillAll();
})();
