// テスト用の道具（テストそのものではない）。iPhone アプリの SwiftData の代わりに、メモリ上で復元先を再現する。
import Foundation
import XCTest
@testable import MiniGTCore

/// メモリ上の復元先。insert は commit まで確定せず、rollback で全部取り消す（SwiftData の save / rollback と同じ考え方）。
/// 参照先がない個体・売却・欲しいはエラーにする。指定した回数目の insert や commit で失敗させることもできる。
final class InMemoryStore: RestoreTarget {
    struct UnitRecord: Equatable { var dto: BackupFile.UnitDTO; var productID: UUID }
    struct WishRecord: Equatable { var dto: BackupFile.WishDTO; var productID: UUID }
    struct Counts: Equatable { var products = 0, units = 0, sales = 0, wishes = 0 }

    enum StoreError: Error, Equatable { case injected(String), missingProduct, missingUnit, duplicate }

    private(set) var products: [UUID: BackupFile.ProductDTO] = [:]
    private(set) var units: [UUID: UnitRecord] = [:]
    private(set) var sales: [UUID: BackupFile.SaleDTO] = [:]
    private(set) var wishes: [UUID: WishRecord] = [:]   // productID で1件

    private var pProducts: [UUID: BackupFile.ProductDTO] = [:]
    private var pUnits: [UUID: UnitRecord] = [:]
    private var pSales: [UUID: BackupFile.SaleDTO] = [:]
    private var pWishes: [UUID: WishRecord] = [:]

    /// 何回目の insert で失敗させるか（1 始まり）
    var failOnInsert: Int?
    var failOnCommit = false
    private(set) var insertCalls = 0
    private(set) var rollbackCalls = 0

    var counts: Counts {
        Counts(products: products.count, units: units.count, sales: sales.count, wishes: wishes.count)
    }

    var hasPendingChanges: Bool {
        !(pProducts.isEmpty && pUnits.isEmpty && pSales.isEmpty && pWishes.isEmpty)
    }

    private func step(_ what: String) throws {
        insertCalls += 1
        if let n = failOnInsert, insertCalls == n { throw StoreError.injected("\(what) #\(n)") }
    }

    func insertProduct(_ product: BackupFile.ProductDTO) throws {
        try step("product")
        guard products[product.productID] == nil, pProducts[product.productID] == nil else { throw StoreError.duplicate }
        pProducts[product.productID] = product
    }

    func insertUnit(_ unit: BackupFile.UnitDTO, productID: UUID) throws {
        try step("unit")
        guard products[productID] != nil || pProducts[productID] != nil else { throw StoreError.missingProduct }
        guard units[unit.unitID] == nil, pUnits[unit.unitID] == nil else { throw StoreError.duplicate }
        pUnits[unit.unitID] = UnitRecord(dto: unit, productID: productID)
    }

    func insertSale(_ sale: BackupFile.SaleDTO) throws {
        try step("sale")
        guard let uid = sale.unitID, units[uid] != nil || pUnits[uid] != nil else { throw StoreError.missingUnit }
        guard sales[sale.saleID] == nil, pSales[sale.saleID] == nil else { throw StoreError.duplicate }
        pSales[sale.saleID] = sale
    }

    func insertWish(_ wish: BackupFile.WishDTO, productID: UUID) throws {
        try step("wish")
        guard products[productID] != nil || pProducts[productID] != nil else { throw StoreError.missingProduct }
        guard wishes[productID] == nil, pWishes[productID] == nil else { throw StoreError.duplicate }
        pWishes[productID] = WishRecord(dto: wish, productID: productID)
    }

    func commit() throws {
        if failOnCommit { throw StoreError.injected("commit") }
        products.merge(pProducts) { a, _ in a }
        units.merge(pUnits) { a, _ in a }
        sales.merge(pSales) { a, _ in a }
        wishes.merge(pWishes) { a, _ in a }
        clearPending()
    }

    func rollback() {
        rollbackCalls += 1
        clearPending()
    }

    private func clearPending() {
        pProducts = [:]; pUnits = [:]; pSales = [:]; pWishes = [:]
    }

