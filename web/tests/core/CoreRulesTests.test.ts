// MiniGTCore/Tests/MiniGTCoreTests/CoreRulesTests.swift の移植（テスト名・入力・期待値は Swift 版と同じ）
import { describe, expect, it } from "vitest";
import {
  BackupCodec, BackupError, type BackupFile, CatalogCSV, CollectionStats, CSV, Decimal, type Exclusion, FileSnapshot,
  makeDraft, makeExisting, makeProductRef, makeSummary, MemoryFolder, MergeRules, type MatchType, type OfferInput,
  OfferValidator, PriceRanking, cheapestItemPrice, cheapestTotal, type ProductDTO, ProductIdentity, ProductNumber,
  ProductSearch, ProfitCalculator, RegistrationError, RegistrationRules, RestorePlanner, type SaleDTO, SaleError, SaleRules,
  SearchRank, type SearchableProduct, StatsInput, type StockStatus, SubsetStats, TextDecoding, type UnitDTO, type WishDTO,
  newUUID,
} from "../../src/core";
import { expectThrows } from "./testSupport";

const enc = new TextEncoder();
const bytes = (s: string) => enc.encode(s);

// MARK: - 商品識別

describe("IdentifierTests", () => {
  it("testHalfwidthConversionWithoutAppleAPIs", () => {
    expect(ProductNumber.toHalfwidth("ＭＧＴ０１３３５－Ｒ　ａ")).toBe("MGT01335-R a");
    expect(ProductNumber.toHalfwidth("日産スカイライン")).toBe("日産スカイライン");
  });

  it("testUppercaseAndSeparatorsRemoved", () => {
    expect(ProductNumber.normalize("mgt-01335_r")).toBe("MGT01335R");
    expect(ProductNumber.normalize("MGT 01335 R")).toBe("MGT01335R");
    expect(ProductNumber.normalize("ＭＧＴ　０１３３５－ｒ")).toBe("MGT01335R");
    expect(ProductNumber.normalize("―")).toBe("");
  });

  it("testSameNumberAndVariations", () => {
    expect(ProductIdentity.isSameNumber("MGT01335-R", "mgt 01335 r")).toBe(true);
    expect(ProductIdentity.isSameNumber("MGT01335-L", "MGT01335-R")).toBe(false);
    expect(ProductIdentity.isSameNumber("", " - ")).toBe(false);
  });

  it("testJANDuplicateGroups", () => {
    const a = makeProductRef(newUUID(), "MGT00002", "4901234567894");
    const b = makeProductRef(newUUID(), "MGT00001", "4901234567894");
    const c = makeProductRef(newUUID(), "MGT00003", null);
    const d = makeProductRef(newUUID(), "MGT00004", "96385074");
    const groups = ProductIdentity.janDuplicateGroups([a, b, c, d]);
    expect(groups.length).toBe(1);
    expect(groups[0].map((r) => r.productNumber)).toEqual(["MGT00001", "MGT00002"]);
  });

  const item = (n: string, name: string, id = newUUID()): SearchableProduct =>
    ({ key: n, productNumber: n, jan: null, name, carModel: "", color: "", manufacturer: "", id });

  it("testPrefixAndPartialSearch", () => {
    const items = [item("MGT00600", "A"), item("MGT00601", "B"), item("MGT10060", "C")];
    const hits = ProductSearch.search("mgt0060", items);
    expect(hits.map((h) => h.item.key)).toEqual(["MGT00600", "MGT00601"]);
    expect(hits.every((h) => h.rank === SearchRank.numberPrefix)).toBe(true);
    const partial = ProductSearch.search("0060", items);
    expect(partial.map((h) => h.item.key)).toEqual(["MGT00600", "MGT00601", "MGT10060"]);
    expect(partial.every((h) => h.rank === SearchRank.numberContains)).toBe(true);
  });

  it("testSearchReturnsProductID", () => {
    const id = newUUID();
    expect(ProductSearch.search("1", [item("MGT00001", "A", id)])[0]?.item.id).toBe(id);
  });
});

