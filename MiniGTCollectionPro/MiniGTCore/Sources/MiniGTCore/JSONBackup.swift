import Foundation

/// 全データの JSON バックアップ形式（format 1）。
/// プロパティ名がそのまま JSON のキーになるので、名前を変えると過去のバックアップが読めなくなる。変えないこと。
public struct BackupFile: Codable, Equatable {
    public static let currentFormat = 1

    public struct ProductDTO: Codable, Equatable {
        public var productID: UUID
        public var productNumber: String
        public var jan: String?
        public var name, manufacturer, carModel, color, series: String
        public var isLBWK: Bool
        public var steering, status, catalogState: String
        public var scaleConfirmed: Bool
        public var limitedInfo, collabInfo: String?
        public var releaseDate: Date?
        public var imageURL, imageSourceName, imageSourceURL, officialURL: String?
        public var sourceName: String
        public var sourceURL: String?
        public var lastVerifiedAt: Date?
        public var createdAt: Date
        public var remoteID: String?
        public var masterRevision: Int
        public var masterUpdatedAt: Date?
        public var mergedProductIDs: [UUID]
        public var isFavorite: Bool

        public init(productID: UUID, productNumber: String, jan: String?, name: String, manufacturer: String,
                    carModel: String, color: String, series: String, isLBWK: Bool, steering: String,
                    status: String, catalogState: String, scaleConfirmed: Bool, limitedInfo: String?,
                    collabInfo: String?, releaseDate: Date?, imageURL: String?, imageSourceName: String?,
                    imageSourceURL: String?, officialURL: String?, sourceName: String, sourceURL: String?,
                    lastVerifiedAt: Date?, createdAt: Date, remoteID: String?, masterRevision: Int,
                    masterUpdatedAt: Date?, mergedProductIDs: [UUID], isFavorite: Bool) {
            self.productID = productID; self.productNumber = productNumber; self.jan = jan; self.name = name
            self.manufacturer = manufacturer; self.carModel = carModel; self.color = color; self.series = series
            self.isLBWK = isLBWK; self.steering = steering; self.status = status; self.catalogState = catalogState
            self.scaleConfirmed = scaleConfirmed; self.limitedInfo = limitedInfo; self.collabInfo = collabInfo
            self.releaseDate = releaseDate; self.imageURL = imageURL; self.imageSourceName = imageSourceName
            self.imageSourceURL = imageSourceURL; self.officialURL = officialURL; self.sourceName = sourceName
            self.sourceURL = sourceURL; self.lastVerifiedAt = lastVerifiedAt; self.createdAt = createdAt
            self.remoteID = remoteID; self.masterRevision = masterRevision; self.masterUpdatedAt = masterUpdatedAt
            self.mergedProductIDs = mergedProductIDs; self.isFavorite = isFavorite
        }
    }

    public struct UnitDTO: Codable, Equatable {
        public var unitID: UUID
        public var productID: UUID?
        public var purchasePrice, purchaseShipping: Int?
        public var purchasedAt: Date?
        public var purchaseStore, condition, storageLocation, memo: String
        public var createdAt: Date

        public init(unitID: UUID, productID: UUID?, purchasePrice: Int?, purchaseShipping: Int?, purchasedAt: Date?,
                    purchaseStore: String, condition: String, storageLocation: String, memo: String, createdAt: Date) {
            self.unitID = unitID; self.productID = productID; self.purchasePrice = purchasePrice
            self.purchaseShipping = purchaseShipping; self.purchasedAt = purchasedAt; self.purchaseStore = purchaseStore
            self.condition = condition; self.storageLocation = storageLocation; self.memo = memo; self.createdAt = createdAt
        }
    }

    public struct SaleDTO: Codable, Equatable {
        public var saleID: UUID
        public var unitID: UUID?
        public var productIDSnapshot: UUID?
        public var productNumberSnapshot: String
        public var salePrice: Int
        public var soldAt: Date
        public var channel: String
        public var fee, shipping: Int?
        public var memo: String
        public var createdAt: Date
        public var cancelledAt: Date?

