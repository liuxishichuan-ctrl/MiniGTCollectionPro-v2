// 第2版で追加：CSV の入力パターン（文字コード・改行・日本語/英語・カンマ・引用符・空欄・不正JAN・重複）
import XCTest
@testable import MiniGTCore

final class CSVMatrixTests: XCTestCase {
    /// 共通の中身（日本語名・カンマ・引用符を含む）。改行と文字コードだけを変えて読み比べる
    let rows = [
        "product_number,name,manufacturer,jan",
        "MGT00001,日産 スカイライン GT-R（R34）,日産,4901234567894",
        "MGT00002,\"ポルシェ 911, \"\"ナナサン\"\"\",ポルシェ,",
    ]

    func expectTwoProducts(_ text: String, file: StaticString = #filePath, line: UInt = #line) {
        let r = CatalogCSV.parse(text)
        XCTAssertEqual(r.errors, [], file: file, line: line)
        XCTAssertEqual(r.rows.map(\.draft.productNumber), ["MGT00001", "MGT00002"], file: file, line: line)
        XCTAssertEqual(r.rows.map(\.draft.name), ["日産 スカイライン GT-R（R34）", "ポルシェ 911, \"ナナサン\""], file: file, line: line)
        XCTAssertEqual(r.rows.first?.draft.jan, "4901234567894", file: file, line: line)
        XCTAssertNil(r.rows.last?.draft.jan, file: file, line: line)
    }

    func testUTF8FileWithLF() throws {
        let data = Data((rows.joined(separator: "\n") + "\n").utf8)
        let d = try TextDecoding.decodeDetailed(data).get()
        XCTAssertEqual(d.encoding, .utf8)
        XCTAssertFalse(d.hadBOM)
        expectTwoProducts(d.text)
    }

    func testUTF8FileWithBOMAndCRLF() throws {
        let data = Data([0xEF, 0xBB, 0xBF]) + Data((rows.joined(separator: "\r\n") + "\r\n").utf8)
        let d = try TextDecoding.decodeDetailed(data).get()
        XCTAssertEqual(d.encoding, .utf8)
        XCTAssertTrue(d.hadBOM)
        expectTwoProducts(d.text)   // BOM が1列目の名前（product_number）に混ざらないこと
    }

    func testShiftJISFileWithCRLF() throws {
        // 上と同じ中身を Shift_JIS（CRLF）で保存したバイト列
        let bytes: [UInt8] = [
        0x70, 0x72, 0x6F, 0x64, 0x75, 0x63, 0x74, 0x5F, 0x6E, 0x75, 0x6D, 0x62, 0x65, 0x72, 0x2C, 0x6E, 0x61, 0x6D,
        0x65, 0x2C, 0x6D, 0x61, 0x6E, 0x75, 0x66, 0x61, 0x63, 0x74, 0x75, 0x72, 0x65, 0x72, 0x2C, 0x6A, 0x61, 0x6E,
        0x0D, 0x0A, 0x4D, 0x47, 0x54, 0x30, 0x30, 0x30, 0x30, 0x31, 0x2C, 0x93, 0xFA, 0x8E, 0x59, 0x20, 0x83, 0x58,
        0x83, 0x4A, 0x83, 0x43, 0x83, 0x89, 0x83, 0x43, 0x83, 0x93, 0x20, 0x47, 0x54, 0x2D, 0x52, 0x81, 0x69, 0x52,
        0x33, 0x34, 0x81, 0x6A, 0x2C, 0x93, 0xFA, 0x8E, 0x59, 0x2C, 0x34, 0x39, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35,
        0x36, 0x37, 0x38, 0x39, 0x34, 0x0D, 0x0A, 0x4D, 0x47, 0x54, 0x30, 0x30, 0x30, 0x30, 0x32, 0x2C, 0x22, 0x83,
        0x7C, 0x83, 0x8B, 0x83, 0x56, 0x83, 0x46, 0x20, 0x39, 0x31, 0x31, 0x2C, 0x20, 0x22, 0x22, 0x83, 0x69, 0x83,
        0x69, 0x83, 0x54, 0x83, 0x93, 0x22, 0x22, 0x22, 0x2C, 0x83, 0x7C, 0x83, 0x8B, 0x83, 0x56, 0x83, 0x46, 0x2C,
        0x0D, 0x0A
        ]
        switch TextDecoding.decodeDetailed(Data(bytes)) {
        case .success(let d):
            XCTAssertEqual(d.encoding, .shiftJIS)
            expectTwoProducts(d.text)
        case .failure(let reason):
            // 読めなかったことを成功にしない。理由を出してスキップする
            throw XCTSkip("この環境では Shift_JIS の CSV を読めません：\(reason)")
        }
    }

    func testLFAndCRLFAndCRProduceSameDrafts() {
        let lf = CatalogCSV.parse(rows.joined(separator: "\n"))
        let crlf = CatalogCSV.parse(rows.joined(separator: "\r\n") + "\r\n")
        let cr = CatalogCSV.parse(rows.joined(separator: "\r") + "\r")
        XCTAssertEqual(lf.rows, crlf.rows)
        XCTAssertEqual(lf.rows, cr.rows)
        XCTAssertEqual(lf.rows.count, 2)
    }

