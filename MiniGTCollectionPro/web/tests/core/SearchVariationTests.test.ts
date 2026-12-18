// MiniGTCore/Tests/MiniGTCoreTests/SearchVariationTests.swift の移植
import { describe, expect, it } from "vitest";
import {
  makeDraft, makeProductRef, newUUID, ProductIdentity, ProductNumber, ProductSearch, RegistrationRules, SearchRank,
  type SearchableProduct, TextNormalizer,
} from "../../src/core";

describe("SearchVariationTests", () => {
  const idL = newUUID(), idR = newUUID(), idSky = newUUID(), idPorsche = newUUID(), idBenz = newUUID();
  const item = (number: string, name: string, id: string, jan: string | null = null, manufacturer = "Nissan"): SearchableProduct =>
    ({ key: ProductNumber.normalize(number), productNumber: number, jan, name, carModel: "", color: "", manufacturer, id });
  const catalog = [
    item("MGT01335-L", "Nissan Skyline GT-R (R34) V-Spec II Bayside Blue LHD", idL, "4901234567894"),
    item("MGT01335-R", "Nissan Skyline GT-R (R34) V-Spec II Bayside Blue RHD", idR, "4901234567894"),
    item("MGT00600", "日産 スカイライン GT-R ニスモ", idSky, null, "日産"),
    item("MGT00700", "ポルシェ 911 カレラ RS 2.7", idPorsche, null, "ポルシェ"),
    item("MGT00800", "Mercedes-Benz G 63 AMG", idBenz, null, "Mercedes-Benz"),
  ];
  const ids = (q: string) => ProductSearch.search(q, catalog).map((h) => h.item.id);
  const first = (q: string) => ProductSearch.search(q, catalog)[0];

  it("testUpperAndLowerCaseGiveSameResult", () => {
    expect(ids("mgt01335-r")).toEqual(ids("MGT01335-R"));
    expect(first("mgt01335-r")?.item.id).toBe(idR);
    expect(first("mgt01335-r")?.rank).toBe(SearchRank.exact);
  });

  it("testFullwidthAndHalfwidthGiveSameResult", () => {
    expect(ids("ＭＧＴ０１３３５－Ｒ")).toEqual(ids("MGT01335-R"));
    expect(ids("ｍｇｔ　０１３３５ｒ")).toEqual(ids("MGT01335-R"));
  });

  it("testHyphensAreOptional", () => {
    for (const q of ["MGT01335R", "MGT-01335-R", "MGT‐01335‐R"]) {
      expect(first(q)?.item.id, q).toBe(idR);
      expect(first(q)?.rank, q).toBe(SearchRank.exact);
    }
  });

  it("testSpacesAreIgnored", () => {
    expect(first("MGT 01335 R")?.item.id).toBe(idR);
    expect(first("  mgt01335r  ")?.rank).toBe(SearchRank.exact);
  });

  it("testPrefixMatchFindsBothVariationsInNumberOrder", () => {
    const hits = ProductSearch.search("mgt0133", catalog);
    expect(hits.map((h) => h.item.id)).toEqual([idL, idR]);
    expect(hits.every((h) => h.rank === SearchRank.numberPrefix)).toBe(true);
  });

  it("testPartialMatchInsideNumber", () => {
    const hits = ProductSearch.search("1335R", catalog);
    expect(hits.map((h) => h.item.id)).toEqual([idR]);
    expect(hits[0]?.rank).toBe(SearchRank.numberContains);
  });

  it("testDigitsOnlyIncludingFullwidthDigits", () => {
    expect(ids("1335")).toEqual([idL, idR]);
    expect(ids("１３３５")).toEqual([idL, idR]);
    expect(ids("00600")).toEqual([idSky]);
  });

  it("testLeftAndRightHandDriveAreNeverMerged", () => {
    expect(ids("MGT01335-L")).toEqual([idL]);
    expect(ProductIdentity.isSameNumber("MGT01335-L", "MGT01335-R")).toBe(false);
    const existing = [makeProductRef(idL, "MGT01335-L", "4901234567894")];
    const decision = RegistrationRules.evaluateInsert(
      makeDraft({ productNumber: "MGT01335-R", jan: "4901234567894", name: "R", catalogState: "confirmed", scaleConfirmed: true }), existing);
    expect(decision.draft.catalogState).toBe("provisional");
    expect(decision.warnings.length).toBe(1);
  });

  it("testSharedJANShowsBothAsDuplicateCandidates", () => {
    const hits = ProductSearch.search("4901234567894", catalog);
    expect(hits.map((h) => h.item.id)).toEqual([idL, idR]);
    expect(hits.every((h) => h.rank === SearchRank.exact)).toBe(true);
    const refs = catalog.map((c) => makeProductRef(c.id, c.productNumber, c.jan));
    expect(ProductIdentity.janDuplicateGroups(refs).map((g) => g.map((r) => r.productID))).toEqual([[idL, idR]]);
  });

  it("testNameVariationsAreMatched", () => {
    expect(ids("ｽｶｲﾗｲﾝ")).toEqual([idSky]);
    expect(ids("すかいらいん")).toEqual([idSky]);
    expect(ids("ｽｶｲﾗｲﾝ GTR ﾆｽﾓ")).toEqual([idSky]);
    expect(ids("ニスモ スカイライン")).toEqual([]);
    expect(ids("スカイラインGT-Rニスモ")).toEqual([idSky]);
    expect(ids("ﾎﾟﾙｼｪ")).toEqual([idPorsche]);
    expect(ids("carrera rs2.7")).toEqual([]);
    expect(ids("ｶﾚﾗRS2.7")).toEqual([idPorsche]);
    expect(ids("mercedes benz")).toEqual([idBenz]);
    expect(ids("MERCEDES-BENZ G63")).toEqual([idBenz]);
    expect(ids("skyline gtr")).toEqual([idL, idR]);
    expect(ids("ｂａｙｓｉｄｅ")).toEqual([idL, idR]);
  });

  it("testFoldFunction", () => {
    expect(TextNormalizer.fold("ｽｶｲﾗｲﾝ GT-R")).toBe("スカイラインgtr");
    expect(TextNormalizer.fold("ｶﾞﾔﾙﾄﾞ")).toBe("ガヤルド");
    expect(TextNormalizer.fold("ｳﾞｪﾙｻｲﾕ")).toBe("ヴェルサイユ");
    expect(TextNormalizer.fold("ﾊﾟｲｵﾆｱ･ｾﾀﾞﾝ")).toBe("パイオニアセダン");
    expect(TextNormalizer.fold("らんぼるぎーに")).toBe("ランボルギーニ");
    expect(TextNormalizer.fold("Ｍｅｒｃｅｄｅｓ－Ｂｅｎｚ")).toBe("mercedesbenz");
    expect(TextNormalizer.fold(" - ・ ")).toBe("");
    expect(ids(" - ・ ")).toEqual([]);
  });
});