        public init(saleID: UUID, unitID: UUID?, productIDSnapshot: UUID?, productNumberSnapshot: String,
                    salePrice: Int, soldAt: Date, channel: String, fee: Int?, shipping: Int?, memo: String,
                    createdAt: Date, cancelledAt: Date?) {
            self.saleID = saleID; self.unitID = unitID; self.productIDSnapshot = productIDSnapshot
            self.productNumberSnapshot = productNumberSnapshot; self.salePrice = salePrice; self.soldAt = soldAt
            self.channel = channel; self.fee = fee; self.shipping = shipping; self.memo = memo
            self.createdAt = createdAt; self.cancelledAt = cancelledAt
        }
    }

    public struct WishDTO: Codable, Equatable {
        public var productID: UUID
        public var targetPrice: Int?
        public var priority: Int
        public var memo: String
        public var createdAt: Date

        public init(productID: UUID, targetPrice: Int?, priority: Int, memo: String, createdAt: Date) {
            self.productID = productID; self.targetPrice = targetPrice; self.priority = priority
            self.memo = memo; self.createdAt = createdAt
        }
    }

    public var format: Int
    public var schemaVersion: String
    public var exportedAt: Date
    public var products: [ProductDTO]
    public var units: [UnitDTO]
    public var sales: [SaleDTO]
    public var wishes: [WishDTO]

    public init(format: Int = BackupFile.currentFormat, schemaVersion: String, exportedAt: Date,
                products: [ProductDTO], units: [UnitDTO], sales: [SaleDTO], wishes: [WishDTO]) {
        self.format = format; self.schemaVersion = schemaVersion; self.exportedAt = exportedAt
        self.products = products; self.units = units; self.sales = sales; self.wishes = wishes
    }
}

public enum BackupError: Error, Equatable, CustomStringConvertible {
    case unsupportedFormat(Int)
    case unreadable(String)

    public var description: String {
        switch self {
        case .unsupportedFormat(let f): return "このバックアップ形式（\(f)）には対応していません"
        case .unreadable(let detail): return "バックアップファイルを読み取れませんでした：\(detail)"
        }
    }
}

public enum BackupCodec {
    public static func encoder() -> JSONEncoder {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .iso8601
        e.outputFormatting = [.prettyPrinted, .sortedKeys]
        return e
    }

    public static func decoder() -> JSONDecoder {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return d
    }

    public static func encode(_ file: BackupFile) throws -> Data { try encoder().encode(file) }

    /// 読み込みと形式チェック。不正な JSON・必須項目の欠け・新しすぎる形式はここで止める（データには触らない）。
    public static func decode(_ data: Data) throws -> BackupFile {
        let file: BackupFile
        do {
            file = try decoder().decode(BackupFile.self, from: data)
        } catch {
            throw BackupError.unreadable(String(describing: error))
        }
        guard file.format >= 1, file.format <= BackupFile.currentFormat else {
            throw BackupError.unsupportedFormat(file.format)
        }
        return file
    }
}

public struct RestoreSummary: Equatable {
    public var productsAdded = 0, productsSkipped = 0
    public var unitsAdded = 0, unitsSkipped = 0
    public var salesAdded = 0, salesSkipped = 0
    public var wishesAdded = 0, wishesSkipped = 0
    /// 紐付け先の商品・個体が見つからず復元できなかった件数
    public var orphans = 0
    /// 既に売却中の個体に別の有効な売却があったなど、二重計上になるため戻さなかった件数
    public var conflicts = 0