    func testEnglishNamesAndSymbols() {
        let csv = "product_number,name,manufacturer,color\nMGT00650-L,\"Lamborghini Huracán EVO, Verde Mantis\",Lamborghini,Green\nMGT00651,\"Mercedes-AMG G 63 \"\"Night\"\" Edition\",Mercedes-Benz,Black\n"
        let r = CatalogCSV.parse(csv)
        XCTAssertEqual(r.errors, [])
        XCTAssertEqual(r.rows.map(\.draft.name), ["Lamborghini Huracán EVO, Verde Mantis", "Mercedes-AMG G 63 \"Night\" Edition"])
        XCTAssertEqual(r.rows.map(\.draft.color), ["Green", "Black"])
    }

    func testCommasQuotesAndNewlinesInsideQuotedFields() {
        let csv = "product_number,name,limited_info\nMGT00001,\"A, B and \"\"C\"\"\",\"1行目\n2行目\"\n"
        let r = CatalogCSV.parse(csv)
        XCTAssertEqual(r.errors, [])
        XCTAssertEqual(r.rows.first?.draft.name, "A, B and \"C\"")
        XCTAssertEqual(r.rows.first?.draft.limitedInfo, "1行目\n2行目")
    }

    func testBlankFields() {
        let csv = "product_number,name,manufacturer,jan,release_date,lbwk\nMGT00001,名前,,,,\n,名前なし番号,,,,\nMGT00003,,,,,\n"
        let r = CatalogCSV.parse(csv)
        XCTAssertEqual(r.rows.count, 1)
        let d = r.rows[0].draft
        XCTAssertNil(d.jan)
        XCTAssertNil(d.releaseDate)
        XCTAssertEqual(d.manufacturer, "")
        XCTAssertFalse(d.isLBWK)                 // 空欄は推測しない
        XCTAssertEqual(d.catalogState, .provisional)
        XCTAssertEqual(r.errors.map(\.line), [3, 4])
        XCTAssertTrue(r.errors[0].message.contains("商品番号が空"))
        XCTAssertTrue(r.errors[1].message.contains("商品名が空"))
    }

    func testInvalidJANCodesAreReportedPerLine() {
        let csv = """
        product_number,name,jan
        MGT00001,A,4901234567894
        MGT00002,B,4901234567890
        MGT00003,C,490123456
        MGT00004,D,49O1234567894
        MGT00005,E,４９０１２３４５６７８９４
        MGT00006,F,4901-2345-6789-4
        """
        let r = CatalogCSV.parse(csv)
        XCTAssertEqual(r.rows.map(\.draft.productNumber), ["MGT00001", "MGT00005", "MGT00006"])
        XCTAssertEqual(r.rows.map { $0.draft.jan ?? "" }, ["4901234567894", "4901234567894", "4901234567894"])
        XCTAssertEqual(r.errors.map(\.line), [3, 4, 5])
        XCTAssertTrue(r.errors[0].message.contains("チェックディジット"))
        XCTAssertTrue(r.errors[1].message.contains("13桁または8桁"))
        XCTAssertTrue(r.errors[2].message.contains("数字以外"))
    }

    func testDuplicateProductNumbersAreDetectedAndSecondIsRejected() throws {
        let csv = "product_number,name\nMGT00001,A\nmgt-00001,B\nMGT00001-R,C\nMGT 00001,D\n"
        let r = CatalogCSV.parse(csv)
        XCTAssertEqual(CatalogCSV.duplicateRows(in: r), ["mgt-00001", "MGT 00001"])
        // アプリの取り込みと同じく、1行ずつ登録判定する
        var registered: [ProductRef] = []
        var rejected: [String] = []
        for row in r.rows {
            do {
                let decision = try RegistrationRules.evaluateInsert(row.draft, existing: registered)
                registered.append(ProductRef(productID: UUID(), productNumber: decision.draft.productNumber, jan: decision.draft.jan))
            } catch RegistrationError.duplicateNumber(let n) {
                rejected.append(n)
            }
        }
        XCTAssertEqual(registered.map(\.productNumber), ["MGT00001", "MGT00001-R"])
        XCTAssertEqual(rejected, ["mgt-00001", "MGT 00001"])
    }

    func testUTF16FilesAreRejectedWithReason() {
        var data = Data([0xFF, 0xFE])
        data.append(contentsOf: Array("product_number,name\n".utf16).flatMap { [UInt8($0 & 0xFF), UInt8($0 >> 8)] })
        guard case .failure(let reason) = TextDecoding.decodeDetailed(data) else {
            return XCTFail("UTF-16 を読めたことにしてはいけない")
        }
        XCTAssertEqual(reason, .unsupportedUnicodeVariant("UTF-16"))
        XCTAssertTrue(reason.description.contains("UTF-8 で保存し直して"))
        XCTAssertNil(TextDecoding.decode(data))
    }
}
