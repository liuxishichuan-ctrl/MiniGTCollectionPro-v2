// MiniGTCore/Tests/MiniGTCoreTests/LogicTests.swift の移植（テスト名・入力・期待値は Swift 版と同じ）
import { describe, expect, it } from "vitest";
import {
  BrandFilter, CatalogCSV, CollectionStats, CSV, Decimal, type ItemCondition, JANCode, makeDraft, type MatchType,
  type OfferInput, PriceRanking, ProductNumber, ProductSearch, ProfitCalculator, SearchRank, type SearchableProduct,
  ShippingRule, type StatsInput, type StockStatus, SubsetStats, validateDraft, type CatalogState, newUUID,
} from "../../src/core";

describe("ProductNumberTests", () => {
  it("testNormalizeIgnoresHyphenSpaceCaseAndFullwidth", () => {
    expect(ProductNumber.normalize("MGT01335-R")).toBe("MGT01335R");
    expect(ProductNumber.normalize(" mgt 01335 - r ")).toBe("MGT01335R");
    expect(ProductNumber.normalize("ＭＧＴ０１３３５－Ｒ")).toBe("MGT01335R");
  });

  it("testVariationsStayDistinct", () => {
    expect(ProductNumber.normalize("MGT01335-L")).not.toBe(ProductNumber.normalize("MGT01335-R"));
    expect(ProductNumber.normalize("MGT01335")).not.toBe(ProductNumber.normalize("MGT01335-R"));
  });

  it("testDigits", () => {
    expect(ProductNumber.digits("MGT01335-R")).toBe("01335");
  });

  it("testJANCheckDigit", () => {
    expect(JANCode.validate("4901234567894")).toEqual({ ok: true, value: "4901234567894" });
    expect(JANCode.validate("4901234567890")).toEqual({ ok: false, error: "badCheckDigit" });
    expect(JANCode.validate("12345")).toEqual({ ok: false, error: "wrongLength" });
    expect(JANCode.validate("49012345678AB")).toEqual({ ok: false, error: "notDigits" });
    expect(JANCode.validate("96385074")).toEqual({ ok: true, value: "96385074" });
  });
});

const sp = (key: string, productNumber: string, jan: string | null, name: string, carModel: string, color: string, manufacturer: string, id = newUUID()): SearchableProduct =>
  ({ key, productNumber, jan, name, carModel, color, manufacturer, id });

describe("ProductSearchTests", () => {
  const items = [
    sp("MGT01335R", "MGT01335-R", "4901234567894", "Nissan Skyline GT-R R34", "Skyline", "Bayside Blue", "Nissan"),
    sp("MGT01335L", "MGT01335-L", null, "Nissan Skyline GT-R R34", "Skyline", "Bayside Blue", "Nissan"),
    sp("MGT00600", "MGT00600", null, "LB-Silhouette WORKS GT 35GT-RR", "GT-R", "Red", "Nissan"),
  ];

  it("testExactNumberRanksFirst", () => {
    const r = ProductSearch.search("mgt01335-r", items);
    expect(r[0]?.item.key).toBe("MGT01335R");
    expect(r[0]?.rank).toBe(SearchRank.exact);
    expect(r.length).toBe(1);
  });

  it("testPartialDigitsOnly", () => {
    const keys = ProductSearch.search("1335", items).map((h) => h.item.key);
    expect(new Set(keys)).toEqual(new Set(["MGT01335R", "MGT01335L"]));
  });

  it("testJANExact", () => {
    expect(ProductSearch.search("4901234567894", items)[0]?.rank).toBe(SearchRank.exact);
  });

  it("testTextSearch", () => {
    expect(ProductSearch.search("bayside", items).length).toBe(2);
    expect(ProductSearch.search("red", items)[0]?.item.key).toBe("MGT00600");
  });

  it("testEmptyQuery", () => {
    expect(ProductSearch.search("   ", items)).toEqual([]);
  });
});

function input(key: string, o: { series?: string; lbwk?: boolean; state?: CatalogState; owned?: number; total?: number; unknown?: number; wish?: boolean } = {}): StatsInput {
  return {
    key, series: o.series ?? "A", isLBWK: o.lbwk ?? false, state: o.state ?? "confirmed", ownedCount: o.owned ?? 0,
    knownPurchaseTotal: o.total ?? 0, unknownPriceCount: o.unknown ?? 0, isWished: o.wish ?? false,
  };
}