// MARK: - 登録の判定

describe("RegistrationRulesTests", () => {
  const ref = (n: string, jan: string | null = null, id = newUUID()) => makeProductRef(id, n, jan);

  it("testDuplicateNumberRejectedVariationAccepted", async () => {
    const existing = [ref("MGT01335-R")];
    const e = await expectThrows(() => RegistrationRules.evaluateInsert(makeDraft({ productNumber: "mgt 01335 r", name: "x" }), existing));
    expect(e).toBeInstanceOf(RegistrationError);
    expect((e as RegistrationError).kind).toBe("duplicateNumber");
    expect((e as RegistrationError).number).toBe("mgt 01335 r");
    expect(() => RegistrationRules.evaluateInsert(makeDraft({ productNumber: "MGT01335-L", name: "x" }), existing)).not.toThrow();
  });

  it("testDuplicateJANBecomesProvisionalWithWarning", () => {
    const draft = makeDraft({ productNumber: "MGT00002", jan: "4901234567894", name: "x", catalogState: "confirmed", scaleConfirmed: true });
    const decision = RegistrationRules.evaluateInsert(draft, [ref("MGT00001", "4901234567894")]);
    expect(decision.draft.catalogState).toBe("provisional");
    expect(decision.warnings).toEqual([{ kind: "janShared", jan: "4901234567894", with: ["MGT00001"] }]);
  });

  it("testInvalidInputRejected", async () => {
    const e = await expectThrows(() => RegistrationRules.evaluateInsert(makeDraft({ productNumber: "", name: "" }), []));
    expect((e as RegistrationError).kind).toBe("invalid");
    expect((e as RegistrationError).issues).toEqual([{ kind: "missingNumber" }, { kind: "missingName" }]);
  });

  it("testUpdateIgnoresItselfButNotOthers", () => {
    const me = newUUID();
    const existing = [ref("MGT00001", "4901234567894", me), ref("MGT00002")];
    const ok = RegistrationRules.evaluateUpdate(me, makeDraft({ productNumber: "MGT00001", jan: "4901234567894", name: "x" }), existing);
    expect(ok.warnings).toEqual([]);
    expect(() => RegistrationRules.evaluateUpdate(me, makeDraft({ productNumber: "MGT-00002", name: "x" }), existing)).toThrow();
  });

  it("testPromotionBlockers", () => {
    const me = newUUID();
    expect(RegistrationRules.promotionBlockers(me, true, null, [])).toEqual([]);
    expect(RegistrationRules.promotionBlockers(me, false, null, []).length).toBe(1);
    const blockers = RegistrationRules.promotionBlockers(me, true, "4901234567894",
      [ref("MGT00001", "4901234567894", me), ref("MGT00009", "4901234567894")]);
    expect(blockers.length).toBe(1);
    expect(blockers[0]).toContain("MGT00009");
  });
});

// MARK: - コレクション集計

const si = (key: string, series: string, isLBWK: boolean, state: StatsInput["state"], ownedCount: number, knownPurchaseTotal: number, unknownPriceCount: number, isWished: boolean): StatsInput =>
  ({ key, series, isLBWK, state, ownedCount, knownPurchaseTotal, unknownPriceCount, isWished });

