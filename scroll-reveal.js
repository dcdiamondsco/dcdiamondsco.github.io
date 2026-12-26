(() => {
  if (document.body.hasAttribute("data-reveal-none")) {
    return;
  }

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  if (reducedMotionQuery.matches) {
    return;
  }

  const selectors = document.body.hasAttribute("data-reveal-text-only") ? [
    "main h1",
    "main h2",
    "main p"
  ] : [
    "header > *",
    "main > *",
    "main section",
    "main article",
    "main form",
    "main label",
    "main .shell > *",
    "main .panel",
    "main .card",
    "main .copy",
    "main .media",
    "main .media-column",
    "main .media-copy-block",
    "main .layout",
    "main .route",
    "main .route > *",
    "main .spec-card",
    "main .size-panel",
    "main .size-panel > *",
    "main .field",
    "main .actions > *",
    "main .similar-cta",
    "main .faq",
    "main .faq-list details",
    "main .hero-actions > *",
    "main .hero-copy > *",
    "main .hero-trust > *",
    "main .wk-card",
    "main .wk-steps li",
    "main .wk-faq details",
    "main .wk-quote",
    "footer > *"
  ];

  const targets = Array.from(
    new Set(
      selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)))
    )
  ).filter((element) => !element.closest("#quickMessagePanel") && !element.closest(".wk-hero"))
    .filter((element) => element.getBoundingClientRect().top > window.innerHeight * 0.85);

  if (!targets.length) {
    return;
  }

  targets.forEach((element) => {
    element.classList.add("scroll-blackout");
  });

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        entry.target.classList.toggle("is-visible", entry.isIntersecting);
      });
    },
    {
      threshold: 0,
      rootMargin: "0px 0px 10% 0px"
    }
  );

  targets.forEach((element) => {
    observer.observe(element);
  });
})();