    public init(productsAdded: Int = 0, productsSkipped: Int = 0, unitsAdded: Int = 0, unitsSkipped: Int = 0,
                salesAdded: Int = 0, salesSkipped: Int = 0, wishesAdded: Int = 0, wishesSkipped: Int = 0,
                orphans: Int = 0, conflicts: Int = 0) {
        self.productsAdded = productsAdded; self.productsSkipped = productsSkipped
        self.unitsAdded = unitsAdded; self.unitsSkipped = unitsSkipped
        self.salesAdded = salesAdded; self.salesSkipped = salesSkipped
        self.wishesAdded = wishesAdded; self.wishesSkipped = wishesSkipped
        self.orphans = orphans; self.conflicts = conflicts
    }
}

/// 端末に今あるデータの要約（復元の計画に必要な分だけ）
public struct ExistingData {
    public struct ProductEntry {
        public var productID: UUID
        public var normalizedNumber: String
        public var mergedProductIDs: [UUID]
        public var hasWish: Bool
        public init(productID: UUID, normalizedNumber: String, mergedProductIDs: [UUID], hasWish: Bool) {
            self.productID = productID; self.normalizedNumber = normalizedNumber
            self.mergedProductIDs = mergedProductIDs; self.hasWish = hasWish
        }
    }

    public var products: [ProductEntry]
    public var unitIDs: Set<UUID>
    /// 有効な売却がある（売却済みの）個体
    public var soldUnitIDs: Set<UUID>
    public var saleIDs: Set<UUID>

    public init(products: [ProductEntry] = [], unitIDs: Set<UUID> = [], soldUnitIDs: Set<UUID> = [], saleIDs: Set<UUID> = []) {
        self.products = products; self.unitIDs = unitIDs; self.soldUnitIDs = soldUnitIDs; self.saleIDs = saleIDs
    }
}

/// 復元の計画。何を足して何を飛ばすかを、データに触る前にすべて決める。
/// 計画づくりは失敗しない（読み込み・形式の失敗は decode で先に止まる）ので、適用は機械的に行える。
public struct RestorePlan: Equatable {
    /// 新しく作る商品（バックアップの内容そのまま）
    public var newProducts: [BackupFile.ProductDTO] = []
    /// バックアップ内の商品 ID（統合前の ID を含む）→ 端末で紐付ける商品の productID
    public var productTarget: [UUID: UUID] = [:]
    /// 新しく作る個体と、紐付ける商品の productID
    public var newUnits: [UnitPlacement] = []
    /// 新しく作る売却（unitID は端末の個体か newUnits の個体）
    public var newSales: [BackupFile.SaleDTO] = []
    /// 新しく作る欲しい❤️と、紐付ける商品の productID
    public var newWishes: [WishPlacement] = []
    public var summary = RestoreSummary()

    public struct UnitPlacement: Equatable {
        public var unit: BackupFile.UnitDTO
        public var productID: UUID
    }

    public struct WishPlacement: Equatable {
        public var wish: BackupFile.WishDTO
        public var productID: UUID
    }
}

