import Foundation

/// 検索対象の値だけを持つ構造体。
public struct SearchableProduct: Equatable {
    public let key: String            // 正規化した商品番号（並び順に使う）
    public let productNumber: String
    public let jan: String?
    public let name: String
    public let carModel: String
    public let color: String
    public let manufacturer: String
    /// 商品の productID。検索結果から商品を引くときはこれを使う
    public var id: UUID

    public init(key: String, productNumber: String, jan: String?, name: String, carModel: String,
                color: String, manufacturer: String, id: UUID = UUID()) {
        self.key = key
        self.productNumber = productNumber
        self.jan = jan
        self.name = name
        self.carModel = carModel
        self.color = color
        self.manufacturer = manufacturer
        self.id = id
    }
}

public enum SearchRank: Int, Comparable {
    case exact = 0          // 商品番号 or JAN 完全一致
    case numberPrefix = 1   // 商品番号 前方一致
    case numberContains = 2 // 商品番号 部分一致（数字のみ入力を含む）
    case janContains = 3    // JAN 部分一致
    case text = 4           // 商品名・車種・カラー・メーカー

    public static func < (a: SearchRank, b: SearchRank) -> Bool { a.rawValue < b.rawValue }
}

public typealias SearchHit = (item: SearchableProduct, rank: SearchRank)

public enum ProductSearch {
    /// 全商品から検索し、ランク順 → 商品番号順で返す。空の検索語なら空配列。
    public static func search(_ query: String, in items: [SearchableProduct]) -> [SearchHit] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        let qNorm = ProductNumber.normalize(trimmed)
        let qDigits = ProductNumber.digits(trimmed)
        let isDigitsOnly = !qDigits.isEmpty && qDigits == qNorm
        let qText = trimmed.lowercased()

        var results: [SearchHit] = []
        for item in items {
            if let rank = rank(item, qNorm: qNorm, qDigits: qDigits, isDigitsOnly: isDigitsOnly, qText: qText) {
                results.append((item: item, rank: rank))
            }
        }
        return results.sorted { a, b in
            a.rank != b.rank ? a.rank < b.rank : a.item.key < b.item.key
        }
    }

    static func rank(_ item: SearchableProduct, qNorm: String, qDigits: String,
                     isDigitsOnly: Bool, qText: String) -> SearchRank? {
        let jan = item.jan ?? ""
        if !qNorm.isEmpty {
            if item.key == qNorm || (!jan.isEmpty && jan == qNorm) { return .exact }
            if item.key.hasPrefix(qNorm) { return .numberPrefix }
            if item.key.contains(qNorm) { return .numberContains }
            // 数字だけの入力：商品番号の数字部分にも当てる（"1335" → MGT01335）
            if isDigitsOnly {
                if ProductNumber.digits(item.productNumber).contains(qDigits) { return .numberContains }
                if !jan.isEmpty && jan.contains(qDigits) { return .janContains }
            }
        }
        // 商品名などは表記揺れを吸収して比べる（全角/半角、半角カナ、ひらがな/カタカナ、大小文字、空白・ハイフン）
        let qFold = TextNormalizer.fold(qText)
        guard !qFold.isEmpty else { return nil }
        let fields = [item.name, item.carModel, item.color, item.manufacturer]
        if fields.contains(where: { TextNormalizer.fold($0).contains(qFold) }) { return .text }
        return nil
    }
}

/// 商品名・車種などの表記揺れをそろえる。Apple 専用の文字変換 API は使わず、Unicode の値で変換する。
/// 例："ｽｶｲﾗｲﾝ GT-R" → "スカイラインgtr"、"すかいらいん" → "スカイライン"、"Mercedes Benz" → "mercedesbenz"
public enum TextNormalizer {
    /// U+FF61〜U+FF9F（半角の句読点・カタカナ）に対応する全角文字
    private static let halfwidthKana: [Character] =
        Array("。「」、・ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン゛゜")
    private static let voicable: Set<Character> = Set("カキクケコサシスセソタチツテトハヒフヘホ")
    private static let semiVoicable: Set<Character> = Set("ハヒフヘホ")
    /// 比べるときに無視する区切り文字（長音「ー」は意味があるので残す）
    private static let separators: Set<Unicode.Scalar> = [
        " ", "\t", "-", "_", "/", ".", "・", "･", "·",
        "\u{2010}", "\u{2011}", "\u{2012}", "\u{2013}", "\u{2014}", "\u{2015}", "\u{2212}", "\u{3000}",
    ]

