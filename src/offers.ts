export type OfferTerms =
  | { kind: "lower-price"; oldPrice: number; percentage?: number }
  | { kind: "percentage"; percentage: number; minQuantity: number; orMore: boolean }
  | { kind: "bonus"; quantity: number; bonusQuantity: number }
  | { kind: "bundle"; quantity: number; bundlePrice: number }
  | { kind: "unknown"; type: string };

export type Offer = {
  terms: OfferTerms;
  needsCard: boolean;
  mixAndMatch: boolean;
  activated: boolean;
  validTo?: string;
};

export function toOffer(raw: unknown): Offer | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const offer: Offer = {
    terms: termsFrom(record),
    needsCard: record.loyaltyCardRequired === true,
    mixAndMatch: record.mixAndMatch === true,
    activated: typeof record.status !== "string" || record.status === "activated",
  };
  if (typeof record.validTo === "string" && record.validTo.length >= 10) offer.validTo = record.validTo.slice(0, 10);
  return offer;
}

export function formatOffer(offer: Offer): string {
  const parts = [describe(offer.terms)];
  if (offer.mixAndMatch) parts.push("mix and match");
  if (offer.needsCard) parts.push("loyalty card");
  if (!offer.activated) parts.push("not activated");
  if (offer.validTo) parts.push(`until ${offer.validTo}`);
  return `Offer: ${parts.join(", ")}`;
}

function termsFrom(record: Record<string, unknown>): OfferTerms {
  const type = typeof record.type === "string" ? record.type : "";
  const percentage = positive(record.percentage);
  const quantity = positive(record.quantity);
  if (type === "Discount") {
    const oldPrice = positive(record.oldPrice);
    if (oldPrice !== undefined) {
      return percentage === undefined ? { kind: "lower-price", oldPrice } : { kind: "lower-price", oldPrice, percentage };
    }
  }
  if (type === "CategoryPercentage") {
    const minQuantity = positive(record.minQuantity);
    if (percentage !== undefined && minQuantity !== undefined) {
      return { kind: "percentage", percentage, minQuantity, orMore: record.orMore === true };
    }
  }
  if (type === "XPlusN") {
    const bonusQuantity = positive(record.bonusQuantity);
    if (quantity !== undefined && bonusQuantity !== undefined) return { kind: "bonus", quantity, bonusQuantity };
  }
  if (type === "XForY") {
    const bundlePrice = positive(record.promotionPrice);
    if (quantity !== undefined && bundlePrice !== undefined) return { kind: "bundle", quantity, bundlePrice };
  }
  return { kind: "unknown", type: type || "unnamed" };
}

function describe(terms: OfferTerms): string {
  switch (terms.kind) {
    case "lower-price":
      return `was ${terms.oldPrice}${terms.percentage === undefined ? "" : ` (-${terms.percentage}%)`}`;
    case "percentage":
      return `${terms.percentage}% off when you buy ${terms.minQuantity}${terms.orMore ? " or more" : ""}`;
    case "bonus":
      return `buy ${terms.quantity}, get ${terms.bonusQuantity} free`;
    case "bundle":
      return `${terms.quantity} for ${terms.bundlePrice}`;
    case "unknown":
      return `see the shop site (${terms.type})`;
  }
}

function positive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}
