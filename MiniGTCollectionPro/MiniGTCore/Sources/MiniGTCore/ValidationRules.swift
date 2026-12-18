import Foundation

/// 商品の入力値（手動入力・CSV取り込み・将来のマスタ同期で共通）。検証してから登録する。
public struct ProductDraft: Equatable {
    public var productNumber: String
    public var jan: String?
    public var name: String
    public var manufacturer: String
    public var carModel: String
    public var color: String
    public var series: String
    public var isLBWK: Bool
    public var steering: SteeringSide
    public var status: ProductStatus
    /// 手動・CSV で入れた商品は、確認するまで仮登録
    public var catalogState: CatalogState
    public var scaleConfirmed: Bool
    public var limitedInfo: String?
    public var collabInfo: String?
    public var releaseDate: Date?
    public var imageURL: String?
    public var imageSourceName: String?
    public var imageSourceURL: String?
    public var officialURL: String?
    public var sourceName: String
    public var sourceURL: String?
    public var lastVerifiedAt: Date?

    public init(productNumber: String = "", jan: String? = nil, name: String = "", manufacturer: String = "",
                carModel: String = "", color: String = "", series: String = "", isLBWK: Bool = false,
                steering: SteeringSide = .unknown, status: ProductStatus = .unverified,
                catalogState: CatalogState = .provisional, scaleConfirmed: Bool = false,
                limitedInfo: String? = nil, collabInfo: String? = nil, releaseDate: Date? = nil,
                imageURL: String? = nil, imageSourceName: String? = nil, imageSourceURL: String? = nil,
                officialURL: String? = nil, sourceName: String = "手動入力", sourceURL: String? = nil,
                lastVerifiedAt: Date? = nil) {
        self.productNumber = productNumber
        self.jan = jan
        self.name = name
        self.manufacturer = manufacturer
        self.carModel = carModel
        self.color = color
        self.series = series
        self.isLBWK = isLBWK
        self.steering = steering
        self.status = status
        self.catalogState = catalogState
        self.scaleConfirmed = scaleConfirmed
        self.limitedInfo = limitedInfo
        self.collabInfo = collabInfo
        self.releaseDate = releaseDate
        self.imageURL = imageURL
        self.imageSourceName = imageSourceName
        self.imageSourceURL = imageSourceURL
        self.officialURL = officialURL
        self.sourceName = sourceName
        self.sourceURL = sourceURL
        self.lastVerifiedAt = lastVerifiedAt
    }

    public enum Issue: Equatable, CustomStringConvertible {
        case missingNumber
        case missingName
        case invalidJAN(JANCode.ValidationError)
        case invalidURL(String)
        case imageWithoutSource
        case confirmedWithoutScale

        public var description: String {
            switch self {
            case .missingNumber: return "商品番号が空です"
            case .missingName: return "商品名が空です"
            case .invalidJAN(.notDigits): return "JANコードに数字以外が含まれています"
            case .invalidJAN(.wrongLength): return "JANコードは13桁または8桁です"
            case .invalidJAN(.badCheckDigit): return "JANコードのチェックディジットが一致しません"
            case .invalidURL(let field): return "\(field)のURLが正しくありません"
            case .imageWithoutSource: return "画像URLを入れる場合は画像の出典も入れてください"
            case .confirmedWithoutScale: return "正式登録には1/64の確認が必要です"
            }
        }
    }

    /// 問題がなければ空配列。空文字を nil にし、JAN を数字だけに正規化する。
    public mutating func validate() -> [Issue] {
        func clean(_ s: String?) -> String? {
            guard let t = s?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
            return t
        }
        jan = clean(jan)
        limitedInfo = clean(limitedInfo)
        collabInfo = clean(collabInfo)
        imageURL = clean(imageURL)
        imageSourceName = clean(imageSourceName)
        imageSourceURL = clean(imageSourceURL)
        officialURL = clean(officialURL)
        sourceURL = clean(sourceURL)
        if sourceName.trimmingCharacters(in: .whitespaces).isEmpty { sourceName = "手動入力" }

        var issues: [Issue] = []
        if ProductNumber.normalize(productNumber).isEmpty { issues.append(.missingNumber) }
        if name.trimmingCharacters(in: .whitespaces).isEmpty { issues.append(.missingName) }
        if let raw = jan {
            switch JANCode.validate(raw) {
            case .success(let code): jan = code
            case .failure(let e): issues.append(.invalidJAN(e))
            }
        }
        let urls: [(String, String?)] = [("画像", imageURL), ("画像出典", imageSourceURL),
                                         ("公式ページ", officialURL), ("出典", sourceURL)]
        for (label, value) in urls {
            guard let v = value else { continue }
            let scheme = URL(string: v)?.scheme?.lowercased()
            if scheme != "http" && scheme != "https" { issues.append(.invalidURL(label)) }
        }
        if imageURL != nil && imageSourceName == nil && imageSourceURL == nil { issues.append(.imageWithoutSource) }
        if catalogState == .confirmed && !scaleConfirmed { issues.append(.confirmedWithoutScale) }
        return issues
    }
}

