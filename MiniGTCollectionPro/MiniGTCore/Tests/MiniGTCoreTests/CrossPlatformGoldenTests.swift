// 第2版で追加：同じ入力に対して、Windows と Mac（と Linux）で計算結果が完全に一致することの確認。
// 結果を決まった書式の文字列にして、決まった値（期待値）と比べる。どの OS で実行しても同じ期待値と比べるので、
// 両方で通れば結果は一致している。確認値（GOLDEN-DIGEST）はテスト結果のファイルにも書き出される。
import Foundation
import XCTest
@testable import MiniGTCore

final class CrossPlatformGoldenTests: XCTestCase {
    static let expectedLines = [
        "normalize:MGT01335R|MGT00600|LBWK05",
        "fold:スカイラインgtr|ポルシェ911",
        "jan:ok:4901234567894|ng:badCheckDigit|ng:badCheckDigit|ok:96385074",
        "search:1335=MGT01335-L,MGT01335-R;mgt0133=MGT01335-L,MGT01335-R;4901234567894=MGT01335-L,MGT01335-R;ｽｶｲﾗｲﾝ=MGT00600;MGT01335-L=MGT01335-L",
        "stats:units=5 catalog=1/3 rate=3333 lbwk=1/2 series=LBWK:1/2,Porsche:0/1 provisional=true purchase=4100 unknown=1 wish=1",
        "rank:B=1700,D=2250,A=2300|unknown=C|excluded=E:stale",
        "csv:MGT00001=A, \"B\"|errors=3",
        "date:2026-01-05|nil|nil|2026-12-19",
        "profit:690|nil",
        "plan:p+1/1 u+2/0 s+1/0 w+0/0 orphans=1 conflicts=1",
        "sale:owned=3",
    ]
    /// expectedLines を改行でつないだ文字列の FNV-1a 64bit（16進）
    static let expectedDigest = "931b7e4560663371"

    static func fnv1a64(_ s: String) -> String {
        var h: UInt64 = 0xcbf29ce484222325
        for b in s.utf8 { h ^= UInt64(b); h = h &* 0x100000001b3 }
        let hex = String(h, radix: 16)
        return String(repeating: "0", count: 16 - hex.count) + hex
    }

