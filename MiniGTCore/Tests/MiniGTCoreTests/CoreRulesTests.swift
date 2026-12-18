// Windows 用に追加した共通ロジックのテスト。iPhone アプリと同じ MiniGTCore のコードを検証する。
import XCTest
@testable import MiniGTCore

// MARK: - 商品識別

final class IdentifierTests: XCTestCase {
    func testHalfwidthConversionWithoutAppleAPIs() {
        XCTAssertEqual(ProductNumber.toHalfwidth("ＭＧＴ０１３３５－Ｒ　ａ"), "MGT01335-R a")
        XCTAssertEqual(ProductNumber.toHalfwidth("日産スカイライン"), "日産スカイライン") // 全角英数以外はそのまま
    }

    func testUppercaseAndSeparatorsRemoved() {
        XCTAssertEqual(ProductNumber.normalize("mgt-01335_r"), "MGT01335R")
        XCTAssertEqual(ProductNumber.normalize("MGT 01335 R"), "MGT01335R")
        XCTAssertEqual(ProductNumber.normalize("ＭＧＴ　０１３３５－ｒ"), "MGT01335R")
        XCTAssertEqual(ProductNumber.normalize("―"), "")
    }

    func testSameNumberAndVariations() {
        XCTAssertTrue(ProductIdentity.isSameNumber("MGT01335-R", "mgt 01335 r"))
        XCTAssertFalse(ProductIdentity.isSameNumber("MGT01335-L", "MGT01335-R"))
        XCTAssertFalse(ProductIdentity.isSameNumber("", " - "))
    }

    func testJANDuplicateGroups() {
        let a = ProductRef(productID: UUID(), productNumber: "MGT00002", jan: "4901234567894")
        let b = ProductRef(productID: UUID(), productNumber: "MGT00001", jan: "4901234567894")
        let c = ProductRef(productID: UUID(), productNumber: "MGT00003", jan: nil)
        let d = ProductRef(productID: UUID(), productNumber: "MGT00004", jan: "96385074")
        let groups = ProductIdentity.janDuplicateGroups([a, b, c, d])
        XCTAssertEqual(groups.count, 1)
        XCTAssertEqual(groups[0].map(\.productNumber), ["MGT00001", "MGT00002"])
    }

    func testPrefixAndPartialSearch() {
        let items = [
            SearchableProduct(key: "MGT00600", productNumber: "MGT00600", jan: nil, name: "A", carModel: "", color: "", manufacturer: ""),
            SearchableProduct(key: "MGT00601", productNumber: "MGT00601", jan: nil, name: "B", carModel: "", color: "", manufacturer: ""),
            SearchableProduct(key: "MGT10060", productNumber: "MGT10060", jan: nil, name: "C", carModel: "", color: "", manufacturer: ""),
        ]
        let hits = ProductSearch.search("mgt0060", in: items)
        XCTAssertEqual(hits.map { $0.item.key }, ["MGT00600", "MGT00601"])
        XCTAssertTrue(hits.allSatisfy { $0.rank == .numberPrefix })
        let partial = ProductSearch.search("0060", in: items)
        XCTAssertEqual(partial.map { $0.item.key }, ["MGT00600", "MGT00601", "MGT10060"])
        XCTAssertTrue(partial.allSatisfy { $0.rank == .numberContains })
    }

    func testSearchReturnsProductID() {
        let id = UUID()
        let items = [SearchableProduct(key: "MGT00001", productNumber: "MGT00001", jan: nil, name: "A",
                                       carModel: "", color: "", manufacturer: "", id: id)]
        XCTAssertEqual(ProductSearch.search("1", in: items).first?.item.id, id)
    }
}

// MARK: - 登録の判定

final class RegistrationRulesTests: XCTestCase {
    func ref(_ number: String, jan: String? = nil, id: UUID = UUID()) -> ProductRef {
        ProductRef(productID: id, productNumber: number, jan: jan)
    }

    func testDuplicateNumberRejectedVariationAccepted() throws {
        let existing = [ref("MGT01335-R")]
        XCTAssertThrowsError(try RegistrationRules.evaluateInsert(ProductDraft(productNumber: "mgt 01335 r", name: "x"), existing: existing)) {
            XCTAssertEqual($0 as? RegistrationError, .duplicateNumber("mgt 01335 r"))
        }
        XCTAssertNoThrow(try RegistrationRules.evaluateInsert(ProductDraft(productNumber: "MGT01335-L", name: "x"), existing: existing))
    }

