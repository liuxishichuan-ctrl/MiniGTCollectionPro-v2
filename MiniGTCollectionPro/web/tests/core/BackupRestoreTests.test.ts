// MiniGTCore/Tests/MiniGTCoreTests/BackupRestoreTests.swift の移植
import { describe, expect, it } from "vitest";
import { BackupError, makeSummary, newUUID, ProfitCalculator, SaleRules } from "../../src/core";
import { counts, expectThrows, Fixtures as F, InMemoryStore, StoreError } from "./testSupport";

describe("BackupRestoreTests", () => {
  async function seededStore() {
    const store = new InMemoryStore();
    const p = F.product("MGT09999", { name: "既存の商品" });
    await store.restore(F.data(F.file({ products: [p], units: [F.unit(undefined, p.productID)], wishes: [F.wish(p.productID)] })));
    expect(store.counts).toEqual(counts({ products: 1, units: 1, wishes: 1 }));
    return { store, p };
  }

  it("testNormalBackupRestoresEverythingAndCountsMatch", async () => {
    const store = new InMemoryStore();
    const p1 = F.product("MGT00001"), p2 = F.product("MGT00002");
    const u1 = F.unit(undefined, p1.productID), u2 = F.unit(undefined, p1.productID), u3 = F.unit(undefined, p2.productID);
    const file = F.file({ products: [p1, p2], units: [u1, u2, u3], sales: [F.sale(undefined, u2.unitID)], wishes: [F.wish(p2.productID)] });
    expect(store.counts).toEqual(counts());
    const s = await store.restore(F.data(file));
    expect(store.counts).toEqual(counts({ products: 2, units: 3, sales: 1, wishes: 1 }));
    expect(s).toEqual(makeSummary({ productsAdded: 2, unitsAdded: 3, salesAdded: 1, wishesAdded: 1 }));
    expect(store.ownedCount(p1.productID)).toBe(1);
    expect(store.hasPendingChanges).toBe(false);
  });

  it("testZeroByteAndWhitespaceFilesAreRejectedWithoutChanges", async () => {
    const { store } = await seededStore();
    const before = store.counts;
    for (const bad of ["", "   \n"]) {
      const e = await expectThrows(() => store.restore(bad));
      expect((e as BackupError).kind).toBe("unreadable");
    }
    expect(store.counts).toEqual(before);
    expect(store.rollbackCalls).toBe(0);
  });

  it("testEmptyJSONObjectAndArrayAreRejected", async () => {
    const { store } = await seededStore();
    const before = store.counts;
    await expectThrows(() => store.restore("{}"));
    await expectThrows(() => store.restore("[]"));
    expect(store.counts).toEqual(before);
  });

  it("testValidButEmptyBackupChangesNothing", async () => {
    const { store } = await seededStore();
    const before = store.counts;
    const s = await store.restore(F.data(F.file()));
    expect(s).toEqual(makeSummary());
    expect(store.counts).toEqual(before);
  });

  it("testMissingRequiredFieldInsideProductIsRejected", async () => {
    const { store } = await seededStore();
    const before = store.counts;
    const json = `
    {"format":1,"schemaVersion":"1.0.0","exportedAt":"2026-12-19T00:00:00Z",
     "products":[{"productID":"11111111-1111-1111-1111-111111111111","name":"x","manufacturer":"","carModel":"",
       "color":"","series":"","isLBWK":false,"steering":"unknown","status":"unverified","catalogState":"provisional",
       "scaleConfirmed":false,"sourceName":"手動入力","createdAt":"2026-12-01T00:00:00Z","masterRevision":0,
       "mergedProductIDs":[],"isFavorite":false}],
     "units":[],"sales":[],"wishes":[]}`;
    const e = await expectThrows(() => store.restore(json));
    expect((e as BackupError).kind).toBe("unreadable");
    expect((e as BackupError).detail).toContain("productNumber");
    expect(store.counts).toEqual(before);
  });

  it("testOlderFormat1JSONWithNullsAndOmittedOptionals", async () => {
    const json = `
    {"format":1,"schemaVersion":"1.0.0","exportedAt":"2026-12-19T00:00:00Z",
     "products":[{"productID":"11111111-1111-1111-1111-111111111111","productNumber":"MGT01335-R","jan":null,
       "name":"Skyline","manufacturer":"Nissan","carModel":"GT-R","color":"Blue","series":"","isLBWK":false,
       "steering":"rhd","status":"released","catalogState":"confirmed","scaleConfirmed":true,"sourceName":"手動入力",
       "imageURL":null,"releaseDate":null,"createdAt":"2026-12-01T00:00:00Z","masterRevision":0,"mergedProductIDs":[],
       "isFavorite":false}],
     "units":[{"unitID":"22222222-2222-2222-2222-222222222222","productID":"11111111-1111-1111-1111-111111111111",
       "purchasePrice":null,"purchaseStore":"","condition":"unknown","storageLocation":"","memo":"","createdAt":"2026-12-02T00:00:00Z"}],
     "sales":[{"saleID":"33333333-3333-3333-3333-333333333333","unitID":"22222222-2222-2222-2222-222222222222",
       "productNumberSnapshot":"MGT01335-R","salePrice":4000,"soldAt":"2026-12-10T00:00:00Z","channel":"",
       "memo":"","createdAt":"2026-12-10T00:00:00Z"}],
     "wishes":[]}`;
    const store = new InMemoryStore();
    const s = await store.restore(json);
    expect(s).toEqual(makeSummary({ productsAdded: 1, unitsAdded: 1, salesAdded: 1 }));
    const sale = [...store.sales.values()][0];
    expect(sale.fee).toBeNull();
    expect(sale.cancelledAt).toBeNull();
    expect(ProfitCalculator.profit(sale.salePrice, null, sale.fee, sale.shipping)).toBeNull();
  });

  it("testDuplicateProductsInsideBackupAreCreatedOnce", async () => {
    const id = newUUID();
    const a = F.product("MGT00001", { id }), sameID = F.product("MGT00001", { id }), sameNumber = F.product("mgt-00001");
    const u = F.unit(undefined, sameNumber.productID);
    const store = new InMemoryStore();
    const s = await store.restore(F.data(F.file({ products: [a, sameID, sameNumber], units: [u] })));
    expect(store.counts.products).toBe(1);
    expect(s.productsAdded).toBe(1);
    expect(s.productsSkipped).toBe(2);
    expect(store.units.get(u.unitID)?.productID).toBe(id);
  });

  it("testDuplicateUnitsInsideBackupAreCreatedOnce", async () => {
    const p = F.product("MGT00001");
    const uid = newUUID();
    const store = new InMemoryStore();
    const s = await store.restore(F.data(F.file({ products: [p], units: [F.unit(uid, p.productID), F.unit(uid, p.productID, 9999)] })));
    expect(store.counts.units).toBe(1);
    expect(s.unitsSkipped).toBe(1);
    expect(store.units.get(uid)?.dto.purchasePrice).toBe(1800);
  });

  it("testSoldUnitIsRestoredAsSoldWithProfit", async () => {
    const p = F.product("MGT00001");
    const u = F.unit(undefined, p.productID, 1800);
    const store = new InMemoryStore();
    await store.restore(F.data(F.file({ products: [p], units: [u], sales: [F.sale(undefined, u.unitID, { price: 3000, fee: 300, shipping: 210 })] })));
    expect(store.ownedCount(p.productID)).toBe(0);
    expect(SaleRules.isSold(store.saleHistory(u.unitID))).toBe(true);
    const sale = [...store.sales.values()][0];
    expect(ProfitCalculator.profit(sale.salePrice, u.purchasePrice, sale.fee, sale.shipping)).toBe(690);
  });

  it("testCancelledSaleIsRestoredAndUnitCountsAsOwned", async () => {
    const p = F.product("MGT00001");
    const u = F.unit(undefined, p.productID);
    const store = new InMemoryStore();
    await store.restore(F.data(F.file({ products: [p], units: [u], sales: [F.sale(undefined, u.unitID, { cancelled: F.t })] })));
    expect(store.counts.sales).toBe(1);
    expect(store.ownedCount(p.productID)).toBe(1);
    const total = SaleRules.profitTotal([...store.sales.values()].map((s) => ({ cancelledAt: s.cancelledAt, profit: 100 })));
    expect(total.total).toBe(0);
  });

  it("testErrorDuringRestoreLeavesExistingDataUnchanged", async () => {
    const { store, p: existing } = await seededStore();
    const before = store.counts;
    const productsBefore = new Map(store.products);
    const p = F.product("MGT00001"), u1 = F.unit(undefined, p.productID), u2 = F.unit(undefined, p.productID);
    store.failOnInsert = store.insertCalls + 3;
    const e = await expectThrows(() => store.restore(F.data(F.file({ products: [p], units: [u1, u2] }))));
    expect(e).toBeInstanceOf(StoreError);
    expect((e as StoreError).detail).toBe(`unit #${store.failOnInsert}`);
    expect(store.counts).toEqual(before);
    expect(store.products).toEqual(productsBefore);
    expect(store.products.get(existing.productID)?.name).toBe("既存の商品");
    expect(store.rollbackCalls).toBe(1);
    expect(store.hasPendingChanges).toBe(false);
  });

  it("testCommitFailureLeavesExistingDataUnchanged", async () => {
    const { store } = await seededStore();
    const before = store.counts;
    store.failOnCommit = true;
    await expectThrows(() => store.restore(F.data(F.file({ products: [F.product("MGT00001")] }))));
    expect(store.counts).toEqual(before);
    expect(store.rollbackCalls).toBe(1);
    store.failOnCommit = false;
    await store.restore(F.data(F.file({ products: [F.product("MGT00001")] })));
    expect(store.counts.products).toBe(before.products + 1);
  });

  it("testRestoringTheSameBackupTwiceAddsNothingTheSecondTime", async () => {
    const p = F.product("MGT00001");
    const u = F.unit(undefined, p.productID);
    const data = F.data(F.file({ products: [p], units: [u], sales: [F.sale(undefined, u.unitID)], wishes: [F.wish(p.productID)] }));
    const store = new InMemoryStore();
    await store.restore(data);
    const after1 = store.counts;
    const s2 = await store.restore(data);
    expect(store.counts).toEqual(after1);
    expect(s2).toEqual(makeSummary({ productsSkipped: 1, unitsSkipped: 1, salesSkipped: 1, wishesSkipped: 1 }));
  });

  it("testRestoreIntoNonEmptyStoreKeepsExistingRecordsAsTheyWere", async () => {
    const { store, p: existing } = await seededStore();
    const unitsBefore = new Map(store.units), wishesBefore = new Map(store.wishes);
    const changed = { ...existing, name: "バックアップ側の名前" };
    const newP = F.product("MGT00002");
    const s = await store.restore(F.data(F.file({ products: [changed, newP], wishes: [F.wish(existing.productID)] })));
    expect(store.products.get(existing.productID)?.name).toBe("既存の商品");
    expect(s.productsAdded).toBe(1);
    expect(s.wishesSkipped).toBe(1);
    expect(store.wishes).toEqual(wishesBefore);
    expect(store.units).toEqual(unitsBefore);
    expect(store.counts).toEqual(counts({ products: 2, units: 1, wishes: 1 }));
  });
});
