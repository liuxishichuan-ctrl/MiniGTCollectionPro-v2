import Foundation

/// 所有個体1つ分の、集計に使う値
public struct UnitValues: Equatable {
    public var purchasePrice: Int?
    public var purchaseShipping: Int?
    public var isSold: Bool

    public init(purchasePrice: Int?, purchaseShipping: Int?, isSold: Bool) {
        self.purchasePrice = purchasePrice
        self.purchaseShipping = purchaseShipping
        self.isSold = isSold
    }
}

/// 収集率などの計算に使う入力。1商品につき1件。
public struct StatsInput: Equatable {
    public let key: String
    public let series: String
    public let isLBWK: Bool
    public let state: CatalogState
    /// 売却していない個体の数
    public let ownedCount: Int
    /// 価格が分かっている所有個体の購入額合計（円、分かっている送料を含む）
    public let knownPurchaseTotal: Int
    /// 購入価格が未入力の所有個体の数
    public let unknownPriceCount: Int
    public let isWished: Bool

    public init(key: String, series: String, isLBWK: Bool, state: CatalogState, ownedCount: Int,
                knownPurchaseTotal: Int, unknownPriceCount: Int, isWished: Bool) {
        self.key = key
        self.series = series
        self.isLBWK = isLBWK
        self.state = state
        self.ownedCount = ownedCount
        self.knownPurchaseTotal = knownPurchaseTotal
        self.unknownPriceCount = unknownPriceCount
        self.isWished = isWished
    }

    /// 個体の一覧から作る。売却済みの個体は所有数・購入額に入れない。
    public static func make(key: String, series: String, isLBWK: Bool, state: CatalogState,
                            units: [UnitValues], isWished: Bool) -> StatsInput {
        let owned = units.filter { !$0.isSold }
        return StatsInput(
            key: key, series: series, isLBWK: isLBWK, state: state,
            ownedCount: owned.count,
            knownPurchaseTotal: owned.reduce(0) { $0 + ($1.purchasePrice ?? 0) + ($1.purchaseShipping ?? 0) },
            unknownPriceCount: owned.filter { $0.purchasePrice == nil }.count,
            isWished: isWished)
    }
}

public struct SubsetStats: Equatable {
    public let total: Int
    public let owned: Int
    public init(total: Int, owned: Int) { self.total = total; self.owned = owned }
    public var unowned: Int { total - owned }
    /// 0〜100。対象0件のときは nil（0% と区別する）
    public var rate: Double? { total == 0 ? nil : Double(owned) / Double(total) * 100 }
}

public struct SeriesStat: Equatable, Identifiable {
    public let series: String
    public let stats: SubsetStats
    public var id: String { series }
}

/// 所有率は「このアプリに正式登録されたカタログの中での割合」。
/// MINI GT の全商品数は確認できていないので、全商品に対する収集率としては扱わない。
public struct CollectionStats: Equatable {
    /// 所有台数（売却済みを除く、複数所有を含む）
    public let totalUnits: Int
    /// 正式登録の商品だけを分母にした所有状況（同じ商品を複数持っていても1）
    public let catalog: SubsetStats
    /// 仮登録・新商品候補の商品数（分母に含めない）
    public let unconfirmedProducts: Int
    /// 仮登録・候補の商品のうち所有しているもの（分子にも含めない）
    public let unconfirmedOwned: Int
    public let wishCount: Int
    public let lbwk: SubsetStats
    public let bySeries: [SeriesStat]
    public let purchaseTotal: Int
    public let unknownPriceUnits: Int
    /// 暫定表示にするか：カタログの網羅を確認していない、または未確認の商品がある
    public let isProvisional: Bool

    public static func compute(_ inputs: [StatsInput], catalogMarkedComplete: Bool = false) -> CollectionStats {
        let confirmed = inputs.filter { $0.state == .confirmed }
        let unconfirmed = inputs.filter { $0.state != .confirmed }
        func ownedKinds(_ xs: [StatsInput]) -> Int { xs.filter { $0.ownedCount > 0 }.count }

        var grouped: [String: [StatsInput]] = [:]
        for x in confirmed { grouped[x.series.isEmpty ? "未分類" : x.series, default: []].append(x) }
        let series = grouped
            .map { SeriesStat(series: $0.key, stats: SubsetStats(total: $0.value.count, owned: ownedKinds($0.value))) }
            .sorted { a, b in
                let ra = a.stats.rate ?? 0, rb = b.stats.rate ?? 0
                return ra != rb ? ra > rb : a.series < b.series
            }
        let lbwk = confirmed.filter { $0.isLBWK }

        return CollectionStats(
            totalUnits: inputs.reduce(0) { $0 + $1.ownedCount },
            catalog: SubsetStats(total: confirmed.count, owned: ownedKinds(confirmed)),
            unconfirmedProducts: unconfirmed.count,
            unconfirmedOwned: ownedKinds(unconfirmed),
            wishCount: inputs.filter { $0.isWished }.count,
            lbwk: SubsetStats(total: lbwk.count, owned: ownedKinds(lbwk)),
            bySeries: series,
            purchaseTotal: inputs.reduce(0) { $0 + $1.knownPurchaseTotal },
            unknownPriceUnits: inputs.reduce(0) { $0 + $1.unknownPriceCount },
            isProvisional: !catalogMarkedComplete || !unconfirmed.isEmpty
        )
    }
}
