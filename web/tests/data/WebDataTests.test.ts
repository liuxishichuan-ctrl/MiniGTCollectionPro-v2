// Web 版で追加したテスト（iPhone 版にはない部分）：IndexedDB の途中失敗時の取り消し、復元のプレビュー、
// 世代管理、整合性の確認、iPhone 版との JSON・CSV の形式の互換、ブラウザを閉じても残ること。
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupCodec, CatalogCSV, makeDraft, newUUID, type ProductDraft } from "../../src/core";
import { MiniGTDatabase } from "../../src/data/db";
import {
  BackupService, CatalogRepository, checkIntegrity, CollectionRepository, CSVRepository, loadLibrary, SNAPSHOT_KEEP, SnapshotService,
} from "../../src/data/repository";
import { expectThrows } from "../core/testSupport";

let db: MiniGTDatabase;
let name: string;

beforeEach(async () => {
  name = `web-test-${newUUID()}`;
  db = new MiniGTDatabase(name);
  await db.open();
});

afterEach(async () => {
  vi.restoreAllMocks();
  db.close();
  await db.delete();
});

const draft = (n: string, extra: Partial<ProductDraft> = {}) => makeDraft({ productNumber: n, name: `Test ${n}`, manufacturer: "Nissan", ...extra });

async function counts(d = db) {
  return { products: await d.products.count(), units: await d.units.count(), sales: await d.sales.count(), wishes: await d.wishes.count() };
}

describe("WebRestoreTests", () => {
  it("testWriteFailureInTheMiddleRollsBackEverything", async () => {
    const { product } = await CatalogRepository.insert(draft("MGT09999"), {}, db);
    await CollectionRepository.addUnits(product.productID, { purchasePrice: 1000 }, 1, {}, db);
    const before = await counts();

    // 別の端末のバックアップ（商品2・個体3）
    const other = new MiniGTDatabase(`web-test-src-${newUUID()}`);
    await other.open();
    const a = await CatalogRepository.insert(draft("MGT00001"), {}, other);
    const b = await CatalogRepository.insert(draft("MGT00002"), {}, other);
    await CollectionRepository.addUnits(a.product.productID, {}, 2, {}, other);
    await CollectionRepository.addUnits(b.product.productID, {}, 1, {}, other);
    const backup = await BackupService.makeBackup({}, other);
    other.close();
    await other.delete();

    // 個体の2件目を書くところで失敗させる
    const realAdd = db.units.add.bind(db.units);
    let calls = 0;
    vi.spyOn(db.units, "add").mockImplementation(((item: Parameters<typeof realAdd>[0]) => {
      calls += 1;
      if (calls === 2) throw new Error("書き込みに失敗（テスト）");
      return realAdd(item);
    }) as typeof db.units.add);

    await expectThrows(() => BackupService.restore(backup, { snapshot: false }, db));
    expect(await counts()).toEqual(before);
    expect((await db.products.get(product.productID))!.name).toBe("Test MGT09999");
  });

  it("testPreviewDoesNotWriteAndMatchesTheResult", async () => {
    const other = new MiniGTDatabase(`web-test-src-${newUUID()}`);
    await other.open();
    const a = await CatalogRepository.insert(draft("MGT00001"), {}, other);
    const [u] = await CollectionRepository.addUnits(a.product.productID, { purchasePrice: 1800 }, 1, {}, other);
    await CollectionRepository.sell(u.unitID, { price: 3000, soldAt: new Date(), channel: "メルカリ", fee: 300, shipping: 210, memo: "" }, {}, other);
    await CollectionRepository.toggleWish(a.product.productID, {}, other);
    const backup = await BackupService.makeBackup({}, other);
    other.close();
    await other.delete();

    const preview = await BackupService.preview(backup, db);
    expect(await counts()).toEqual({ products: 0, units: 0, sales: 0, wishes: 0 });
    expect(preview.counts).toEqual({ products: 1, units: 1, sales: 1, wishes: 1 });
    const result = await BackupService.restore(backup, {}, db);
    expect(result).toEqual(preview.plan.summary);
  });

  it("testSnapshotIsTakenBeforeRestoreAndGenerationsAreLimited", async () => {
    await CatalogRepository.insert(draft("MGT00001"), {}, db);
    const backup = await BackupService.makeBackup({}, db);
    await BackupService.restore(backup, {}, db);
    const list = await SnapshotService.list(db);
    expect(list.length).toBe(1);
    expect(list[0].label).toBe("before-restore");
    const saved = await SnapshotService.read(list[0].name, db);
    expect(BackupCodec.decode(saved!).products.map((p) => p.productNumber)).toEqual(["MGT00001"]);

    for (let i = 0; i < SNAPSHOT_KEEP + 3; i++) await SnapshotService.take(`manual-${i}`, db, new Date(Date.UTC(2027, 0, 1, 0, 0, i)));
    const after = await SnapshotService.list(db);
    expect(after.length).toBe(SNAPSHOT_KEEP);
    expect(after[0].label).toBe(`manual-${SNAPSHOT_KEEP + 2}`);
  });

  it("testDataSurvivesClosingAndReopeningTheDatabase", async () => {
    const { product } = await CatalogRepository.insert(draft("MGT00001"), {}, db);
    await CollectionRepository.addUnits(product.productID, { purchasePrice: 1980, purchaseStore: "店" }, 2, {}, db);
    db.close();
    const reopened = new MiniGTDatabase(name);
    await reopened.open();
    const lib = await loadLibrary(reopened);
    expect(lib.products.map((p) => p.productNumber)).toEqual(["MGT00001"]);
    expect(lib.ownedCount(product.productID)).toBe(2);
    db = reopened;
  });
});