describe("CollectionStatsTests", () => {
  it("testMultipleUnitsCountOnceInRate", () => {
    const s = CollectionStats.compute([input("1", { owned: 3, total: 3000 }), input("2"), input("3"), input("4")], true);
    expect(s.totalUnits).toBe(3);
    expect(s.catalog.owned).toBe(1);
    expect(s.catalog.total).toBe(4);
    expect(SubsetStats.rate(s.catalog)).toBe(25);
    expect(s.isProvisional).toBe(false);
  });

  it("testUnconfirmedExcludedFromDenominatorAndMarksProvisional", () => {
    const s = CollectionStats.compute([input("1", { owned: 1 }), input("2"), input("3", { state: "provisional", owned: 1 })], true);
    expect(s.catalog.total).toBe(2);
    expect(s.catalog.owned).toBe(1);
    expect(s.unconfirmedProducts).toBe(1);
    expect(s.unconfirmedOwned).toBe(1);
    expect(s.totalUnits).toBe(2);
    expect(s.isProvisional).toBe(true);
  });

  it("testProvisionalUntilMarkedComplete", () => {
    expect(CollectionStats.compute([input("1")]).isProvisional).toBe(true);
  });

  it("testEmptyCatalogRateIsNilNotZero", () => {
    expect(SubsetStats.rate(CollectionStats.compute([]).catalog)).toBeNull();
  });

  it("testLBWKAndSeries", () => {
    const s = CollectionStats.compute([
      input("1", { series: "LBWK", lbwk: true, owned: 1 }),
      input("2", { series: "LBWK", lbwk: true }),
      input("3", { series: "Porsche", owned: 2 }),
    ]);
    expect(s.lbwk).toEqual(SubsetStats.make(2, 1));
    expect(s.bySeries[0]?.series).toBe("Porsche");
    expect(SubsetStats.rate(s.bySeries.find((x) => x.series === "LBWK")!.stats)).toBe(50);
  });

  it("testPurchaseTotalReportsUnknownPrices", () => {
    const s = CollectionStats.compute([input("1", { owned: 2, total: 1800, unknown: 1 })]);
    expect(s.purchaseTotal).toBe(1800);
    expect(s.unknownPriceUnits).toBe(1);
  });
});

describe("BrandFilterTests", () => {
  it("testBrands", () => {
    expect(BrandFilter.matches("nissan", "Nissan", false)).toBe(true);
    expect(BrandFilter.matches("mercedes", "Mercedes-AMG", false)).toBe(true);
    expect(BrandFilter.matches("other", "Honda", false)).toBe(true);
    expect(BrandFilter.matches("other", "Porsche", false)).toBe(false);
  });

  it("testLBWKIsSeparateAxis", () => {
    expect(BrandFilter.matches("lbwk", "Nissan", true)).toBe(true);
    expect(BrandFilter.matches("nissan", "Nissan", true)).toBe(true);
    expect(BrandFilter.matches("lbwk", "Nissan", false)).toBe(false);
  });
});

describe("DraftAndProfitTests", () => {
  it("testValidation", () => {
    const d = makeDraft({ productNumber: " - ", name: "" });
    expect(validateDraft(d)).toEqual([{ kind: "missingNumber" }, { kind: "missingName" }]);

    const ok = makeDraft({ productNumber: "MGT00001", jan: " 4901234567894 ", name: "Test" });
    expect(validateDraft(ok)).toEqual([]);
    expect(ok.jan).toBe("4901234567894");

    const noImgSource = makeDraft({ productNumber: "MGT00001", name: "T", imageURL: "https://example.com/a.jpg" });
    expect(validateDraft(noImgSource)).toEqual([{ kind: "imageWithoutSource" }]);

    const confirmed = makeDraft({ productNumber: "MGT00001", name: "T", catalogState: "confirmed" });
    expect(validateDraft(confirmed)).toEqual([{ kind: "confirmedWithoutScale" }]);
  });

  it("testProfitUnknownIsNil", () => {
    expect(ProfitCalculator.profit(3000, 1800, 300, 210)).toBe(690);
    expect(ProfitCalculator.profit(3000, null, 300, 210)).toBeNull();
    expect(ProfitCalculator.profit(3000, 1800, null, 210)).toBeNull();
  });
});