    func testDuplicateJANBecomesProvisionalWithWarning() throws {
        let draft = ProductDraft(productNumber: "MGT00002", jan: "4901234567894", name: "x",
                                 catalogState: .confirmed, scaleConfirmed: true)
        let decision = try RegistrationRules.evaluateInsert(draft, existing: [ref("MGT00001", jan: "4901234567894")])
        XCTAssertEqual(decision.draft.catalogState, .provisional)
        XCTAssertEqual(decision.warnings, [.janShared(jan: "4901234567894", with: ["MGT00001"])])
    }

    func testInvalidInputRejected() {
        XCTAssertThrowsError(try RegistrationRules.evaluateInsert(ProductDraft(productNumber: "", name: ""), existing: [])) {
            XCTAssertEqual($0 as? RegistrationError, .invalid([.missingNumber, .missingName]))
        }
    }

    func testUpdateIgnoresItselfButNotOthers() throws {
        let me = UUID()
        let existing = [ref("MGT00001", jan: "4901234567894", id: me), ref("MGT00002")]
        let ok = try RegistrationRules.evaluateUpdate(productID: me, ProductDraft(productNumber: "MGT00001", jan: "4901234567894", name: "x"),
                                                      existing: existing)
        XCTAssertTrue(ok.warnings.isEmpty)
        XCTAssertThrowsError(try RegistrationRules.evaluateUpdate(productID: me, ProductDraft(productNumber: "MGT-00002", name: "x"),
                                                                  existing: existing))
    }

    func testPromotionBlockers() {
        let me = UUID()
        XCTAssertEqual(RegistrationRules.promotionBlockers(productID: me, scaleConfirmed: true, jan: nil, existing: []), [])
        XCTAssertEqual(RegistrationRules.promotionBlockers(productID: me, scaleConfirmed: false, jan: nil, existing: []).count, 1)
        let blockers = RegistrationRules.promotionBlockers(productID: me, scaleConfirmed: true, jan: "4901234567894",
                                                           existing: [ref("MGT00001", jan: "4901234567894", id: me),
                                                                      ref("MGT00009", jan: "4901234567894")])
        XCTAssertEqual(blockers.count, 1)
        XCTAssertTrue(blockers[0].contains("MGT00009"))
    }
}

// MARK: - コレクション集計

final class CollectionCalculatorTests: XCTestCase {
    func testUnitsFromValuesExcludeSold() {
        let input = StatsInput.make(key: "A", series: "S", isLBWK: false, state: .confirmed, units: [
            UnitValues(purchasePrice: 1800, purchaseShipping: 200, isSold: false),
            UnitValues(purchasePrice: nil, purchaseShipping: 100, isSold: false),
            UnitValues(purchasePrice: 5000, purchaseShipping: 0, isSold: true),
        ], isWished: false)
        XCTAssertEqual(input.ownedCount, 2)
        XCTAssertEqual(input.knownPurchaseTotal, 2100)
        XCTAssertEqual(input.unknownPriceCount, 1)
    }

    func testAllUnitsSoldMeansNotOwned() {
        let input = StatsInput.make(key: "A", series: "S", isLBWK: false, state: .confirmed,
                                    units: [UnitValues(purchasePrice: 1000, purchaseShipping: nil, isSold: true)], isWished: false)
        let s = CollectionStats.compute([input], catalogMarkedComplete: true)
        XCTAssertEqual(s.catalog.owned, 0)
        XCTAssertEqual(s.totalUnits, 0)
    }

