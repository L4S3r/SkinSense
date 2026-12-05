import { SOAP_CATALOG } from "../data/soapCatalog.js";

const HYDRATING_ACTIVES = ["shea", "vitamin e", "vit e", "oat", "jojoba", "aloe", "honey"];
const BALANCING_ACTIVES = ["terpinen", "sidr", "acemannan", "cucurbitacin"];

function getMoistureLevel(moisture) {
  if (typeof moisture !== "number" || !Number.isFinite(moisture)) return null;
  if (moisture < 40) return "low";
  if (moisture <= 70) return "medium";
  return "good";
}

function buildTips(skinType, moistureLevel) {
  const skinTipsMap = {
    oily: [
      "Cleanse gently morning and evening to reduce excess shine without stripping your skin.",
      "Use a lightweight, oil-free moisturizer to help keep pores balanced.",
    ],
    dry: [
      "Wash with a gentle, hydrating cleanser and avoid hot water.",
      "Apply a nourishing moisturizer right after cleansing to lock in hydration.",
    ],
    combination: [
      "Gently cleanse the T-zone while keeping your cheeks well hydrated.",
      "Choose a balanced soap that clarifies pores without over-drying dry areas.",
    ],
    normal: [
      "Maintain a gentle daily cleansing routine to preserve natural skin balance.",
      "Apply daily sunscreen to protect skin clarity and tone.",
    ],
  };

  const moistureTipsMap = {
    low: "Low moisture index: prioritize daily hydration and drink plenty of water.",
    medium: "Medium moisture index: keep up regular light moisturizing after cleansing.",
    good: "Good moisture index: maintain your current routine and avoid harsh scrubs.",
  };

  const tips = [
    ...(skinTipsMap[skinType] || ["Cleanse gently with lukewarm water and pat dry with a soft towel."]),
  ];
  if (moistureLevel && moistureTipsMap[moistureLevel]) {
    tips.push(moistureTipsMap[moistureLevel]);
  }
  return tips;
}

function scoreSoap(soap, { skinType, moistureLevel, oiliness, redness }) {
  let score = 0;

  // 1. Skin type match (existing field: bestForSkinTypes)
  if (skinType && Array.isArray(soap.bestForSkinTypes) && soap.bestForSkinTypes.includes(skinType)) {
    score += 3;
  }

  // 2. Benefit match (existing field: targetsConcerns)
  const concerns = Array.isArray(soap.targetsConcerns) ? soap.targetsConcerns : [];
  if (moistureLevel === "low") {
    if (concerns.includes("dehydration")) score += 3;
    if (concerns.includes("dullness")) score += 1;
  }
  if (typeof oiliness === "number" && Number.isFinite(oiliness) && oiliness >= 60) {
    if (concerns.includes("enlarged_pores")) score += 2;
    if (concerns.includes("acne")) score += 2;
  }
  if (redness && concerns.includes("redness")) {
    score += 2;
  }

  // 3. Ingredients match (existing field: keyActives)
  const activesText = Array.isArray(soap.keyActives) ? soap.keyActives.join(" ").toLowerCase() : "";
  if (moistureLevel === "low" && HYDRATING_ACTIVES.some((a) => activesText.includes(a))) {
    score += 1;
  }
  if ((skinType === "oily" || (typeof oiliness === "number" && oiliness >= 60)) &&
      BALANCING_ACTIVES.some((a) => activesText.includes(a))) {
    score += 1;
  }

  return score;
}

/**
 * Build English skincare tips, moisture level, and top 3 matching soaps from SOAP_CATALOG.
 * @param {{ skinType?: string|null, moisture?: number|null, oiliness?: number|null, redness?: boolean }} input
 * @returns {{ tips: string[], products: Array<object>, moistureLevel: "low"|"medium"|"good"|null }}
 */
export function buildAdvice({ skinType = null, moisture = null, moistureRaw = null, oiliness = null, redness = false } = {}) {
  const normalizedSkinType = typeof skinType === "string" ? skinType.trim().toLowerCase() : null;
  const moistureLevel = getMoistureLevel(moistureRaw ?? moisture);
  const tips = buildTips(normalizedSkinType, moistureLevel);

  const products = SOAP_CATALOG
    .map((soap) => ({
      ...soap,
      score: scoreSoap(soap, {
        skinType: normalizedSkinType,
        moistureLevel,
        oiliness,
        redness: Boolean(redness),
      }),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (a.cautions?.length || 0) - (b.cautions?.length || 0);
    })
    .slice(0, 3);

  return { tips, products, moistureLevel };
}
