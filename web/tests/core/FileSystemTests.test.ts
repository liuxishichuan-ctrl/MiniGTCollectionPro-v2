// MiniGTCore/Tests/MiniGTCoreTests/FileSystemTests.swift の移植。
// iPhone 版は「いろいろなフォルダ名（空白・日本語・260文字超）」でファイル操作を確かめていた。
// ブラウザには OS のフォルダがないため、同じ手順を次の形で確かめる：
//   - ファイルの読み込み：ブラウザの File（ファイル名に日本語・空白を含む）から読む
//   - スナップショットの世代管理：IndexedDB の保存先（保存先の名前にそのフォルダ名を使う）
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CatalogCSV, FileSnapshot, makeSummary, newUUID, TextDecoding } from "../../src/core";
import { MiniGTDatabase } from "../../src/data/db";
import { IndexedDBSnapshotFolder } from "../../src/data/snapshotFolder";
import { Fixtures, InMemoryStore } from "./testSupport";

const enc = new TextEncoder();

describe("FileSystemTests", () => {
  let db: MiniGTDatabase;
  let root: string;

  beforeEach(async () => {
    db = new MiniGTDatabase(`fs-test-${newUUID()}`);
    await db.open();
    root = `minigt-fs-${newUUID().slice(0, 8)}`;
  });

  afterEach(async () => {
    db.close();
    await db.delete();
  });

  async function exerciseFileOperations(base: string) {
    // 1. CSV の書き込みと読み込み（日本語を含む UTF-8）
    const csvFile = new File([enc.encode("product_number,name\r\nMGT00001,日産 スカイライン\r\nMGT00002,Porsche 911\r\n")], "カタログ catalog.csv");
    expect(csvFile.name).toBe("カタログ catalog.csv");
    const decoded = TextDecoding.decodeDetailed(new Uint8Array(await csvFile.arrayBuffer()));
    if (!decoded.ok) throw new Error("読めませんでした");
    expect(CatalogCSV.parse(decoded.value.text).rows.map((r) => r.draft.name)).toEqual(["日産 スカイライン", "Porsche 911"]);

    // 2. バックアップの書き出し → 読み込み → 復元
    const p = Fixtures.product("MGT00001");
    const u = Fixtures.unit(undefined, p.productID);
    const backupFile = new File([Fixtures.data(Fixtures.file({ products: [p], units: [u], sales: [Fixtures.sale(undefined, u.unitID)] }))], "MiniGT_backup 2026-12-19.json");
    const store = new InMemoryStore();
    const summary = await store.restore(await backupFile.text());
    expect(summary).toEqual(makeSummary({ productsAdded: 1, unitsAdded: 1, salesAdded: 1 }));

    // 3. データベースのスナップショットと世代管理（6回取って5世代残る）
    const storeFiles = new Map([["MiniGTCollectionPro.store", enc.encode("db")], ["MiniGTCollectionPro.store-wal", enc.encode("wal")]]);
    const source = { baseName: "MiniGTCollectionPro.store", read: async (n: string) => storeFiles.get(n) ?? null };
    const snaps = new IndexedDBSnapshotFolder(db, `${base}/StoreSnapshots`);
    let last: string | null = null;
    for (let i = 0; i < 6; i++) last = await FileSnapshot.take(source, snaps, `v${i}`, new Date((1_000_000_000 + i) * 1000));
    const removed = await FileSnapshot.rotate(snaps, 5);
    expect(removed.length).toBe(1);
    expect((await snaps.entries()).length).toBe(5);
    expect(await snaps.readFile(last!, "MiniGTCollectionPro.store-wal")).toEqual(enc.encode("wal"));
    expect(storeFiles.get("MiniGTCollectionPro.store")).toEqual(enc.encode("db"));
  }

  it("testPlainASCIIPath", async () => {
    await exerciseFileOperations(`${root}/MiniGT01`);
  });

  it("testPathWithSpaces", async () => {
    await exerciseFileOperations(`${root}/My Collection Data/sub folder`);
  });

  it("testPathWithJapanese", async () => {
    await exerciseFileOperations(`${root}/ミニカー コレクション/バックアップ`);
  });

  it("testLongPathOver260Characters", async () => {
    let base = root;
    let n = 1;
    while (base.length < 300) base += `/long_folder_name_for_path_test_${n++}`;
    expect(base.length).toBeGreaterThan(260);
    await exerciseFileOperations(base);
  });

  it("testRotationTouchesOnlySnapshotFolders", async () => {
    const parent = new IndexedDBSnapshotFolder(db, `${root}/snaps`);
    for (let i = 1; i <= 3; i++) await parent.createDirectory(`2026010${i}T000000_v${i}`);
    await parent.createDirectory("ユーザーのフォルダ");
    await parent.createDirectory("20260101-000000_v0");
    await parent.putLooseFile("20260100T000000_file", enc.encode("x"));
    const removed = await FileSnapshot.rotate(parent, 1);
    expect(removed).toEqual(["20260102T000000_v2", "20260101T000000_v1"]);
    expect((await parent.entries()).map((e) => e.name).sort()).toEqual(["20260100T000000_file", "20260101-000000_v0", "20260103T000000_v3", "ユーザーのフォルダ"]);
    expect(FileSnapshot.isSnapshotFolderName(FileSnapshot.folderName(new Date(0), "v1"))).toBe(true);
  });
});