    func testStatsAfterMergeCountProductOnce() {
        // 統合前：同じ車が2商品として登録され、それぞれ1台ずつ所有
        let before = [
            StatsInput(key: "MGT00001", series: "S", isLBWK: false, state: .confirmed, ownedCount: 1, knownPurchaseTotal: 1000, unknownPriceCount: 0, isWished: false),
            StatsInput(key: "MGT00009", series: "S", isLBWK: false, state: .provisional, ownedCount: 1, knownPurchaseTotal: 1200, unknownPriceCount: 0, isWished: true),
        ]
        // 統合後：個体と欲しいが統合先に移り、商品は1つ
        let after = [StatsInput(key: "MGT00001", series: "S", isLBWK: false, state: .confirmed, ownedCount: 2, knownPurchaseTotal: 2200, unknownPriceCount: 0, isWished: true)]
        let s0 = CollectionStats.compute(before, catalogMarkedComplete: true)
        let s1 = CollectionStats.compute(after, catalogMarkedComplete: true)
        XCTAssertEqual(s0.totalUnits, s1.totalUnits)            // 台数は変わらない
        XCTAssertEqual(s0.purchaseTotal, s1.purchaseTotal)      // 購入額も変わらない
        XCTAssertEqual(s1.catalog, SubsetStats(total: 1, owned: 1))
        XCTAssertFalse(s1.isProvisional)                        // 仮登録の重複が消えたので暫定でなくなる
        XCTAssertTrue(s0.isProvisional)
        XCTAssertEqual(s1.wishCount, 1)
    }

    func testSeriesBreakdownIncludesTotalsAndUnclassified() {
        let s = CollectionStats.compute([
            StatsInput(key: "1", series: "", isLBWK: false, state: .confirmed, ownedCount: 0, knownPurchaseTotal: 0, unknownPriceCount: 0, isWished: false),
            StatsInput(key: "2", series: "LBWK", isLBWK: true, state: .confirmed, ownedCount: 3, knownPurchaseTotal: 0, unknownPriceCount: 0, isWished: false),
            StatsInput(key: "3", series: "LBWK", isLBWK: true, state: .candidate, ownedCount: 1, knownPurchaseTotal: 0, unknownPriceCount: 0, isWished: false),
        ], catalogMarkedComplete: true)
        XCTAssertEqual(s.bySeries.map(\.series), ["LBWK", "未分類"])
        XCTAssertEqual(s.bySeries[0].stats, SubsetStats(total: 1, owned: 1)) // 候補は数えない
        XCTAssertEqual(s.lbwk, SubsetStats(total: 1, owned: 1))
        XCTAssertEqual(s.unconfirmedOwned, 1)
        XCTAssertEqual(s.totalUnits, 4)
    }
}

// MARK: - 売却と統合

final class SaleAndMergeRulesTests: XCTestCase {
    let t0 = Date(timeIntervalSince1970: 1_800_000_000)

    func testProfitIncludesFeeAndShipping() {
        XCTAssertEqual(ProfitCalculator.profit(salePrice: 5000, purchasePrice: 2000, fee: 500, shipping: 750), 1750)
        XCTAssertEqual(ProfitCalculator.profit(salePrice: 1000, purchasePrice: 2000, fee: 100, shipping: 0), -1100)
        XCTAssertNil(ProfitCalculator.profit(salePrice: 1000, purchasePrice: 500, fee: 100, shipping: nil))
    }

    func testCannotSellTwiceButCanAfterCancel() {
        XCTAssertNoThrow(try SaleRules.checkCanSell(saleCancelledAts: []))
        XCTAssertThrowsError(try SaleRules.checkCanSell(saleCancelledAts: [nil])) { XCTAssertEqual($0 as? SaleError, .alreadySold) }
        XCTAssertNoThrow(try SaleRules.checkCanSell(saleCancelledAts: [t0]))
        XCTAssertThrowsError(try SaleRules.checkCanSell(saleCancelledAts: [t0, nil]))
    }

    func testCancelIsIdempotent() {
        let first = SaleRules.cancelledAt(current: nil, now: t0)
        XCTAssertEqual(first, t0)
        XCTAssertEqual(SaleRules.cancelledAt(current: first, now: t0.addingTimeInterval(60)), t0)
    }

    func testOwnedCountExcludesSoldUnits() {
        XCTAssertEqual(SaleRules.ownedCount(unitSaleHistories: [[], [nil], [t0], [t0, nil], [t0, t0]]), 3)
    }

    func testUnitWithAnySaleHistoryCannotBeDeleted() {
        XCTAssertNoThrow(try SaleRules.checkCanDeleteUnit(saleCount: 0))
        XCTAssertThrowsError(try SaleRules.checkCanDeleteUnit(saleCount: 1))
    }

    func testProfitTotalCountsActiveOnly() {
        let r = SaleRules.profitTotal([(cancelledAt: nil, profit: 700), (cancelledAt: t0, profit: 900),
                                       (cancelledAt: nil, profit: nil), (cancelledAt: nil, profit: -100)])
        XCTAssertEqual(r.total, 600)
        XCTAssertEqual(r.undetermined, 1)
    }