describe("CollectionCalculatorTests", () => {
  it("testUnitsFromValuesExcludeSold", () => {
    const input = StatsInput.make("A", "S", false, "confirmed", [
      { purchasePrice: 1800, purchaseShipping: 200, isSold: false },
      { purchasePrice: null, purchaseShipping: 100, isSold: false },
      { purchasePrice: 5000, purchaseShipping: 0, isSold: true },
    ], false);
    expect(input.ownedCount).toBe(2);
    expect(input.knownPurchaseTotal).toBe(2100);
    expect(input.unknownPriceCount).toBe(1);
  });

  it("testAllUnitsSoldMeansNotOwned", () => {
    const input = StatsInput.make("A", "S", false, "confirmed", [{ purchasePrice: 1000, purchaseShipping: null, isSold: true }], false);
    const s = CollectionStats.compute([input], true);
    expect(s.catalog.owned).toBe(0);
    expect(s.totalUnits).toBe(0);
  });

  it("testStatsAfterMergeCountProductOnce", () => {
    const before = [
      si("MGT00001", "S", false, "confirmed", 1, 1000, 0, false),
      si("MGT00009", "S", false, "provisional", 1, 1200, 0, true),
    ];
    const after = [si("MGT00001", "S", false, "confirmed", 2, 2200, 0, true)];
    const s0 = CollectionStats.compute(before, true);
    const s1 = CollectionStats.compute(after, true);
    expect(s0.totalUnits).toBe(s1.totalUnits);
    expect(s0.purchaseTotal).toBe(s1.purchaseTotal);
    expect(s1.catalog).toEqual(SubsetStats.make(1, 1));
    expect(s1.isProvisional).toBe(false);
    expect(s0.isProvisional).toBe(true);
    expect(s1.wishCount).toBe(1);
  });

  it("testSeriesBreakdownIncludesTotalsAndUnclassified", () => {
    const s = CollectionStats.compute([
      si("1", "", false, "confirmed", 0, 0, 0, false),
      si("2", "LBWK", true, "confirmed", 3, 0, 0, false),
      si("3", "LBWK", true, "candidate", 1, 0, 0, false),
    ], true);
    expect(s.bySeries.map((x) => x.series)).toEqual(["LBWK", "未分類"]);
    expect(s.bySeries[0].stats).toEqual(SubsetStats.make(1, 1));
    expect(s.lbwk).toEqual(SubsetStats.make(1, 1));
    expect(s.unconfirmedOwned).toBe(1);
    expect(s.totalUnits).toBe(4);
  });
});

// MARK: - 売却と統合

describe("SaleAndMergeRulesTests", () => {
  const t0 = new Date(1_800_000_000 * 1000);

  it("testProfitIncludesFeeAndShipping", () => {
    expect(ProfitCalculator.profit(5000, 2000, 500, 750)).toBe(1750);
    expect(ProfitCalculator.profit(1000, 2000, 100, 0)).toBe(-1100);
    expect(ProfitCalculator.profit(1000, 500, 100, null)).toBeNull();
  });

  it("testCannotSellTwiceButCanAfterCancel", async () => {
    expect(() => SaleRules.checkCanSell([])).not.toThrow();
    const e = await expectThrows(() => SaleRules.checkCanSell([null]));
    expect((e as SaleError).kind).toBe("alreadySold");
    expect(() => SaleRules.checkCanSell([t0])).not.toThrow();
    expect(() => SaleRules.checkCanSell([t0, null])).toThrow();
  });

  it("testCancelIsIdempotent", () => {
    const first = SaleRules.cancelledAt(null, t0);
    expect(first).toEqual(t0);
    expect(SaleRules.cancelledAt(first, new Date(t0.getTime() + 60_000))).toEqual(t0);
  });

  it("testOwnedCountExcludesSoldUnits", () => {
    expect(SaleRules.ownedCount([[], [null], [t0], [t0, null], [t0, t0]])).toBe(3);
  });

  it("testUnitWithAnySaleHistoryCannotBeDeleted", () => {
    expect(() => SaleRules.checkCanDeleteUnit(0)).not.toThrow();
    expect(() => SaleRules.checkCanDeleteUnit(1)).toThrow(SaleError);
  });

  it("testProfitTotalCountsActiveOnly", () => {
    const r = SaleRules.profitTotal([
      { cancelledAt: null, profit: 700 }, { cancelledAt: t0, profit: 900 },
      { cancelledAt: null, profit: null }, { cancelledAt: null, profit: -100 },
    ]);
    expect(r.total).toBe(600);
    expect(r.undetermined).toBe(1);
  });

  it("testCombineWishes", () => {
    const c = MergeRules.combineWishes({ targetPrice: 2000, priority: 3, memo: "a" }, { targetPrice: 1500, priority: 1, memo: "b" });
    expect(c).toEqual({ targetPrice: 1500, priority: 1, memo: "a\nb" });
    const d = MergeRules.combineWishes({ targetPrice: null, priority: 2, memo: "" }, { targetPrice: 1800, priority: 2, memo: "b" });
    expect(d).toEqual({ targetPrice: 1800, priority: 2, memo: "b" });
  });

  it("testMergedIDsNoDuplicates", () => {
    const a = newUUID(), b = newUUID(), c = newUUID();
    expect(MergeRules.mergedIDs([a], b, [a, c])).toEqual([a, b, c]);
  });
});

