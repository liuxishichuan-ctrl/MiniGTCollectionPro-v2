import Foundation

// 店舗の販売情報が「最安値ランキングに載せてよいものか」の判定（Phase 5 用。データ取得はまだ実装していない）。

public enum StockStatus: String, Codable, CaseIterable {
    case inStock, low, preorder, backorder, outOfStock, endOfSale, unknown

    public var label: String {
        switch self {
        case .inStock: return "在庫あり"
        case .low: return "残りわずか"
        case .preorder: return "予約受付中"
        case .backorder: return "入荷待ち"
        case .outOfStock: return "在庫切れ"
        case .endOfSale: return "販売終了"
        case .unknown: return "在庫未確認"
        }
    }

    /// 注文できる状態か（在庫切れ・販売終了・在庫未確認は除外）
    public var isOrderable: Bool {
        switch self {
        case .inStock, .low, .preorder, .backorder: return true
        case .outOfStock, .endOfSale, .unknown: return false
        }
    }
}

public enum ItemCondition: String, Codable { case new, used }

/// 店舗の商品と、こちらの商品がどう一致したか
public enum MatchType: String, Codable {
    case jan            // JAN 完全一致
    case number         // 商品番号 完全一致（正規化キー）
    case variation      // 番号の表記ゆれで一致（要確認）
    case candidate      // 名前・色などからの候補（要確認）
    case userConfirmed  // ユーザーが同一商品と確認した

    public var isConfirmed: Bool {
        switch self {
        case .jan, .number, .userConfirmed: return true
        case .variation, .candidate: return false
        }
    }
}

public struct ShippingRule: Equatable {
    /// 通常の送料。不明なら nil
    public var flatFee: Decimal?
    /// この金額以上で送料無料（同じ通貨）。条件なしなら nil
    public var freeOver: Decimal?

    public init(flatFee: Decimal?, freeOver: Decimal?) {
        self.flatFee = flatFee
        self.freeOver = freeOver
    }

    /// 送料。ルールが不明なら nil（0 にしない）
    public func shipping(forSubtotal subtotal: Decimal) -> Decimal? {
        if let freeOver, subtotal >= freeOver { return 0 }
        return flatFee
    }
}

/// 店舗1件分の販売情報。価格・送料・通貨・為替・在庫・取得日時を別々に持つ。
public struct OfferInput: Equatable {
    public var storeName: String
    public var isDomestic: Bool
    public var currency: String          // "JPY", "USD" など
    public var price: Decimal
    public var shipping: Decimal?        // nil = 送料未確認
    public var extraFees: Decimal?       // 確認できた手数料（なければ nil）
    public var fxRateToJPY: Decimal?     // 海外価格の換算レート（1通貨単位あたりの円）
    public var fxFetchedAt: Date?
    public var stock: StockStatus
    public var condition: ItemCondition
    public var match: MatchType
    public var fetchedAt: Date
    public var url: URL?

    public init(storeName: String, isDomestic: Bool, currency: String, price: Decimal, shipping: Decimal?,
                extraFees: Decimal?, fxRateToJPY: Decimal?, fxFetchedAt: Date?, stock: StockStatus,
                condition: ItemCondition, match: MatchType, fetchedAt: Date, url: URL?) {
        self.storeName = storeName
        self.isDomestic = isDomestic
        self.currency = currency
        self.price = price
        self.shipping = shipping
        self.extraFees = extraFees
        self.fxRateToJPY = fxRateToJPY
        self.fxFetchedAt = fxFetchedAt
        self.stock = stock
        self.condition = condition
        self.match = match
        self.fetchedAt = fetchedAt
        self.url = url
    }
}

public enum Exclusion: Equatable {
    case notOrderable(StockStatus)
    case matchNotConfirmed(MatchType)
    case stale
    case noExchangeRate
    case staleExchangeRate
}

public enum OfferValidator {
    public static let defaultMaxAge: TimeInterval = 48 * 3600
    public static let defaultMaxFxAge: TimeInterval = 48 * 3600

    /// ランキングに載せてよければ円への換算レートを、だめなら除外理由を返す。判定の順番は
    /// 在庫 → 照合 → 価格の古さ → 為替。
    public static func validate(_ o: OfferInput, now: Date,
                                maxAge: TimeInterval = defaultMaxAge,
                                maxFxAge: TimeInterval = defaultMaxFxAge) -> Result<Decimal, ExclusionError> {
        if !o.stock.isOrderable { return .failure(ExclusionError(.notOrderable(o.stock))) }
        if !o.match.isConfirmed { return .failure(ExclusionError(.matchNotConfirmed(o.match))) }
        if now.timeIntervalSince(o.fetchedAt) > maxAge { return .failure(ExclusionError(.stale)) }
        if o.currency == "JPY" { return .success(1) }
        guard let fx = o.fxRateToJPY, let at = o.fxFetchedAt else { return .failure(ExclusionError(.noExchangeRate)) }
        guard now.timeIntervalSince(at) <= maxFxAge else { return .failure(ExclusionError(.staleExchangeRate)) }
        return .success(fx)
    }

    /// 円換算の購入総額 = (商品価格 + 送料 + 確認できた手数料) × 為替。送料が不明なら nil
    public static func totalJPY(_ o: OfferInput, rate: Decimal) -> Decimal? {
        guard let shipping = o.shipping else { return nil }
        return (o.price + shipping + (o.extraFees ?? 0)) * rate
    }
}

/// Result の失敗側に使うための包み
public struct ExclusionError: Error, Equatable {
    public let reason: Exclusion
    public init(_ reason: Exclusion) { self.reason = reason }
}