    func testCombineWishes() {
        let c = MergeRules.combineWishes(target: WishValues(targetPrice: 2000, priority: 3, memo: "a"),
                                         duplicate: WishValues(targetPrice: 1500, priority: 1, memo: "b"))
        XCTAssertEqual(c, WishValues(targetPrice: 1500, priority: 1, memo: "a\nb"))
        let d = MergeRules.combineWishes(target: WishValues(targetPrice: nil, priority: 2, memo: ""),
                                         duplicate: WishValues(targetPrice: 1800, priority: 2, memo: "b"))
        XCTAssertEqual(d, WishValues(targetPrice: 1800, priority: 2, memo: "b"))
    }

    func testMergedIDsNoDuplicates() {
        let a = UUID(), b = UUID(), c = UUID()
        XCTAssertEqual(MergeRules.mergedIDs(target: [a], duplicateID: b, duplicateMerged: [a, c]), [a, b, c])
    }
}

// MARK: - 価格比較

final class OfferValidatorTests: XCTestCase {
    let now = Date(timeIntervalSince1970: 1_800_000_000)

    func offer(_ name: String, price: Decimal, shipping: Decimal? = 0, fees: Decimal? = nil, stock: StockStatus = .inStock,
               match: MatchType = .number, age: TimeInterval = 60, currency: String = "JPY", fx: Decimal? = nil) -> OfferInput {
        OfferInput(storeName: name, isDomestic: currency == "JPY", currency: currency, price: price, shipping: shipping,
                   extraFees: fees, fxRateToJPY: fx, fxFetchedAt: fx == nil ? nil : now, stock: stock,
                   condition: .new, match: match, fetchedAt: now.addingTimeInterval(-age), url: nil)
    }

    func testEachExclusionReason() {
        func reason(_ o: OfferInput) -> Exclusion? {
            if case .failure(let e) = OfferValidator.validate(o, now: now) { return e.reason }
            return nil
        }
        XCTAssertEqual(reason(offer("a", price: 1, stock: .outOfStock)), .notOrderable(.outOfStock))
        XCTAssertEqual(reason(offer("a", price: 1, stock: .unknown)), .notOrderable(.unknown))
        XCTAssertEqual(reason(offer("a", price: 1, stock: .endOfSale)), .notOrderable(.endOfSale))
        XCTAssertEqual(reason(offer("a", price: 1, match: .candidate)), .matchNotConfirmed(.candidate))
        XCTAssertEqual(reason(offer("a", price: 1, age: 49 * 3600)), .stale)
        XCTAssertEqual(reason(offer("a", price: 1, currency: "USD")), .noExchangeRate)
        XCTAssertNil(reason(offer("a", price: 1, stock: .preorder)))
        XCTAssertNil(reason(offer("a", price: 1, match: .userConfirmed)))
    }

    func testTotalIncludesShippingAndFees() {
        let o = offer("a", price: 1980, shipping: 660, fees: 330)
        XCTAssertEqual(OfferValidator.totalJPY(o, rate: 1), 2970)
        XCTAssertNil(OfferValidator.totalJPY(offer("a", price: 1980, shipping: nil), rate: 1))
    }

    func testCurrencyConversionWithDecimal() {
        let o = offer("us", price: Decimal(string: "12.99")!, shipping: Decimal(string: "4.50")!, currency: "USD",
                      fx: Decimal(string: "151.25")!)
        let r = PriceRanking.rank([o], now: now)
        XCTAssertEqual(r.byItemPrice.first?.priceJPY, Decimal(string: "1964.7375"))
        XCTAssertEqual(r.byTotal.first?.totalJPY, Decimal(string: "2645.3625"))
    }

    func testCheapestUsesTotalNotItemPrice() {
        // 商品価格は A が安いが、送料込みでは B が安い。送料不明の C は最安にしない
        let r = PriceRanking.rank([offer("A", price: 1500, shipping: 800), offer("B", price: 1700, shipping: 0),
                                   offer("C", price: 900, shipping: nil)], now: now)
        XCTAssertEqual(r.cheapestItemPrice?.offer.storeName, "C")
        XCTAssertEqual(r.cheapestTotal?.offer.storeName, "B")
        XCTAssertEqual(r.byTotal.map(\.offer.storeName), ["B", "A"])
        XCTAssertEqual(r.shippingUnknown.map(\.offer.storeName), ["C"])
    }

