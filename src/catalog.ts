import { formatOffer, toOffer, type Offer } from "./offers.ts";
import { allowedShopUrl, shopOrigin, shopTarget, type Country } from "./password-sign-in.ts";

export type ProductUnit = {
  type: string;
  min: number;
  max: number;
  step: number;
  initialValue: number;
};

export type CatalogProduct = {
  id: string;
  title: string;
  price: number;
  unit: ProductUnit;
  slug: string;
  unitPrice?: { price: number; per: string };
  offer?: Offer;
};

export type Nutrient = { name: string; value: number };

export type ProductPage = CatalogProduct & {
  description: string;
  ingredients?: string;
  allergens?: string;
  nutrients?: Nutrient[];
};

export type SearchOrder = "priceAsc" | "priceDesc" | "comparativePriceAsc" | "comparativePriceDesc";

export type CatalogResult =
  | { ok: true; products: CatalogProduct[] }
  | { ok: false; reason: "rejected"; status: number };

export type ProductResult =
  | { ok: true; product: ProductPage }
  | { ok: false; reason: "rejected"; status: number };

export const SEARCH_ORDERS = ["priceAsc", "priceDesc", "comparativePriceAsc", "comparativePriceDesc"] as const;
export const SEARCH_LIMIT = 20;
export const SEARCH_LIMIT_MAX = 50;

export async function searchCatalog(input: {
  query: string;
  country: Country;
  origin?: string;
  limit?: number;
  offersOnly?: boolean;
  order?: SearchOrder;
}): Promise<CatalogResult> {
  const shop = allowedShopUrl(input.origin ?? shopOrigin(input.country));
  if (!shop) return { ok: false, reason: "rejected", status: 0 };
  const url = new URL("/proxy/api/v1/search/constructor/search", shop);
  url.searchParams.set("searchText", input.query);
  url.searchParams.set("limit", String(input.limit ?? SEARCH_LIMIT));
  if (input.offersOnly) url.searchParams.set("discountFilter", "loyalty");
  if (input.order) url.searchParams.set("ordering", input.order);
  const response = await shopGet(url, input.country);
  if (!response.ok) return { ok: false, reason: "rejected", status: response.status };
  const payload = (await response.json()) as { inventories?: ShopProduct[] };
  const products = (payload.inventories ?? []).filter((product) => !product.title.startsWith("UAT")).map(toProduct);
  return { ok: true, products };
}

export async function readProduct(input: {
  slug: string;
  country: Country;
  origin?: string;
}): Promise<ProductResult> {
  const shop = allowedShopUrl(input.origin ?? shopOrigin(input.country));
  if (!shop) return { ok: false, reason: "rejected", status: 0 };
  const url = new URL(`/proxy/api/v1/product/by-url/${encodeURIComponent(input.slug)}`, shop);
  const response = await shopGet(url, input.country);
  if (!response.ok) return { ok: false, reason: "rejected", status: response.status };
  const payload = (await response.json()) as ShopProduct & {
    description?: string | null;
    ingredients?: unknown;
    allergens?: unknown;
    nutrients?: unknown;
  };
  const product: ProductPage = { ...toProduct(payload), description: payload.description ?? "" };
  const ingredients = textOf(payload.ingredients);
  const allergens = textOf(payload.allergens);
  const nutrients = nutrientsFrom(payload.nutrients);
  if (ingredients) product.ingredients = ingredients;
  if (allergens) product.allergens = allergens;
  if (nutrients.length > 0) product.nutrients = nutrients;
  return { ok: true, product };
}

export function formatProductLine(product: CatalogProduct): string {
  const unit = product.unit;
  const parts = [
    product.title,
    String(product.price),
    product.slug,
    product.id,
    `${unit.type} ${unit.min}-${unit.max} step ${unit.step}`,
  ];
  return [...parts, ...priceNotes(product)].join(" — ");
}

export function formatProductPage(product: ProductPage): string {
  const lines = [[product.title, String(product.price), ...priceNotes(product)].join(" — ")];
  if (product.description) lines.push(product.description);
  if (product.ingredients) lines.push(`Ingredients: ${product.ingredients}`);
  if (product.allergens) lines.push(`Allergens: ${product.allergens}`);
  if (product.nutrients) {
    lines.push(`Nutrients: ${product.nutrients.map((nutrient) => `${nutrient.name} ${nutrient.value}`).join(", ")}`);
  }
  return lines.join("\n");
}

function priceNotes(product: CatalogProduct): string[] {
  const notes: string[] = [];
  if (product.unitPrice) notes.push(`${product.unitPrice.price}/${product.unitPrice.per}`);
  if (product.offer) notes.push(formatOffer(product.offer));
  return notes;
}

type ShopProduct = {
  id: string;
  title: string;
  url: string;
  price: number;
  unit: ProductUnit;
  comparativeUnit?: unknown;
  promotion?: unknown;
};

function toProduct(raw: ShopProduct): CatalogProduct {
  const product: CatalogProduct = {
    id: raw.id,
    title: raw.title,
    price: raw.price,
    unit: raw.unit,
    slug: raw.url,
  };
  const unitPrice = unitPriceFrom(raw.comparativeUnit);
  const offer = toOffer(raw.promotion);
  if (unitPrice) product.unitPrice = unitPrice;
  if (offer) product.offer = offer;
  return product;
}

function unitPriceFrom(raw: unknown): { price: number; per: string } | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { price, type } = raw as { price?: unknown; type?: unknown };
  if (typeof price !== "number" || typeof type !== "string" || type.length === 0) return undefined;
  return { price, per: type };
}

function nutrientsFrom(raw: unknown): Nutrient[] {
  if (!raw || typeof raw !== "object") return [];
  const nutrients: Nutrient[] = [];
  for (const [name, entry] of Object.entries(raw)) {
    const value = entry && typeof entry === "object" ? (entry as { value?: unknown }).value : undefined;
    if (typeof value === "number") nutrients.push({ name, value });
  }
  return nutrients;
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

async function shopGet(url: URL, country: Country): Promise<Response> {
  const target = shopTarget(country);
  return fetch(url, {
    headers: {
      accept: "application/json",
      "x-target": target,
      "x-source": target,
    },
  });
}
