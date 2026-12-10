import Stripe from "stripe";
import { cleanMetadata, getSiteUrl, json, readJsonBody } from "./http.mjs";
import { saleEndsAt } from "./sale.mjs";
import { SALE } from "./pricing.mjs";

const PRODUCT = Object.freeze({
  slug: "our-trilogy-ring",
  name: "Our Trilogy Ring",
  currency: "gbp",
  imagePath: "Images/trilogy.png"
});

const VALID_REQUEST_ID = /^[A-Za-z0-9_-]{12,100}$/;
const ALLOWED = Object.freeze({
  metals: new Set(["9k Yellow Gold", "9k White Gold", "9k Rose Gold", "14k Yellow Gold", "18k Yellow Gold", "14k White Gold", "18k White Gold", "14k Rose Gold", "18k Rose Gold", "Platinum"]),
  colours: new Set(["D", "E", "F", "G"]),
  clarities: new Set(["SI1", "VS2", "VS1", "VVS2", "VVS1", "FL"]),
  ringSizes: new Set(["J", "J 1/2", "K", "K 1/2", "L", "L 1/2", "M", "M 1/2", "N", "N 1/2", "O", "O 1/2", "P", "P 1/2", "Q"]),
  shapes: new Set(["Round", "Oval", "Emerald", "Radiant", "Cushion", "Elongated cushion", "Pear", "Marquise", "Asscher"]),
  sideShapes: new Set(["pear", "tapered baguette", "trapezoid"]),
  elongated: new Set(["Yes", "No"])
});

const SHOP_DESIGNS = new Set([
  "Oval centre with pear sides", "Oval centre with tapered baguette sides",
  "Round centre with pear sides", "Round centre with tapered baguette sides",
  "Emerald centre with trapezoid sides", "Emerald centre with tapered baguette sides",
  "Radiant centre with trapezoid sides", "Radiant centre with pear sides",
  "Elongated cushion centre with pear sides", "Elongated cushion centre with trapezoid sides",
  "Cushion centre with pear sides", "Pear centre with pear sides",
  "Marquise centre with pear sides", "Asscher centre with trapezoid sides"
]);

// Centre stone adjustments match the Signature Collection; side shapes share one price.
const shapeAdjustmentMap = Object.freeze({
  Round: 0, Oval: 45, Emerald: 85, Radiant: 75, Cushion: 55,
  "Elongated cushion": 55, Pear: 70, Marquise: 95, Asscher: 0
});

const getStripe = () => {
  const key = String(process.env.STRIPE_SECRET_KEY || "").trim();
  return key ? new Stripe(key) : null;
};

const cleanText = (value, maxLength = 120) => String(value ?? "").trim().slice(0, maxLength);
const requireAllowed = (value, allowed, fieldName) => {
  const cleaned = cleanText(value);
  if (!allowed.has(cleaned)) throw new Error(`Invalid ${fieldName}.`);
  return cleaned;
};

const parseCarat = (value) => {
  const numeric = Number.parseFloat(String(value ?? "").replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(numeric) || numeric < 0.5 || numeric > 6) {
    throw new Error("Centre stone size must be between 0.5 ct and 6.0 ct.");
  }
  const rounded = Math.round(numeric * 10) / 10;
  if (Math.abs(numeric - rounded) > 0.0001) throw new Error("Centre stone size must use 0.1 ct increments.");
  return rounded;
};

const sizeMultiplier = (size) => {
  if (size <= 1.0) return 1;
  if (size <= 1.2) return 1.05;
  if (size <= 1.5) return 1.12;
  if (size <= 1.8) return 1.22;
  if (size <= 2.2) return 1.339;
  if (size <= 2.5) return 1.48;
  if (size <= 3.0) return 1.68;
  if (size <= 3.5) return 1.92;
  if (size <= 4.0) return 2.2;
  if (size <= 4.5) return 2.54;
  return 2.9;
};

const clarityMultiplierMap = Object.freeze({
  SI1: 1,
  VS2: 1.03,
  VS1: 1.06,
  VVS2: 1.09,
  VVS1: 1.12,
  FL: 1.18
});

const colourAdjustmentMap = Object.freeze({
  D: 0,
  E: -60,
  F: -120,
  G: -220
});

const metalAdjustmentMap = Object.freeze({
  "9k Yellow Gold": -370,
  "9k White Gold": -370,
  "9k Rose Gold": -370,
  "14k Yellow Gold": -120,
  "18k Yellow Gold": 0,
  "14k White Gold": -40,
  "18k White Gold": 80,
  "14k Rose Gold": -40,
  "18k Rose Gold": 80,
  Platinum: 220
});