    func testCheapestIsNilWhenEverythingExcluded() {
        let r = PriceRanking.rank([offer("A", price: 1, stock: .outOfStock), offer("B", price: 1, shipping: nil)], now: now)
        XCTAssertNil(r.cheapestTotal)
        XCTAssertEqual(r.excluded.count, 1)
    }

    func testTieBreakByStoreName() {
        let r = PriceRanking.rank([offer("Z", price: 1000), offer("A", price: 1000)], now: now)
        XCTAssertEqual(r.byTotal.map(\.offer.storeName), ["A", "Z"])
    }
}

// MARK: - ファイル処理

final class CSVFileTests: XCTestCase {
    func testJapaneseUTF8WithBOMAndCRLF() {
        let text = "\u{FEFF}product_number,name,manufacturer\r\nMGT00001,日産 スカイライン GT-R（R34）,日産\r\nMGT00002,\"ポルシェ 911, \"\"ナナサン\"\"\",ポルシェ\r\n"
        let r = CatalogCSV.parse(text)
        XCTAssertTrue(r.errors.isEmpty)
        XCTAssertEqual(r.rows.map(\.draft.name), ["日産 スカイライン GT-R（R34）", "ポルシェ 911, \"ナナサン\""])
        XCTAssertEqual(r.rows[0].draft.manufacturer, "日産")
    }

    func testLFAndCRLFGiveSameRows() {
        let lf = "a,b\n1,2\n3,4"
        let crlf = "a,b\r\n1,2\r\n3,4\r\n"
        XCTAssertEqual(CSV.parse(lf), CSV.parse(crlf))
        XCTAssertEqual(CSV.parse(lf).count, 3)
    }

    func testDecodeUTF8Data() throws {
        let data = Data("product_number,name\nMGT00001,ランボルギーニ\n".utf8)
        let decoded = try XCTUnwrap(TextDecoding.decode(data))
        XCTAssertEqual(decoded.encoding, .utf8)
        XCTAssertTrue(decoded.text.contains("ランボルギーニ"))
    }

    func testDecodeShiftJISData() throws {
        // 「日産」を Shift_JIS で表したバイト列（93 FA 8E 59）。UTF-8 としては不正
        let data = Data([0x93, 0xFA, 0x8E, 0x59])
        guard let decoded = TextDecoding.decode(data) else {
            throw XCTSkip("この環境の Foundation は Shift_JIS の変換に対応していません")
        }
        XCTAssertEqual(decoded.encoding, .shiftJIS)
        XCTAssertEqual(decoded.text, "日産")
    }

    func testDuplicateRowsInsideCSV() {
        let r = CatalogCSV.parse("product_number,name\nMGT00001,A\nmgt-00001,B\nMGT00001-R,C\n")
        XCTAssertEqual(CatalogCSV.duplicateRows(in: r), ["mgt-00001"])
    }

    func testCSVRoundTripWithJapaneseAndCommas() {
        let values = ["MGT00001", "名前, \"引用\"", "改行\nあり", ""]
        XCTAssertEqual(CSV.parse(CSV.line(values) + "\r\n"), [values])
    }

    func testDateIsJapanTime() {
        let d = CatalogCSV.date("2026-12-19")
        XCTAssertEqual(d, Date(timeIntervalSince1970: 1_797_606_000)) // 2026-12-19 00:00 +09:00
        XCTAssertEqual(CatalogCSV.string(d), "2026-12-19")
        XCTAssertNil(CatalogCSV.date("2026/12/19"))
    }
}

final class JSONBackupTests: XCTestCase {
    let t = Date(timeIntervalSince1970: 1_800_000_000)

    func product(_ number: String, id: UUID = UUID(), merged: [UUID] = []) -> BackupFile.ProductDTO {
        BackupFile.ProductDTO(productID: id, productNumber: number, jan: nil, name: "名前 \(number)", manufacturer: "日産",
                              carModel: "", color: "", series: "", isLBWK: false, steering: "unknown", status: "unverified",
                              catalogState: "provisional", scaleConfirmed: false, limitedInfo: nil, collabInfo: nil,
                              releaseDate: nil, imageURL: nil, imageSourceName: nil, imageSourceURL: nil, officialURL: nil,
                              sourceName: "手動入力", sourceURL: nil, lastVerifiedAt: nil, createdAt: t, remoteID: nil,
                              masterRevision: 0, masterUpdatedAt: nil, mergedProductIDs: merged, isFavorite: false)
    }

