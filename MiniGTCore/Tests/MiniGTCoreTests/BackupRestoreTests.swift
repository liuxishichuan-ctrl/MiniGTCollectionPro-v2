// 第2版で追加：JSON バックアップの読み込みから復元の適用まで（メモリ上の復元先を使う）。
// 「失敗したら既存データが変わらない」ことを、件数と中身の両方で確かめる。
import XCTest
@testable import MiniGTCore

final class BackupRestoreTests: XCTestCase {
    typealias F = Fixtures

    /// 既存データが入った復元先（商品1・個体1・欲しい1）
    func seededStore() throws -> (InMemoryStore, BackupFile.ProductDTO) {
        let store = InMemoryStore()
        let p = F.product("MGT09999", name: "既存の商品")
        try store.restore(F.data(F.file(products: [p], units: [F.unit(product: p.productID)], wishes: [F.wish(product: p.productID)])))
        XCTAssertEqual(store.counts, .init(products: 1, units: 1, sales: 0, wishes: 1))
        return (store, p)
    }

    func testNormalBackupRestoresEverythingAndCountsMatch() throws {
        let store = InMemoryStore()
        let p1 = F.product("MGT00001"), p2 = F.product("MGT00002")
        let u1 = F.unit(product: p1.productID), u2 = F.unit(product: p1.productID), u3 = F.unit(product: p2.productID)
        let file = F.file(products: [p1, p2], units: [u1, u2, u3], sales: [F.sale(unit: u2.unitID)], wishes: [F.wish(product: p2.productID)])
        XCTAssertEqual(store.counts, .init())
        let s = try store.restore(F.data(file))
        XCTAssertEqual(store.counts, .init(products: 2, units: 3, sales: 1, wishes: 1))
        XCTAssertEqual(s, RestoreSummary(productsAdded: 2, unitsAdded: 3, salesAdded: 1, wishesAdded: 1))
        XCTAssertEqual(store.ownedCount(ofProduct: p1.productID), 1)   // 2台のうち1台は売却済み
        XCTAssertFalse(store.hasPendingChanges)
    }

    func testZeroByteAndWhitespaceFilesAreRejectedWithoutChanges() throws {
        let (store, _) = try seededStore()
        let before = store.counts
        for bad in [Data(), Data("   \n".utf8)] {
            XCTAssertThrowsError(try store.restore(bad)) {
                guard case .unreadable = $0 as? BackupError else { return XCTFail("想定外: \($0)") }
            }
        }
        XCTAssertEqual(store.counts, before)
        XCTAssertEqual(store.rollbackCalls, 0)   // 読み込みで止まり、適用まで進んでいない
    }

    func testEmptyJSONObjectAndArrayAreRejected() throws {
        let (store, _) = try seededStore()
        let before = store.counts
        XCTAssertThrowsError(try store.restore(Data("{}".utf8)))
        XCTAssertThrowsError(try store.restore(Data("[]".utf8)))
        XCTAssertEqual(store.counts, before)
    }

    func testValidButEmptyBackupChangesNothing() throws {
        let (store, _) = try seededStore()
        let before = store.counts
        let s = try store.restore(F.data(F.file()))
        XCTAssertEqual(s, RestoreSummary())
        XCTAssertEqual(store.counts, before)
    }

    func testMissingRequiredFieldInsideProductIsRejected() throws {
        let (store, _) = try seededStore()
        let before = store.counts
        // productNumber が欠けた商品
        let json = """
        {"format":1,"schemaVersion":"1.0.0","exportedAt":"2026-12-19T00:00:00Z",
         "products":[{"productID":"11111111-1111-1111-1111-111111111111","name":"x","manufacturer":"","carModel":"",
           "color":"","series":"","isLBWK":false,"steering":"unknown","status":"unverified","catalogState":"provisional",
           "scaleConfirmed":false,"sourceName":"手動入力","createdAt":"2026-12-01T00:00:00Z","masterRevision":0,
           "mergedProductIDs":[],"isFavorite":false}],
         "units":[],"sales":[],"wishes":[]}
        """
        XCTAssertThrowsError(try store.restore(Data(json.utf8))) {
            guard case .unreadable(let detail) = $0 as? BackupError else { return XCTFail("想定外: \($0)") }
            XCTAssertTrue(detail.contains("productNumber"), detail)
        }
        XCTAssertEqual(store.counts, before)
    }

    func testOlderFormat1JSONWithNullsAndOmittedOptionals() throws {
        // format 1 で、省略できる項目を null にしたもの・書いていないものが混ざった JSON（項目の少ない旧い書き出しを想定）
        let json = """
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
         "wishes":[]}
        """
        let store = InMemoryStore()
        let s = try store.restore(Data(json.utf8))
        XCTAssertEqual(s, RestoreSummary(productsAdded: 1, unitsAdded: 1, salesAdded: 1))
        let sale = try XCTUnwrap(store.sales.values.first)
        XCTAssertNil(sale.fee)
        XCTAssertNil(sale.cancelledAt)
        XCTAssertNil(ProfitCalculator.profit(salePrice: sale.salePrice, purchasePrice: nil, fee: sale.fee, shipping: sale.shipping))
    }

    func testDuplicateProductsInsideBackupAreCreatedOnce() throws {
        let id = UUID()
        let a = F.product("MGT00001", id: id), sameID = F.product("MGT00001", id: id), sameNumber = F.product("mgt-00001")
        let u = F.unit(product: sameNumber.productID)   // 同じ商品番号の別IDに付いた個体も、1つの商品に付く
        let store = InMemoryStore()
        let s = try store.restore(F.data(F.file(products: [a, sameID, sameNumber], units: [u])))
        XCTAssertEqual(store.counts.products, 1)
        XCTAssertEqual(s.productsAdded, 1)
        XCTAssertEqual(s.productsSkipped, 2)
        XCTAssertEqual(store.units[u.unitID]?.productID, id)
    }

