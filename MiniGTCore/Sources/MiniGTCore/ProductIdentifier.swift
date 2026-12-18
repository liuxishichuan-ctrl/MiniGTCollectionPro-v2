import Foundation

/// 商品番号の正規化。Apple 専用の文字変換 API は使わず、Unicode の値で直接変換する（Windows でも同じ結果になる）。
public enum ProductNumber {
    /// 全角の英数字・記号（U+FF01〜U+FF5E）と全角スペース（U+3000）を半角にする。
    public static func toHalfwidth(_ raw: String) -> String {
        var out = String.UnicodeScalarView()
        for s in raw.unicodeScalars {
            switch s.value {
            case 0xFF01...0xFF5E:
                if let half = Unicode.Scalar(s.value - 0xFEE0) { out.append(half) }
            case 0x3000:
                out.append(" ")
            default:
                out.append(s)
            }
        }
        return String(out)
    }

    /// 全角→半角、英字を大文字に、英数字以外（ハイフン・空白・記号）を除去。
    /// "mgt 01335-r" → "MGT01335R"。-L / -R は末尾の文字が残るので別のキーになる。
    public static func normalize(_ raw: String) -> String {
        var out = String.UnicodeScalarView()
        for s in toHalfwidth(raw).unicodeScalars {
            switch s.value {
            case 48...57, 65...90:
                out.append(s)
            case 97...122:
                if let upper = Unicode.Scalar(s.value - 32) { out.append(upper) }
            default:
                break
            }
        }
        return String(out)
    }

    /// 数字だけを取り出す。"MGT01335-R" → "01335"
    public static func digits(_ raw: String) -> String {
        var out = String.UnicodeScalarView()
        for s in toHalfwidth(raw).unicodeScalars where (48...57).contains(s.value) { out.append(s) }
        return String(out)
    }
}

public enum JANCode {
    public enum ValidationError: Error, Equatable {
        case notDigits, wrongLength, badCheckDigit
    }

    /// JAN（EAN-13 / EAN-8）のチェックディジットを検証し、数字だけの文字列を返す。
    public static func validate(_ raw: String) -> Result<String, ValidationError> {
        let code = ProductNumber.digits(raw)
        let meaningful = raw.filter { !$0.isWhitespace && $0 != "-" }
        guard !code.isEmpty, code.count == meaningful.count else { return .failure(.notDigits) }
        guard code.count == 13 || code.count == 8 else { return .failure(.wrongLength) }
        let nums = code.compactMap { $0.wholeNumberValue }
        // チェックディジットの左隣から右→左に、奇数番目×3・偶数番目×1
        var sum = 0
        for (i, n) in nums.dropLast().reversed().enumerated() {
            sum += (i % 2 == 0) ? n * 3 : n
        }
        let check = (10 - sum % 10) % 10
        return check == nums.last ? .success(code) : .failure(.badCheckDigit)
    }
}

/// 登録済み商品の識別情報。照合・重複チェックはこの値だけで行う。
public struct ProductRef: Equatable {
    public var productID: UUID
    public var productNumber: String
    public var normalizedNumber: String
    public var jan: String?

    public init(productID: UUID, productNumber: String, normalizedNumber: String? = nil, jan: String?) {
        self.productID = productID
        self.productNumber = productNumber
        self.normalizedNumber = normalizedNumber ?? ProductNumber.normalize(productNumber)
        self.jan = jan
    }
}

public enum ProductIdentity {
    /// 同じ商品番号か（正規化キーで比較。-L と -R は別）
    public static func isSameNumber(_ a: String, _ b: String) -> Bool {
        let ka = ProductNumber.normalize(a)
        return !ka.isEmpty && ka == ProductNumber.normalize(b)
    }

    /// JAN が重複している商品のグループ（要確認一覧用）。各グループは正規化キー順。
    public static func janDuplicateGroups(_ refs: [ProductRef]) -> [[ProductRef]] {
        var byJAN: [String: [ProductRef]] = [:]
        for r in refs {
            guard let jan = r.jan, !jan.isEmpty else { continue }
            byJAN[jan, default: []].append(r)
        }
        return byJAN.values
            .filter { $0.count > 1 }
            .map { $0.sorted { $0.normalizedNumber < $1.normalizedNumber } }
            .sorted { $0[0].normalizedNumber < $1[0].normalizedNumber }
    }
}