describe("CSVTests", () => {
  it("testQuotedFields", () => {
    const rows = CSV.parse('a,b\n"x,1","he said ""hi"""\n"multi\nline",z');
    expect(rows).toEqual([["a", "b"], ["x,1", 'he said "hi"'], ["multi\nline", "z"]]);
  });

  it("testCRLFLineEndings", () => {
    expect(CSV.parse("a,b\r\n1,2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
    expect(CSV.parse('a\r\n"x\r\ny",z')).toEqual([["a"], ["x\r\ny", "z"]]);
  });

  it("testRoundTripEscape", () => {
    const line = CSV.line(["a,b", 'c"d', "e"]);
    expect(CSV.parse(line)).toEqual([["a,b", 'c"d', "e"]]);
  });

  it("testCatalogParse", () => {
    const csv = [
      "product_number,name,jan,lbwk,status,catalog_state,scale_confirmed,release_date",
      "MGT01335-R,Skyline,4901234567894,1,発売済み,confirmed,1,2024-05-01",
      "MGT00002,No LBWK guess LBWK,,,,,,",
      "MGT00003,Bad status,,,foo,,,",
      "MGT00004,Bad JAN,123,,,,,",
    ].join("\n");
    const r = CatalogCSV.parse(csv);
    expect(r.rows.length).toBe(2);
    expect(r.rows[0].draft.status).toBe("released");
    expect(r.rows[0].draft.catalogState).toBe("confirmed");
    expect(r.rows[0].draft.isLBWK).toBe(true);
    expect(r.rows[1].draft.isLBWK).toBe(false);
    expect(r.rows[1].draft.catalogState).toBe("provisional");
    expect(r.errors.map((e) => e.line)).toEqual([4, 5]);
  });

  it("testMissingRequiredColumns", () => {
    expect(CatalogCSV.parse("jan\n123").errors.length).toBe(1);
  });
});

describe("PriceRankingTests", () => {
  const now = new Date(1_800_000_000 * 1000);
  const ago = (s: number) => new Date(now.getTime() - s * 1000);

  function offer(name: string, price: number, o: { shipping?: number | null; stock?: StockStatus; match?: MatchType; age?: number; currency?: string; fx?: number | null; fxAge?: number; domestic?: boolean; condition?: ItemCondition } = {}): OfferInput {
    const fx = o.fx ?? null;
    const shipping = o.shipping === undefined ? 500 : o.shipping;
    return {
      storeName: name, isDomestic: o.domestic ?? true, currency: o.currency ?? "JPY", price: new Decimal(price),
      shipping: shipping === null ? null : new Decimal(shipping), extraFees: null,
      fxRateToJPY: fx === null ? null : new Decimal(fx), fxFetchedAt: fx === null ? null : ago(o.fxAge ?? 3600),
      stock: o.stock ?? "inStock", condition: o.condition ?? "new", match: o.match ?? "jan", fetchedAt: ago(o.age ?? 3600), url: null,
    };
  }

  it("testExclusions", () => {
    const r = PriceRanking.rank([
      offer("ok", 1800),
      offer("soldout", 1000, { stock: "outOfStock" }),
      offer("unknownStock", 1000, { stock: "unknown" }),
      offer("ended", 1000, { stock: "endOfSale" }),
      offer("candidate", 900, { match: "candidate" }),
      offer("variation", 900, { match: "variation" }),
      offer("stale", 800, { age: 72 * 3600 }),
    ], { now });
    expect(r.byItemPrice.map((x) => x.offer.storeName)).toEqual(["ok"]);
    expect(r.excluded.length).toBe(6);
  });

  it("testUnknownShippingNotInTotalRanking", () => {
    const r = PriceRanking.rank([offer("a", 1500, { shipping: null }), offer("b", 1700, { shipping: 300 })], { now });
    expect(r.byItemPrice.map((x) => x.offer.storeName)).toEqual(["a", "b"]);
    expect(r.byTotal.map((x) => x.offer.storeName)).toEqual(["b"]);
    expect(r.byTotal[0]?.totalJPY?.equals(2000)).toBe(true);
    expect(r.shippingUnknown.map((x) => x.offer.storeName)).toEqual(["a"]);
  });

  it("testForeignNeedsFreshRate", () => {
    const r = PriceRanking.rank([
      offer("us", 10, { shipping: 5, currency: "USD", fx: 150, domestic: false }),
      offer("noRate", 10, { currency: "USD", domestic: false }),
      offer("oldRate", 10, { currency: "USD", fx: 150, fxAge: 30 * 24 * 3600, domestic: false }),
    ], { now });
    expect(r.byItemPrice[0]?.priceJPY.equals(1500)).toBe(true);
    expect(r.byTotal[0]?.totalJPY?.equals(2250)).toBe(true);
    expect(r.excluded.map((x) => x.reason)).toEqual([{ kind: "noExchangeRate" }, { kind: "staleExchangeRate" }]);
  });

  it("testRegionAndCondition", () => {
    const offers = [offer("jp", 1000), offer("us", 5, { currency: "USD", fx: 150, domestic: false }), offer("used", 500, { condition: "used" })];
    expect(PriceRanking.rank(offers, { now, region: "domestic" }).byItemPrice.map((x) => x.offer.storeName)).toEqual(["jp"]);
    expect(PriceRanking.rank(offers, { now, condition: "used" }).byItemPrice.map((x) => x.offer.storeName)).toEqual(["used"]);
  });

  it("testFreeShippingThreshold", () => {
    const rule = new ShippingRule(new Decimal(800), new Decimal(11000));
    expect(rule.shipping(new Decimal(2000))?.equals(800)).toBe(true);
    expect(rule.shipping(new Decimal(11000))?.equals(0)).toBe(true);
    expect(new ShippingRule(null, new Decimal(11000)).shipping(new Decimal(2000))).toBeNull();
  });
});