// MARK: - 価格比較

describe("OfferValidatorTests", () => {
  const now = new Date(1_800_000_000 * 1000);

  function offer(name: string, price: Decimal | number, o: { shipping?: Decimal | number | null; fees?: number | null; stock?: StockStatus; match?: MatchType; age?: number; currency?: string; fx?: Decimal | null } = {}): OfferInput {
    const shipping = o.shipping === undefined ? 0 : o.shipping;
    const currency = o.currency ?? "JPY";
    const fx = o.fx ?? null;
    return {
      storeName: name, isDomestic: currency === "JPY", currency, price: new Decimal(price),
      shipping: shipping === null ? null : new Decimal(shipping), extraFees: o.fees == null ? null : new Decimal(o.fees),
      fxRateToJPY: fx, fxFetchedAt: fx === null ? null : now, stock: o.stock ?? "inStock", condition: "new",
      match: o.match ?? "number", fetchedAt: new Date(now.getTime() - (o.age ?? 60) * 1000), url: null,
    };
  }

  it("testEachExclusionReason", () => {
    const reason = (o: OfferInput): Exclusion | null => {
      const r = OfferValidator.validate(o, now);
      return r.ok ? null : r.reason;
    };
    expect(reason(offer("a", 1, { stock: "outOfStock" }))).toEqual({ kind: "notOrderable", stock: "outOfStock" });
    expect(reason(offer("a", 1, { stock: "unknown" }))).toEqual({ kind: "notOrderable", stock: "unknown" });
    expect(reason(offer("a", 1, { stock: "endOfSale" }))).toEqual({ kind: "notOrderable", stock: "endOfSale" });
    expect(reason(offer("a", 1, { match: "candidate" }))).toEqual({ kind: "matchNotConfirmed", match: "candidate" });
    expect(reason(offer("a", 1, { age: 49 * 3600 }))).toEqual({ kind: "stale" });
    expect(reason(offer("a", 1, { currency: "USD" }))).toEqual({ kind: "noExchangeRate" });
    expect(reason(offer("a", 1, { stock: "preorder" }))).toBeNull();
    expect(reason(offer("a", 1, { match: "userConfirmed" }))).toBeNull();
  });

  it("testTotalIncludesShippingAndFees", () => {
    const o = offer("a", 1980, { shipping: 660, fees: 330 });
    expect(OfferValidator.totalJPY(o, new Decimal(1))?.equals(2970)).toBe(true);
    expect(OfferValidator.totalJPY(offer("a", 1980, { shipping: null }), new Decimal(1))).toBeNull();
  });

  it("testCurrencyConversionWithDecimal", () => {
    const o = offer("us", new Decimal("12.99"), { shipping: new Decimal("4.50"), currency: "USD", fx: new Decimal("151.25") });
    const r = PriceRanking.rank([o], { now });
    expect(r.byItemPrice[0]?.priceJPY.equals(new Decimal("1964.7375"))).toBe(true);
    expect(r.byTotal[0]?.totalJPY?.equals(new Decimal("2645.3625"))).toBe(true);
  });

  it("testCheapestUsesTotalNotItemPrice", () => {
    const r = PriceRanking.rank([offer("A", 1500, { shipping: 800 }), offer("B", 1700, { shipping: 0 }), offer("C", 900, { shipping: null })], { now });
    expect(cheapestItemPrice(r)?.offer.storeName).toBe("C");
    expect(cheapestTotal(r)?.offer.storeName).toBe("B");
    expect(r.byTotal.map((x) => x.offer.storeName)).toEqual(["B", "A"]);
    expect(r.shippingUnknown.map((x) => x.offer.storeName)).toEqual(["C"]);
  });

  it("testCheapestIsNilWhenEverythingExcluded", () => {
    const r = PriceRanking.rank([offer("A", 1, { stock: "outOfStock" }), offer("B", 1, { shipping: null })], { now });
    expect(cheapestTotal(r)).toBeNull();
    expect(r.excluded.length).toBe(1);
  });

  it("testTieBreakByStoreName", () => {
    const r = PriceRanking.rank([offer("Z", 1000), offer("A", 1000)], { now });
    expect(r.byTotal.map((x) => x.offer.storeName)).toEqual(["A", "Z"]);
  });
});