    func testDuplicateUnitsInsideBackupAreCreatedOnce() throws {
        let p = F.product("MGT00001")
        let uid = UUID()
        let store = InMemoryStore()
        let s = try store.restore(F.data(F.file(products: [p], units: [F.unit(uid, product: p.productID), F.unit(uid, product: p.productID, price: 9999)])))
        XCTAssertEqual(store.counts.units, 1)
        XCTAssertEqual(s.unitsSkipped, 1)
        XCTAssertEqual(store.units[uid]?.dto.purchasePrice, 1800)   // 先に出てきた方が残る
    }

    func testSoldUnitIsRestoredAsSoldWithProfit() throws {
        let p = F.product("MGT00001")
        let u = F.unit(product: p.productID, price: 1800)
        let store = InMemoryStore()
        try store.restore(F.data(F.file(products: [p], units: [u], sales: [F.sale(unit: u.unitID, price: 3000, fee: 300, shipping: 210)])))
        XCTAssertEqual(store.ownedCount(ofProduct: p.productID), 0)
        XCTAssertTrue(SaleRules.isSold(saleCancelledAts: store.saleHistory(ofUnit: u.unitID)))
        let sale = try XCTUnwrap(store.sales.values.first)
        XCTAssertEqual(ProfitCalculator.profit(salePrice: sale.salePrice, purchasePrice: u.purchasePrice, fee: sale.fee, shipping: sale.shipping), 690)
    }

    func testCancelledSaleIsRestoredAndUnitCountsAsOwned() throws {
        let p = F.product("MGT00001")
        let u = F.unit(product: p.productID)
        let store = InMemoryStore()
        try store.restore(F.data(F.file(products: [p], units: [u], sales: [F.sale(unit: u.unitID, cancelled: F.t)])))
        XCTAssertEqual(store.counts.sales, 1)                 // 取り消した記録も残す
        XCTAssertEqual(store.ownedCount(ofProduct: p.productID), 1)
        let total = SaleRules.profitTotal(store.sales.values.map { (cancelledAt: $0.cancelledAt, profit: Optional(100)) })
        XCTAssertEqual(total.total, 0)                        // 取り消し分は利益に入れない
    }

    func testErrorDuringRestoreLeavesExistingDataUnchanged() throws {
        let (store, existing) = try seededStore()
        let before = store.counts
        let productsBefore = store.products
        let p = F.product("MGT00001"), u1 = F.unit(product: p.productID), u2 = F.unit(product: p.productID)
        store.failOnInsert = store.insertCalls + 3            // 商品 → 個体1 → 個体2（ここで失敗）
        XCTAssertThrowsError(try store.restore(F.data(F.file(products: [p], units: [u1, u2])))) {
            XCTAssertEqual($0 as? InMemoryStore.StoreError, .injected("unit #\(store.failOnInsert!)"))
        }
        XCTAssertEqual(store.counts, before)
        XCTAssertEqual(store.products, productsBefore)
        XCTAssertEqual(store.products[existing.productID]?.name, "既存の商品")
        XCTAssertEqual(store.rollbackCalls, 1)
        XCTAssertFalse(store.hasPendingChanges)
    }

    func testCommitFailureLeavesExistingDataUnchanged() throws {
        let (store, _) = try seededStore()
        let before = store.counts
        store.failOnCommit = true
        XCTAssertThrowsError(try store.restore(F.data(F.file(products: [F.product("MGT00001")]))))
        XCTAssertEqual(store.counts, before)
        XCTAssertEqual(store.rollbackCalls, 1)
        // 失敗のあと、普通にもう一度復元すれば入る
        store.failOnCommit = false
        try store.restore(F.data(F.file(products: [F.product("MGT00001")])))
        XCTAssertEqual(store.counts.products, before.products + 1)
    }

    func testRestoringTheSameBackupTwiceAddsNothingTheSecondTime() throws {
        let p = F.product("MGT00001")
        let u = F.unit(product: p.productID)
        let data = try F.data(F.file(products: [p], units: [u], sales: [F.sale(unit: u.unitID)], wishes: [F.wish(product: p.productID)]))
        let store = InMemoryStore()
        try store.restore(data)
        let after1 = store.counts
        let s2 = try store.restore(data)
        XCTAssertEqual(store.counts, after1)
        XCTAssertEqual(s2, RestoreSummary(productsSkipped: 1, unitsSkipped: 1, salesSkipped: 1, wishesSkipped: 1))
    }

    func testRestoreIntoNonEmptyStoreKeepsExistingRecordsAsTheyWere() throws {
        let (store, existing) = try seededStore()
        let unitsBefore = store.units, wishesBefore = store.wishes
        // 既存と同じ商品IDで中身が違う商品、新しい商品を含むバックアップ
        var changed = existing
        changed.name = "バックアップ側の名前"
        let newP = F.product("MGT00002")
        let s = try store.restore(F.data(F.file(products: [changed, newP], wishes: [F.wish(product: existing.productID)])))
        XCTAssertEqual(store.products[existing.productID]?.name, "既存の商品")   // 上書きしない
        XCTAssertEqual(s.productsAdded, 1)
        XCTAssertEqual(s.wishesSkipped, 1)
        XCTAssertEqual(store.wishes, wishesBefore)
        XCTAssertEqual(store.units, unitsBefore)
        XCTAssertEqual(store.counts, .init(products: 2, units: 1, sales: 0, wishes: 1))
    }
}