    func computeLines() -> [String] {
        var out: [String] = []

        out.append("normalize:" + ["ｍｇｔ　０１３３５－ｒ", "MGT-00600", "lbwk 05"].map(ProductNumber.normalize).joined(separator: "|"))
        out.append("fold:" + ["ｽｶｲﾗｲﾝ GT-R", "ﾎﾟﾙｼｪ ９１１"].map(TextNormalizer.fold).joined(separator: "|"))
        out.append("jan:" + ["4901234567894", "4901234567890", "49012345", "96385074"].map { raw -> String in
            switch JANCode.validate(raw) {
            case .success(let c): return "ok:\(c)"
            case .failure(let e): return "ng:\(e)"
            }
        }.joined(separator: "|"))

        let catalog = [
            SearchableProduct(key: "MGT01335L", productNumber: "MGT01335-L", jan: "4901234567894", name: "Skyline LHD", carModel: "", color: "", manufacturer: "Nissan"),
            SearchableProduct(key: "MGT01335R", productNumber: "MGT01335-R", jan: "4901234567894", name: "Skyline RHD", carModel: "", color: "", manufacturer: "Nissan"),
            SearchableProduct(key: "MGT00600", productNumber: "MGT00600", jan: nil, name: "日産 スカイライン", carModel: "", color: "", manufacturer: "日産"),
        ]
        out.append("search:" + ["1335", "mgt0133", "4901234567894", "ｽｶｲﾗｲﾝ", "MGT01335-L"].map { q in
            q + "=" + ProductSearch.search(q, in: catalog).map { $0.item.productNumber }.joined(separator: ",")
        }.joined(separator: ";"))

        let s = CollectionStats.compute([
            StatsInput(key: "a", series: "LBWK", isLBWK: true, state: .confirmed, ownedCount: 3, knownPurchaseTotal: 3000, unknownPriceCount: 0, isWished: false),
            StatsInput(key: "b", series: "LBWK", isLBWK: true, state: .confirmed, ownedCount: 0, knownPurchaseTotal: 0, unknownPriceCount: 0, isWished: true),
            StatsInput(key: "c", series: "Porsche", isLBWK: false, state: .confirmed, ownedCount: 0, knownPurchaseTotal: 0, unknownPriceCount: 0, isWished: false),
            StatsInput(key: "d", series: "", isLBWK: false, state: .provisional, ownedCount: 2, knownPurchaseTotal: 1100, unknownPriceCount: 1, isWished: false),
        ], catalogMarkedComplete: true)
        let rate = s.catalog.rate.map { String(Int(($0 * 100).rounded())) } ?? "nil"
        out.append("stats:units=\(s.totalUnits) catalog=\(s.catalog.owned)/\(s.catalog.total) rate=\(rate) "
                   + "lbwk=\(s.lbwk.owned)/\(s.lbwk.total) "
                   + "series=" + s.bySeries.map { "\($0.series):\($0.stats.owned)/\($0.stats.total)" }.joined(separator: ",")
                   + " provisional=\(s.isProvisional) purchase=\(s.purchaseTotal) unknown=\(s.unknownPriceUnits) wish=\(s.wishCount)")

        let now = Date(timeIntervalSince1970: 1_800_000_000)
        func offer(_ n: String, _ price: Decimal, _ ship: Decimal?, currency: String = "JPY", fx: Decimal? = nil, age: TimeInterval = 60) -> OfferInput {
            OfferInput(storeName: n, isDomestic: currency == "JPY", currency: currency, price: price, shipping: ship, extraFees: nil,
                       fxRateToJPY: fx, fxFetchedAt: fx == nil ? nil : now, stock: .inStock, condition: .new, match: .jan,
                       fetchedAt: now.addingTimeInterval(-age), url: nil)
        }
        let r = PriceRanking.rank([offer("A", 1500, 800), offer("B", 1700, 0), offer("C", 900, nil),
                                   offer("D", 10, 5, currency: "USD", fx: 150), offer("E", 100, 0, age: 72 * 3600)], now: now)
        func yen(_ d: Decimal?) -> String { d.map { String(NSDecimalNumber(decimal: $0).intValue) } ?? "nil" }
        out.append("rank:" + r.byTotal.map { "\($0.offer.storeName)=\(yen($0.totalJPY))" }.joined(separator: ",")
                   + "|unknown=" + r.shippingUnknown.map { $0.offer.storeName }.joined(separator: ",")
                   + "|excluded=" + r.excluded.map { "\($0.offer.storeName):\($0.reason)" }.joined(separator: ","))

        let csv = CatalogCSV.parse("product_number,name,jan\r\nMGT00001,\"A, \"\"B\"\"\",4901234567894\r\nMGT00002,日本語,123\r\n")
        out.append("csv:" + csv.rows.map { "\($0.draft.productNumber)=\($0.draft.name)" }.joined(separator: ",")
                   + "|errors=" + csv.errors.map { String($0.line) }.joined(separator: ","))

        out.append("date:" + ["2026-1-5", "2026-02-30", "2026/12/19", "2026-12-19"].map { raw -> String in
            CatalogCSV.date(raw).map { CatalogCSV.string($0) } ?? "nil"
        }.joined(separator: "|"))

        out.append("profit:" + [ProfitCalculator.profit(salePrice: 3000, purchasePrice: 1800, fee: 300, shipping: 210),
                                ProfitCalculator.profit(salePrice: 3000, purchasePrice: nil, fee: 300, shipping: 210)]
            .map { $0.map(String.init) ?? "nil" }.joined(separator: "|"))

        let ex = UUID(), p2 = UUID(), u1 = UUID()
        let t = Date(timeIntervalSince1970: 0)
        func prod(_ id: UUID, _ n: String) -> BackupFile.ProductDTO {
            BackupFile.ProductDTO(productID: id, productNumber: n, jan: nil, name: n, manufacturer: "", carModel: "", color: "",
                                  series: "", isLBWK: false, steering: "unknown", status: "unverified", catalogState: "provisional",
                                  scaleConfirmed: false, limitedInfo: nil, collabInfo: nil, releaseDate: nil, imageURL: nil,
                                  imageSourceName: nil, imageSourceURL: nil, officialURL: nil, sourceName: "", sourceURL: nil,
                                  lastVerifiedAt: nil, createdAt: t, remoteID: nil, masterRevision: 0, masterUpdatedAt: nil,
                                  mergedProductIDs: [], isFavorite: false)
        }
        func unit(_ id: UUID, _ p: UUID) -> BackupFile.UnitDTO {
            BackupFile.UnitDTO(unitID: id, productID: p, purchasePrice: nil, purchaseShipping: nil, purchasedAt: nil,
                               purchaseStore: "", condition: "unknown", storageLocation: "", memo: "", createdAt: t)
        }
        func sale(_ u: UUID) -> BackupFile.SaleDTO {
            BackupFile.SaleDTO(saleID: UUID(), unitID: u, productIDSnapshot: nil, productNumberSnapshot: "", salePrice: 1,
                               soldAt: t, channel: "", fee: nil, shipping: nil, memo: "", createdAt: t, cancelledAt: nil)
        }
        let plan = RestorePlanner.plan(
            BackupFile(schemaVersion: "1.0.0", exportedAt: t, products: [prod(ex, "MGT00001"), prod(p2, "MGT00002")],
                       units: [unit(u1, p2), unit(UUID(), p2), unit(UUID(), UUID())], sales: [sale(u1), sale(u1)], wishes: []),
            existing: ExistingData(products: [.init(productID: ex, normalizedNumber: "MGT00001", mergedProductIDs: [], hasWish: false)]))
        let ps = plan.summary
        out.append("plan:p+\(ps.productsAdded)/\(ps.productsSkipped) u+\(ps.unitsAdded)/\(ps.unitsSkipped) "
                   + "s+\(ps.salesAdded)/\(ps.salesSkipped) w+\(ps.wishesAdded)/\(ps.wishesSkipped) orphans=\(ps.orphans) conflicts=\(ps.conflicts)")

        let d = Date(timeIntervalSince1970: 1)
        out.append("sale:owned=\(SaleRules.ownedCount(unitSaleHistories: [[], [nil], [d], [d, nil], [d, d]]))")
        return out
    }

    func testResultsAreIdenticalToTheReferenceOnEveryOS() {
        let lines = computeLines()
        // 行ごとに比べて、違う行がどれか分かるようにする
        XCTAssertEqual(lines.count, Self.expectedLines.count)
        for (got, want) in zip(lines, Self.expectedLines) { XCTAssertEqual(got, want) }
        let digest = Self.fnv1a64(lines.joined(separator: "\n"))
        print("GOLDEN-DIGEST: \(digest)")
        XCTAssertEqual(digest, Self.expectedDigest)
    }

    func testDigestFunctionItself() {
        // 既知の値（FNV-1a 64bit の公開されているテスト値）で、確認値の計算そのものを確かめる
        XCTAssertEqual(Self.fnv1a64(""), "cbf29ce484222325")
        XCTAssertEqual(Self.fnv1a64("a"), "af63dc4c8601ec8c")
        XCTAssertEqual(Self.fnv1a64(Self.expectedLines.joined(separator: "\n")), Self.expectedDigest)
    }
}