// MARK: - ファイル処理

describe("CSVFileTests", () => {
  it("testJapaneseUTF8WithBOMAndCRLF", () => {
    const text = '\uFEFFproduct_number,name,manufacturer\r\nMGT00001,日産 スカイライン GT-R（R34）,日産\r\nMGT00002,"ポルシェ 911, ""ナナサン""",ポルシェ\r\n';
    const r = CatalogCSV.parse(text);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.draft.name)).toEqual(["日産 スカイライン GT-R（R34）", 'ポルシェ 911, "ナナサン"']);
    expect(r.rows[0].draft.manufacturer).toBe("日産");
  });

  it("testLFAndCRLFGiveSameRows", () => {
    const lf = "a,b\n1,2\n3,4";
    const crlf = "a,b\r\n1,2\r\n3,4\r\n";
    expect(CSV.parse(lf)).toEqual(CSV.parse(crlf));
    expect(CSV.parse(lf).length).toBe(3);
  });

  it("testDecodeUTF8Data", () => {
    const decoded = TextDecoding.decode(bytes("product_number,name\nMGT00001,ランボルギーニ\n"));
    expect(decoded).not.toBeNull();
    expect(decoded!.encoding).toBe("utf8");
    expect(decoded!.text).toContain("ランボルギーニ");
  });

  it("testDecodeShiftJISData", (ctx) => {
    const decoded = TextDecoding.decode(new Uint8Array([0x93, 0xfa, 0x8e, 0x59]));
    if (decoded === null) return ctx.skip("この環境は Shift_JIS の変換に対応していません");
    expect(decoded.encoding).toBe("shiftJIS");
    expect(decoded.text).toBe("日産");
  });

  it("testDuplicateRowsInsideCSV", () => {
    const r = CatalogCSV.parse("product_number,name\nMGT00001,A\nmgt-00001,B\nMGT00001-R,C\n");
    expect(CatalogCSV.duplicateRows(r)).toEqual(["mgt-00001"]);
  });

  it("testCSVRoundTripWithJapaneseAndCommas", () => {
    const values = ["MGT00001", '名前, "引用"', "改行\nあり", ""];
    expect(CSV.parse(CSV.line(values) + "\r\n")).toEqual([values]);
  });

  it("testDateIsJapanTime", () => {
    const d = CatalogCSV.date("2026-12-19");
    expect(d).toEqual(new Date(1_797_606_000 * 1000));
    expect(CatalogCSV.string(d)).toBe("2026-12-19");
    expect(CatalogCSV.date("2026/12/19")).toBeNull();
  });
});

