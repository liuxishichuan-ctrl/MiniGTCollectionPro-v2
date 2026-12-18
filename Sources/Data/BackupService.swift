import Foundation
import SwiftData
import MiniGTCore

/// 全データの JSON バックアップと復元。形式（BackupFile）と復元の計画（RestorePlanner）は MiniGTCore にあり、
/// Windows でもテストしている。ここでは SwiftData との読み書きだけを行う。
/// 復元は「足すだけ」：既存データを消したり上書きしたりしない。
@MainActor
enum BackupService {
    typealias RestoreSummary = MiniGTCore.RestoreSummary

    static func makeBackup(context: ModelContext) throws -> Data {
        let products = try context.fetch(FetchDescriptor<Product>())
        let units = try context.fetch(FetchDescriptor<OwnedUnit>())
        let sales = try context.fetch(FetchDescriptor<SaleRecord>())
        let wishes = try context.fetch(FetchDescriptor<WishItem>())

        var productDTOs: [BackupFile.ProductDTO] = []
        for p in products {
            productDTOs.append(BackupFile.ProductDTO(
                productID: p.productID, productNumber: p.productNumber, jan: p.jan, name: p.name,
                manufacturer: p.manufacturer, carModel: p.carModel, color: p.color, series: p.series,
                isLBWK: p.isLBWK, steering: p.steeringRaw, status: p.statusRaw,
                catalogState: p.catalogStateRaw, scaleConfirmed: p.scaleConfirmed,
                limitedInfo: p.limitedInfo, collabInfo: p.collabInfo, releaseDate: p.releaseDate,
                imageURL: p.imageURL, imageSourceName: p.imageSourceName, imageSourceURL: p.imageSourceURL,
                officialURL: p.officialURL, sourceName: p.sourceName, sourceURL: p.sourceURL,
                lastVerifiedAt: p.lastVerifiedAt, createdAt: p.createdAt, remoteID: p.remoteID,
                masterRevision: p.masterRevision, masterUpdatedAt: p.masterUpdatedAt,
                mergedProductIDs: p.mergedProductIDs, isFavorite: p.isFavorite))
        }
        var unitDTOs: [BackupFile.UnitDTO] = []
        for u in units {
            unitDTOs.append(BackupFile.UnitDTO(
                unitID: u.unitID, productID: u.product?.productID, purchasePrice: u.purchasePrice,
                purchaseShipping: u.purchaseShipping, purchasedAt: u.purchasedAt,
                purchaseStore: u.purchaseStore, condition: u.conditionRaw,
                storageLocation: u.storageLocation, memo: u.memo, createdAt: u.createdAt))
        }
        var saleDTOs: [BackupFile.SaleDTO] = []
        for s in sales {
            saleDTOs.append(BackupFile.SaleDTO(
                saleID: s.saleID, unitID: s.unit?.unitID, productIDSnapshot: s.productIDSnapshot,
                productNumberSnapshot: s.productNumberSnapshot, salePrice: s.salePrice, soldAt: s.soldAt,
                channel: s.channel, fee: s.fee, shipping: s.shipping, memo: s.memo,
                createdAt: s.createdAt, cancelledAt: s.cancelledAt))
        }
        var wishDTOs: [BackupFile.WishDTO] = []
        for w in wishes {
            guard let p = w.product else { continue }
            wishDTOs.append(BackupFile.WishDTO(productID: p.productID, targetPrice: w.targetPrice,
                                               priority: w.priority, memo: w.memo, createdAt: w.createdAt))
        }

        let v = SchemaV1.versionIdentifier
        let file = BackupFile(schemaVersion: "\(v.major).\(v.minor).\(v.patch)", exportedAt: .now,
                              products: productDTOs, units: unitDTOs, sales: saleDTOs, wishes: wishDTOs)
        return try BackupCodec.encode(file)
    }

    /// 復元は追加のみ。途中で失敗したら、この復元で加えた変更だけを取り消す（それまでの変更は先に保存しておく）。
    /// 計画（RestorePlanner）と適用の手順・失敗時の取り消し（RestoreRunner）は MiniGTCore と共通。
    static func restore(_ data: Data, into context: ModelContext) throws -> RestoreSummary {
        // 読み込み・形式チェックはストアに触る前に行う（不正な JSON なら何も変わらない）
        let file = try BackupCodec.decode(data)

        // 復元前に保存し、失敗時の rollback がユーザーの未保存の操作を巻き込まないようにする
        try context.save()
        let products = try context.fetch(FetchDescriptor<Product>())
        let units = try context.fetch(FetchDescriptor<OwnedUnit>())
        let sales = try context.fetch(FetchDescriptor<SaleRecord>())
        let existing = ExistingData(
            products: products.map {
                ExistingData.ProductEntry(productID: $0.productID, normalizedNumber: $0.normalizedNumber,
                                          mergedProductIDs: $0.mergedProductIDs, hasWish: $0.wish != nil)
            },
            unitIDs: Set(units.map(\.unitID)),
            soldUnitIDs: Set(units.filter(\.isSold).map(\.unitID)),
            saleIDs: Set(sales.map(\.saleID)))
        let plan = RestorePlanner.plan(file, existing: existing)
        let target = SwiftDataRestoreTarget(context: context, products: products, units: units)
        return try RestoreRunner.run(plan, into: target)
    }
}

/// 復元先としての SwiftData。commit で保存、rollback で未保存の変更を取り消す。
/// 判定は済んでいる計画をそのまま作って紐付けるだけ。
final class SwiftDataRestoreTarget: RestoreTarget {
    private let context: ModelContext
    private var productByID: [UUID: Product]
    private var unitByID: [UUID: OwnedUnit]

