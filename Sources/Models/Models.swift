import Foundation
import SwiftData
import MiniGTCore

// スキーマはバージョン管理する。モデルを変えるときは SchemaV1 を書き換えず、
// SchemaV2 を追加して AppMigrationPlan に移行ステージを足すこと（MIGRATION.md 参照）。

enum SchemaV1: VersionedSchema {
    static let versionIdentifier = Schema.Version(1, 0, 0)
    static var models: [any PersistentModel.Type] {
        [Product.self, OwnedUnit.self, SaleRecord.self, WishItem.self, SearchHistoryEntry.self]
    }
}

enum AppMigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] { [SchemaV1.self] }
    static var stages: [MigrationStage] { [] }
}

typealias Product = SchemaV1.Product
typealias OwnedUnit = SchemaV1.OwnedUnit
typealias SaleRecord = SchemaV1.SaleRecord
typealias WishItem = SchemaV1.WishItem
typealias SearchHistoryEntry = SchemaV1.SearchHistoryEntry

extension SchemaV1 {

    // MARK: - 商品マスタ

    /// 商品マスタ。マスタ項目はバックエンドを正とし、同期では masterFields だけを書き換える。
    /// 所有・欲しい・売却などの個人データは別モデルに持ち、商品の更新で上書きされない。
    @Model
    final class Product {
        /// 不変の識別子。商品番号が修正されても変わらない。所有データとの紐付けはこれ経由。
        @Attribute(.unique) var productID: UUID
        /// 表示用の商品番号（例: MGT01335-R）
        var productNumber: String
        /// 照合用キー（例: MGT01335R）。-L / -R などのバリエーションは別キーになる。
        /// 一意性は CatalogRepository が登録前に確認する（.unique の黙った上書きを避けるため付けない）
        var normalizedNumber: String
        /// JAN。一意制約は付けない（重複時は仮登録にして要確認扱い）
        var jan: String?
        var name: String
        var manufacturer: String
        var carModel: String
        var color: String
        var series: String
        var isLBWK: Bool
        var steeringRaw: String
        var statusRaw: String
        var catalogStateRaw: String
        /// 1/64 であることを確認済みか（新商品候補を正式登録する条件）
        var scaleConfirmed: Bool
        var limitedInfo: String?
        var collabInfo: String?
        var releaseDate: Date?
        var imageURL: String?
        var imageSourceName: String?
        var imageSourceURL: String?
        var officialURL: String?
        /// 商品情報の出典（公式・手動入力・CSV など）。店舗の価格・在庫の出典はここに入れない
        var sourceName: String
        var sourceURL: String?
        var lastVerifiedAt: Date?
        var createdAt: Date

        // 同期用（Phase 4 で使用）
        var remoteID: String?
        var masterRevision: Int
        var masterUpdatedAt: Date?
        /// 統合で吸収した商品の productID。バックエンド側の ID 対応づけに使う
        var mergedProductIDs: [UUID]

        // 個人データ（マスタ同期では触らない）
        var isFavorite: Bool

        @Relationship(deleteRule: .nullify, inverse: \OwnedUnit.product)
        var units: [OwnedUnit] = []

        @Relationship(deleteRule: .nullify, inverse: \WishItem.product)
        var wish: WishItem?

        init(draft: ProductDraft, productID: UUID = UUID(), now: Date = .now) {
            self.productID = productID
            productNumber = draft.productNumber.trimmingCharacters(in: .whitespaces)
            normalizedNumber = ProductNumber.normalize(draft.productNumber)
            jan = draft.jan
            name = draft.name
            manufacturer = draft.manufacturer
            carModel = draft.carModel
            color = draft.color
            series = draft.series
            isLBWK = draft.isLBWK
            steeringRaw = draft.steering.rawValue
            statusRaw = draft.status.rawValue
            catalogStateRaw = draft.catalogState.rawValue
            scaleConfirmed = draft.scaleConfirmed
            limitedInfo = draft.limitedInfo
            collabInfo = draft.collabInfo
            releaseDate = draft.releaseDate
            imageURL = draft.imageURL
            imageSourceName = draft.imageSourceName
            imageSourceURL = draft.imageSourceURL
            officialURL = draft.officialURL
            sourceName = draft.sourceName
            sourceURL = draft.sourceURL
            lastVerifiedAt = draft.lastVerifiedAt
            createdAt = now
            remoteID = nil
            masterRevision = 0
            masterUpdatedAt = nil
            mergedProductIDs = []
            isFavorite = false
        }

        var status: ProductStatus {
            get { ProductStatus(rawValue: statusRaw) ?? .unverified }
            set { statusRaw = newValue.rawValue }
        }

        var steering: SteeringSide {
            get { SteeringSide(rawValue: steeringRaw) ?? .unknown }
            set { steeringRaw = newValue.rawValue }
        }

        var catalogState: CatalogState {
            get { CatalogState(rawValue: catalogStateRaw) ?? .provisional }
            set { catalogStateRaw = newValue.rawValue }
        }

        /// 売却していない個体
        var ownedUnits: [OwnedUnit] { units.filter { !$0.isSold } }
        var ownedCount: Int { ownedUnits.count }
        var isOwned: Bool { ownedCount > 0 }
        var isWished: Bool { wish != nil }

