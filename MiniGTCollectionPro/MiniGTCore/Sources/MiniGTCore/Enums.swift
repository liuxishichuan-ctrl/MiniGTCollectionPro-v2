import Foundation

/// 商品ステータス（発売・販売の状況）。公式サイトに載っただけで「発売済み」にはしない。
public enum ProductStatus: String, Codable, CaseIterable, Identifiable {
    case new          // 新商品（公式に掲載・詳細未確認）
    case upcoming     // 発売予定
    case preorder     // 予約受付中
    case released     // 発売済み
    case arrived      // 入荷済み
    case discontinued // 廃盤
    case endOfSale    // 販売終了
    case unverified   // 未確認

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .new: return "新商品"
        case .upcoming: return "発売予定"
        case .preorder: return "予約受付中"
        case .released: return "発売済み"
        case .arrived: return "入荷済み"
        case .discontinued: return "廃盤"
        case .endOfSale: return "販売終了"
        case .unverified: return "未確認"
        }
    }

    public var isNewArrival: Bool { self == .new || self == .upcoming || self == .preorder }

    /// CSV の値（英字キー・日本語ラベルどちらでも受け付ける）
    public init?(csvValue: String) {
        let v = csvValue.trimmingCharacters(in: .whitespaces)
        if let s = ProductStatus(rawValue: v) { self = s; return }
        if let s = ProductStatus.allCases.first(where: { $0.label == v }) { self = s; return }
        return nil
    }
}

/// カタログへの登録状態。収集率の分母に入るのは confirmed だけ。
public enum CatalogState: String, Codable, CaseIterable, Identifiable {
    /// 正式登録：公式情報などで確認済み
    case confirmed
    /// 仮登録：情報が未確認、または JAN 重複などで要確認
    case provisional
    /// 新商品候補：重複確認と 1/64 確認が済むまで正式登録しない
    case candidate

    public var id: String { rawValue }
    public var label: String {
        switch self {
        case .confirmed: return "正式登録"
        case .provisional: return "仮登録"
        case .candidate: return "新商品候補"
        }
    }

    public init?(csvValue: String) {
        let v = csvValue.trimmingCharacters(in: .whitespaces)
        if let s = CatalogState(rawValue: v) { self = s; return }
        if let s = CatalogState.allCases.first(where: { $0.label == v }) { self = s; return }
        return nil
    }
}

public enum SteeringSide: String, Codable, CaseIterable, Identifiable {
    case lhd, rhd, unknown
    public var id: String { rawValue }
    public var label: String {
        switch self {
        case .lhd: return "左ハンドル"
        case .rhd: return "右ハンドル"
        case .unknown: return "不明"
        }
    }

    public init(csvValue: String) {
        switch csvValue.trimmingCharacters(in: .whitespaces).uppercased() {
        case "LHD", "L", "左", "左ハンドル": self = .lhd
        case "RHD", "R", "右", "右ハンドル": self = .rhd
        default: self = .unknown
        }
    }
}

/// 所有個体の状態
public enum UnitCondition: String, Codable, CaseIterable, Identifiable {
    case sealed, opened, displayed, damagedBox, used, unknown
    public var id: String { rawValue }
    public var label: String {
        switch self {
        case .sealed: return "未開封"
        case .opened: return "開封済み"
        case .displayed: return "展示中"
        case .damagedBox: return "箱ダメージあり"
        case .used: return "中古で入手"
        case .unknown: return "未記録"
        }
    }
}