    func unit(_ id: UUID = UUID(), product: UUID?) -> BackupFile.UnitDTO {
        BackupFile.UnitDTO(unitID: id, productID: product, purchasePrice: 1800, purchaseShipping: nil, purchasedAt: nil,
                           purchaseStore: "", condition: "sealed", storageLocation: "", memo: "", createdAt: t)
    }

    func sale(_ id: UUID = UUID(), unit: UUID?, cancelled: Date? = nil) -> BackupFile.SaleDTO {
        BackupFile.SaleDTO(saleID: id, unitID: unit, productIDSnapshot: nil, productNumberSnapshot: "", salePrice: 3000,
                           soldAt: t, channel: "", fee: nil, shipping: nil, memo: "", createdAt: t, cancelledAt: cancelled)
    }

    func file(products: [BackupFile.ProductDTO] = [], units: [BackupFile.UnitDTO] = [],
              sales: [BackupFile.SaleDTO] = [], wishes: [BackupFile.WishDTO] = []) -> BackupFile {
        BackupFile(schemaVersion: "1.0.0", exportedAt: t, products: products, units: units, sales: sales, wishes: wishes)
    }

    func testEncodeDecodeRoundTrip() throws {
        let p = product("MGT00001")
        let u = unit(product: p.productID)
        let original = file(products: [p], units: [u], sales: [sale(unit: u.unitID)],
                            wishes: [BackupFile.WishDTO(productID: p.productID, targetPrice: 1500, priority: 1, memo: "欲しい", createdAt: t)])
        let decoded = try BackupCodec.decode(BackupCodec.encode(original))
        XCTAssertEqual(decoded, original)
    }

    func testReadsFormat1FixtureCompatibility() throws {
        // format 1 のキー名で書いた JSON。キー名が変わるとこのテストが失敗する
        let json = """
        {"exportedAt":"2026-12-19T00:00:00Z","format":1,"schemaVersion":"1.0.0",
         "products":[{"productID":"11111111-1111-1111-1111-111111111111","productNumber":"MGT01335-R","jan":"4901234567894",
           "name":"Skyline","manufacturer":"Nissan","carModel":"GT-R","color":"Blue","series":"","isLBWK":false,
           "steering":"rhd","status":"released","catalogState":"confirmed","scaleConfirmed":true,"sourceName":"手動入力",
           "createdAt":"2026-12-01T00:00:00Z","masterRevision":0,"mergedProductIDs":[],"isFavorite":true}],
         "units":[{"unitID":"22222222-2222-2222-2222-222222222222","productID":"11111111-1111-1111-1111-111111111111",
           "purchasePrice":1980,"purchaseStore":"店","condition":"sealed","storageLocation":"棚A","memo":"","createdAt":"2026-12-02T00:00:00Z"}],
         "sales":[],"wishes":[]}
        """
        let f = try BackupCodec.decode(Data(json.utf8))
        XCTAssertEqual(f.products.first?.productNumber, "MGT01335-R")
        XCTAssertEqual(f.products.first?.isFavorite, true)
        XCTAssertNil(f.products.first?.releaseDate)
        XCTAssertEqual(f.units.first?.purchasePrice, 1980)
        XCTAssertNil(f.units.first?.purchaseShipping)
    }

    func testInvalidJSONIsRejected() {
        for bad in ["", "{", "[]", "{}", #"{"format":1}"#, "not json"] {
            XCTAssertThrowsError(try BackupCodec.decode(Data(bad.utf8)), "受け付けてはいけない: \(bad)") {
                guard case .unreadable = $0 as? BackupError else { return XCTFail("想定外のエラー: \($0)") }
            }
        }
    }

    func testUnsupportedFormatIsRejected() throws {
        var f = file()
        f.format = 2
        XCTAssertThrowsError(try BackupCodec.decode(BackupCodec.encode(f))) {
            XCTAssertEqual($0 as? BackupError, .unsupportedFormat(2))
        }
        f.format = 0
        XCTAssertThrowsError(try BackupCodec.decode(BackupCodec.encode(f)))
    }

