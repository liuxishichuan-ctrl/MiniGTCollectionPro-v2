import Foundation

/// RFC 4180 形式の CSV 読み書き（ダブルクォート・セル内の改行・CRLF / LF に対応）。
public enum CSV {
    public static func parse(_ text: String) -> [[String]] {
        var rows: [[String]] = []
        var row: [String] = []
        var field = ""
        var inQuotes = false
        // Swift の Character では "\r\n" が1文字になるため、Unicode スカラー単位で読む
        var scalars = Array((text.hasPrefix("\u{FEFF}") ? String(text.dropFirst()) : text).unicodeScalars)
        if let last = scalars.last, last != "\n" && last != "\r" { scalars.append("\n") }
        var i = 0
        func endRow() {
            row.append(field); field = ""
            if !(row.count == 1 && row[0].isEmpty) { rows.append(row) }
            row = []
        }
        while i < scalars.count {
            let c = scalars[i]
            if inQuotes {
                if c == "\"" {
                    if i + 1 < scalars.count && scalars[i + 1] == "\"" { field.unicodeScalars.append("\""); i += 1 }
                    else { inQuotes = false }
                } else {
                    field.unicodeScalars.append(c)
                }
            } else {
                switch c {
                case "\"": inQuotes = true
                case ",": row.append(field); field = ""
                case "\r":
                    // CRLF は1つの改行。CR 単独（古い Mac 形式）も改行として扱う
                    if i + 1 < scalars.count && scalars[i + 1] == "\n" { i += 1 }
                    endRow()
                case "\n": endRow()
                default: field.unicodeScalars.append(c)
                }
            }
            i += 1
        }
        return rows
    }

    public static func escape(_ value: String) -> String {
        if value.contains(where: { $0 == "," || $0 == "\"" || $0 == "\n" || $0 == "\r" || $0 == "\r\n" }) {
            return "\"" + value.replacingOccurrences(of: "\"", with: "\"\"") + "\""
        }
        return value
    }

    public static func line(_ values: [String]) -> String { values.map(escape).joined(separator: ",") }
}

/// 商品カタログ CSV の列定義。iPhone アプリの Resources/catalog_template.csv と同じ並び。
public enum CatalogCSV {
    public static let header = [
        "product_number", "jan", "name", "manufacturer", "car_model", "color", "series",
        "lbwk", "steering", "status", "catalog_state", "scale_confirmed", "release_date",
        "limited_info", "collab_info", "image_url", "image_source_name", "image_source_url",
        "official_url", "source_name", "source_url", "last_verified_at", "product_id",
    ]

    public static func bool(_ s: String) -> Bool {
        ["1", "true", "yes", "y", "○", "lbwk"].contains(s.trimmingCharacters(in: .whitespaces).lowercased())
    }

    public struct Row: Equatable {
        public var draft: ProductDraft
        /// エクスポートした CSV を戻すときに同じ商品として扱うための ID（任意）
        public var productID: UUID?
    }

    public struct RowError: Equatable {
        public let line: Int
        public let message: String
    }

    public struct ParseResult {
        public var rows: [Row] = []
        public var errors: [RowError] = []
    }

