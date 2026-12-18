// iPhone アプリの Tests/LogicTests.swift から移したテスト（内容は変えていない）。Windows・macOS・Linux で実行できる。
import XCTest
@testable import MiniGTCore

final class ProductNumberTests: XCTestCase {
    func testNormalizeIgnoresHyphenSpaceCaseAndFullwidth() {
        XCTAssertEqual(ProductNumber.normalize("MGT01335-R"), "MGT01335R")
        XCTAssertEqual(ProductNumber.normalize(" mgt 01335 - r "), "MGT01335R")
        XCTAssertEqual(ProductNumber.normalize("ＭＧＴ０１３３５－Ｒ"), "MGT01335R")
    }

    func testVariationsStayDistinct() {
        XCTAssertNotEqual(ProductNumber.normalize("MGT01335-L"), ProductNumber.normalize("MGT01335-R"))
        XCTAssertNotEqual(ProductNumber.normalize("MGT01335"), ProductNumber.normalize("MGT01335-R"))
    }

    func testDigits() {
        XCTAssertEqual(ProductNumber.digits("MGT01335-R"), "01335")
    }

    func testJANCheckDigit() {
        // 4901234567894 はチェックディジットが正しい EAN-13 の例
        XCTAssertEqual(try? JANCode.validate("4901234567894").get(), "4901234567894")
        XCTAssertEqual(JANCode.validate("4901234567890"), .failure(.badCheckDigit))
        XCTAssertEqual(JANCode.validate("12345"), .failure(.wrongLength))
        XCTAssertEqual(JANCode.validate("49012345678AB"), .failure(.notDigits))
        // EAN-8: 96385074
        XCTAssertEqual(try? JANCode.validate("96385074").get(), "96385074")
    }
}

final class ProductSearchTests: XCTestCase {
    let items = [
        SearchableProduct(key: "MGT01335R", productNumber: "MGT01335-R", jan: "4901234567894",
                          name: "Nissan Skyline GT-R R34", carModel: "Skyline", color: "Bayside Blue", manufacturer: "Nissan"),
        SearchableProduct(key: "MGT01335L", productNumber: "MGT01335-L", jan: nil,
                          name: "Nissan Skyline GT-R R34", carModel: "Skyline", color: "Bayside Blue", manufacturer: "Nissan"),
        SearchableProduct(key: "MGT00600", productNumber: "MGT00600", jan: nil,
                          name: "LB-Silhouette WORKS GT 35GT-RR", carModel: "GT-R", color: "Red", manufacturer: "Nissan"),
    ]

    func testExactNumberRanksFirst() {
        let r = ProductSearch.search("mgt01335-r", in: items)
        XCTAssertEqual(r.first?.item.key, "MGT01335R")
        XCTAssertEqual(r.first?.rank, .exact)
        XCTAssertEqual(r.count, 1) // -L は別商品なので出ない
    }

    func testPartialDigitsOnly() {
        let keys = ProductSearch.search("1335", in: items).map { $0.item.key }
        XCTAssertEqual(Set(keys), ["MGT01335R", "MGT01335L"])
    }

    func testJANExact() {
        XCTAssertEqual(ProductSearch.search("4901234567894", in: items).first?.rank, .exact)
    }

    func testTextSearch() {
        XCTAssertEqual(ProductSearch.search("bayside", in: items).count, 2)
        XCTAssertEqual(ProductSearch.search("red", in: items).first?.item.key, "MGT00600")
    }

    func testEmptyQuery() {
        XCTAssertTrue(ProductSearch.search("   ", in: items).isEmpty)
    }
}

final class CollectionStatsTests: XCTestCase {
    func input(_ key: String, series: String = "A", lbwk: Bool = false, state: CatalogState = .confirmed,
               owned: Int = 0, total: Int = 0, unknown: Int = 0, wish: Bool = false) -> StatsInput {
        StatsInput(key: key, series: series, isLBWK: lbwk, state: state, ownedCount: owned,
                   knownPurchaseTotal: total, unknownPriceCount: unknown, isWished: wish)
    }

    func testMultipleUnitsCountOnceInRate() {
        let s = CollectionStats.compute([input("1", owned: 3, total: 3000), input("2"), input("3"), input("4")],
                                        catalogMarkedComplete: true)
        XCTAssertEqual(s.totalUnits, 3)
        XCTAssertEqual(s.catalog.owned, 1)
        XCTAssertEqual(s.catalog.total, 4)
        XCTAssertEqual(s.catalog.rate, 25)
        XCTAssertFalse(s.isProvisional)
    }