public enum RegistrationError: Error, Equatable, CustomStringConvertible {
    case duplicateNumber(String)
    case invalid([ProductDraft.Issue])
    case candidateNotReady([String])

    public var description: String {
        switch self {
        case .duplicateNumber(let n): return "商品番号 \(n) は登録済みです（-L / -R など末尾の違いは別商品として登録できます）"
        case .invalid(let issues): return issues.map(\.description).joined(separator: "、")
        case .candidateNotReady(let reasons): return reasons.joined(separator: "、")
        }
    }
}

public enum RegistrationWarning: Equatable, CustomStringConvertible {
    /// 同じ JAN の商品が既にある。自動統合せず、仮登録にした
    case janShared(jan: String, with: [String])

    public var description: String {
        switch self {
        case .janShared(let jan, let others):
            return "JAN \(jan) は \(others.joined(separator: "、")) と同じです。重複の可能性があるため仮登録にしました"
        }
    }
}

/// 商品の登録・修正・正式登録の判定。データベースには触らず、判定結果だけを返す。
public enum RegistrationRules {
    public struct Decision: Equatable {
        /// 検証・正規化済みの入力（JAN 重複なら仮登録に変えてある）
        public var draft: ProductDraft
        public var warnings: [RegistrationWarning]
    }

    /// 新規登録。existing には「同じ正規化キー」と「同じ JAN」の商品を渡せば足りる（全商品を渡してもよい）。
    /// 正規化キーの重複は拒否。JAN の重複は拒否せず、仮登録にして警告を返す。
    public static func evaluateInsert(_ draft: ProductDraft, existing: [ProductRef]) throws -> Decision {
        var d = draft
        let issues = d.validate()
        guard issues.isEmpty else { throw RegistrationError.invalid(issues) }
        let key = ProductNumber.normalize(d.productNumber)
        if existing.contains(where: { $0.normalizedNumber == key }) {
            throw RegistrationError.duplicateNumber(d.productNumber)
        }
        var warnings: [RegistrationWarning] = []
        if let jan = d.jan {
            let others = existing.filter { $0.jan == jan }
            if !others.isEmpty {
                warnings.append(.janShared(jan: jan, with: others.map(\.productNumber)))
                if d.catalogState == .confirmed { d.catalogState = .provisional }
            }
        }
        return Decision(draft: d, warnings: warnings)
    }

    /// 修正。自分自身（productID が同じもの）は重複とみなさない。修正では登録状態を勝手に変えない。
    public static func evaluateUpdate(productID: UUID, _ draft: ProductDraft, existing: [ProductRef]) throws -> Decision {
        var d = draft
        let issues = d.validate()
        guard issues.isEmpty else { throw RegistrationError.invalid(issues) }
        let others = existing.filter { $0.productID != productID }
        let key = ProductNumber.normalize(d.productNumber)
        if others.contains(where: { $0.normalizedNumber == key }) {
            throw RegistrationError.duplicateNumber(d.productNumber)
        }
        var warnings: [RegistrationWarning] = []
        if let jan = d.jan {
            let sameJAN = others.filter { $0.jan == jan }
            if !sameJAN.isEmpty { warnings.append(.janShared(jan: jan, with: sameJAN.map(\.productNumber))) }
        }
        return Decision(draft: d, warnings: warnings)
    }

    /// 正式登録できない理由。空なら正式登録してよい。
    public static func promotionBlockers(productID: UUID, scaleConfirmed: Bool, jan: String?,
                                         existing: [ProductRef]) -> [String] {
        var reasons: [String] = []
        if !scaleConfirmed { reasons.append("1/64の確認が済んでいません") }
        if let jan {
            let others = existing.filter { $0.productID != productID && $0.jan == jan }
            if !others.isEmpty {
                reasons.append("JANが \(others.map(\.productNumber).joined(separator: "、")) と重複しています")
            }
        }
        return reasons
    }
}
