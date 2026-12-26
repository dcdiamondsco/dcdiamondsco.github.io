import { SALE_ENDS_AT } from "./sale.mjs";
// Instant price on the ring request form (account page). Prices are without VAT and are the
// "after 20% off" price; the struck-through "was" price is price / 0.8 in whole pounds.
// account.html keeps a copy of FORM_PRICE_LADDER for the live display; test/form-pricing.test.mjs
// checks the two match. The server always recomputes the price before saving it.

// Lab-grown diamond ring price by centre stone size (carats). Starts at £1,999 on the smallest stone. Sizes in between are priced on a
// straight line between their neighbours, rounded up to end in 9, so every slider notch moves.
export const FORM_PRICE_LADDER = Object.freeze([
  [0.3, 1999],
  [1.0, 2099],
  [1.5, 2299],
  [2.0, 2599],
  [3.0, 2795],
  [4.0, 3399],
  [5.0, 3999],
  [6.0, 4599],
  [7.0, 5199],
  [8.0, 5799],
  [9.0, 6399],
  [10.0, 6999]
]);

// The slider's last notch is "10ct+", which is a personal quote.
// Style add-ons, added on top of the ladder price (the "was" price is still the total / 0.8).
// Every add-on picked is added (halo + hidden halo = £700). A "group" would make same-group add-ons count once.
export const pickAddons = (picked) => {
  const hits = FORM_STYLE_ADDONS.filter((a) => a.styles.some((st) => picked.includes(st)));
  return hits.filter((a) => !a.group || !hits.some((b) => b.group === a.group && (b.gbp > a.gbp || (b.gbp === a.gbp && hits.indexOf(b) < hits.indexOf(a)))));
};
// For a three-stone ring the size slider is the total carat weight.
export const FORM_STYLE_ADDONS = Object.freeze([{ "label": "pav\u00e9 band", "styles": ["Pave band"], "gbp": 200 }, { "label": "three-stone setting", "styles": ["Three-stone"], "gbp": 350 }, { "label": "halo", "styles": ["Halo"], "gbp": 350 }, { "label": "hidden halo", "styles": ["Hidden halo"], "gbp": 350 }]);

// Metal add-ons on top of the gold price.
export const FORM_METAL_ADDONS = Object.freeze({ Platinum: 250 });

export const FORM_MAX_PRICED_CARAT = 9.5;

// Stone choices on the form that get a price. Natural diamonds and gemstones are quoted personally.
// Lab gemstones are priced the same as lab-grown diamonds (David, 21 Dec 2026).
const PRICED_STONES = new Set(["Lab-grown diamond", "Lab gemstone", "Not sure", "Need help", ""]);
// Only rings get the ring price; necklaces, bracelets and the rest are quoted personally.
const PRICED_TYPES = new Set(["Engagement ring", "Other ring", ""]);

const endIn9 = (raw) => Math.ceil((raw + 1) / 10) * 10 - 1;
export const formWasPrice = (price) => Math.round(price / 0.8);

// The 20% off runs until midnight on New Year's Eve (UK time = 00:00 GMT on 1 Jan). After that the
// full price (the old "was" price) is charged and shown with no strikethrough or timer.
export const FORM_SALE_ENDS_AT = SALE_ENDS_AT;

export const ladderPrice = (carat) => {
  const pts = FORM_PRICE_LADDER;
  if (carat <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i += 1) {
    const [c1, p1] = pts[i];
    if (carat <= c1 + 1e-9) {
      const [c0, p0] = pts[i - 1];
      if (Math.abs(carat - c1) < 1e-9) return p1;
      return endIn9(p0 + (p1 - p0) * ((carat - c0) / (c1 - c0)));
    }
  }
  return null;
};

// { priced: true, priceGbp, wasGbp } or { priced: false, reason }.
export const formQuote = ({ carat, stone = "", type = "", styles = "", metal = "", now = new Date() } = {}) => {
  const c = carat === "" || carat === null || carat === undefined ? NaN : Number(carat);
  const s = String(stone || "").trim();
  const base = { carat: Number.isFinite(c) ? Math.round(c * 10) / 10 : null, stone: s.slice(0, 40) };
  if (!PRICED_TYPES.has(String(type || "").trim())) return { ...base, priced: false, reason: "type" };
  if (!Number.isFinite(c) || c < 0.3 || c > 10) return { ...base, priced: false, reason: "size" };
  if (!PRICED_STONES.has(s)) return { ...base, priced: false, reason: "stone" };
  if (c > FORM_MAX_PRICED_CARAT + 1e-9) return { ...base, priced: false, reason: "size" };
  const picked = String(styles || "").split(",").map((x) => x.trim());
  const addons = pickAddons(picked);
  const metalGbp = FORM_METAL_ADDONS[String(metal || "").trim()] || 0;
  if (metalGbp) addons.push({ label: String(metal).trim().toLowerCase(), gbp: metalGbp });
  const salePriceGbp = ladderPrice(c) + addons.reduce((sum, a) => sum + a.gbp, 0);
  const fullPriceGbp = formWasPrice(salePriceGbp);
  const saleActive = new Date(now).getTime() < Date.parse(FORM_SALE_ENDS_AT);
  return { ...base, priced: true, priceGbp: saleActive ? salePriceGbp : fullPriceGbp, wasGbp: saleActive ? fullPriceGbp : null, saleActive, saleEndsAt: FORM_SALE_ENDS_AT, ...(addons.length ? { addons: Object.fromEntries(addons.map((a) => [a.label, a.gbp])) } : {}) };
};