    /// 個体ごとの売却の取消日時（有効な売却は nil）
    func saleHistory(ofUnit unitID: UUID) -> [Date?] {
        sales.values.filter { $0.unitID == unitID }.map { $0.cancelledAt }
    }

    func ownedCount(ofProduct productID: UUID) -> Int {
        let ids = units.values.filter { $0.productID == productID }.map { $0.dto.unitID }
        return SaleRules.ownedCount(unitSaleHistories: ids.map { saleHistory(ofUnit: $0) })
    }

    /// 復元計画づくりに渡す、今あるデータの要約
    func existingData() -> ExistingData {
        ExistingData(
            products: products.values.map {
                ExistingData.ProductEntry(productID: $0.productID, normalizedNumber: ProductNumber.normalize($0.productNumber),
                                          mergedProductIDs: $0.mergedProductIDs, hasWish: wishes[$0.productID] != nil)
            },
            unitIDs: Set(units.keys),
            soldUnitIDs: Set(units.keys.filter { SaleRules.isSold(saleCancelledAts: saleHistory(ofUnit: $0)) }),
            saleIDs: Set(sales.keys))
    }

    /// 読み込み → 計画 → 適用（アプリの BackupService.restore と同じ流れ）
    @discardableResult
    func restore(_ data: Data) throws -> RestoreSummary {
        let file = try BackupCodec.decode(data)
        let plan = RestorePlanner.plan(file, existing: existingData())
        return try RestoreRunner.run(plan, into: self)
    }
}

/// バックアップ用のデータを手早く作る
enum Fixtures {
    static let t = Date(timeIntervalSince1970: 1_800_000_000)

    static func product(_ number: String, id: UUID = UUID(), name: String? = nil, merged: [UUID] = []) -> BackupFile.ProductDTO {
        BackupFile.ProductDTO(productID: id, productNumber: number, jan: nil, name: name ?? "名前 \(number)", manufacturer: "日産",
                              carModel: "", color: "", series: "", isLBWK: false, steering: "unknown", status: "unverified",
                              catalogState: "provisional", scaleConfirmed: false, limitedInfo: nil, collabInfo: nil,
                              releaseDate: nil, imageURL: nil, imageSourceName: nil, imageSourceURL: nil, officialURL: nil,
                              sourceName: "手動入力", sourceURL: nil, lastVerifiedAt: nil, createdAt: t, remoteID: nil,
                              masterRevision: 0, masterUpdatedAt: nil, mergedProductIDs: merged, isFavorite: false)
    }

    static func unit(_ id: UUID = UUID(), product: UUID?, price: Int? = 1800) -> BackupFile.UnitDTO {
        BackupFile.UnitDTO(unitID: id, productID: product, purchasePrice: price, purchaseShipping: nil, purchasedAt: nil,
                           purchaseStore: "", condition: "sealed", storageLocation: "", memo: "", createdAt: t)
    }

    static func sale(_ id: UUID = UUID(), unit: UUID?, price: Int = 3000, fee: Int? = 300, shipping: Int? = 210,
                     cancelled: Date? = nil) -> BackupFile.SaleDTO {
        BackupFile.SaleDTO(saleID: id, unitID: unit, productIDSnapshot: nil, productNumberSnapshot: "", salePrice: price,
                           soldAt: t, channel: "メルカリ", fee: fee, shipping: shipping, memo: "", createdAt: t, cancelledAt: cancelled)
    }

    static func wish(product: UUID) -> BackupFile.WishDTO {
        BackupFile.WishDTO(productID: product, targetPrice: 1500, priority: 1, memo: "", createdAt: t)
    }

    static func file(products: [BackupFile.ProductDTO] = [], units: [BackupFile.UnitDTO] = [],
                     sales: [BackupFile.SaleDTO] = [], wishes: [BackupFile.WishDTO] = []) -> BackupFile {
        BackupFile(schemaVersion: "1.0.0", exportedAt: t, products: products, units: units, sales: sales, wishes: wishes)
    }

    static func data(_ f: BackupFile) throws -> Data { try BackupCodec.encode(f) }
}
