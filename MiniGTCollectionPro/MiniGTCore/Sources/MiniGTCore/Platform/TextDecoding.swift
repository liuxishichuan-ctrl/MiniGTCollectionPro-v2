import Foundation

// OS に依存する処理：文字コードの変換は Foundation（OS ごとに実装が違う）に頼るため、このフォルダに分けている。
// Shift_JIS に対応していない環境では、失敗として理由を返す（読めたことにはしない）。

/// CSV ファイルの文字コード判定。UTF-8（BOM あり・なし）を優先し、読めなければ Shift_JIS を試す。
public enum TextDecoding {
    public enum Encoding: Equatable { case utf8, shiftJIS }

    public struct Decoded: Equatable {
        public let text: String
        public let encoding: Encoding
        public let hadBOM: Bool
    }

    public enum Failure: Error, Equatable, CustomStringConvertible {
        /// UTF-16 / UTF-32（BOM で判定）。このアプリの CSV では受け付けない
        case unsupportedUnicodeVariant(String)
        /// UTF-8 としても Shift_JIS としても読めない
        case unknownEncoding

        public var description: String {
            switch self {
            case .unsupportedUnicodeVariant(let name):
                return "\(name) のファイルには対応していません。UTF-8 で保存し直してください"
            case .unknownEncoding:
                return "文字コードを判定できませんでした。UTF-8 として読めず、Shift_JIS としても読めませんでした"
                    + "（この環境が Shift_JIS の変換に対応していない可能性もあります）。UTF-8 で保存し直してください"
            }
        }
    }

    /// 理由つきで判定する。アプリの CSV 取り込みはこちらを使う。
    public static func decodeDetailed(_ data: Data) -> Result<Decoded, Failure> {
        let bytes = [UInt8](data.prefix(4))
        if bytes.starts(with: [0x00, 0x00, 0xFE, 0xFF]) || bytes.starts(with: [0xFF, 0xFE, 0x00, 0x00]) {
            return .failure(.unsupportedUnicodeVariant("UTF-32"))
        }
        if bytes.starts(with: [0xFF, 0xFE]) || bytes.starts(with: [0xFE, 0xFF]) {
            return .failure(.unsupportedUnicodeVariant("UTF-16"))
        }
        let hasBOM = bytes.starts(with: [0xEF, 0xBB, 0xBF])
        if let s = String(data: data, encoding: .utf8) {
            return .success(Decoded(text: s, encoding: .utf8, hadBOM: hasBOM))
        }
        if let s = String(data: data, encoding: .shiftJIS) {
            return .success(Decoded(text: s, encoding: .shiftJIS, hadBOM: false))
        }
        return .failure(.unknownEncoding)
    }

    /// 以前からある簡易版（既存のテストが使う）。判定は decodeDetailed と同じ。
    public static func decode(_ data: Data) -> (text: String, encoding: Encoding)? {
        guard case .success(let d) = decodeDetailed(data) else { return nil }
        return (d.text, d.encoding)
    }
}
