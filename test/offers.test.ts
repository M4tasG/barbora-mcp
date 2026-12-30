import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import { formatOffer, toOffer } from "../src/offers.ts";
import { callTool } from "../src/tools.ts";

const DATES = { validFrom: "2026-12-29T00:00:00Z", validTo: "2027-01-04T00:00:00Z" };
const UNIT = { type: "units", min: 1, max: 10, step: 1, initialValue: 1 };
const PICKLES = {
  id: "000000000001391514",
  title: "Marinuoti LEGENDINIAI agurkai, 660 g",
  url: "marinuoti-legendiniai-agurkai-660-g",
  price: 2.09,
  unit: UNIT,
  comparativeUnit: { type: "kg", price: 3.17, priceNet: 6.33, showNetPrice: false },
  promotion: { percentage: 20, minQuantity: 2, orMore: true, status: "activated", id: "4043115", type: "CategoryPercentage", loyaltyCardRequired: true, mixAndMatch: true, ...DATES },
};

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return address.port;
}

function text(raw: unknown): string {
  const offer = toOffer(raw);
  assert.ok(offer);
  return formatOffer(offer);
}

test("a lower loyalty price names the old price and the card", () => {
  assert.equal(
    text({ oldPrice: 3.99, percentage: 34, discountType: "loyaltyPrice", type: "Discount", loyaltyCardRequired: true, mixAndMatch: false, ...DATES }),
    "Offer: was 3.99 (-34%), loyalty card, until 2027-01-04",
  );
});

test("a percentage offer names the quantity it needs", () => {
  assert.equal(text(PICKLES.promotion), "Offer: 20% off when you buy 2 or more, mix and match, loyalty card, until 2027-01-04");
});

test("a bonus offer names the free quantity", () => {
  assert.equal(
    text({ quantity: 1, bonusQuantity: 1, groupPrice: 0, promotionPrice: 0, status: "activated", type: "XPlusN", loyaltyCardRequired: true, mixAndMatch: true, ...DATES }),
    "Offer: buy 1, get 1 free, mix and match, loyalty card, until 2027-01-04",
  );
});

test("a bundle offer names the bundle price", () => {
  assert.equal(
    text({ quantity: 3, groupPrice: 0, promotionPrice: 1.99, status: "activated", type: "XForY", loyaltyCardRequired: true, mixAndMatch: true, ...DATES }),
    "Offer: 3 for 1.99, mix and match, loyalty card, until 2027-01-04",
  );
});

test("an unknown or incomplete offer points to the shop site instead of guessing", () => {
  assert.equal(text({ type: "Mystery" }), "Offer: see the shop site (Mystery)");
  assert.equal(text({ type: "XForY", quantity: 3 }), "Offer: see the shop site (XForY)");
  assert.equal(toOffer(null), undefined);
});

test("an offer that is not activated says so", () => {
  assert.equal(text({ ...PICKLES.promotion, status: "inactive", mixAndMatch: false }), "Offer: 20% off when you buy 2 or more, loyalty card, not activated, until 2027-01-04");
});

test("search asks the shop for offers only and shows the offer and the unit price", async () => {
  let url = "";
  const server = createServer((req, res) => {
    url = req.url ?? "";
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ inventories: [PICKLES] }));
  });
  const port = await listen(server);
  try {
    const context = { sessionFile: "/tmp/unused-session.json", origin: `http://127.0.0.1:${port}` };
    const result = await callTool("search", { query: "agurkai", offersOnly: true, limit: 50, order: "priceAsc" }, context);
    assert.equal(result.isError, false);
    assert.equal(url, "/proxy/api/v1/search/constructor/search?searchText=agurkai&limit=50&discountFilter=loyalty&ordering=priceAsc");
    assert.equal(
      result.text,
      "Marinuoti LEGENDINIAI agurkai, 660 g — 2.09 — marinuoti-legendiniai-agurkai-660-g — 000000000001391514 — units 1-10 step 1 — 3.17/kg — Offer: 20% off when you buy 2 or more, mix and match, loyalty card, until 2027-01-04",
    );
  } finally {
    server.close();
  }
});

test("search rejects a limit or an order the shop does not take", async () => {
  let calls = 0;
  const server = createServer((_req, res) => {
    calls += 1;
    res.end("{}");
  });
  const port = await listen(server);
  try {
    const context = { sessionFile: "/tmp/unused-session.json", origin: `http://127.0.0.1:${port}` };
    assert.equal((await callTool("search", { query: "agurkai", limit: 51 }, context)).isError, true);
    assert.equal((await callTool("search", { query: "agurkai", order: "random" }, context)).isError, true);
    assert.equal(calls, 0);
  } finally {
    server.close();
  }
});

test("a product shows its offer, ingredients, and nutrients", async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        ...PICKLES,
        description: null,
        ingredients: "Agurkai, vanduo.",
        allergens: "garstyčių",
        nutrients: { calories: { value: 19, gdaPercent: 1 }, protein: { value: 0.5, gdaPercent: 1 }, fibre: null },
      }),
    );
  });
  const port = await listen(server);
  try {
    const context = { sessionFile: "/tmp/unused-session.json", origin: `http://127.0.0.1:${port}` };
    const result = await callTool("product", { slug: PICKLES.url }, context);
    assert.equal(result.isError, false);
    assert.equal(
      result.text,
      "Marinuoti LEGENDINIAI agurkai, 660 g — 2.09 — 3.17/kg — Offer: 20% off when you buy 2 or more, mix and match, loyalty card, until 2027-01-04\nIngredients: Agurkai, vanduo.\nAllergens: garstyčių\nNutrients: calories 19, protein 0.5",
    );
  } finally {
    server.close();
  }
});
