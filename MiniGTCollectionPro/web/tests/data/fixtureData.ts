// iPhone 版との互換確認に使う、決まった内容のデータ（ID・日時を固定）。
// これを Web 版で書き出した JSON が tests/fixtures/web-backup-sample.json。
// 同じ JSON を Swift のテスト（MiniGTCore/Tests/MiniGTCoreTests/WebCompatibilityTests.swift）が読み込む。
import type { MiniGTDatabase } from "../../src/data/db";

const d = (iso: string) => new Date(iso);

export async function seedFixture(db: MiniGTDatabase) {
  await db.products.bulkAdd([
    {
      productID: "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E", productNumber: "MGT01335-R", normalizedNumber: "MGT01335R",
      jan: "4901234567894", name: "Nissan Skyline GT-R (R34) \"V-Spec II\", Bayside Blue", manufacturer: "Nissan", carModel: "Skyline GT-R",
      color: "Bayside Blue", series: "MINI GT", isLBWK: false, steering: "rhd", status: "released", catalogState: "confirmed",
      scaleConfirmed: true, limitedInfo: "限定\n2行目", collabInfo: null, releaseDate: d("2024-04-30T15:00:00Z"),
      imageURL: "https://example.com/r34.jpg", imageSourceName: "MINI GT公式", imageSourceURL: null, officialURL: "https://example.com/p/1335",
      sourceName: "手動入力", sourceURL: null, lastVerifiedAt: d("2026-12-01T15:00:00Z"), createdAt: d("2026-12-01T00:00:00Z"),
      remoteID: null, masterRevision: 0, masterUpdatedAt: null, mergedProductIDs: ["9F8E7D6C-5B4A-4392-8172-615049382716"], isFavorite: true,
    },
    {
      productID: "1B2C3D4E-5F60-4172-8394-A5B6C7D8E9F0", productNumber: "MGT00600", normalizedNumber: "MGT00600",
      jan: null, name: "LB-Silhouette WORKS GT 35GT-RR", manufacturer: "日産", carModel: "", color: "", series: "LBWK", isLBWK: true,
      steering: "unknown", status: "unverified", catalogState: "provisional", scaleConfirmed: false, limitedInfo: null, collabInfo: null,
      releaseDate: null, imageURL: null, imageSourceName: null, imageSourceURL: null, officialURL: null, sourceName: "CSV取り込み",
      sourceURL: null, lastVerifiedAt: null, createdAt: d("2026-12-02T00:00:00Z"), remoteID: null, masterRevision: 0,
      masterUpdatedAt: null, mergedProductIDs: [], isFavorite: false,
    },
  ]);
  await db.units.bulkAdd([
    {
      unitID: "2C3D4E5F-6071-4283-94A5-B6C7D8E9F0A1", productID: "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E", purchasePrice: 1980,
      purchaseShipping: 0, purchasedAt: d("2026-12-01T15:00:00Z"), purchaseStore: "ホビーショップ", condition: "sealed",
      storageLocation: "棚A", memo: "", createdAt: d("2026-12-02T01:00:00Z"),
    },
    {
      unitID: "3D4E5F60-7182-4394-A5B6-C7D8E9F0A1B2", productID: "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E", purchasePrice: null,
      purchaseShipping: null, purchasedAt: null, purchaseStore: "", condition: "unknown", storageLocation: "", memo: "価格不明",
      createdAt: d("2026-12-02T01:00:01Z"),
    },
  ]);
  await db.sales.bulkAdd([
    {
      saleID: "4E5F6071-8293-44A5-B6C7-D8E9F0A1B2C3", unitID: "2C3D4E5F-6071-4283-94A5-B6C7D8E9F0A1",
      productIDSnapshot: "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E", productNumberSnapshot: "MGT01335-R", salePrice: 3000,
      soldAt: d("2026-12-10T00:00:00Z"), channel: "メルカリ", fee: 300, shipping: 210, memo: "", createdAt: d("2026-12-10T00:00:00Z"),
      cancelledAt: d("2026-12-11T00:00:00Z"),
    },
    {
      saleID: "5F607182-93A4-45B6-C7D8-E9F0A1B2C3D4", unitID: "2C3D4E5F-6071-4283-94A5-B6C7D8E9F0A1",
      productIDSnapshot: "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E", productNumberSnapshot: "MGT01335-R", salePrice: 3500,
      soldAt: d("2026-12-12T00:00:00Z"), channel: "eBay", fee: null, shipping: 1000, memo: "2回目", createdAt: d("2026-12-12T00:00:00Z"),
      cancelledAt: null,
    },
  ]);
  await db.wishes.bulkAdd([
    { productID: "1B2C3D4E-5F60-4172-8394-A5B6C7D8E9F0", targetPrice: 1500, priority: 1, memo: "欲しい", createdAt: d("2026-12-03T00:00:00Z") },
  ]);
}

export const FIXTURE_EXPORTED_AT = d("2026-12-19T00:00:00Z");
