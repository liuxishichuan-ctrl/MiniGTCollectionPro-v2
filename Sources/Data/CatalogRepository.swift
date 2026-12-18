import Foundation
import SwiftData
import MiniGTCore

/// 商品の登録・更新・統合・重複チェック。判定は MiniGTCore（Windows でもテストするロジック）に任せ、
/// ここでは SwiftData からの読み出しと書き込みだけを行う。
@MainActor
enum CatalogRepository {
    typealias Warning = RegistrationWarning

    enum RepoError: Error, CustomStringConvertible {
        case hasPersonalData(String)
        case sameProduct
        case mergeIncomplete

        var description: String {
            switch self {
            case .hasPersonalData(let n): return "\(n) には所有・欲しい・売却の記録があるため削除できません。重複なら「統合」を使ってください"
            case .sameProduct: return "同じ商品どうしは統合できません"
            case .mergeIncomplete: return "所有個体の付け替えを確認できなかったため、統合を中止しました（データは変更していません）"
            }
        }
    }

    // MARK: 読み出し

    static func find(normalizedNumber: String, in context: ModelContext) throws -> Product? {
        var d = FetchDescriptor<Product>(predicate: #Predicate { $0.normalizedNumber == normalizedNumber })
        d.fetchLimit = 1
        return try context.fetch(d).first
    }

    static func find(productID: UUID, in context: ModelContext) throws -> Product? {
        var d = FetchDescriptor<Product>(predicate: #Predicate { $0.productID == productID })
        d.fetchLimit = 1
        return try context.fetch(d).first
    }

    static func products(sharingJAN jan: String, in context: ModelContext) throws -> [Product] {
        let j: String? = jan
        return try context.fetch(FetchDescriptor<Product>(predicate: #Predicate { $0.jan == j }))
    }

    /// 判定に必要な既存商品（同じ正規化キー・同じ JAN）を集める
    private static func relatedRefs(for draft: ProductDraft, in context: ModelContext) throws -> [ProductRef] {
        var found: [Product] = []
        if let p = try find(normalizedNumber: ProductNumber.normalize(draft.productNumber), in: context) { found.append(p) }
        if let jan = draft.jan.flatMap({ try? JANCode.validate($0).get() }) {
            found += try products(sharingJAN: jan, in: context)
        }
        var seen = Set<UUID>()
        return found.filter { seen.insert($0.productID).inserted }.map(\.ref)
    }

    /// JAN が重複している商品のグループ（要確認一覧用）
    static func janDuplicateGroups(_ products: [Product]) -> [[Product]] {
        let byID = Dictionary(products.map { ($0.productID, $0) }, uniquingKeysWith: { a, _ in a })
        return ProductIdentity.janDuplicateGroups(products.map(\.ref)).map { $0.compactMap { byID[$0.productID] } }
    }

    // MARK: 登録・更新

    /// 商品番号の正規化キーが重複したら拒否。JAN の重複は拒否せず、仮登録にして警告を返す。
    @discardableResult
    static func insert(_ draft: ProductDraft, productID: UUID = UUID(), in context: ModelContext) throws -> (Product, [Warning]) {
        let decision = try RegistrationRules.evaluateInsert(draft, existing: relatedRefs(for: draft, in: context))
        let p = Product(draft: decision.draft, productID: productID)
        context.insert(p)
        return (p, decision.warnings)
    }

    /// 商品情報の修正。productID・所有・欲しい・売却の紐付けはそのまま。
    @discardableResult
    static func update(_ product: Product, with draft: ProductDraft, in context: ModelContext) throws -> [Warning] {
        let decision = try RegistrationRules.evaluateUpdate(productID: product.productID, draft,
                                                            existing: relatedRefs(for: draft, in: context))
        product.applyMaster(decision.draft)
        return decision.warnings
    }

    /// 仮登録・新商品候補を正式登録にする条件を確認してから昇格する。
    static func promote(_ product: Product, in context: ModelContext) throws {
        let others = try product.jan.map { try products(sharingJAN: $0, in: context) } ?? []
        let reasons = RegistrationRules.promotionBlockers(productID: product.productID, scaleConfirmed: product.scaleConfirmed,
                                                          jan: product.jan, existing: others.map(\.ref))
        guard reasons.isEmpty else { throw RegistrationError.candidateNotReady(reasons) }
        product.catalogState = .confirmed
    }

    /// 重複商品 `duplicate` を `target` に統合する。所有個体・売却・欲しい・お気に入りは target に移し、
    /// 何も捨てない。target のマスタ項目はそのまま（どちらを残すかはユーザーが選ぶ）。
    static func merge(_ duplicate: Product, into target: Product, in context: ModelContext) throws {
        guard duplicate.productID != target.productID else { throw RepoError.sameProduct }
        let moving = duplicate.units
        for unit in moving { unit.product = target }
        // 削除ルール（.nullify）で個体の紐付けが外れないよう、付け替えが済んだことを確かめてから消す
        guard duplicate.units.isEmpty, moving.allSatisfy({ $0.product?.productID == target.productID }) else {
            for unit in moving { unit.product = duplicate }
            throw RepoError.mergeIncomplete
        }
        if let wish = duplicate.wish {
            if let t = target.wish {
                let combined = MergeRules.combineWishes(
                    target: WishValues(targetPrice: t.targetPrice, priority: t.priority, memo: t.memo),
                    duplicate: WishValues(targetPrice: wish.targetPrice, priority: wish.priority, memo: wish.memo))
                t.targetPrice = combined.targetPrice
                t.priority = combined.priority
                t.memo = combined.memo
                context.delete(wish)
            } else {
                wish.product = target
            }
        }
        target.isFavorite = target.isFavorite || duplicate.isFavorite
        target.mergedProductIDs = MergeRules.mergedIDs(target: target.mergedProductIDs, duplicateID: duplicate.productID,
                                                       duplicateMerged: duplicate.mergedProductIDs)
        context.delete(duplicate)
    }

    /// 個人データが付いている商品は削除させない（統合を使う）
    static func delete(_ product: Product, in context: ModelContext) throws {
        if !product.units.isEmpty || product.wish != nil {
            throw RepoError.hasPersonalData(product.productNumber)
        }
        context.delete(product)
    }

    // MARK: CSV

    struct ImportSummary {
        var added = 0
        var skipped: [String] = []
        var warnings: [String] = []
        var errors: [CatalogCSV.RowError] = []
        /// 保存に失敗した場合のメッセージ（このとき追加分は取り消している）
        var saveError: String?
    }

    /// 既存商品は上書きしない（同じ productID または商品番号ならスキップ）。
    static func importCatalogCSV(_ text: String, in context: ModelContext) -> ImportSummary {
        let parsed = CatalogCSV.parse(text)
        var summary = ImportSummary(errors: parsed.errors)
        // 取り込み前に保存しておき、保存失敗時の rollback が取り込み以外の変更を巻き込まないようにする
        do { try context.save() } catch {
            summary.saveError = "取り込み前の保存に失敗したため、取り込みを中止しました：\(error)"
            return summary
        }
        for row in parsed.rows {
            do {
                if let pid = row.productID, try find(productID: pid, in: context) != nil {
                    summary.skipped.append("\(row.draft.productNumber)：登録済み（同じID）")
                    continue
                }
                let (_, warnings) = try insert(row.draft, productID: row.productID ?? UUID(), in: context)
                summary.added += 1
                summary.warnings += warnings.map { "\(row.draft.productNumber)：\($0)" }
            } catch {
                summary.skipped.append("\(row.draft.productNumber)：\(error)")
            }
        }
        do {
            try context.save()
        } catch {
            context.rollback()
            summary.added = 0
            summary.saveError = "保存に失敗したため、今回の取り込みを取り消しました：\(error)"
        }
        return summary
    }

    static func exportCatalogCSV(_ products: [Product]) -> String {
        var lines = [CSV.line(CatalogCSV.header)]
        for p in products.sorted(by: { $0.normalizedNumber < $1.normalizedNumber }) {
            lines.append(CSV.line([
                p.productNumber, p.jan ?? "", p.name, p.manufacturer, p.carModel, p.color, p.series,
                p.isLBWK ? "1" : "0", p.steering.rawValue, p.status.rawValue, p.catalogState.rawValue,
                p.scaleConfirmed ? "1" : "0", CatalogCSV.string(p.releaseDate),
                p.limitedInfo ?? "", p.collabInfo ?? "", p.imageURL ?? "", p.imageSourceName ?? "",
                p.imageSourceURL ?? "", p.officialURL ?? "", p.sourceName, p.sourceURL ?? "",
                CatalogCSV.string(p.lastVerifiedAt), p.productID.uuidString,
            ]))
        }
        return lines.joined(separator: "\n") + "\n"
    }

    /// 購入履歴（売却済みの個体も含む）
    static func exportUnitsCSV(_ units: [OwnedUnit]) -> String {
        var lines = [CSV.line(["unit_id", "product_id", "product_number", "name", "purchase_price", "purchase_shipping",
                               "purchased_at", "purchase_store", "condition", "storage_location", "memo", "sold"])]
        for u in units.sorted(by: { $0.createdAt < $1.createdAt }) {
            lines.append(CSV.line([
                u.unitID.uuidString, u.product?.productID.uuidString ?? "", u.product?.productNumber ?? "",
                u.product?.name ?? "", u.purchasePrice.map(String.init) ?? "", u.purchaseShipping.map(String.init) ?? "",
                CatalogCSV.string(u.purchasedAt), u.purchaseStore, u.condition.rawValue, u.storageLocation, u.memo,
                u.isSold ? "1" : "0",
            ]))
        }
        return lines.joined(separator: "\n") + "\n"
    }

    /// 売却履歴（取り消したものも含む）
    static func exportSalesCSV(_ sales: [SaleRecord]) -> String {
        var lines = [CSV.line(["sale_id", "unit_id", "product_number", "sale_price", "sold_at", "channel", "fee",
                               "shipping", "profit", "memo", "cancelled_at"])]
        for s in sales.sorted(by: { $0.soldAt < $1.soldAt }) {
            lines.append(CSV.line([
                s.saleID.uuidString, s.unit?.unitID.uuidString ?? "", s.productNumberSnapshot, String(s.salePrice),
                CatalogCSV.string(s.soldAt), s.channel, s.fee.map(String.init) ?? "", s.shipping.map(String.init) ?? "",
                s.profit.map(String.init) ?? "", s.memo, CatalogCSV.string(s.cancelledAt),
            ]))
        }
        return lines.joined(separator: "\n") + "\n"
    }
}

/// 所有個体・売却・欲しい・検索履歴の操作（売却のルールは MiniGTCore.SaleRules）
@MainActor
enum CollectionRepository {
    typealias UnitError = SaleError

    static func sell(_ unit: OwnedUnit, price: Int, soldAt: Date, channel: String,
                     fee: Int?, shipping: Int?, memo: String, in context: ModelContext) throws -> SaleRecord {
        try SaleRules.checkCanSell(saleCancelledAts: unit.sales.map(\.cancelledAt))
        let sale = SaleRecord(unit: unit, salePrice: price, soldAt: soldAt, channel: channel,
                              fee: fee, shipping: shipping, memo: memo)
        context.insert(sale)
        sale.unit = unit
        return sale
    }

    /// 所有個体を1つ追加する（insert してから関連を張る）
    @discardableResult
    static func addUnit(to product: Product, purchasePrice: Int? = nil, purchaseShipping: Int? = nil,
                        purchasedAt: Date? = nil, purchaseStore: String = "", condition: UnitCondition = .unknown,
                        storageLocation: String = "", memo: String = "", unitID: UUID = UUID(), now: Date = .now,
                        in context: ModelContext) -> OwnedUnit {
        let u = OwnedUnit(purchasePrice: purchasePrice, purchaseShipping: purchaseShipping, purchasedAt: purchasedAt,
                          purchaseStore: purchaseStore, condition: condition, storageLocation: storageLocation,
                          memo: memo, unitID: unitID, now: now)
        context.insert(u)
        u.product = product
        return u
    }

    /// 売却の取り消し。記録は消さず cancelledAt を付ける（個体は所有に戻る）。2回目以降は何も変えない
    static func cancelSale(_ sale: SaleRecord) {
        sale.cancelledAt = SaleRules.cancelledAt(current: sale.cancelledAt, now: .now)
    }

    /// 誤登録の個体を消す。売却履歴がある個体は消さない
    static func deleteUnit(_ unit: OwnedUnit, in context: ModelContext) throws {
        try SaleRules.checkCanDeleteUnit(saleCount: unit.sales.count)
        context.delete(unit)
    }

    static func toggleWish(_ product: Product, in context: ModelContext) {
        if let w = product.wish {
            context.delete(w)
            product.wish = nil
        } else {
            let w = WishItem()
            context.insert(w)
            w.product = product
        }
    }

    static func recordSearch(_ query: String, in context: ModelContext) {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        let existing = (try? context.fetch(FetchDescriptor<SearchHistoryEntry>(predicate: #Predicate { $0.query == q }))) ?? []
        if let e = existing.first { e.searchedAt = .now } else { context.insert(SearchHistoryEntry(query: q)) }
        // 最新50件だけ残す
        var d = FetchDescriptor<SearchHistoryEntry>(sortBy: [SortDescriptor(\.searchedAt, order: .reverse)])
        d.fetchOffset = 50
        for old in (try? context.fetch(d)) ?? [] { context.delete(old) }
    }
}

extension Product {
    var ref: ProductRef {
        ProductRef(productID: productID, productNumber: productNumber, normalizedNumber: normalizedNumber, jan: jan)
    }

    var searchable: SearchableProduct {
        SearchableProduct(key: normalizedNumber, productNumber: productNumber, jan: jan, name: name,
                          carModel: carModel, color: color, manufacturer: manufacturer, id: productID)
    }

    var statsInput: StatsInput {
        StatsInput.make(key: normalizedNumber, series: series, isLBWK: isLBWK, state: catalogState,
                        units: units.map { UnitValues(purchasePrice: $0.purchasePrice, purchaseShipping: $0.purchaseShipping,
                                                      isSold: $0.isSold) },
                        isWished: isWished)
    }

    var draft: ProductDraft {
        ProductDraft(productNumber: productNumber, jan: jan, name: name, manufacturer: manufacturer,
                     carModel: carModel, color: color, series: series, isLBWK: isLBWK, steering: steering,
                     status: status, catalogState: catalogState, scaleConfirmed: scaleConfirmed,
                     limitedInfo: limitedInfo, collabInfo: collabInfo, releaseDate: releaseDate,
                     imageURL: imageURL, imageSourceName: imageSourceName, imageSourceURL: imageSourceURL,
                     officialURL: officialURL, sourceName: sourceName, sourceURL: sourceURL,
                     lastVerifiedAt: lastVerifiedAt)
    }
}
