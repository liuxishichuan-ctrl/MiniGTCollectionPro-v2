import XCTest
import SwiftData
import MiniGTCore
@testable import MiniGTCollectionPro

@MainActor
final class RepositoryTests: XCTestCase {
    var container: ModelContainer!
    var context: ModelContext { container.mainContext }

    override func setUp() async throws {
        let schema = Schema(versionedSchema: SchemaV1.self)
        container = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
    }

    func draft(_ number: String, jan: String? = nil) -> ProductDraft {
        ProductDraft(productNumber: number, jan: jan, name: "Test \(number)", manufacturer: "Nissan")
    }

    func testDuplicateNumberRejectedButVariationAllowed() throws {
        try CatalogRepository.insert(draft("MGT01335-R"), in: context)
        XCTAssertThrowsError(try CatalogRepository.insert(draft("mgt 01335 r"), in: context))
        XCTAssertNoThrow(try CatalogRepository.insert(draft("MGT01335-L"), in: context))
    }

    func testDuplicateJANBecomesProvisionalNotMerged() throws {
        var a = draft("MGT00001", jan: "4901234567894"); a.catalogState = .confirmed; a.scaleConfirmed = true
        try CatalogRepository.insert(a, in: context)
        var b = draft("MGT00002", jan: "4901234567894"); b.catalogState = .confirmed; b.scaleConfirmed = true
        let (p, warnings) = try CatalogRepository.insert(b, in: context)
        XCTAssertEqual(p.catalogState, .provisional)
        XCTAssertEqual(warnings.count, 1)
        XCTAssertEqual(try context.fetch(FetchDescriptor<Product>()).count, 2)
        XCTAssertThrowsError(try CatalogRepository.promote(p, in: context))
    }

