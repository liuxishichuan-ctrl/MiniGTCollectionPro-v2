// MiniGTCore/Tests/MiniGTCoreTests/CrossPlatformGoldenTests.swift の移植。
// Swift 版（Windows・Mac）と同じ入力から同じ書式の文字列を作り、同じ期待値・同じ確認値（931b7e4560663371）と比べる。
// ここが通れば、Web 版の計算結果は iPhone 版（Windows で確認済み）と一致している。
import { describe, expect, it } from "vitest";
import {
  type BackupFile, CatalogCSV, CollectionStats, Decimal, exclusionToString, JANCode, makeExisting, newUUID, type OfferInput,
  PriceRanking, type ProductDTO, ProductNumber, ProductSearch, ProfitCalculator, RestorePlanner, type SaleDTO, SaleRules,
  type SearchableProduct, SubsetStats, TextNormalizer, type UnitDTO,
} from "../../src/core";

export const expectedLines = [
  "normalize:MGT01335R|MGT00600|LBWK05",
  "fold:スカイラインgtr|ポルシェ911",
  "jan:ok:4901234567894|ng:badCheckDigit|ng:badCheckDigit|ok:96385074",
  "search:1335=MGT01335-L,MGT01335-R;mgt0133=MGT01335-L,MGT01335-R;4901234567894=MGT01335-L,MGT01335-R;ｽｶｲﾗｲﾝ=MGT00600;MGT01335-L=MGT01335-L",
  "stats:units=5 catalog=1/3 rate=3333 lbwk=1/2 series=LBWK:1/2,Porsche:0/1 provisional=true purchase=4100 unknown=1 wish=1",
  "rank:B=1700,D=2250,A=2300|unknown=C|excluded=E:stale",
  'csv:MGT00001=A, "B"|errors=3',
  "date:2026-01-05|nil|nil|2026-12-19",
  "profit:690|nil",
  "plan:p+1/1 u+2/0 s+1/0 w+0/0 orphans=1 conflicts=1",
  "sale:owned=3",
];
/** expectedLines を改行でつないだ文字列の FNV-1a 64bit（16進）。Swift 版と同じ値 */
export const expectedDigest = "931b7e4560663371";

export function fnv1a64(s: string): string {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(s)) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

/** Swift の Double.rounded()（0.5 は 0 から遠い方へ） */
const roundAwayFromZero = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