export const validateSelections = (raw = {}) => {
  const metal = requireAllowed(raw.metal, ALLOWED.metals, "metal");
  const shape = requireAllowed(raw.shape || "Round", ALLOWED.shapes, "shape");
  const design = cleanText(raw.design);
  const sideShape = design ? requireAllowed(raw.sideShape, ALLOWED.sideShapes, "side stone shape") : "";
  if (design && (!SHOP_DESIGNS.has(design) || design !== `${shape} centre with ${sideShape} sides`)) {
    throw new Error("Invalid trilogy design.");
  }
  const elongated = requireAllowed(raw.elongated || (shape === "Elongated cushion" ? "Yes" : "No"), ALLOWED.elongated, "stone proportion");
  if ((shape === "Elongated cushion" && elongated !== "Yes") ||
      (elongated === "Yes" && !["Emerald", "Radiant", "Cushion", "Elongated cushion"].includes(shape))) {
    throw new Error("Invalid stone proportion.");
  }
  const clarity = requireAllowed(raw.clarity, ALLOWED.clarities, "clarity");
  const colour = requireAllowed(raw.colour, ALLOWED.colours, "colour");
  const ringSize = requireAllowed(raw.ringSize || raw.ring_size, ALLOWED.ringSizes, "ring size");
  const carat = parseCarat(raw.stoneSize || raw.stone_size);

  return {
    metal,
    shape,
    sideShape,
    design,
    elongated,
    clarity,
    colour,
    ringSize,
    carat,
    stoneSize: `${carat.toFixed(1)} ct`
  };
};

export const priceSelections = (selections) => {
  const rawPrice = (1999 * sizeMultiplier(selections.carat) * clarityMultiplierMap[selections.clarity])
    + colourAdjustmentMap[selections.colour]
    + metalAdjustmentMap[selections.metal]
    + shapeAdjustmentMap[selections.shape]
    + (selections.elongated === "Yes" && selections.shape !== "Elongated cushion" ? 60 : 0)
    + (selections.shape === "Elongated cushion" ? 60 : 0);
  const salePriceGbp = Math.max(1999, Math.round(rawPrice));
  // Same rolling weekly sale as the other rings: ends midnight UK time on Sunday, "was" price = sale price x SALE.regularMarkup.
  const regularPriceGbp = Math.ceil((salePriceGbp * SALE.regularMarkup + 1) / 10) * 10 - 1;
  const saleActive = true;

  return {
    ...selections,
    salePriceGbp,
    regularPriceGbp,
    priceGbp: saleActive ? salePriceGbp : regularPriceGbp,
    saleActive,
    saleEndsAt: saleEndsAt(),
    discountPercent: Math.round((1 - salePriceGbp / regularPriceGbp) * 100),
    description: `${selections.metal} trilogy ring with a ${selections.stoneSize} ${selections.elongated === "Yes" && selections.shape !== "Elongated cushion" ? "elongated " : ""}${selections.shape.toLowerCase()} lab-grown centre diamond${selections.sideShape ? ` and ${selections.sideShape} side stones` : ""}, ${selections.colour} colour, ${selections.clarity} clarity, UK size ${selections.ringSize}.`
  };
};

const cleanEngraving = (value) => String(value || "").replace(/[^A-Za-z0-9 &.,'\u2019\-\/]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);

export default async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { Allow: "POST" });

  const stripe = getStripe();
  if (!stripe) return json({ error: "Secure checkout is temporarily unavailable." }, 503);

  try {
    const body = await readJsonBody(request);
    const selections = validateSelections(body?.selections);
    const priced = priceSelections(selections);

    const requestId = cleanMetadata(body?.requestId, 100);
    if (!VALID_REQUEST_ID.test(requestId)) throw new Error("Invalid checkout request.");

    const siteUrl = getSiteUrl(request);
    const orderReference = `LFX-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const metadata = Object.fromEntries(
      Object.entries({
        order_reference: orderReference,
        product_slug: PRODUCT.slug,
        product: PRODUCT.name,
        metal: priced.metal,
        shape: priced.shape,
        side_shape: priced.sideShape,
        design: priced.design,
        elongated: priced.elongated,
        stone_size: priced.stoneSize,
        colour: priced.colour,
        clarity: priced.clarity,
        ring_size: priced.ringSize,
        engraving: cleanEngraving(body?.engraving),
        charged_price_gbp: String(priced.priceGbp),
        regular_price_gbp: String(priced.regularPriceGbp),
        sale_active: String(priced.saleActive),
        sale_ends_at: priced.saleEndsAt
      }).map(([key, value]) => [key, cleanMetadata(value)]).filter(([, value]) => value !== "")
    );

    const productImage = new URL(PRODUCT.imagePath, `${siteUrl}/`).href;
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
      cancel_url: body?.returnToShop === true
        ? `${siteUrl}/signature-collection.html?setting=Trilogy&checkout=cancelled`
        : `${siteUrl}/trilogy-ring.html?checkout=cancelled`,
      line_items: [{
        quantity: 1,
        price_data: {
          currency: PRODUCT.currency,
          unit_amount: priced.priceGbp * 100,
          product_data: {
            name: PRODUCT.name,
            description: priced.description,
            images: [productImage],
            metadata
          }
        }
      }],
      metadata,
      payment_intent_data: { metadata },
      custom_text: {
        submit: {
          message: "Your trilogy ring specification and total are shown above. LADFOX will contact you before manufacture begins."
        }
      }
    }, {
      idempotencyKey: `ladfox-trilogy-${requestId}`
    });

    if (!session.url) throw new Error("Stripe did not return a checkout URL.");

    return json({
      url: session.url,
      sessionId: session.id,
      orderReference,
      priceGbp: priced.priceGbp
    });
  } catch (error) {
    console.error("create-trilogy-checkout-session failed", error);
    const isCustomerError = error instanceof Error && /^(Invalid|Centre stone|Request)/.test(error.message);
    return json({
      error: isCustomerError ? error.message : "Secure checkout could not be started. Please try again or contact LADFOX."
    }, isCustomerError ? 400 : 500);
  }
};
