// iPhone 版の Tests/RepositoryTests.swift（SwiftData 専用の18件）を、Web 版の IndexedDB で同じ内容にしたもの。
// テスト名・手順・期待値は Swift 版と同じ。SwiftData の代わりに IndexedDB（テストでは fake-indexeddb）を使う。
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BackupCodec, BackupError, CatalogCSV, CollectionStats, makeDraft, makeSummary, newUUID, type ProductDraft,
  RegistrationError, SaleError, SubsetStats,
} from "../../src/core";
import { MiniGTDatabase } from "../../src/data/db";
import { BackupService, CatalogRepository, CollectionRepository, CSVRepository, loadLibrary, RepoError } from "../../src/data/repository";
import { expectThrows } from "../core/testSupport";

let db: MiniGTDatabase;

beforeEach(async () => {
  db = new MiniGTDatabase(`repo-test-${newUUID()}`);
  await db.open();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

const draft = (number: string, jan: string | null = null): ProductDraft => makeDraft({ productNumber: number, jan, name: `Test ${number}`, manufacturer: "Nissan" });
const insert = (d: ProductDraft, target = db) => CatalogRepository.insert(d, {}, target);
const addUnit = (productID: string, purchasePrice: number | null = null, purchaseShipping: number | null = null) =>
  CollectionRepository.addUnits(productID, { purchasePrice, purchaseShipping }, 1, {}, db).then((u) => u[0]);
const sell = (unitID: string, price: number, channel: string, fee: number | null, shipping: number | null) =>
  CollectionRepository.sell(unitID, { price, soldAt: new Date(), channel, fee, shipping, memo: "" }, {}, db);
const lib = () => loadLibrary(db);

describe("RepositoryTests", () => {
  it("testDuplicateNumberRejectedButVariationAllowed", async () => {
    await insert(draft("MGT01335-R"));
    await expectThrows(() => insert(draft("mgt 01335 r")));
    await expect(insert(draft("MGT01335-L"))).resolves.toBeTruthy();
  });

  it("testDuplicateJANBecomesProvisionalNotMerged", async () => {
    await insert({ ...draft("MGT00001", "4901234567894"), catalogState: "confirmed", scaleConfirmed: true });
    const { product: p, warnings } = await insert({ ...draft("MGT00002", "4901234567894"), catalogState: "confirmed", scaleConfirmed: true });
    expect(p.catalogState).toBe("provisional");
    expect(warnings.length).toBe(1);
    expect(await db.products.count()).toBe(2);
    const e = await expectThrows(() => CatalogRepository.promote(p.productID, db));
    expect(e).toBeInstanceOf(RegistrationError);
  });

  it("testUpdateKeepsIDAndPersonalData", async () => {
    const { product: p } = await insert(draft("MGT00001"));
    const id = p.productID;
    await addUnit(p.productID, 1800);
    await CollectionRepository.toggleWish(p.productID, {}, db);
    await CatalogRepository.update(p.productID, { ...draft("MGT00001-R"), name: "Renamed" }, db);
    const l = await lib();
    const updated = l.productByID.get(id)!;
    expect(updated.productID).toBe(id);
    expect(l.ownedCount(id)).toBe(1);
    expect(l.wishOf(id)).not.toBeNull();
    expect(updated.normalizedNumber).toBe("MGT00001R");
  });

  it("testPartialSaleAndCancel", async () => {
    const { product: p } = await insert(draft("MGT00001"));
    const u1 = await addUnit(p.productID, 1800);
    const u2 = await addUnit(p.productID, 2000);
    expect((await lib()).ownedCount(p.productID)).toBe(2);
    const sale = await sell(u1.unitID, 3000, "メルカリ", 300, 210);
    let l = await lib();
    expect(l.ownedCount(p.productID)).toBe(1);
    expect(l.isSold(u2.unitID)).toBe(false);
    expect(l.profitOf(sale)).toBe(690);
    expect(await expectThrows(() => sell(u1.unitID, 1, "", 0, 0))).toBeInstanceOf(SaleError);
    expect(await expectThrows(() => CollectionRepository.deleteUnit(u1.unitID, db))).toBeInstanceOf(SaleError);
    await CollectionRepository.cancelSale(sale.saleID, {}, db);
    l = await lib();
    expect(l.ownedCount(p.productID)).toBe(2);
    expect(await db.sales.count()).toBe(1);
  });

  it("testMergeMovesPersonalData", async () => {
    const { product: target } = await insert(draft("MGT00001"));
    const { product: dup } = await insert(draft("MGT00009"));
    await addUnit(dup.productID, 1500);
    await CollectionRepository.toggleWish(dup.productID, {}, db);
    await CatalogRepository.setFavorite(dup.productID, true, db);
    await CatalogRepository.merge(dup.productID, target.productID, db);
    const l = await lib();
    const t = l.productByID.get(target.productID)!;
    expect(l.ownedCount(t.productID)).toBe(1);
    expect(l.wishOf(t.productID)).not.toBeNull();
    expect(t.isFavorite).toBe(true);
    expect(t.mergedProductIDs).toEqual([dup.productID]);
    expect(await db.products.count()).toBe(1);
    expect(await db.units.count()).toBe(1);
  });

  it("testDeleteBlockedWhenPersonalDataExists", async () => {
    const { product: p } = await insert(draft("MGT00001"));
    await addUnit(p.productID);
    const e = await expectThrows(() => CatalogRepository.delete(p.productID, db));
    expect((e as RepoError).kind).toBe("hasPersonalData");
  });

  it("testCSVImportDoesNotOverwrite", async () => {
    const { product: p } = await insert(draft("MGT00001"));
    const s = await CSVRepository.importCatalog("product_number,name\nMGT00001,Changed\nMGT00002,New\n", db);
    expect(s.added).toBe(1);
    expect(s.skipped.length).toBe(1);
    expect((await db.products.get(p.productID))!.name).toBe("Test MGT00001");
  });

  it("testCatalogCSVRoundTripKeepsProductID", async () => {
    const { product: p } = await insert(draft("MGT00001"));
    const csv = CSVRepository.exportCatalog([p]);
    const parsed = CatalogCSV.parse(csv);
    expect(parsed.rows[0]?.productID).toBe(p.productID);
    expect(parsed.errors).toEqual([]);
  });

  it("testBackupRestoreIsAdditive", async () => {
    const { product: p } = await insert(draft("MGT00001"));
    const u = await addUnit(p.productID, 1800);
    await sell(u.unitID, 3000, "eBay", 400, 1000);
    await CollectionRepository.toggleWish(p.productID, {}, db);
    const data = await BackupService.makeBackup({}, db);

    const same = await BackupService.restore(data, {}, db);
    expect(same.productsAdded + same.unitsAdded + same.salesAdded + same.wishesAdded).toBe(0);

    const other = new MiniGTDatabase(`repo-test-other-${newUUID()}`);
    await other.open();
    try {
      const s = await BackupService.restore(data, {}, other);
      expect(s).toEqual(makeSummary({ productsAdded: 1, unitsAdded: 1, salesAdded: 1, wishesAdded: 1 }));
      const l = await loadLibrary(other);
      const restored = l.products[0];
      expect(restored?.productID).toBe(p.productID);
      expect(l.isSold(l.unitsOf(restored.productID)[0].unitID)).toBe(true);
    } finally {
      other.close();
      await other.delete();
    }
  });

  it("testMultipleUnitsOfSameProductCountOnceInRate", async () => {
    const { product: p } = await insert({ ...draft("MGT00001"), catalogState: "confirmed", scaleConfirmed: true });
    const { product: q } = await insert({ ...draft("MGT00002"), catalogState: "confirmed", scaleConfirmed: true });
    for (const price of [1800, 1900, null]) await addUnit(p.productID, price, 100);
    const l = await lib();
    expect(l.ownedCount(p.productID)).toBe(3);
    const s = CollectionStats.compute([l.statsInput(l.productByID.get(p.productID)!), l.statsInput(l.productByID.get(q.productID)!)], true);
    expect(s.totalUnits).toBe(3);
    expect(s.catalog).toEqual(SubsetStats.make(2, 1));
    expect(s.purchaseTotal).toBe(1800 + 1900 + 100 * 3);
    expect(s.unknownPriceUnits).toBe(1);
  });

  it("testCancelThenResellCountsOnce", async () => {
    const { product: p } = await insert(draft("MGT00001"));
    const u = await addUnit(p.productID, 1000);
    const s1 = await sell(u.unitID, 2000, "A", 0, 0);
    await CollectionRepository.cancelSale(s1.saleID, {}, db);
    const firstCancel = (await db.sales.get(s1.saleID))!.cancelledAt;
    await CollectionRepository.cancelSale(s1.saleID, { now: new Date(Date.now() + 60_000) }, db);
    expect((await db.sales.get(s1.saleID))!.cancelledAt).toEqual(firstCancel);
    const s2 = await sell(u.unitID, 2500, "B", 100, 0);
    const l = await lib();
    const active = l.data.sales.filter((s) => s.cancelledAt === null);
    expect(l.data.sales.length).toBe(2);
    expect(active.length).toBe(1);
    expect(l.activeSale(u.unitID)?.saleID).toBe(s2.saleID);
    expect(active.map((s) => l.profitOf(s) ?? 0).reduce((a, b) => a + b, 0)).toBe(1400);
    expect(l.ownedCount(p.productID)).toBe(0);
  });

  it("testMergeKeepsSalesHistory", async () => {
    const { product: target } = await insert(draft("MGT00001"));
    const { product: dup } = await insert(draft("MGT00009"));
    const u = await addUnit(dup.productID, 1500);
    const sale = await sell(u.unitID, 3000, "eBay", 300, 500);
    await CatalogRepository.merge(dup.productID, target.productID, db);
    const l = await lib();
    expect(l.unitByID.get(u.unitID)?.productID).toBe(target.productID);
    expect(l.data.sales.find((s) => s.saleID === sale.saleID)?.unitID).toBe(u.unitID);
    expect(l.profitOf(sale)).toBe(700);
    expect(l.unitsOf(target.productID).length).toBe(1);
    expect(l.ownedCount(target.productID)).toBe(0);
  });

  it("testMergeBothWishesKeepsOneCombined", async () => {
    const { product: target } = await insert(draft("MGT00001"));
    const { product: dup } = await insert(draft("MGT00009"));
    await CollectionRepository.toggleWish(target.productID, {}, db);
    await CollectionRepository.toggleWish(dup.productID, {}, db);
    await CollectionRepository.updateWish(target.productID, { targetPrice: 2000, priority: 3, memo: "a" }, db);
    await CollectionRepository.updateWish(dup.productID, { targetPrice: 1500, priority: 1, memo: "b" }, db);
    await CatalogRepository.merge(dup.productID, target.productID, db);
    expect(await db.wishes.count()).toBe(1);
    const w = (await db.wishes.get(target.productID))!;
    expect(w.targetPrice).toBe(1500);
    expect(w.priority).toBe(1);
    expect(w.memo).toBe("a\nb");
  });

  it("testRestoreInvalidJSONChangesNothing", async () => {
    await insert(draft("MGT00001"));
    await expectThrows(() => BackupService.restore("{ not json", {}, db));
    await expectThrows(() => BackupService.restore("{}", {}, db));
    const future = '{"format":99,"schemaVersion":"9.0.0","exportedAt":"2026-01-01T00:00:00Z","products":[],"units":[],"sales":[],"wishes":[]}';
    const e = await expectThrows(() => BackupService.restore(future, {}, db));
    expect((e as BackupError).kind).toBe("unsupportedFormat");
    expect(await db.products.count()).toBe(1);
    expect(await db.snapshots.count()).toBe(0); // 読めないファイルでは、復元前の世代も作らない（何も書いていない）
  });

  it("testRestoreDoesNotOverwriteExistingProduct", async () => {
    const { product: p } = await insert(draft("MGT00001"));
    const data = await BackupService.makeBackup({}, db);
    await db.products.update(p.productID, { name: "ローカルで修正した名前" });
    await BackupService.restore(data, {}, db);
    expect((await db.products.get(p.productID))!.name).toBe("ローカルで修正した名前");
  });

  it("testRestoreSkipsSecondActiveSaleOnSameUnit", async () => {
    const { product: p } = await insert(draft("MGT00001"));
    const u = await addUnit(p.productID, 1000);
    await sell(u.unitID, 2000, "A", 0, 0);
    const file = BackupCodec.decode(await BackupService.makeBackup({}, db));
    file.sales[0].saleID = newUUID();
    const s = await BackupService.restore(BackupCodec.encode(file), {}, db);
    expect(s.conflicts).toBe(1);
    expect(s.salesAdded).toBe(0);
    expect((await db.sales.where("unitID").equals(u.unitID).toArray()).filter((x) => x.cancelledAt === null).length).toBe(1);
  });

  it("testRestoreOldBackupAfterMergeAttachesToMergeTarget", async () => {
    const { product: p1 } = await insert(draft("MGT00001"));
    const { product: p2 } = await insert(draft("MGT00002"));
    const u = await addUnit(p2.productID, 1200);
    const before = await BackupService.makeBackup({}, db);
    await CatalogRepository.merge(p2.productID, p1.productID, db);
    await CollectionRepository.deleteUnit(u.unitID, db);
    const s = await BackupService.restore(before, {}, db);
    expect(s.productsAdded).toBe(0);
    expect(s.unitsAdded).toBe(1);
    const l = await lib();
    expect(l.products.length).toBe(1);
    expect(l.unitsOf(l.products[0].productID)[0]?.unitID).toBe(u.unitID);
    expect(l.products[0].productID).toBe(p1.productID);
  });

  it("testCSVImportWithCRLF", async () => {
    const s = await CSVRepository.importCatalog("product_number,name\r\nMGT00001,A\r\nMGT00002,B\r\n", db);
    expect(s.added).toBe(2);
    expect(s.saveError).toBeNull();
  });
});