    func testPlanIntoEmptyStoreAddsEverything() {
        let p = product("MGT00001")
        let u = unit(product: p.productID)
        let plan = RestorePlanner.plan(file(products: [p], units: [u], sales: [sale(unit: u.unitID)],
                                            wishes: [BackupFile.WishDTO(productID: p.productID, targetPrice: nil, priority: 2, memo: "", createdAt: t)]),
                                       existing: ExistingData())
        XCTAssertEqual(plan.summary, RestoreSummary(productsAdded: 1, unitsAdded: 1, salesAdded: 1, wishesAdded: 1))
        XCTAssertEqual(plan.newUnits.first?.productID, p.productID)
    }

    func testPlanNeverOverwritesExistingData() {
        let p = product("MGT00001")
        let u = unit(product: p.productID)
        let s = sale(unit: u.unitID)
        let existing = ExistingData(products: [.init(productID: p.productID, normalizedNumber: "MGT00001", mergedProductIDs: [], hasWish: true)],
                                    unitIDs: [u.unitID], soldUnitIDs: [u.unitID], saleIDs: [s.saleID])
        let plan = RestorePlanner.plan(file(products: [p], units: [u], sales: [s],
                                            wishes: [BackupFile.WishDTO(productID: p.productID, targetPrice: 1, priority: 1, memo: "", createdAt: t)]),
                                       existing: existing)
        XCTAssertTrue(plan.newProducts.isEmpty && plan.newUnits.isEmpty && plan.newSales.isEmpty && plan.newWishes.isEmpty)
        XCTAssertEqual(plan.summary, RestoreSummary(productsSkipped: 1, unitsSkipped: 1, salesSkipped: 1, wishesSkipped: 1))
    }

    func testSameNumberDifferentIDAttachesToExistingProduct() {
        let existingID = UUID()
        let p = product("mgt-00001")
        let plan = RestorePlanner.plan(file(products: [p], units: [unit(product: p.productID)]),
                                       existing: ExistingData(products: [.init(productID: existingID, normalizedNumber: "MGT00001",
                                                                                mergedProductIDs: [], hasWish: false)]))
        XCTAssertTrue(plan.newProducts.isEmpty)
        XCTAssertEqual(plan.newUnits.first?.productID, existingID)
    }

    func testMergedIDsResolveToMergeTarget() {
        let target = UUID(), oldID = UUID()
        let old = product("MGT00009", id: oldID)
        let plan = RestorePlanner.plan(file(products: [old], units: [unit(product: oldID)]),
                                       existing: ExistingData(products: [.init(productID: target, normalizedNumber: "MGT00001",
                                                                                mergedProductIDs: [oldID], hasWish: false)]))
        XCTAssertEqual(plan.summary.productsAdded, 0)
        XCTAssertEqual(plan.newUnits.first?.productID, target)
    }

    func testSecondActiveSaleOnSameUnitIsAConflict() {
        let p = product("MGT00001")
        let u = unit(product: p.productID)
        // バックアップ内で同じ個体に有効な売却が2件：2件目は戻さない。取り消し済みは戻す
        let plan = RestorePlanner.plan(file(products: [p], units: [u],
                                            sales: [sale(unit: u.unitID), sale(unit: u.unitID), sale(unit: u.unitID, cancelled: t)]),
                                       existing: ExistingData())
        XCTAssertEqual(plan.summary.salesAdded, 2)
        XCTAssertEqual(plan.summary.conflicts, 1)
        XCTAssertEqual(plan.newSales.filter { $0.cancelledAt == nil }.count, 1)
    }

    func testActiveSaleOnAlreadySoldExistingUnitIsAConflict() {
        let unitID = UUID()
        let plan = RestorePlanner.plan(file(sales: [sale(unit: unitID)]),
                                       existing: ExistingData(unitIDs: [unitID], soldUnitIDs: [unitID]))
        XCTAssertEqual(plan.summary.conflicts, 1)
        XCTAssertTrue(plan.newSales.isEmpty)
    }

    func testOrphansAreCountedNotCreated() {
        let plan = RestorePlanner.plan(file(units: [unit(product: UUID()), unit(product: nil)], sales: [sale(unit: UUID())],
                                            wishes: [BackupFile.WishDTO(productID: UUID(), targetPrice: nil, priority: 2, memo: "", createdAt: t)]),
                                       existing: ExistingData())
        XCTAssertEqual(plan.summary.orphans, 4)
        XCTAssertTrue(plan.newUnits.isEmpty && plan.newSales.isEmpty && plan.newWishes.isEmpty)
    }