export function computeLines(): string[] {
  const out: string[] = [];
  out.push("normalize:" + ["ｍｇｔ　０１３３５－ｒ", "MGT-00600", "lbwk 05"].map(ProductNumber.normalize).join("|"));
  out.push("fold:" + ["ｽｶｲﾗｲﾝ GT-R", "ﾎﾟﾙｼｪ ９１１"].map(TextNormalizer.fold).join("|"));
  out.push("jan:" + ["4901234567894", "4901234567890", "49012345", "96385074"].map((raw) => {
    const r = JANCode.validate(raw);
    return r.ok ? `ok:${r.value}` : `ng:${r.error}`;
  }).join("|"));

  const sp = (key: string, productNumber: string, jan: string | null, name: string, manufacturer: string): SearchableProduct =>
    ({ key, productNumber, jan, name, carModel: "", color: "", manufacturer, id: newUUID() });
  const catalog = [
    sp("MGT01335L", "MGT01335-L", "4901234567894", "Skyline LHD", "Nissan"),
    sp("MGT01335R", "MGT01335-R", "4901234567894", "Skyline RHD", "Nissan"),
    sp("MGT00600", "MGT00600", null, "日産 スカイライン", "日産"),
  ];
  out.push("search:" + ["1335", "mgt0133", "4901234567894", "ｽｶｲﾗｲﾝ", "MGT01335-L"].map((q) =>
    q + "=" + ProductSearch.search(q, catalog).map((h) => h.item.productNumber).join(","),
  ).join(";"));

  const s = CollectionStats.compute([
    { key: "a", series: "LBWK", isLBWK: true, state: "confirmed", ownedCount: 3, knownPurchaseTotal: 3000, unknownPriceCount: 0, isWished: false },
    { key: "b", series: "LBWK", isLBWK: true, state: "confirmed", ownedCount: 0, knownPurchaseTotal: 0, unknownPriceCount: 0, isWished: true },
    { key: "c", series: "Porsche", isLBWK: false, state: "confirmed", ownedCount: 0, knownPurchaseTotal: 0, unknownPriceCount: 0, isWished: false },
    { key: "d", series: "", isLBWK: false, state: "provisional", ownedCount: 2, knownPurchaseTotal: 1100, unknownPriceCount: 1, isWished: false },
  ], true);
  const rateValue = SubsetStats.rate(s.catalog);
  const rate = rateValue === null ? "nil" : String(roundAwayFromZero(rateValue * 100));
  out.push(`stats:units=${s.totalUnits} catalog=${s.catalog.owned}/${s.catalog.total} rate=${rate} `
    + `lbwk=${s.lbwk.owned}/${s.lbwk.total} `
    + "series=" + s.bySeries.map((x) => `${x.series}:${x.stats.owned}/${x.stats.total}`).join(",")
    + ` provisional=${s.isProvisional} purchase=${s.purchaseTotal} unknown=${s.unknownPriceUnits} wish=${s.wishCount}`);

  const now = new Date(1_800_000_000 * 1000);
  const offer = (n: string, price: number, ship: number | null, currency = "JPY", fx: number | null = null, age = 60): OfferInput => ({
    storeName: n, isDomestic: currency === "JPY", currency, price: new Decimal(price), shipping: ship === null ? null : new Decimal(ship),
    extraFees: null, fxRateToJPY: fx === null ? null : new Decimal(fx), fxFetchedAt: fx === null ? null : now, stock: "inStock",
    condition: "new", match: "jan", fetchedAt: new Date(now.getTime() - age * 1000), url: null,
  });
  const r = PriceRanking.rank([offer("A", 1500, 800), offer("B", 1700, 0), offer("C", 900, null),
    offer("D", 10, 5, "USD", 150), offer("E", 100, 0, "JPY", null, 72 * 3600)], { now });
  const yen = (d: Decimal | null) => (d === null ? "nil" : String(d.trunc().toNumber()));
  out.push("rank:" + r.byTotal.map((x) => `${x.offer.storeName}=${yen(x.totalJPY)}`).join(",")
    + "|unknown=" + r.shippingUnknown.map((x) => x.offer.storeName).join(",")
    + "|excluded=" + r.excluded.map((x) => `${x.offer.storeName}:${exclusionToString(x.reason)}`).join(","));

  const csv = CatalogCSV.parse('product_number,name,jan\r\nMGT00001,"A, ""B""",4901234567894\r\nMGT00002,日本語,123\r\n');
  out.push("csv:" + csv.rows.map((x) => `${x.draft.productNumber}=${x.draft.name}`).join(",")
    + "|errors=" + csv.errors.map((e) => String(e.line)).join(","));

  out.push("date:" + ["2026-1-5", "2026-02-30", "2026/12/19", "2026-12-19"].map((raw) => {
    const d = CatalogCSV.date(raw);
    return d === null ? "nil" : CatalogCSV.string(d);
  }).join("|"));

  out.push("profit:" + [ProfitCalculator.profit(3000, 1800, 300, 210), ProfitCalculator.profit(3000, null, 300, 210)]
    .map((p) => (p === null ? "nil" : String(p))).join("|"));

  const ex = newUUID(), p2 = newUUID(), u1 = newUUID();
  const t = new Date(0);
  const prod = (id: string, n: string): ProductDTO => ({
    productID: id, productNumber: n, jan: null, name: n, manufacturer: "", carModel: "", color: "", series: "", isLBWK: false,
    steering: "unknown", status: "unverified", catalogState: "provisional", scaleConfirmed: false, limitedInfo: null, collabInfo: null,
    releaseDate: null, imageURL: null, imageSourceName: null, imageSourceURL: null, officialURL: null, sourceName: "", sourceURL: null,
    lastVerifiedAt: null, createdAt: t, remoteID: null, masterRevision: 0, masterUpdatedAt: null, mergedProductIDs: [], isFavorite: false,
  });
  const unit = (id: string, p: string): UnitDTO => ({
    unitID: id, productID: p, purchasePrice: null, purchaseShipping: null, purchasedAt: null, purchaseStore: "", condition: "unknown",
    storageLocation: "", memo: "", createdAt: t,
  });
  const sale = (u: string): SaleDTO => ({
    saleID: newUUID(), unitID: u, productIDSnapshot: null, productNumberSnapshot: "", salePrice: 1, soldAt: t, channel: "", fee: null,
    shipping: null, memo: "", createdAt: t, cancelledAt: null,
  });
  const file: BackupFile = {
    format: 1, schemaVersion: "1.0.0", exportedAt: t, products: [prod(ex, "MGT00001"), prod(p2, "MGT00002")],
    units: [unit(u1, p2), unit(newUUID(), p2), unit(newUUID(), newUUID())], sales: [sale(u1), sale(u1)], wishes: [],
  };
  const plan = RestorePlanner.plan(file, makeExisting({ products: [{ productID: ex, normalizedNumber: "MGT00001", mergedProductIDs: [], hasWish: false }] }));
  const ps = plan.summary;
  out.push(`plan:p+${ps.productsAdded}/${ps.productsSkipped} u+${ps.unitsAdded}/${ps.unitsSkipped} `
    + `s+${ps.salesAdded}/${ps.salesSkipped} w+${ps.wishesAdded}/${ps.wishesSkipped} orphans=${ps.orphans} conflicts=${ps.conflicts}`);

  const d = new Date(1000);
  out.push(`sale:owned=${SaleRules.ownedCount([[], [null], [d], [d, null], [d, d]])}`);
  return out;
}

describe("CrossPlatformGoldenTests", () => {
  it("testResultsAreIdenticalToTheReferenceOnEveryOS", () => {
    const lines = computeLines();
    expect(lines.length).toBe(expectedLines.length);
    lines.forEach((got, i) => expect(got).toBe(expectedLines[i]));
    const digest = fnv1a64(lines.join("\n"));
    console.log(`GOLDEN-DIGEST: ${digest}`);
    expect(digest).toBe(expectedDigest);
  });

  it("testDigestFunctionItself", () => {
    expect(fnv1a64("")).toBe("cbf29ce484222325");
    expect(fnv1a64("a")).toBe("af63dc4c8601ec8c");
    expect(fnv1a64(expectedLines.join("\n"))).toBe(expectedDigest);
  });
});