describe("WebCSVTests", () => {
  it("testImportIsAllOrNothingWhenStorageFails", async () => {
    await CatalogRepository.insert(draft("MGT09999"), {}, db);
    const realAdd = db.products.add.bind(db.products);
    let calls = 0;
    vi.spyOn(db.products, "add").mockImplementation(((item: Parameters<typeof realAdd>[0]) => {
      calls += 1;
      if (calls === 2) throw new Error("保存領域がいっぱい（テスト）");
      return realAdd(item);
    }) as typeof db.products.add);
    const s = await CSVRepository.importCatalog("product_number,name\nMGT00001,A\nMGT00002,B\nMGT00003,C\n", db);
    expect(s.added).toBe(0);
    expect(s.saveError).toContain("取り消しました");
    expect(await db.products.count()).toBe(1);
  });

  it("testCatalogExportMatchesIPhoneFormat", async () => {
    const id = "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E";
    await CatalogRepository.insert(draft("MGT01335-R", {
      jan: "4901234567894", name: 'Skyline "R34", Bayside', color: "Blue", series: "LBWK", isLBWK: true, steering: "rhd",
      status: "released", releaseDate: CatalogCSV.date("2024-05-01"), limitedInfo: "1行目\n2行目",
    }), { productID: id }, db);
    const csv = CSVRepository.exportCatalog(await db.products.toArray());
    // iPhone 版 CatalogRepository.exportCatalogCSV と同じ書式（列の並び・1/0・日本時間の日付・大文字の UUID・LF 改行）
    expect(csv).toBe(
      CatalogCSV.header.join(",") + "\n"
      + `MGT01335-R,4901234567894,"Skyline ""R34"", Bayside",Nissan,,Blue,LBWK,1,rhd,released,provisional,0,2024-05-01,"1行目\n2行目",,,,,,手動入力,,,${id}\n`,
    );
    // 書き出した CSV は、そのまま取り込める（同じ ID なのでスキップ）
    const again = await CSVRepository.importCatalog(csv, db);
    expect(again.added).toBe(0);
    expect(again.skipped[0]).toContain("同じID");
  });

  it("testIPhoneExportedCatalogCSVImports", async () => {
    // iPhone 版が書き出す形（ヘッダー全列・空欄・小文字でない UUID）をそのまま読む
    const iosCSV = CatalogCSV.header.join(",") + "\n"
      + "MGT00600,,LB-Silhouette WORKS GT 35GT-RR,Nissan,GT-R,Red,LBWK,1,lhd,new,candidate,0,,,,,,,,MINI GT公式,https://example.com/a,2026-12-01,11111111-2222-3333-4444-555555555555\n";
    const s = await CSVRepository.importCatalog(iosCSV, db);
    expect(s.added).toBe(1);
    const p = (await db.products.get("11111111-2222-3333-4444-555555555555"))!;
    expect(p.catalogState).toBe("candidate");
    expect(p.steering).toBe("lhd");
    expect(CatalogCSV.string(p.lastVerifiedAt)).toBe("2026-12-01");
  });

  it("testUnitAndSaleExportsIncludeSoldAndCancelled", async () => {
    const { product } = await CatalogRepository.insert(draft("MGT00001"), {}, db);
    const [u1, u2] = await CollectionRepository.addUnits(product.productID, { purchasePrice: 1000 }, 2, {}, db);
    const s1 = await CollectionRepository.sell(u1.unitID, { price: 2000, soldAt: CatalogCSV.date("2026-12-01")!, channel: "A", fee: 100, shipping: 0, memo: "" }, {}, db);
    await CollectionRepository.cancelSale(s1.saleID, { now: CatalogCSV.date("2026-12-02")! }, db);
    await CollectionRepository.sell(u2.unitID, { price: 2500, soldAt: CatalogCSV.date("2026-12-03")!, channel: "B", fee: null, shipping: 0, memo: "" }, {}, db);
    const lib = await loadLibrary(db);
    const unitRows = CSVRepository.exportUnits(lib).trim().split("\n");
    expect(unitRows.length).toBe(3);
    expect(unitRows.slice(1).map((r) => r.split(",").at(-1))).toEqual(["0", "1"]);
    const saleRows = CSVRepository.exportSales(lib).trim().split("\n");
    expect(saleRows.length).toBe(3);
    expect(saleRows[1]).toContain(",2026-12-01,A,100,0,900,,2026-12-02");
    expect(saleRows[2]).toContain(",2026-12-03,B,,0,,,"); // 手数料が不明なら利益は空欄（0円にしない）
  });
});