        /// マスタ項目だけを書き換える（個人データ・productID・同期メタは触らない）
        func applyMaster(_ d: ProductDraft) {
            productNumber = d.productNumber.trimmingCharacters(in: .whitespaces)
            normalizedNumber = ProductNumber.normalize(d.productNumber)
            jan = d.jan
            name = d.name
            manufacturer = d.manufacturer
            carModel = d.carModel
            color = d.color
            series = d.series
            isLBWK = d.isLBWK
            steering = d.steering
            status = d.status
            catalogState = d.catalogState
            scaleConfirmed = d.scaleConfirmed
            limitedInfo = d.limitedInfo
            collabInfo = d.collabInfo
            releaseDate = d.releaseDate
            imageURL = d.imageURL
            imageSourceName = d.imageSourceName
            imageSourceURL = d.imageSourceURL
            officialURL = d.officialURL
            sourceName = d.sourceName
            sourceURL = d.sourceURL
            lastVerifiedAt = d.lastVerifiedAt
        }
    }

    // MARK: - 所有個体

    /// 実物1個 = 1レコード。同じ商品を3個持っていれば3レコード。
    @Model
    final class OwnedUnit {
        @Attribute(.unique) var unitID: UUID
        var product: Product?
        /// 購入価格（円）。不明なら nil（0円とは区別する）
        var purchasePrice: Int?
        /// 購入時の送料（円）。不明なら nil
        var purchaseShipping: Int?
        var purchasedAt: Date?
        var purchaseStore: String
        var conditionRaw: String
        var storageLocation: String
        var memo: String
        var createdAt: Date

        @Relationship(deleteRule: .nullify, inverse: \SaleRecord.unit)
        var sales: [SaleRecord] = []

        /// 関連（product）は context に insert した後で CollectionRepository.addUnit が設定する
        init(purchasePrice: Int? = nil, purchaseShipping: Int? = nil,
             purchasedAt: Date? = nil, purchaseStore: String = "", condition: UnitCondition = .unknown,
             storageLocation: String = "", memo: String = "", unitID: UUID = UUID(), now: Date = .now) {
            self.unitID = unitID
            self.purchasePrice = purchasePrice
            self.purchaseShipping = purchaseShipping
            self.purchasedAt = purchasedAt
            self.purchaseStore = purchaseStore
            self.conditionRaw = condition.rawValue
            self.storageLocation = storageLocation
            self.memo = memo
            self.createdAt = now
        }

        var condition: UnitCondition {
            get { UnitCondition(rawValue: conditionRaw) ?? .unknown }
            set { conditionRaw = newValue.rawValue }
        }

        /// 取り消されていない売却記録（判定は MiniGTCore.SaleRules）
        var activeSale: SaleRecord? { sales.first { SaleRules.isActive(cancelledAt: $0.cancelledAt) } }
        var isSold: Bool { SaleRules.isSold(saleCancelledAts: sales.map(\.cancelledAt)) }
    }

    // MARK: - 売却記録（削除しない。取り消しは cancelledAt で記録）

    @Model
    final class SaleRecord {
        @Attribute(.unique) var saleID: UUID
        var unit: OwnedUnit?
        /// 個体が消えても履歴が読めるよう、売却時点の商品情報を控えておく
        var productIDSnapshot: UUID?
        var productNumberSnapshot: String
        var salePrice: Int
        var soldAt: Date
        var channel: String
        /// 販売手数料（円）。不明なら nil
        var fee: Int?
        /// 発送時の送料（円）。不明なら nil
        var shipping: Int?
        var memo: String
        var createdAt: Date
        var cancelledAt: Date?

        init(unit: OwnedUnit, salePrice: Int, soldAt: Date, channel: String,
             fee: Int?, shipping: Int?, memo: String = "", saleID: UUID = UUID(), now: Date = .now) {
            self.saleID = saleID
            // unit との関連は insert 後に CollectionRepository.sell が設定する
            self.productIDSnapshot = unit.product?.productID
            self.productNumberSnapshot = unit.product?.productNumber ?? ""
            self.salePrice = salePrice
            self.soldAt = soldAt
            self.channel = channel
            self.fee = fee
            self.shipping = shipping
            self.memo = memo
            self.createdAt = now
            self.cancelledAt = nil
        }

        /// 利益 = 売却価格 − 購入価格 − 販売手数料 − 送料。どれかが不明なら nil
        var profit: Int? {
            ProfitCalculator.profit(salePrice: salePrice, purchasePrice: unit?.purchasePrice,
                                    fee: fee, shipping: shipping)
        }
    }

    // MARK: - 欲しい❤️（所有とは独立）

    @Model
    final class WishItem {
        var product: Product?
        var targetPrice: Int?
        /// 1（高）〜 3（低）
        var priority: Int
        var memo: String
        var createdAt: Date

        init(targetPrice: Int? = nil, priority: Int = 2, memo: String = "", now: Date = .now) {
            self.targetPrice = targetPrice
            self.priority = priority
            self.memo = memo
            self.createdAt = now
        }
    }

    // MARK: - 検索履歴

    @Model
    final class SearchHistoryEntry {
        var query: String
        var searchedAt: Date

        init(query: String, searchedAt: Date = .now) {
            self.query = query
            self.searchedAt = searchedAt
        }
    }
}