public enum RestorePlanner {
    /// 追加だけの復元計画を作る。既存の商品・個体・売却・欲しいは上書きしない。
    /// - 商品：同じ productID（統合前の ID を含む）か同じ商品番号の商品があれば既存を使い、商品情報は変えない
    /// - 個体：同じ unitID があれば飛ばす。紐付け先の商品がなければ数えて飛ばす
    /// - 売却：同じ saleID は飛ばす。有効な売却がある個体に、別の有効な売却は戻さない（二重計上の防止）
    /// - 欲しい：紐付け先の商品に既にあれば飛ばす
    public static func plan(_ file: BackupFile, existing: ExistingData) -> RestorePlan {
        var plan = RestorePlan()
        var s = RestoreSummary()

        var target: [UUID: UUID] = [:]           // どの ID → どの商品 productID
        var byNumber: [String: UUID] = [:]
        var hasWish: Set<UUID> = []
        for p in existing.products {
            target[p.productID] = p.productID
            for old in p.mergedProductIDs where target[old] == nil { target[old] = p.productID }
            if byNumber[p.normalizedNumber] == nil { byNumber[p.normalizedNumber] = p.productID }
            if p.hasWish { hasWish.insert(p.productID) }
        }

        for dto in file.products {
            let resolved: UUID
            if let existingTarget = target[dto.productID] {
                resolved = existingTarget
                s.productsSkipped += 1
            } else {
                let key = ProductNumber.normalize(dto.productNumber)
                if let sameNumber = byNumber[key] {
                    resolved = sameNumber          // 商品情報は上書きせず、個人データだけ付け直す
                    s.productsSkipped += 1
                } else {
                    resolved = dto.productID
                    plan.newProducts.append(dto)
                    byNumber[key] = dto.productID
                    s.productsAdded += 1
                }
            }
            target[dto.productID] = resolved
            for old in dto.mergedProductIDs where target[old] == nil { target[old] = resolved }
        }

        var unitIDs = existing.unitIDs
        for dto in file.units {
            if unitIDs.contains(dto.unitID) { s.unitsSkipped += 1; continue }
            guard let pid = dto.productID, let resolved = target[pid] else { s.orphans += 1; continue }
            plan.newUnits.append(.init(unit: dto, productID: resolved))
            unitIDs.insert(dto.unitID)
            s.unitsAdded += 1
        }

        var saleIDs = existing.saleIDs
        var soldUnits = existing.soldUnitIDs
        // 取り消し済みの売却を先に戻すと、同じ個体の有効な売却の判定に影響しないので順番は問わない
        for dto in file.sales {
            if saleIDs.contains(dto.saleID) { s.salesSkipped += 1; continue }
            guard let uid = dto.unitID, unitIDs.contains(uid) else { s.orphans += 1; continue }
            let active = SaleRules.isActive(cancelledAt: dto.cancelledAt)
            if active && soldUnits.contains(uid) { s.conflicts += 1; continue }
            plan.newSales.append(dto)
            saleIDs.insert(dto.saleID)
            if active { soldUnits.insert(uid) }
            s.salesAdded += 1
        }

        for dto in file.wishes {
            guard let resolved = target[dto.productID] else { s.orphans += 1; continue }
            if hasWish.contains(resolved) { s.wishesSkipped += 1; continue }
            plan.newWishes.append(.init(wish: dto, productID: resolved))
            hasWish.insert(resolved)
            s.wishesAdded += 1
        }

        plan.productTarget = target
        plan.summary = s
        return plan
    }
}

/// 復元先（iPhone アプリでは SwiftData、テストではメモリ上の入れ物）。
/// 実装は、作ったものを commit まで確定させず、rollback で全部取り消せるようにする。
public protocol RestoreTarget: AnyObject {
    func insertProduct(_ product: BackupFile.ProductDTO) throws
    func insertUnit(_ unit: BackupFile.UnitDTO, productID: UUID) throws
    func insertSale(_ sale: BackupFile.SaleDTO) throws
    func insertWish(_ wish: BackupFile.WishDTO, productID: UUID) throws
    func commit() throws
    func rollback()
}

/// 復元計画を復元先に適用する手順。順番（商品 → 個体 → 売却 → 欲しい）と、失敗時に全部取り消す動きを
/// iPhone アプリとテストで共通にしている。
public enum RestoreRunner {
    @discardableResult
    public static func run(_ plan: RestorePlan, into target: RestoreTarget) throws -> RestoreSummary {
        do {
            for p in plan.newProducts { try target.insertProduct(p) }
            for u in plan.newUnits { try target.insertUnit(u.unit, productID: u.productID) }
            for s in plan.newSales { try target.insertSale(s) }
            for w in plan.newWishes { try target.insertWish(w.wish, productID: w.productID) }
            try target.commit()
            return plan.summary
        } catch {
            target.rollback()
            throw error
        }
    }
}