describe("JSONBackupTests", () => {
  const t = new Date(1_800_000_000 * 1000);

  const product = (n: string, id = newUUID(), merged: string[] = []): ProductDTO => ({
    productID: id, productNumber: n, jan: null, name: `名前 ${n}`, manufacturer: "日産", carModel: "", color: "", series: "",
    isLBWK: false, steering: "unknown", status: "unverified", catalogState: "provisional", scaleConfirmed: false,
    limitedInfo: null, collabInfo: null, releaseDate: null, imageURL: null, imageSourceName: null, imageSourceURL: null,
    officialURL: null, sourceName: "手動入力", sourceURL: null, lastVerifiedAt: null, createdAt: t, remoteID: null,
    masterRevision: 0, masterUpdatedAt: null, mergedProductIDs: merged, isFavorite: false,
  });
  const unit = (product: string | null, id = newUUID()): UnitDTO => ({
    unitID: id, productID: product, purchasePrice: 1800, purchaseShipping: null, purchasedAt: null,
    purchaseStore: "", condition: "sealed", storageLocation: "", memo: "", createdAt: t,
  });
  const sale = (unit: string | null, cancelled: Date | null = null, id = newUUID()): SaleDTO => ({
    saleID: id, unitID: unit, productIDSnapshot: null, productNumberSnapshot: "", salePrice: 3000, soldAt: t, channel: "",
    fee: null, shipping: null, memo: "", createdAt: t, cancelledAt: cancelled,
  });
  const wish = (productID: string, targetPrice: number | null, priority: number, memo = ""): WishDTO =>
    ({ productID, targetPrice, priority, memo, createdAt: t });
  const file = (p: Partial<Pick<BackupFile, "products" | "units" | "sales" | "wishes">> = {}): BackupFile => ({
    format: 1, schemaVersion: "1.0.0", exportedAt: t, products: p.products ?? [], units: p.units ?? [], sales: p.sales ?? [], wishes: p.wishes ?? [],
  });
  const existingProduct = (productID: string, normalizedNumber: string, mergedProductIDs: string[] = [], hasWish = false) =>
    ({ productID, normalizedNumber, mergedProductIDs, hasWish });

  it("testEncodeDecodeRoundTrip", () => {
    const p = product("MGT00001");
    const u = unit(p.productID);
    const original = file({ products: [p], units: [u], sales: [sale(u.unitID)], wishes: [wish(p.productID, 1500, 1, "欲しい")] });
    expect(BackupCodec.decode(BackupCodec.encode(original))).toEqual(original);
  });

  it("testReadsFormat1FixtureCompatibility", () => {
    const json = `
    {"exportedAt":"2026-12-19T00:00:00Z","format":1,"schemaVersion":"1.0.0",
     "products":[{"productID":"11111111-1111-1111-1111-111111111111","productNumber":"MGT01335-R","jan":"4901234567894",
       "name":"Skyline","manufacturer":"Nissan","carModel":"GT-R","color":"Blue","series":"","isLBWK":false,
       "steering":"rhd","status":"released","catalogState":"confirmed","scaleConfirmed":true,"sourceName":"手動入力",
       "createdAt":"2026-12-01T00:00:00Z","masterRevision":0,"mergedProductIDs":[],"isFavorite":true}],
     "units":[{"unitID":"22222222-2222-2222-2222-222222222222","productID":"11111111-1111-1111-1111-111111111111",
       "purchasePrice":1980,"purchaseStore":"店","condition":"sealed","storageLocation":"棚A","memo":"","createdAt":"2026-12-02T00:00:00Z"}],
     "sales":[],"wishes":[]}`;
    const f = BackupCodec.decode(json);
    expect(f.products[0]?.productNumber).toBe("MGT01335-R");
    expect(f.products[0]?.isFavorite).toBe(true);
    expect(f.products[0]?.releaseDate).toBeNull();
    expect(f.units[0]?.purchasePrice).toBe(1980);
    expect(f.units[0]?.purchaseShipping).toBeNull();
  });

  it("testInvalidJSONIsRejected", async () => {
    for (const bad of ["", "{", "[]", "{}", '{"format":1}', "not json"]) {
      const e = await expectThrows(() => BackupCodec.decode(bad));
      expect(e, `受け付けてはいけない: ${bad}`).toBeInstanceOf(BackupError);
      expect((e as BackupError).kind).toBe("unreadable");
    }
  });

  it("testUnsupportedFormatIsRejected", async () => {
    const f = file();
    f.format = 2;
    const e = await expectThrows(() => BackupCodec.decode(BackupCodec.encode(f)));
    expect((e as BackupError).kind).toBe("unsupportedFormat");
    expect((e as BackupError).format).toBe(2);
    f.format = 0;
    expect(() => BackupCodec.decode(BackupCodec.encode(f))).toThrow();
  });

  it("testPlanIntoEmptyStoreAddsEverything", () => {
    const p = product("MGT00001");
    const u = unit(p.productID);
    const plan = RestorePlanner.plan(file({ products: [p], units: [u], sales: [sale(u.unitID)], wishes: [wish(p.productID, null, 2)] }), makeExisting());
    expect(plan.summary).toEqual(makeSummary({ productsAdded: 1, unitsAdded: 1, salesAdded: 1, wishesAdded: 1 }));
    expect(plan.newUnits[0]?.productID).toBe(p.productID);
  });

  it("testPlanNeverOverwritesExistingData", () => {
    const p = product("MGT00001");
    const u = unit(p.productID);
    const s = sale(u.unitID);
    const existing = makeExisting({
      products: [existingProduct(p.productID, "MGT00001", [], true)],
      unitIDs: new Set([u.unitID]), soldUnitIDs: new Set([u.unitID]), saleIDs: new Set([s.saleID]),
    });
    const plan = RestorePlanner.plan(file({ products: [p], units: [u], sales: [s], wishes: [wish(p.productID, 1, 1)] }), existing);
    expect(plan.newProducts.length + plan.newUnits.length + plan.newSales.length + plan.newWishes.length).toBe(0);
    expect(plan.summary).toEqual(makeSummary({ productsSkipped: 1, unitsSkipped: 1, salesSkipped: 1, wishesSkipped: 1 }));
  });

  it("testSameNumberDifferentIDAttachesToExistingProduct", () => {
    const existingID = newUUID();
    const p = product("mgt-00001");
    const plan = RestorePlanner.plan(file({ products: [p], units: [unit(p.productID)] }),
      makeExisting({ products: [existingProduct(existingID, "MGT00001")] }));
    expect(plan.newProducts).toEqual([]);
    expect(plan.newUnits[0]?.productID).toBe(existingID);
  });

  it("testMergedIDsResolveToMergeTarget", () => {
    const target = newUUID(), oldID = newUUID();
    const old = product("MGT00009", oldID);
    const plan = RestorePlanner.plan(file({ products: [old], units: [unit(oldID)] }),
      makeExisting({ products: [existingProduct(target, "MGT00001", [oldID])] }));
    expect(plan.summary.productsAdded).toBe(0);
    expect(plan.newUnits[0]?.productID).toBe(target);
  });

  it("testSecondActiveSaleOnSameUnitIsAConflict", () => {
    const p = product("MGT00001");
    const u = unit(p.productID);
    const plan = RestorePlanner.plan(file({ products: [p], units: [u], sales: [sale(u.unitID), sale(u.unitID), sale(u.unitID, t)] }), makeExisting());
    expect(plan.summary.salesAdded).toBe(2);
    expect(plan.summary.conflicts).toBe(1);
    expect(plan.newSales.filter((s) => s.cancelledAt === null).length).toBe(1);
  });

  it("testActiveSaleOnAlreadySoldExistingUnitIsAConflict", () => {
    const unitID = newUUID();
    const plan = RestorePlanner.plan(file({ sales: [sale(unitID)] }), makeExisting({ unitIDs: new Set([unitID]), soldUnitIDs: new Set([unitID]) }));
    expect(plan.summary.conflicts).toBe(1);
    expect(plan.newSales).toEqual([]);
  });

  it("testOrphansAreCountedNotCreated", () => {
    const plan = RestorePlanner.plan(file({ units: [unit(newUUID()), unit(null)], sales: [sale(newUUID())], wishes: [wish(newUUID(), null, 2)] }), makeExisting());
    expect(plan.summary.orphans).toBe(4);
    expect(plan.newUnits.length + plan.newSales.length + plan.newWishes.length).toBe(0);
  });

  it("testTwoBackupProductsWithSameTargetGetOneWish", () => {
    const existingID = newUUID();
    const a = product("MGT00001"), b = product("MGT-00001");
    const plan = RestorePlanner.plan(file({ products: [a, b], wishes: [wish(a.productID, null, 2), wish(b.productID, null, 2)] }),
      makeExisting({ products: [existingProduct(existingID, "MGT00001")] }));
    expect(plan.newWishes.length).toBe(1);
    expect(plan.summary.wishesSkipped).toBe(1);
  });

  it("testFailedDecodeProducesNoPlan", () => {
    let planned = false;
    try {
      const f = BackupCodec.decode("{ broken");
      RestorePlanner.plan(f, makeExisting());
      planned = true;
    } catch {
      // 読み込みで止まる
    }
    expect(planned).toBe(false);
  });
});

