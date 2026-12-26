import Stripe from "stripe";
import { cleanMetadata, getSiteUrl, json, readJsonBody } from "./http.mjs";

// The Perfect Ring: fixed prices, set here on the server (never trusted from the browser).
const PRODUCT = Object.freeze({ slug: "the-perfect-ring", name: "The Perfect Ring", currency: "gbp", priceVersion: "2026-12-07" });
const PRICES_GBP = Object.freeze({ Lab: 9999, Natural: 19999 });
const METALS = Object.freeze({
  "18k Yellow Gold": "perfect-ring-gold-front.webp",
  "18k Rose Gold": "perfect-ring-rose-front.webp",
  "18k White Gold": "perfect-ring-platinum-front.webp",
  "Platinum": "perfect-ring-platinum-front.webp"
});
const SIZES = Object.freeze(["H","H 1/2","I","I 1/2","J","J 1/2","K","K 1/2","L","L 1/2","M","M 1/2","N","N 1/2","O","O 1/2","P","P 1/2","Q","Q 1/2","R","R 1/2","S","S 1/2","T","T 1/2","U","U 1/2","V","V 1/2","W","W 1/2","X","X 1/2","Y","Z","Z+1","Z+2"]);

const cleanEngraving = (value) => String(value || "").replace(/[^A-Za-z0-9 &.,'\u2019\-\/]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);

const getStripe = () => {
  const key = String(process.env.STRIPE_SECRET_KEY || "").trim();
  return key ? new Stripe(key) : null;
};
const validRequestId = (value) => /^[A-Za-z0-9_-]{12,100}$/.test(String(value || ""));

export default async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { Allow: "POST" });
  const stripe = getStripe();
  if (!stripe) return json({ error: "Secure checkout is temporarily unavailable." }, 503);

  try {
    const body = await readJsonBody(request);
    const s = body?.selections || {};
    const metal = String(s.metal || "");
    const stoneType = String(s.stoneType || "");
    const ringSize = String(s.ringSize || "");
    if (!Object.hasOwn(METALS, metal)) throw new Error("Invalid metal selection.");
    if (!Object.hasOwn(PRICES_GBP, stoneType)) throw new Error("Invalid diamond selection.");
    if (!SIZES.includes(ringSize)) throw new Error("Invalid ring size.");
    const requestId = cleanMetadata(body?.requestId, 100);
    if (!validRequestId(requestId)) throw new Error("Invalid checkout request.");

    const engraving = cleanEngraving(body?.engraving);
    const price = PRICES_GBP[stoneType];
    const siteUrl = getSiteUrl(request);
    const orderReference = `LFX-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const description = `${metal}, 1ct round ${stoneType === "Lab" ? "lab-grown" : "natural"} D Flawless diamond, excellent cut, polish and symmetry, no fluorescence, certified. UK size ${ringSize}.${engraving ? ` Engraving: "${engraving}".` : ""}`;

    const metadataValues = {
      order_reference: orderReference, product_slug: PRODUCT.slug, product: PRODUCT.name, price_version: PRODUCT.priceVersion,
      metal, stone_type: stoneType === "Lab" ? "Lab Diamond" : "Natural Diamond", shape: "Round", stone_size: "1.00ct",
      colour: "D", clarity: "FL", ring_size: ringSize, engraving, charged_price_gbp: String(price), regular_price_gbp: String(price), sale_active: "false"
    };
    const attribution = body?.attribution && typeof body.attribution === "object" ? body.attribution : {};
    for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "gbraid", "wbraid"]) {
      if (attribution[key]) metadataValues[key] = cleanMetadata(attribution[key], 200);
    }
    const metadata = Object.fromEntries(Object.entries(metadataValues).map(([k, v]) => [k, cleanMetadata(v)]).filter(([, v]) => v !== ""));

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      locale: "en-GB",
      submit_type: "pay",
      client_reference_id: orderReference,
      customer_creation: "always",
      billing_address_collection: "required",
      phone_number_collection: { enabled: true },
      shipping_address_collection: { allowed_countries: ["GB"] },
      success_url: `${siteUrl}/checkout-success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/the-perfect-ring?checkout=cancelled`,
      line_items: [{ quantity: 1, price_data: { currency: PRODUCT.currency, unit_amount: price * 100, product_data: {
        name: PRODUCT.name, description, images: [new URL(`/Images/${METALS[metal]}`, `${siteUrl}/`).href], metadata } } }],
      metadata,
      payment_intent_data: { metadata },
      custom_text: { submit: { message: "Your ring specification and total are shown above. LADFOX will contact you before manufacture begins." } }
    }, { idempotencyKey: `ladfox-${requestId}` });

    if (!session.url) throw new Error("Stripe did not return a checkout URL.");
    return json({ url: session.url, sessionId: session.id, orderReference, priceGbp: price });
  } catch (error) {
    console.error("create-perfect-ring-session failed", error);
    const isCustomerError = error instanceof Error && /^Invalid/.test(error.message);
    return json({ error: isCustomerError ? error.message : "Secure checkout could not be started. Please try again or contact LADFOX." }, isCustomerError ? 400 : 500);
  }
};