    func testUnconfirmedExcludedFromDenominatorAndMarksProvisional() {
        let s = CollectionStats.compute([input("1", owned: 1), input("2"), input("3", state: .provisional, owned: 1)],
                                        catalogMarkedComplete: true)
        XCTAssertEqual(s.catalog.total, 2)
        XCTAssertEqual(s.catalog.owned, 1)
        XCTAssertEqual(s.unconfirmedProducts, 1)
        XCTAssertEqual(s.unconfirmedOwned, 1)
        XCTAssertEqual(s.totalUnits, 2)
        XCTAssertTrue(s.isProvisional)
    }

    func testProvisionalUntilMarkedComplete() {
        XCTAssertTrue(CollectionStats.compute([input("1")]).isProvisional)
    }

    func testEmptyCatalogRateIsNilNotZero() {
        XCTAssertNil(CollectionStats.compute([]).catalog.rate)
    }

    func testLBWKAndSeries() {
        let s = CollectionStats.compute([
            input("1", series: "LBWK", lbwk: true, owned: 1),
            input("2", series: "LBWK", lbwk: true),
            input("3", series: "Porsche", owned: 2),
        ])
        XCTAssertEqual(s.lbwk, SubsetStats(total: 2, owned: 1))
        XCTAssertEqual(s.bySeries.first?.series, "Porsche") // 100% が先頭
        XCTAssertEqual(s.bySeries.first(where: { $0.series == "LBWK" })?.stats.rate, 50)
    }

    func testPurchaseTotalReportsUnknownPrices() {
        let s = CollectionStats.compute([input("1", owned: 2, total: 1800, unknown: 1)])
        XCTAssertEqual(s.purchaseTotal, 1800)
        XCTAssertEqual(s.unknownPriceUnits, 1)
    }
}

final class BrandFilterTests: XCTestCase {
    func testBrands() {
        XCTAssertTrue(BrandFilter.nissan.matches(manufacturer: "Nissan", isLBWK: false))
        XCTAssertTrue(BrandFilter.mercedes.matches(manufacturer: "Mercedes-AMG", isLBWK: false))
        XCTAssertTrue(BrandFilter.other.matches(manufacturer: "Honda", isLBWK: false))
        XCTAssertFalse(BrandFilter.other.matches(manufacturer: "Porsche", isLBWK: false))
    }

    func testLBWKIsSeparateAxis() {
        XCTAssertTrue(BrandFilter.lbwk.matches(manufacturer: "Nissan", isLBWK: true))
        XCTAssertTrue(BrandFilter.nissan.matches(manufacturer: "Nissan", isLBWK: true))
        XCTAssertFalse(BrandFilter.lbwk.matches(manufacturer: "Nissan", isLBWK: false))
    }
}

final class DraftAndProfitTests: XCTestCase {
    func testValidation() {
        var d = ProductDraft(productNumber: " - ", name: "")
        XCTAssertEqual(d.validate(), [.missingNumber, .missingName])

        var ok = ProductDraft(productNumber: "MGT00001", jan: " 4901234567894 ", name: "Test")
        XCTAssertTrue(ok.validate().isEmpty)
        XCTAssertEqual(ok.jan, "4901234567894")

        var noImgSource = ProductDraft(productNumber: "MGT00001", name: "T", imageURL: "https://example.com/a.jpg")
        XCTAssertEqual(noImgSource.validate(), [.imageWithoutSource])

        var confirmed = ProductDraft(productNumber: "MGT00001", name: "T", catalogState: .confirmed)
        XCTAssertEqual(confirmed.validate(), [.confirmedWithoutScale])
    }

    func testProfitUnknownIsNil() {
        XCTAssertEqual(ProfitCalculator.profit(salePrice: 3000, purchasePrice: 1800, fee: 300, shipping: 210), 690)
        XCTAssertNil(ProfitCalculator.profit(salePrice: 3000, purchasePrice: nil, fee: 300, shipping: 210))
        XCTAssertNil(ProfitCalculator.profit(salePrice: 3000, purchasePrice: 1800, fee: nil, shipping: 210))
    }
}

final class CSVTests: XCTestCase {
    func testQuotedFields() {
        let rows = CSV.parse("a,b\n\"x,1\",\"he said \"\"hi\"\"\"\n\"multi\nline\",z")
        XCTAssertEqual(rows, [["a", "b"], ["x,1", "he said \"hi\""], ["multi\nline", "z"]])
    }

    func testCRLFLineEndings() {
        // Swift では "\r\n" が1文字になるため、Excel 形式の改行でも行が分かれることを確認
        XCTAssertEqual(CSV.parse("a,b\r\n1,2\r\n"), [["a", "b"], ["1", "2"]])
        XCTAssertEqual(CSV.parse("a\r\n\"x\r\ny\",z"), [["a"], ["x\r\ny", "z"]])
    }

    func testRoundTripEscape() {
        let line = CSV.line(["a,b", "c\"d", "e"])
        XCTAssertEqual(CSV.parse(line), [["a,b", "c\"d", "e"]])
    }