// MARK: - スナップショット（iPhone 版のフォルダの代わりに、保存先の抽象で同じ手順を確かめる）

describe("FileSnapshotTests", () => {
  it("testRotationKeepsNewestFive", async () => {
    const parent = new MemoryFolder();
    for (let day = 1; day <= 7; day++) await parent.createDirectory(`2026010${day}T000000_v${day}`);
    parent.putLooseFile("note.txt", bytes("keep"));
    const removed = await FileSnapshot.rotate(parent, 5);
    expect([...removed].sort()).toEqual(["20260101T000000_v1", "20260102T000000_v2"]);
    const names = (await parent.entries()).map((e) => e.name).sort();
    expect(names).toEqual(["20260103T000000_v3", "20260104T000000_v4", "20260105T000000_v5", "20260106T000000_v6", "20260107T000000_v7", "note.txt"]);
  });

  it("testRotationKeepsAtLeastOne", async () => {
    const parent = new MemoryFolder();
    for (let day = 1; day <= 3; day++) await parent.createDirectory(`2026010${day}T000000_v`);
    await FileSnapshot.rotate(parent, 0);
    expect((await parent.entries()).map((e) => e.name)).toEqual(["20260103T000000_v"]);
  });

  it("testTakeCopiesStoreAndWALWithoutTouchingOriginal", async () => {
    const files = new Map<string, Uint8Array>([["Test.store", bytes("db")], ["Test.store-wal", bytes("wal")]]);
    const source = { baseName: "Test.store", read: async (n: string) => files.get(n) ?? null };
    const snaps = new MemoryFolder();
    const snap = await FileSnapshot.take(source, snaps, "v2", new Date(0));
    expect(snap).toBe("19700101T000000_v2");
    expect(await snaps.readFile(snap, "Test.store")).toEqual(bytes("db"));
    expect(await snaps.readFile(snap, "Test.store-wal")).toEqual(bytes("wal"));
    expect(await snaps.readFile(snap, "Test.store-shm")).toBeNull();
    expect(files.get("Test.store")).toEqual(bytes("db"));
  });

  it("testFolderNamesSortInTimeOrder", () => {
    const a = FileSnapshot.folderName(new Date(1_000_000_000 * 1000), "v9");
    const b = FileSnapshot.folderName(new Date(1_000_000_001 * 1000), "v1");
    expect(a < b).toBe(true);
  });
});
