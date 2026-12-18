// Web 版で追加：Web 版（web/）が書き出した JSON バックアップを、iPhone 版の読み込み処理で読めるかの確認。
// 下の JSON は web/tests/fixtures/web-backup-sample.json と同じ内容（Web 版のテストが一致を確かめている）。
// Windows（windows-test.bat）・Mac（mac-test.sh）のどちらでも実行できる。
import XCTest
@testable import MiniGTCore

final class WebCompatibilityTests: XCTestCase {
    static let webBackupJSON = #"""
{
  "exportedAt" : "2026-12-19T00:00:00Z",
  "format" : 1,
  "products" : [
    {
      "carModel" : "Skyline GT-R",
      "catalogState" : "confirmed",
      "color" : "Bayside Blue",
      "createdAt" : "2026-12-01T00:00:00Z",
      "imageSourceName" : "MINI GT公式",
      "imageURL" : "https://example.com/r34.jpg",
      "isFavorite" : true,
      "isLBWK" : false,
      "jan" : "4901234567894",
      "lastVerifiedAt" : "2026-12-01T15:00:00Z",
      "limitedInfo" : "限定\n2行目",
      "manufacturer" : "Nissan",
      "masterRevision" : 0,
      "mergedProductIDs" : [
        "9F8E7D6C-5B4A-4392-8172-615049382716"
      ],
      "name" : "Nissan Skyline GT-R (R34) \"V-Spec II\", Bayside Blue",
      "officialURL" : "https://example.com/p/1335",
      "productID" : "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E",
      "productNumber" : "MGT01335-R",
      "releaseDate" : "2024-04-30T15:00:00Z",
      "scaleConfirmed" : true,
      "series" : "MINI GT",
      "sourceName" : "手動入力",
      "status" : "released",
      "steering" : "rhd"
    },
    {
      "carModel" : "",
      "catalogState" : "provisional",
      "color" : "",
      "createdAt" : "2026-12-02T00:00:00Z",
      "isFavorite" : false,
      "isLBWK" : true,
      "manufacturer" : "日産",
      "masterRevision" : 0,
      "mergedProductIDs" : [

      ],
      "name" : "LB-Silhouette WORKS GT 35GT-RR",
      "productID" : "1B2C3D4E-5F60-4172-8394-A5B6C7D8E9F0",
      "productNumber" : "MGT00600",
      "scaleConfirmed" : false,
      "series" : "LBWK",
      "sourceName" : "CSV取り込み",
      "status" : "unverified",
      "steering" : "unknown"
    }
  ],
  "sales" : [
    {
      "cancelledAt" : "2026-12-11T00:00:00Z",
      "channel" : "メルカリ",
      "createdAt" : "2026-12-10T00:00:00Z",
      "fee" : 300,
      "memo" : "",
      "productIDSnapshot" : "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E",
      "productNumberSnapshot" : "MGT01335-R",
      "saleID" : "4E5F6071-8293-44A5-B6C7-D8E9F0A1B2C3",
      "salePrice" : 3000,
      "shipping" : 210,
      "soldAt" : "2026-12-10T00:00:00Z",
      "unitID" : "2C3D4E5F-6071-4283-94A5-B6C7D8E9F0A1"
    },
    {
      "channel" : "eBay",
      "createdAt" : "2026-12-12T00:00:00Z",
      "memo" : "2回目",
      "productIDSnapshot" : "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E",
      "productNumberSnapshot" : "MGT01335-R",
      "saleID" : "5F607182-93A4-45B6-C7D8-E9F0A1B2C3D4",
      "salePrice" : 3500,
      "shipping" : 1000,
      "soldAt" : "2026-12-12T00:00:00Z",
      "unitID" : "2C3D4E5F-6071-4283-94A5-B6C7D8E9F0A1"
    }
  ],
  "schemaVersion" : "1.0.0",
  "units" : [
    {
      "condition" : "sealed",
      "createdAt" : "2026-12-02T01:00:00Z",
      "memo" : "",
      "productID" : "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E",
      "purchasePrice" : 1980,
      "purchaseShipping" : 0,
      "purchaseStore" : "ホビーショップ",
      "purchasedAt" : "2026-12-01T15:00:00Z",
      "storageLocation" : "棚A",
      "unitID" : "2C3D4E5F-6071-4283-94A5-B6C7D8E9F0A1"
    },
    {
      "condition" : "unknown",
      "createdAt" : "2026-12-02T01:00:01Z",
      "memo" : "価格不明",
      "productID" : "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E",
      "purchaseStore" : "",
      "storageLocation" : "",
      "unitID" : "3D4E5F60-7182-4394-A5B6-C7D8E9F0A1B2"
    }
  ],
  "wishes" : [
    {
      "createdAt" : "2026-12-03T00:00:00Z",
      "memo" : "欲しい",
      "priority" : 1,
      "productID" : "1B2C3D4E-5F60-4172-8394-A5B6C7D8E9F0",
      "targetPrice" : 1500
    }
  ]
}
"""#

    func testDecodesBackupWrittenByWebApp() throws {
        let file = try BackupCodec.decode(Data(Self.webBackupJSON.utf8))
        XCTAssertEqual(file.format, 1)
        XCTAssertEqual(file.products.count, 2)
        XCTAssertEqual(file.units.count, 2)
        XCTAssertEqual(file.sales.count, 2)
        XCTAssertEqual(file.wishes.count, 1)
        let p = try XCTUnwrap(file.products.first { $0.productNumber == "MGT01335-R" })
        XCTAssertEqual(p.productID, UUID(uuidString: "0A1B2C3D-4E5F-4061-8728-394A5B6C7D8E"))
        XCTAssertEqual(p.name, "Nissan Skyline GT-R (R34) \"V-Spec II\", Bayside Blue")
        XCTAssertEqual(p.limitedInfo, "限定\n2行目")
        XCTAssertEqual(CatalogCSV.string(p.releaseDate), "2024-05-01")
        XCTAssertEqual(p.mergedProductIDs, [UUID(uuidString: "9F8E7D6C-5B4A-4392-8172-615049382716")!])
        XCTAssertTrue(p.isFavorite)
        XCTAssertNil(p.collabInfo)
        let unknownPrice = try XCTUnwrap(file.units.first { $0.memo == "価格不明" })
        XCTAssertNil(unknownPrice.purchasePrice)
        XCTAssertNil(unknownPrice.purchasedAt)

        // 空の端末に戻すと全部入り、売却の取り消し・有効な売却が iPhone 版と同じ意味になる
        let store = InMemoryStore()
        let summary = try store.restore(Data(Self.webBackupJSON.utf8))
        XCTAssertEqual(summary, RestoreSummary(productsAdded: 2, unitsAdded: 2, salesAdded: 2, wishesAdded: 1))
        XCTAssertEqual(store.ownedCount(ofProduct: p.productID), 1)   // 2台のうち1台は売却中（もう1件は取り消し済み）
        let active = try XCTUnwrap(store.sales.values.first { $0.cancelledAt == nil })
        XCTAssertNil(ProfitCalculator.profit(salePrice: active.salePrice, purchasePrice: 1980, fee: active.fee, shipping: active.shipping))
    }
}