    func testTwoBackupProductsWithSameTargetGetOneWish() {
        let existingID = UUID()
        let a = product("MGT00001"), b = product("MGT-00001")
        let plan = RestorePlanner.plan(file(products: [a, b], wishes: [
            BackupFile.WishDTO(productID: a.productID, targetPrice: nil, priority: 2, memo: "", createdAt: t),
            BackupFile.WishDTO(productID: b.productID, targetPrice: nil, priority: 2, memo: "", createdAt: t),
        ]), existing: ExistingData(products: [.init(productID: existingID, normalizedNumber: "MGT00001", mergedProductIDs: [], hasWish: false)]))
        XCTAssertEqual(plan.newWishes.count, 1)
        XCTAssertEqual(plan.summary.wishesSkipped, 1)
    }

    func testFailedDecodeProducesNoPlan() {
        // 「失敗時のロールバック」の前提：読み込みに失敗したら計画を作らない（= 何も適用されない）
        var planned = false
        do {
            let f = try BackupCodec.decode(Data("{ broken".utf8))
            _ = RestorePlanner.plan(f, existing: ExistingData())
            planned = true
        } catch {}
        XCTAssertFalse(planned)
    }
}

// MARK: - スナップショット（iPhone アプリの StoreSnapshotTests から移し、Windows で動く API に書き換えた）

final class FileSnapshotTests: XCTestCase {
    var dir: URL!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("snapshot-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: dir)
    }

    func testRotationKeepsNewestFive() throws {
        let fm = FileManager.default
        let parent = dir.appendingPathComponent("snaps", isDirectory: true)
        for day in 1...7 {
            try fm.createDirectory(at: parent.appendingPathComponent("2026010\(day)T000000_v\(day)", isDirectory: true),
                                   withIntermediateDirectories: true)
        }
        try Data("keep".utf8).write(to: parent.appendingPathComponent("note.txt"))
        let removed = try FileSnapshot.rotate(parent, keep: 5)
        XCTAssertEqual(removed.sorted(), ["20260101T000000_v1", "20260102T000000_v2"])
        let names = try fm.contentsOfDirectory(atPath: parent.path).sorted()
        XCTAssertEqual(names, ["20260103T000000_v3", "20260104T000000_v4", "20260105T000000_v5",
                               "20260106T000000_v6", "20260107T000000_v7", "note.txt"])
    }

    func testRotationKeepsAtLeastOne() throws {
        let parent = dir.appendingPathComponent("snaps", isDirectory: true)
        for day in 1...3 {
            try FileManager.default.createDirectory(at: parent.appendingPathComponent("2026010\(day)T000000_v", isDirectory: true),
                                                    withIntermediateDirectories: true)
        }
        try FileSnapshot.rotate(parent, keep: 0)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: parent.path), ["20260103T000000_v"])
    }

    func testTakeCopiesStoreAndWALWithoutTouchingOriginal() throws {
        let store = dir.appendingPathComponent("Test.store")
        try Data("db".utf8).write(to: store)
        try Data("wal".utf8).write(to: dir.appendingPathComponent("Test.store-wal"))
        let snap = try FileSnapshot.take(store: store, into: dir.appendingPathComponent("snaps", isDirectory: true),
                                         label: "v2", now: Date(timeIntervalSince1970: 0))
        XCTAssertEqual(snap.lastPathComponent, "19700101T000000_v2")
        XCTAssertEqual(try Data(contentsOf: snap.appendingPathComponent("Test.store")), Data("db".utf8))
        XCTAssertEqual(try Data(contentsOf: snap.appendingPathComponent("Test.store-wal")), Data("wal".utf8))
        XCTAssertFalse(FileManager.default.fileExists(atPath: snap.appendingPathComponent("Test.store-shm").path))
        XCTAssertEqual(try Data(contentsOf: store), Data("db".utf8))
    }

    func testFolderNamesSortInTimeOrder() {
        let a = FileSnapshot.folderName(now: Date(timeIntervalSince1970: 1_000_000_000), label: "v9")
        let b = FileSnapshot.folderName(now: Date(timeIntervalSince1970: 1_000_000_001), label: "v1")
        XCTAssertLessThan(a, b)
    }
}
