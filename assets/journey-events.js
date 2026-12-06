/* Drop-off journey events (Google Analytics). Engagement events only: they are not conversions
   and never include anything the visitor types. */
(function () {
  var send = function (name, params) {
    try { if (typeof window.gtag === "function") window.gtag("event", name, params || {}); } catch (e) { /* never block the page */ }
  };
  var page = location.pathname;
  var once = function (key, fn) {
    var k = "lfx_j_" + key + "_" + page;
    try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1"); } catch (e) { /* ignore */ }
    fn();
  };

  /* 1. Scrolled past the hero (site pages with a Create My Ring button) */
  var main = document.getElementById("ringDesignerLink");
  if (main && "IntersectionObserver" in window) {
    var hero = main.closest(".hero") || main.closest("section,aside,header") || main.parentElement;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting && en.boundingClientRect.bottom < 0) {
          once("hero", function () { send("hero_scrolled_past", { page_path: page }); });
          io.disconnect();
        }
      });
    });
    io.observe(hero);
  }

  /* 2. Which button was pressed */
  var LABELS = { ringDesignerLink: "create_my_ring", ringBrowseLink: "have_a_look_around", ringPriceLink: "get_a_price" };
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("#ringDesignerLink,#ringBrowseLink,#ringPriceLink");
    if (a) send("journey_button_click", { button: LABELS[a.id], page_path: page });
  }, true);

  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("#rq-call")) send("journey_button_click", { button: "call_us", page_path: page });
  }, true);

  /* 3. Enquiry form: reached it, started it */
  var form = document.getElementById("requestForm");
  if (form) {
    var reached = function () { once("form_reached", function () { send("enquiry_form_reached", { page_path: page }); }); };
    if (!form.classList.contains("hidden")) reached();
    new MutationObserver(function () { if (!form.classList.contains("hidden")) reached(); })
      .observe(form, { attributes: true, attributeFilter: ["class"] });
    var started = function () { if (!form.classList.contains("hidden")) once("form_started", function () { send("enquiry_form_started", { page_path: page }); }); };
    form.addEventListener("input", started, true);
    form.addEventListener("click", function (e) { if (e.target.closest(".chip,.opt,.rq-group")) started(); }, true);
  }
})();