    init(context: ModelContext, products: [Product], units: [OwnedUnit]) {
        self.context = context
        self.productByID = Dictionary(products.map { ($0.productID, $0) }, uniquingKeysWith: { a, _ in a })
        self.unitByID = Dictionary(units.map { ($0.unitID, $0) }, uniquingKeysWith: { a, _ in a })
    }

    /// 計画と端末のデータが食い違った場合（通常は起きない）。このとき復元全体を取り消す
    enum ApplyError: Error, CustomStringConvertible {
        case missingProduct, missingUnit
        var description: String {
            switch self {
            case .missingProduct: return "復元先の商品が見つかりませんでした。復元を取り消しました"
            case .missingUnit: return "復元先の個体が見つかりませんでした。復元を取り消しました"
            }
        }
    }

    func insertProduct(_ dto: BackupFile.ProductDTO) throws {
        var d = ProductDraft()
        d.productNumber = dto.productNumber; d.jan = dto.jan; d.name = dto.name
        d.manufacturer = dto.manufacturer; d.carModel = dto.carModel; d.color = dto.color; d.series = dto.series
        d.isLBWK = dto.isLBWK; d.steering = SteeringSide(rawValue: dto.steering) ?? .unknown
        d.status = ProductStatus(rawValue: dto.status) ?? .unverified
        d.catalogState = CatalogState(rawValue: dto.catalogState) ?? .provisional
        d.scaleConfirmed = dto.scaleConfirmed; d.limitedInfo = dto.limitedInfo; d.collabInfo = dto.collabInfo
        d.releaseDate = dto.releaseDate; d.imageURL = dto.imageURL; d.imageSourceName = dto.imageSourceName
        d.imageSourceURL = dto.imageSourceURL; d.officialURL = dto.officialURL; d.sourceName = dto.sourceName
        d.sourceURL = dto.sourceURL; d.lastVerifiedAt = dto.lastVerifiedAt
        // バックアップ内の値は検証せずそのまま戻す（過去に保存できた値を落とさないため）
        let p = Product(draft: d, productID: dto.productID, now: dto.createdAt)
        p.remoteID = dto.remoteID; p.masterRevision = dto.masterRevision
        p.masterUpdatedAt = dto.masterUpdatedAt; p.mergedProductIDs = dto.mergedProductIDs
        p.isFavorite = dto.isFavorite
        context.insert(p)
        productByID[dto.productID] = p
    }

    func insertUnit(_ dto: BackupFile.UnitDTO, productID: UUID) throws {
        guard let product = productByID[productID] else { throw ApplyError.missingProduct }
        let u = OwnedUnit(purchasePrice: dto.purchasePrice, purchaseShipping: dto.purchaseShipping,
                          purchasedAt: dto.purchasedAt, purchaseStore: dto.purchaseStore,
                          condition: UnitCondition(rawValue: dto.condition) ?? .unknown,
                          storageLocation: dto.storageLocation, memo: dto.memo, unitID: dto.unitID, now: dto.createdAt)
        context.insert(u)
        u.product = product
        unitByID[dto.unitID] = u
    }

    func insertSale(_ dto: BackupFile.SaleDTO) throws {
        guard let uid = dto.unitID, let unit = unitByID[uid] else { throw ApplyError.missingUnit }
        let sale = SaleRecord(unit: unit, salePrice: dto.salePrice, soldAt: dto.soldAt, channel: dto.channel,
                              fee: dto.fee, shipping: dto.shipping, memo: dto.memo, saleID: dto.saleID, now: dto.createdAt)
        sale.productIDSnapshot = dto.productIDSnapshot
        sale.productNumberSnapshot = dto.productNumberSnapshot
        sale.cancelledAt = dto.cancelledAt
        context.insert(sale)
        sale.unit = unit
    }

    func insertWish(_ dto: BackupFile.WishDTO, productID: UUID) throws {
        guard let product = productByID[productID] else { throw ApplyError.missingProduct }
        let w = WishItem(targetPrice: dto.targetPrice, priority: dto.priority, memo: dto.memo, now: dto.createdAt)
        context.insert(w)
        w.product = product
    }

    func commit() throws { try context.save() }
    func rollback() { context.rollback() }
}

/// 起動時、ストアを開く前にデータベースファイルを丸ごとコピーしておく（スキーマ移行の失敗に備える）。
/// ビルド番号が変わったときだけ取り、最新5世代を残す。コピーと世代管理は MiniGTCore.FileSnapshot。
enum StoreSnapshot {
    static var storeURL: URL {
        URL.applicationSupportDirectory.appending(path: "MiniGTCollectionPro.store")
    }

    static var snapshotDirectory: URL {
        URL.applicationSupportDirectory.appending(path: "StoreSnapshots", directoryHint: .isDirectory)
    }

    static let markerKey = "lastSnapshotVersion"

    static func takeIfNeeded(appVersion: String, keep: Int = 5) {
        guard FileManager.default.fileExists(atPath: storeURL.path()) else { return }
        guard UserDefaults.standard.string(forKey: markerKey) != appVersion else { return }
        do {
            try FileSnapshot.take(store: storeURL, into: snapshotDirectory, label: "v\(appVersion)", now: .now)
            UserDefaults.standard.set(appVersion, forKey: markerKey)
            try FileSnapshot.rotate(snapshotDirectory, keep: keep)
        } catch {
            // スナップショットに失敗しても起動は続ける（元のデータは触っていない）
            print("StoreSnapshot failed: \(error)")
        }
    }
}