    func testUpdateKeepsIDAndPersonalData() throws {
        let (p, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let id = p.productID
        CollectionRepository.addUnit(to: p, purchasePrice: 1800, in: context)
        CollectionRepository.toggleWish(p, in: context)
        var d = p.draft; d.productNumber = "MGT00001-R"; d.name = "Renamed"
        try CatalogRepository.update(p, with: d, in: context)
        XCTAssertEqual(p.productID, id)
        XCTAssertEqual(p.ownedCount, 1)
        XCTAssertTrue(p.isWished)
        XCTAssertEqual(p.normalizedNumber, "MGT00001R")
    }

    func testPartialSaleAndCancel() throws {
        let (p, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let u1 = CollectionRepository.addUnit(to: p, purchasePrice: 1800, in: context)
        let u2 = CollectionRepository.addUnit(to: p, purchasePrice: 2000, in: context)
        XCTAssertEqual(p.ownedCount, 2)
        let sale = try CollectionRepository.sell(u1, price: 3000, soldAt: .now, channel: "メルカリ",
                                                 fee: 300, shipping: 210, memo: "", in: context)
        XCTAssertEqual(p.ownedCount, 1)
        XCTAssertFalse(u2.isSold) // 売ったのは u1 だけ
        XCTAssertEqual(sale.profit, 690)
        XCTAssertThrowsError(try CollectionRepository.sell(u1, price: 1, soldAt: .now, channel: "", fee: 0, shipping: 0, memo: "", in: context))
        XCTAssertThrowsError(try CollectionRepository.deleteUnit(u1, in: context)) // 売却履歴があるので削除不可
        CollectionRepository.cancelSale(sale)
        XCTAssertEqual(p.ownedCount, 2)
        XCTAssertEqual(try context.fetch(FetchDescriptor<SaleRecord>()).count, 1) // 記録は残る
    }

    func testMergeMovesPersonalData() throws {
        let (target, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let (dup, _) = try CatalogRepository.insert(draft("MGT00009"), in: context)
        CollectionRepository.addUnit(to: dup, purchasePrice: 1500, in: context)
        CollectionRepository.toggleWish(dup, in: context)
        dup.isFavorite = true
        let dupID = dup.productID
        try CatalogRepository.merge(dup, into: target, in: context)
        try context.save()
        XCTAssertEqual(target.ownedCount, 1)
        XCTAssertTrue(target.isWished)
        XCTAssertTrue(target.isFavorite)
        XCTAssertEqual(target.mergedProductIDs, [dupID])
        XCTAssertEqual(try context.fetch(FetchDescriptor<Product>()).count, 1)
        XCTAssertEqual(try context.fetch(FetchDescriptor<OwnedUnit>()).count, 1)
    }

    func testDeleteBlockedWhenPersonalDataExists() throws {
        let (p, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        CollectionRepository.addUnit(to: p, in: context)
        XCTAssertThrowsError(try CatalogRepository.delete(p, in: context))
    }

    func testCSVImportDoesNotOverwrite() throws {
        let (p, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let csv = "product_number,name\nMGT00001,Changed\nMGT00002,New\n"
        let s = CatalogRepository.importCatalogCSV(csv, in: context)
        XCTAssertEqual(s.added, 1)
        XCTAssertEqual(s.skipped.count, 1)
        XCTAssertEqual(p.name, "Test MGT00001")
    }

    func testCatalogCSVRoundTripKeepsProductID() throws {
        let (p, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let csv = CatalogRepository.exportCatalogCSV([p])
        let parsed = CatalogCSV.parse(csv)
        XCTAssertEqual(parsed.rows.first?.productID, p.productID)
        XCTAssertTrue(parsed.errors.isEmpty)
    }

    func testBackupRestoreIsAdditive() throws {
        let (p, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let u = CollectionRepository.addUnit(to: p, purchasePrice: 1800, in: context)
        _ = try CollectionRepository.sell(u, price: 3000, soldAt: .now, channel: "eBay", fee: 400, shipping: 1000, memo: "", in: context)
        CollectionRepository.toggleWish(p, in: context)
        try context.save()
        let data = try BackupService.makeBackup(context: context)

        // 同じストアに戻しても何も増えない・消えない
        let same = try BackupService.restore(data, into: context)
        XCTAssertEqual(same.productsAdded + same.unitsAdded + same.salesAdded + same.wishesAdded, 0)

        // 空のストアに戻すと全部復元される
        let schema = Schema(versionedSchema: SchemaV1.self)
        let other = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        let s = try BackupService.restore(data, into: other.mainContext)
        XCTAssertEqual(s, BackupService.RestoreSummary(productsAdded: 1, unitsAdded: 1, salesAdded: 1, wishesAdded: 1))
        let restored = try other.mainContext.fetch(FetchDescriptor<Product>()).first
        XCTAssertEqual(restored?.productID, p.productID)
        XCTAssertEqual(restored?.units.first?.isSold, true)
    }

    // MARK: - 監査で追加したテスト

    func testMultipleUnitsOfSameProductCountOnceInRate() throws {
        var d = draft("MGT00001"); d.catalogState = .confirmed; d.scaleConfirmed = true
        let (p, _) = try CatalogRepository.insert(d, in: context)
        var d2 = draft("MGT00002"); d2.catalogState = .confirmed; d2.scaleConfirmed = true
        let (q, _) = try CatalogRepository.insert(d2, in: context)
        for price in [1800, 1900, nil] { CollectionRepository.addUnit(to: p, purchasePrice: price, purchaseShipping: 100, in: context) }
        XCTAssertEqual(p.ownedCount, 3)
        let s = CollectionStats.compute([p.statsInput, q.statsInput], catalogMarkedComplete: true)
        XCTAssertEqual(s.totalUnits, 3)
        XCTAssertEqual(s.catalog, SubsetStats(total: 2, owned: 1))
        XCTAssertEqual(s.purchaseTotal, 1800 + 1900 + 100 * 3)  // 送料は価格不明の個体の分も入る
        XCTAssertEqual(s.unknownPriceUnits, 1)
    }

    func testCancelThenResellCountsOnce() throws {
        let (p, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let u = CollectionRepository.addUnit(to: p, purchasePrice: 1000, in: context)
        let s1 = try CollectionRepository.sell(u, price: 2000, soldAt: .now, channel: "A", fee: 0, shipping: 0, memo: "", in: context)
        CollectionRepository.cancelSale(s1)
        CollectionRepository.cancelSale(s1) // 2回取り消しても日時は変わらない
        let s2 = try CollectionRepository.sell(u, price: 2500, soldAt: .now, channel: "B", fee: 100, shipping: 0, memo: "", in: context)
        let all = try context.fetch(FetchDescriptor<SaleRecord>())
        let active = all.filter { $0.cancelledAt == nil }
        XCTAssertEqual(all.count, 2)
        XCTAssertEqual(active.count, 1)
        XCTAssertEqual(u.activeSale?.saleID, s2.saleID)
        XCTAssertEqual(active.compactMap(\.profit).reduce(0, +), 1400)
        XCTAssertEqual(p.ownedCount, 0)
    }

    func testMergeKeepsSalesHistory() throws {
        let (target, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let (dup, _) = try CatalogRepository.insert(draft("MGT00009"), in: context)
        let u = CollectionRepository.addUnit(to: dup, purchasePrice: 1500, in: context)
        let sale = try CollectionRepository.sell(u, price: 3000, soldAt: .now, channel: "eBay", fee: 300, shipping: 500, memo: "", in: context)
        try CatalogRepository.merge(dup, into: target, in: context)
        try context.save()
        XCTAssertEqual(u.product?.productID, target.productID)
        XCTAssertEqual(sale.unit?.unitID, u.unitID)
        XCTAssertEqual(sale.profit, 700)
        XCTAssertEqual(target.units.count, 1)
        XCTAssertEqual(target.ownedCount, 0)
    }

    func testMergeBothWishesKeepsOneCombined() throws {
        let (target, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let (dup, _) = try CatalogRepository.insert(draft("MGT00009"), in: context)
        CollectionRepository.toggleWish(target, in: context)
        CollectionRepository.toggleWish(dup, in: context)
        target.wish?.targetPrice = 2000; target.wish?.priority = 3; target.wish?.memo = "a"
        dup.wish?.targetPrice = 1500; dup.wish?.priority = 1; dup.wish?.memo = "b"
        try CatalogRepository.merge(dup, into: target, in: context)
        try context.save()
        XCTAssertEqual(try context.fetch(FetchDescriptor<WishItem>()).count, 1)
        XCTAssertEqual(target.wish?.targetPrice, 1500)
        XCTAssertEqual(target.wish?.priority, 1)
        XCTAssertEqual(target.wish?.memo, "a\nb")
    }

    func testRestoreInvalidJSONChangesNothing() throws {
        try CatalogRepository.insert(draft("MGT00001"), in: context)
        try context.save()
        XCTAssertThrowsError(try BackupService.restore(Data("{ not json".utf8), into: context))
        XCTAssertThrowsError(try BackupService.restore(Data("{}".utf8), into: context))
        let future = #"{"format":99,"schemaVersion":"9.0.0","exportedAt":"2026-01-01T00:00:00Z","products":[],"units":[],"sales":[],"wishes":[]}"#
        XCTAssertThrowsError(try BackupService.restore(Data(future.utf8), into: context))
        XCTAssertEqual(try context.fetch(FetchDescriptor<Product>()).count, 1)
        XCTAssertFalse(context.hasChanges)
    }

    func testRestoreDoesNotOverwriteExistingProduct() throws {
        let (p, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        try context.save()
        let data = try BackupService.makeBackup(context: context)
        p.name = "ローカルで修正した名前"
        try context.save()
        _ = try BackupService.restore(data, into: context)
        XCTAssertEqual(p.name, "ローカルで修正した名前")
    }

    func testRestoreSkipsSecondActiveSaleOnSameUnit() throws {
        let (p, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let u = CollectionRepository.addUnit(to: p, purchasePrice: 1000, in: context)
        _ = try CollectionRepository.sell(u, price: 2000, soldAt: .now, channel: "A", fee: 0, shipping: 0, memo: "", in: context)
        try context.save()
        // 同じ個体に、ID の違う有効な売却が入ったバックアップを作る
        var file = try BackupCodec.decode(BackupService.makeBackup(context: context))
        file.sales[0].saleID = UUID()
        let data = try BackupCodec.encode(file)
        let s = try BackupService.restore(data, into: context)
        XCTAssertEqual(s.conflicts, 1)
        XCTAssertEqual(s.salesAdded, 0)
        XCTAssertEqual(u.sales.filter { $0.cancelledAt == nil }.count, 1)
    }

    func testRestoreOldBackupAfterMergeAttachesToMergeTarget() throws {
        let (p1, _) = try CatalogRepository.insert(draft("MGT00001"), in: context)
        let (p2, _) = try CatalogRepository.insert(draft("MGT00002"), in: context)
        let u = CollectionRepository.addUnit(to: p2, purchasePrice: 1200, in: context)
        let unitID = u.unitID
        try context.save()
        let before = try BackupService.makeBackup(context: context)   // 統合前のバックアップ

        try CatalogRepository.merge(p2, into: p1, in: context)
        try CollectionRepository.deleteUnit(u, in: context)
        try context.save()

        let s = try BackupService.restore(before, into: context)
        XCTAssertEqual(s.productsAdded, 0) // 統合済みの商品は作り直さない
        XCTAssertEqual(s.unitsAdded, 1)
        let products = try context.fetch(FetchDescriptor<Product>())
        XCTAssertEqual(products.count, 1)
        XCTAssertEqual(products.first?.units.first?.unitID, unitID)
        XCTAssertEqual(products.first?.productID, p1.productID)
    }

    func testCSVImportWithCRLF() throws {
        let csv = "product_number,name\r\nMGT00001,A\r\nMGT00002,B\r\n"
        let s = CatalogRepository.importCatalogCSV(csv, in: context)
        XCTAssertEqual(s.added, 2)
        XCTAssertNil(s.saveError)
    }
}