describe("WebJSONCompatibilityTests", () => {
  it("testWebOutputUsesIPhoneCompatibleShapes", async () => {
    const { product } = await CatalogRepository.insert(draft("mgt01335-r", { officialURL: "https://example.com/x" }), {}, db);
    await CollectionRepository.addUnits(product.productID, { purchasePrice: 1800 }, 1, { now: new Date("2026-12-19T01:02:03.456Z") }, db);
    const json = await BackupService.makeBackup({ now: new Date("2026-12-19T09:08:07.654Z") }, db);
    // 日付は秒まで（Swift の .iso8601 は小数秒を読めない）
    expect(json).toContain('"exportedAt" : "2026-12-19T09:08:07Z"');
    expect(json).toContain('"createdAt" : "2026-12-19T01:02:03Z"');
    expect(json).not.toMatch(/\d{2}:\d{2}:\d{2}\.\d+Z/);
    // UUID は大文字、値のない項目はキーごと省略（Swift の Codable と同じ）
    expect(json).toContain(`"productID" : "${product.productID}"`);
    expect(product.productID).toBe(product.productID.toUpperCase());
    expect(json).not.toContain("null");
    // キーは名前順（Swift の sortedKeys と同じ）
    const top = Object.keys(JSON.parse(json));
    expect(top).toEqual([...top].sort());
    // そのまま読み戻せる
    expect(BackupCodec.decode(json).products[0].productNumber).toBe("mgt01335-r");
  });

  it("testReadsSwiftStyleJSONWithEscapedSlashesAndLowercaseUUIDs", async () => {
    // Swift の JSONEncoder は "/" を "\/" にする。UUID の小文字も受け付ける（Swift の UUID と同じ）
    const json = `{
  "exportedAt" : "2026-12-19T00:00:00Z",
  "format" : 1,
  "products" : [
    {
      "catalogState" : "confirmed", "carModel" : "GT-R", "collabInfo" : "コラボ", "color" : "Blue",
      "createdAt" : "2026-12-01T00:00:00Z", "imageSourceName" : "MINI GT公式", "imageURL" : "https:\\/\\/example.com\\/a.jpg",
      "isFavorite" : true, "isLBWK" : false, "jan" : "4901234567894", "manufacturer" : "Nissan", "masterRevision" : 0,
      "mergedProductIDs" : [ "aaaaaaaa-0000-0000-0000-000000000001" ], "name" : "Skyline", "productID" : "11111111-1111-1111-1111-111111111111",
      "productNumber" : "MGT01335-R", "releaseDate" : "2024-04-30T15:00:00Z", "scaleConfirmed" : true, "series" : "",
      "sourceName" : "手動入力", "status" : "released", "steering" : "rhd"
    }
  ],
  "sales" : [
    { "cancelledAt" : "2026-12-11T00:00:00Z", "channel" : "eBay", "createdAt" : "2026-12-10T00:00:00Z", "fee" : 400, "memo" : "",
      "productIDSnapshot" : "11111111-1111-1111-1111-111111111111", "productNumberSnapshot" : "MGT01335-R", "saleID" : "33333333-3333-3333-3333-333333333333",
      "salePrice" : 5000, "shipping" : 1000, "soldAt" : "2026-12-10T00:00:00Z", "unitID" : "22222222-2222-2222-2222-222222222222" }
  ],
  "schemaVersion" : "1.0.0",
  "units" : [
    { "condition" : "sealed", "createdAt" : "2026-12-02T00:00:00Z", "memo" : "メモ", "productID" : "11111111-1111-1111-1111-111111111111",
      "purchasePrice" : 1980, "purchaseShipping" : 0, "purchaseStore" : "店", "purchasedAt" : "2026-12-01T15:00:00Z", "storageLocation" : "棚A",
      "unitID" : "22222222-2222-2222-2222-222222222222" }
  ],
  "wishes" : [
    { "createdAt" : "2026-12-03T00:00:00Z", "memo" : "限定版", "priority" : 1, "productID" : "11111111-1111-1111-1111-111111111111", "targetPrice" : 1500 }
  ]
}`;
    const s = await BackupService.restore(json, {}, db);
    expect(s.productsAdded + s.unitsAdded + s.salesAdded + s.wishesAdded).toBe(4);
    const lib = await loadLibrary(db);
    const p = lib.products[0];
    expect(p.productID).toBe("11111111-1111-1111-1111-111111111111");
    expect(p.imageURL).toBe("https://example.com/a.jpg");
    expect(p.mergedProductIDs).toEqual(["AAAAAAAA-0000-0000-0000-000000000001"]);
    expect(CatalogCSV.string(p.releaseDate)).toBe("2024-05-01");
    expect(lib.ownedCount(p.productID)).toBe(1); // 売却は取り消し済みなので所有に数える
    expect(lib.wishOf(p.productID)?.targetPrice).toBe(1500);
    // 書き出し → 読み戻しで同じ内容になる
    const again = BackupCodec.decode(await BackupService.makeBackup({}, db));
    expect(again.products[0]).toEqual(BackupCodec.decode(json).products[0]);
    expect(again.sales[0]).toEqual(BackupCodec.decode(json).sales[0]);
  });
});