    /// 半角カナを全角に（濁点・半濁点は前の文字と合成）
    public static func widenKana(_ s: String) -> String {
        var out: [Character] = []
        for scalar in s.unicodeScalars {
            let v = scalar.value
            guard (0xFF61...0xFF9F).contains(v) else { out.append(Character(scalar)); continue }
            let mapped = halfwidthKana[Int(v - 0xFF61)]
            if mapped == "゛", let last = out.last {
                if voicable.contains(last), let s = last.unicodeScalars.first, let voiced = Unicode.Scalar(s.value + 1) {
                    out[out.count - 1] = Character(voiced); continue
                }
                if last == "ウ" { out[out.count - 1] = "ヴ"; continue }
            }
            if mapped == "゜", let last = out.last, semiVoicable.contains(last),
               let s = last.unicodeScalars.first, let semi = Unicode.Scalar(s.value + 2) {
                out[out.count - 1] = Character(semi); continue
            }
            out.append(mapped)
        }
        return String(out)
    }

    /// 比較用の文字列：全角英数→半角、半角カナ→全角、ひらがな→カタカナ、小文字化、区切り文字を除去
    public static func fold(_ s: String) -> String {
        let widened = widenKana(ProductNumber.toHalfwidth(s)).lowercased()
        var out = String.UnicodeScalarView()
        for scalar in widened.unicodeScalars {
            if separators.contains(scalar) { continue }
            // ひらがな（ぁ〜ゖ）をカタカナに
            if (0x3041...0x3096).contains(scalar.value), let kata = Unicode.Scalar(scalar.value + 0x60) {
                out.append(kata); continue
            }
            out.append(scalar)
        }
        return String(out)
    }
}

/// マイコレクションのシリーズ別フィルター。
/// LBWK はメーカーとは別の軸なので、LBWK の日産車は「LBWK」と「Nissan」の両方に出る。
public enum BrandFilter: String, CaseIterable, Identifiable {
    case all, lbwk, nissan, mercedes, lamborghini, porsche, other

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .all: return "すべて"
        case .lbwk: return "LBWK"
        case .nissan: return "Nissan"
        case .mercedes: return "Mercedes-Benz"
        case .lamborghini: return "Lamborghini"
        case .porsche: return "Porsche"
        case .other: return "その他"
        }
    }

    private static let keywords: [BrandFilter: [String]] = [
        .nissan: ["nissan", "日産", "ニッサン", "datsun", "ダットサン"],
        .mercedes: ["mercedes", "benz", "メルセデス", "ベンツ", "amg"],
        .lamborghini: ["lamborghini", "ランボルギーニ"],
        .porsche: ["porsche", "ポルシェ"],
    ]

    public static func brand(of manufacturer: String) -> BrandFilter? {
        let m = manufacturer.lowercased()
        for brand in [BrandFilter.nissan, .mercedes, .lamborghini, .porsche] {
            if keywords[brand, default: []].contains(where: { m.contains($0) }) { return brand }
        }
        return nil
    }

    public func matches(manufacturer: String, isLBWK: Bool) -> Bool {
        switch self {
        case .all: return true
        case .lbwk: return isLBWK
        case .other: return BrandFilter.brand(of: manufacturer) == nil
        default: return BrandFilter.brand(of: manufacturer) == self
        }
    }

    /// 商品名・シリーズに LBWK / Liberty Walk が含まれるか（入力補助用。最終判断はユーザー）
    public static func looksLikeLBWK(name: String, series: String) -> Bool {
        let s = (name + " " + series).lowercased()
        return s.contains("lbwk") || s.contains("liberty walk") || s.contains("lb-works")
            || s.contains("lb works") || s.contains("リバティーウォーク") || s.contains("リバティウォーク")
    }
}
