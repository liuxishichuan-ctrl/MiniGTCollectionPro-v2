import Foundation

public enum ProfitCalculator {
    /// 利益 = 売却価格 − 購入価格 − 販売手数料 − 送料。不明な値が1つでもあれば nil（0円扱いしない）
    public static func profit(salePrice: Int, purchasePrice: Int?, fee: Int?, shipping: Int?) -> Int? {
        guard let purchasePrice, let fee, let shipping else { return nil }
        return salePrice - purchasePrice - fee - shipping
    }
}

public enum SaleError: Error, Equatable, CustomStringConvertible {
    case alreadySold
    case hasSaleHistory

    public var description: String {
        switch self {
        case .alreadySold: return "この個体は売却済みです"
        case .hasSaleHistory: return "売却履歴がある個体は削除できません（履歴を残すため）"
        }
    }
}

/// 売却記録のルール。売却記録は消さず、取り消しは日時を付けるだけ。
public enum SaleRules {
    /// 取り消されていない売却か
    public static func isActive(cancelledAt: Date?) -> Bool { cancelledAt == nil }

    /// 有効な売却がある個体か（＝売却済み）
    public static func isSold(saleCancelledAts: [Date?]) -> Bool {
        saleCancelledAts.contains { isActive(cancelledAt: $0) }
    }

    /// 新しい売却を記録してよいか。有効な売却が既にあれば二重計上になるので不可。
    public static func checkCanSell(saleCancelledAts: [Date?]) throws {
        if isSold(saleCancelledAts: saleCancelledAts) { throw SaleError.alreadySold }
    }

    /// 取り消し日時。既に取り消してあれば元の日時のまま（何度押しても変わらない）
    public static func cancelledAt(current: Date?, now: Date) -> Date {
        current ?? now
    }

    /// 個体の記録を消してよいか。売却履歴（取り消し済みを含む）がある個体は消さない。
    public static func checkCanDeleteUnit(saleCount: Int) throws {
        if saleCount > 0 { throw SaleError.hasSaleHistory }
    }

    /// 所有数 = 有効な売却がない個体の数
    public static func ownedCount(unitSaleHistories: [[Date?]]) -> Int {
        unitSaleHistories.filter { !isSold(saleCancelledAts: $0) }.count
    }

    /// 有効な売却の確定利益の合計と、利益が確定しない件数
    public static func profitTotal(_ sales: [(cancelledAt: Date?, profit: Int?)]) -> (total: Int, undetermined: Int) {
        var total = 0, undetermined = 0
        for s in sales where isActive(cancelledAt: s.cancelledAt) {
            if let p = s.profit { total += p } else { undetermined += 1 }
        }
        return (total, undetermined)
    }
}

/// 欲しい❤️の値（統合の計算用）
public struct WishValues: Equatable {
    public var targetPrice: Int?
    public var priority: Int
    public var memo: String
    public init(targetPrice: Int?, priority: Int, memo: String) {
        self.targetPrice = targetPrice
        self.priority = priority
        self.memo = memo
    }
}

/// 重複商品の統合ルール。何も捨てずに統合先へまとめる。
public enum MergeRules {
    /// 両方に欲しい❤️がある場合：優先度は高い方（数字が小さい方）、希望価格は低い方、メモはつなげる
    public static func combineWishes(target: WishValues, duplicate: WishValues) -> WishValues {
        let price: Int?
        switch (target.targetPrice, duplicate.targetPrice) {
        case let (a?, b?): price = min(a, b)
        case let (a?, nil): price = a
        case let (nil, b?): price = b
        case (nil, nil): price = nil
        }
        let memo = [target.memo, duplicate.memo].filter { !$0.isEmpty }.joined(separator: "\n")
        return WishValues(targetPrice: price, priority: min(target.priority, duplicate.priority), memo: memo)
    }

    /// 統合後に統合先が持つ「吸収した商品の ID」の一覧（重複なし・順序維持）
    public static func mergedIDs(target: [UUID], duplicateID: UUID, duplicateMerged: [UUID]) -> [UUID] {
        var result = target
        for id in [duplicateID] + duplicateMerged where !result.contains(id) { result.append(id) }
        return result
    }
}