    /// 日付は日本時間（固定の +09:00）の yyyy-MM-dd。
    /// DateFormatter は OS によって解析の厳しさが違う（Windows では "2026/12/19" も通ってしまう）ため使わず、
    /// 自前で厳密に読む。月と日は1桁でもよい（"2026-1-5"）。存在しない日付（2026-02-30）は nil。
    private static let japanCalendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(secondsFromGMT: 9 * 3600)!
        return c
    }()

    public static func date(_ s: String) -> Date? {
        let t = s.trimmingCharacters(in: .whitespaces)
        let parts = t.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3,
              parts[0].count == 4, (1...2).contains(parts[1].count), (1...2).contains(parts[2].count),
              parts.allSatisfy({ $0.allSatisfy { ("0"..."9").contains($0) } }),
              let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]),
              (1...12).contains(m), (1...31).contains(d)
        else { return nil }
        guard let date = japanCalendar.date(from: DateComponents(year: y, month: m, day: d)) else { return nil }
        let back = japanCalendar.dateComponents([.year, .month, .day], from: date)
        guard back.year == y, back.month == m, back.day == d else { return nil }
        return date
    }

    public static func string(_ d: Date?) -> String {
        guard let d else { return "" }
        let c = japanCalendar.dateComponents([.year, .month, .day], from: d)
        guard let y = c.year, let m = c.month, let day = c.day else { return "" }
        // String(format:) は OS ごとに整数の扱いが違いうるので使わない
        func pad(_ n: Int, _ width: Int) -> String {
            let s = String(n)
            return String(repeating: "0", count: max(0, width - s.count)) + s
        }
        return "\(pad(y, 4))-\(pad(m, 2))-\(pad(day, 2))"
    }

    /// ヘッダー行の列名で値を拾うので、列の順番が違っても読める。
    public static func parse(_ text: String) -> ParseResult {
        let rows = CSV.parse(text)
        guard let head = rows.first else { return ParseResult(errors: [RowError(line: 0, message: "空のファイルです")]) }
        var index: [String: Int] = [:]
        for (i, name) in head.enumerated() {
            let key = name.trimmingCharacters(in: .whitespaces).lowercased()
            if index[key] == nil { index[key] = i }
        }
        guard index["product_number"] != nil, index["name"] != nil else {
            return ParseResult(errors: [RowError(line: 1, message: "product_number と name の列が必要です")])
        }

        var result = ParseResult()
        for (offset, row) in rows.dropFirst().enumerated() {
            let lineNo = offset + 2
            func v(_ key: String) -> String {
                guard let i = index[key], i < row.count else { return "" }
                return row[i].trimmingCharacters(in: .whitespaces)
            }
            func opt(_ key: String) -> String? { let s = v(key); return s.isEmpty ? nil : s }

            var d = ProductDraft()
            d.productNumber = v("product_number")
            d.jan = opt("jan")
            d.name = v("name")
            d.manufacturer = v("manufacturer")
            d.carModel = v("car_model")
            d.color = v("color")
            d.series = v("series")
            // 空欄のときは推測しない（LBWK 判定は明示された値だけ）
            d.isLBWK = bool(v("lbwk"))
            d.scaleConfirmed = bool(v("scale_confirmed"))
            let stateText = v("catalog_state")
            if stateText.isEmpty {
                d.catalogState = .provisional
            } else if let s = CatalogState(csvValue: stateText) {
                d.catalogState = s
            } else {
                result.errors.append(RowError(line: lineNo, message: "catalog_state「\(stateText)」が不明です"))
                continue
            }
            d.steering = SteeringSide(csvValue: v("steering"))
            let statusText = v("status")
            if statusText.isEmpty {
                d.status = .unverified
            } else if let s = ProductStatus(csvValue: statusText) {
                d.status = s
            } else {
                result.errors.append(RowError(line: lineNo, message: "status「\(statusText)」が不明です"))
                continue
            }
            let rd = v("release_date")
            d.releaseDate = date(rd)
            if !rd.isEmpty && d.releaseDate == nil {
                result.errors.append(RowError(line: lineNo, message: "release_date は yyyy-MM-dd 形式にしてください"))
                continue
            }
            d.limitedInfo = opt("limited_info")
            d.collabInfo = opt("collab_info")
            d.imageURL = opt("image_url")
            d.imageSourceName = opt("image_source_name")
            d.imageSourceURL = opt("image_source_url")
            d.officialURL = opt("official_url")
            d.sourceName = opt("source_name") ?? "CSV取り込み"
            d.sourceURL = opt("source_url")
            d.lastVerifiedAt = date(v("last_verified_at"))
            let idText = v("product_id")
            let pid = UUID(uuidString: idText)
            if !idText.isEmpty && pid == nil {
                result.errors.append(RowError(line: lineNo, message: "product_id が UUID 形式ではありません"))
                continue
            }

            let issues = d.validate()
            if issues.isEmpty {
                result.rows.append(Row(draft: d, productID: pid))
            } else {
                result.errors.append(RowError(line: lineNo, message: issues.map(\.description).joined(separator: "、")))
            }
        }
        return result
    }

    /// CSV の中で商品番号（正規化キー）や product_id が重複している行の商品番号（2回目以降に出てきたもの）
    public static func duplicateRows(in result: ParseResult) -> [String] {
        var seenKeys = Set<String>(), seenIDs = Set<UUID>()
        var dups: [String] = []
        for row in result.rows {
            let key = ProductNumber.normalize(row.draft.productNumber)
            if seenKeys.contains(key) { dups.append(row.draft.productNumber) } else { seenKeys.insert(key) }
            if let id = row.productID {
                if seenIDs.contains(id) { dups.append(row.draft.productNumber) } else { seenIDs.insert(id) }
            }
        }
        return dups
    }
}