describe("WebIntegrityTests", () => {
  it("testIntegrityFindsDoubleSalesDuplicatesAndOrphans", async () => {
    const { product } = await CatalogRepository.insert(draft("MGT00001"), {}, db);
    const [u] = await CollectionRepository.addUnits(product.productID, {}, 1, {}, db);
    expect(checkIntegrity(await loadLibrary(db))).toEqual([]);
    // 通常の操作では起きない状態を直接書き込んで、見つけられるか確かめる
    const t = new Date();
    await db.sales.bulkAdd([
      { saleID: newUUID(), unitID: u.unitID, productIDSnapshot: null, productNumberSnapshot: "MGT00001", salePrice: 1, soldAt: t, channel: "", fee: null, shipping: null, memo: "", createdAt: t, cancelledAt: null },
      { saleID: newUUID(), unitID: u.unitID, productIDSnapshot: null, productNumberSnapshot: "MGT00001", salePrice: 1, soldAt: t, channel: "", fee: null, shipping: null, memo: "", createdAt: t, cancelledAt: null },
    ]);
    await db.products.add({ ...product, productID: newUUID(), productNumber: "MGT-00001" });
    await db.units.add({ ...u, unitID: newUUID(), productID: newUUID() });
    const issues = checkIntegrity(await loadLibrary(db)).map((i) => i.message).join("\n");
    expect(issues).toContain("二重計上");
    expect(issues).toContain("MGT00001 が 2 件");
    expect(issues).toContain("商品が見つかりません");
  });

  it("testDeleteWithoutPersonalDataAndSearchHistoryLimit", async () => {
    const { product } = await CatalogRepository.insert(draft("MGT00001"), {}, db);
    const [u] = await CollectionRepository.addUnits(product.productID, {}, 1, {}, db);
    await CollectionRepository.deleteUnit(u.unitID, db);       // 売却履歴のない個体は消せる
    await CatalogRepository.delete(product.productID, db);       // 個人データのない商品は消せる
    expect(await counts()).toEqual({ products: 0, units: 0, sales: 0, wishes: 0 });
    for (let i = 0; i < 55; i++) await CollectionRepository.recordSearch(`q${i}`, db);
    await CollectionRepository.recordSearch("  q54  ", db);
    expect(await db.searchHistory.count()).toBe(50);
  });
});

describe("WebFixtureTests", () => {
  it("testFixtureIsExactlyWhatTheWebAppWrites", async () => {
    const { readFileSync } = await import("node:fs");
    const { seedFixture, FIXTURE_EXPORTED_AT } = await import("./fixtureData");
    await seedFixture(db);
    const written = await BackupService.makeBackup({ now: FIXTURE_EXPORTED_AT }, db);
    const fixture = readFileSync(new URL("../fixtures/web-backup-sample.json", import.meta.url), "utf8");
    expect(written).toBe(fixture);
  });

  it("testSwiftCompatibilityTestEmbedsTheSameJSON", async (ctx) => {
    // iPhone 版のソースと一緒に置いてある場合だけ確かめる（web フォルダだけを配布した場合は飛ばす）
    const { existsSync, readFileSync } = await import("node:fs");
    const swiftURL = new URL("../../../MiniGTCore/Tests/MiniGTCoreTests/WebCompatibilityTests.swift", import.meta.url);
    if (!existsSync(swiftURL)) return ctx.skip("iPhone 版のソース（MiniGTCore）が見つからないため確認できません");
    const swift = readFileSync(swiftURL, "utf8");
    const fixture = readFileSync(new URL("../fixtures/web-backup-sample.json", import.meta.url), "utf8");
    const embedded = swift.split('#"""\n')[1]?.split('\n"""#')[0];
    expect(embedded).toBe(fixture);
  });
});