    func testCatalogParse() {
        let csv = """
        product_number,name,jan,lbwk,status,catalog_state,scale_confirmed,release_date
        MGT01335-R,Skyline,4901234567894,1,発売済み,confirmed,1,2024-05-01
        MGT00002,No LBWK guess LBWK,,,,,,
        MGT00003,Bad status,,,foo,,,
        MGT00004,Bad JAN,123,,,,,
        """
        let r = CatalogCSV.parse(csv)
        XCTAssertEqual(r.rows.count, 2)
        XCTAssertEqual(r.rows[0].draft.status, .released)
        XCTAssertEqual(r.rows[0].draft.catalogState, .confirmed)
        XCTAssertTrue(r.rows[0].draft.isLBWK)
        // 空欄は推測しない：名前に LBWK とあっても false、状態は仮登録
        XCTAssertFalse(r.rows[1].draft.isLBWK)
        XCTAssertEqual(r.rows[1].draft.catalogState, .provisional)
        XCTAssertEqual(r.errors.map(\.line), [4, 5])
    }

    func testMissingRequiredColumns() {
        XCTAssertEqual(CatalogCSV.parse("jan\n123").errors.count, 1)
    }
}

final class PriceRankingTests: XCTestCase {
    let now = Date(timeIntervalSince1970: 1_800_000_000)

    func offer(_ name: String, price: Decimal, shipping: Decimal? = 500, stock: StockStatus = .inStock,
               match: MatchType = .jan, age: TimeInterval = 3600, currency: String = "JPY",
               fx: Decimal? = nil, fxAge: TimeInterval = 3600, domestic: Bool = true,
               condition: ItemCondition = .new) -> OfferInput {
        OfferInput(storeName: name, isDomestic: domestic, currency: currency, price: price, shipping: shipping,
                   extraFees: nil, fxRateToJPY: fx, fxFetchedAt: fx == nil ? nil : now.addingTimeInterval(-fxAge),
                   stock: stock, condition: condition, match: match, fetchedAt: now.addingTimeInterval(-age), url: nil)
    }

    func testExclusions() {
        let r = PriceRanking.rank([
            offer("ok", price: 1800),
            offer("soldout", price: 1000, stock: .outOfStock),
            offer("unknownStock", price: 1000, stock: .unknown),
            offer("ended", price: 1000, stock: .endOfSale),
            offer("candidate", price: 900, match: .candidate),
            offer("variation", price: 900, match: .variation),
            offer("stale", price: 800, age: 72 * 3600),
        ], now: now)
        XCTAssertEqual(r.byItemPrice.map(\.offer.storeName), ["ok"])
        XCTAssertEqual(r.excluded.count, 6)
    }

    func testUnknownShippingNotInTotalRanking() {
        let r = PriceRanking.rank([offer("a", price: 1500, shipping: nil), offer("b", price: 1700, shipping: 300)], now: now)
        XCTAssertEqual(r.byItemPrice.map(\.offer.storeName), ["a", "b"])
        XCTAssertEqual(r.byTotal.map(\.offer.storeName), ["b"])
        XCTAssertEqual(r.byTotal.first?.totalJPY, 2000)
        XCTAssertEqual(r.shippingUnknown.map(\.offer.storeName), ["a"])
    }

    func testForeignNeedsFreshRate() {
        let r = PriceRanking.rank([
            offer("us", price: 10, shipping: 5, currency: "USD", fx: 150, domestic: false),
            offer("noRate", price: 10, currency: "USD", domestic: false),
            offer("oldRate", price: 10, currency: "USD", fx: 150, fxAge: 30 * 24 * 3600, domestic: false),
        ], now: now)
        XCTAssertEqual(r.byItemPrice.first?.priceJPY, 1500)
        XCTAssertEqual(r.byTotal.first?.totalJPY, 2250)
        XCTAssertEqual(r.excluded.map { $0.1 }, [.noExchangeRate, .staleExchangeRate])
    }

    func testRegionAndCondition() {
        let offers = [offer("jp", price: 1000), offer("us", price: 5, currency: "USD", fx: 150, domestic: false),
                      offer("used", price: 500, condition: .used)]
        XCTAssertEqual(PriceRanking.rank(offers, now: now, region: .domestic).byItemPrice.map(\.offer.storeName), ["jp"])
        XCTAssertEqual(PriceRanking.rank(offers, now: now, condition: .used).byItemPrice.map(\.offer.storeName), ["used"])
    }

    func testFreeShippingThreshold() {
        let rule = ShippingRule(flatFee: 800, freeOver: 11000)
        XCTAssertEqual(rule.shipping(forSubtotal: 2000), 800)
        XCTAssertEqual(rule.shipping(forSubtotal: 11000), 0)
        XCTAssertNil(ShippingRule(flatFee: nil, freeOver: 11000).shipping(forSubtotal: 2000))
    }
}
