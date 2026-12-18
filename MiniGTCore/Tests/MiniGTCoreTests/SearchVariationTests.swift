// 第2版で追加：商品検索の入力ゆれ（大小文字・全角半角・ハイフン・空白・前方/部分一致・数字のみ・-L/-R・JAN 重複・名前の表記揺れ）
import XCTest
@testable import MiniGTCore

final class SearchVariationTests: XCTestCase {
    let idL = UUID(), idR = UUID(), idSky = UUID(), idPorsche = UUID(), idBenz = UUID()

    lazy var catalog: [SearchableProduct] = [
        item("MGT01335-L", "Nissan Skyline GT-R (R34) V-Spec II Bayside Blue LHD", jan: "4901234567894", id: idL),
        item("MGT01335-R", "Nissan Skyline GT-R (R34) V-Spec II Bayside Blue RHD", jan: "4901234567894", id: idR),
        item("MGT00600", "日産 スカイライン GT-R ニスモ", id: idSky, manufacturer: "日産"),
        item("MGT00700", "ポルシェ 911 カレラ RS 2.7", id: idPorsche, manufacturer: "ポルシェ"),
        item("MGT00800", "Mercedes-Benz G 63 AMG", id: idBenz, manufacturer: "Mercedes-Benz"),
    ]

    func item(_ number: String, _ name: String, jan: String? = nil, id: UUID, manufacturer: String = "Nissan") -> SearchableProduct {
        SearchableProduct(key: ProductNumber.normalize(number), productNumber: number, jan: jan, name: name,
                          carModel: "", color: "", manufacturer: manufacturer, id: id)
    }

    func ids(_ q: String) -> [UUID] { ProductSearch.search(q, in: catalog).map { $0.item.id } }
    func first(_ q: String) -> SearchHit? { ProductSearch.search(q, in: catalog).first }

    func testUpperAndLowerCaseGiveSameResult() {
        XCTAssertEqual(ids("mgt01335-r"), ids("MGT01335-R"))
        XCTAssertEqual(first("mgt01335-r")?.item.id, idR)
        XCTAssertEqual(first("mgt01335-r")?.rank, .exact)
    }

    func testFullwidthAndHalfwidthGiveSameResult() {
        XCTAssertEqual(ids("ＭＧＴ０１３３５－Ｒ"), ids("MGT01335-R"))
        XCTAssertEqual(ids("ｍｇｔ　０１３３５ｒ"), ids("MGT01335-R"))
    }

    func testHyphensAreOptional() {
        for q in ["MGT01335R", "MGT-01335-R", "MGT‐01335‐R"] {
            XCTAssertEqual(first(q)?.item.id, idR, q)
            XCTAssertEqual(first(q)?.rank, .exact, q)
        }
    }

    func testSpacesAreIgnored() {
        XCTAssertEqual(first("MGT 01335 R")?.item.id, idR)
        XCTAssertEqual(first("  mgt01335r  ")?.rank, .exact)
    }

    func testPrefixMatchFindsBothVariationsInNumberOrder() {
        let hits = ProductSearch.search("mgt0133", in: catalog)
        XCTAssertEqual(hits.map { $0.item.id }, [idL, idR])
        XCTAssertTrue(hits.allSatisfy { $0.rank == .numberPrefix })
    }

    func testPartialMatchInsideNumber() {
        let hits = ProductSearch.search("1335R", in: catalog)
        XCTAssertEqual(hits.map { $0.item.id }, [idR])
        XCTAssertEqual(hits.first?.rank, .numberContains)
    }

    func testDigitsOnlyIncludingFullwidthDigits() {
        XCTAssertEqual(ids("1335"), [idL, idR])
        XCTAssertEqual(ids("１３３５"), [idL, idR])
        XCTAssertEqual(ids("00600"), [idSky])
    }

    func testLeftAndRightHandDriveAreNeverMerged() throws {
        XCTAssertEqual(ids("MGT01335-L"), [idL])                 // -R は出ない
        XCTAssertFalse(ProductIdentity.isSameNumber("MGT01335-L", "MGT01335-R"))
        // -L が登録済みでも -R は新しい商品として登録できる（JAN が同じなら仮登録＋警告）
        let existing = [ProductRef(productID: idL, productNumber: "MGT01335-L", jan: "4901234567894")]
        let decision = try RegistrationRules.evaluateInsert(
            ProductDraft(productNumber: "MGT01335-R", jan: "4901234567894", name: "R", catalogState: .confirmed, scaleConfirmed: true),
            existing: existing)
        XCTAssertEqual(decision.draft.catalogState, .provisional)
        XCTAssertEqual(decision.warnings.count, 1)
    }

    func testSharedJANShowsBothAsDuplicateCandidates() {
        let hits = ProductSearch.search("4901234567894", in: catalog)
        XCTAssertEqual(hits.map { $0.item.id }, [idL, idR])
        XCTAssertTrue(hits.allSatisfy { $0.rank == .exact })
        let refs = catalog.map { ProductRef(productID: $0.id, productNumber: $0.productNumber, jan: $0.jan) }
        let groups = ProductIdentity.janDuplicateGroups(refs)
        XCTAssertEqual(groups.map { $0.map(\.productID) }, [[idL, idR]])
    }

    func testNameVariationsAreMatched() {
        XCTAssertEqual(ids("ｽｶｲﾗｲﾝ"), [idSky])          // 半角カナ
        XCTAssertEqual(ids("すかいらいん"), [idSky])       // ひらがな
        XCTAssertEqual(ids("ｽｶｲﾗｲﾝ GTR ﾆｽﾓ"), [idSky])   // 半角カナ＋ハイフンなし
        XCTAssertEqual(ids("ニスモ スカイライン"), [])      // 語順が違うものは一致させない
        XCTAssertEqual(ids("スカイラインGT-Rニスモ"), [idSky]) // 空白の有無
        XCTAssertEqual(ids("ﾎﾟﾙｼｪ"), [idPorsche])         // 半濁点・小さいカナ
        XCTAssertEqual(ids("carrera rs2.7"), [])           // 英語表記とカタカナ表記は別物として扱う
        XCTAssertEqual(ids("ｶﾚﾗRS2.7"), [idPorsche])
        XCTAssertEqual(ids("mercedes benz"), [idBenz])
        XCTAssertEqual(ids("MERCEDES-BENZ G63"), [idBenz])
        XCTAssertEqual(ids("skyline gtr"), [idL, idR])
        XCTAssertEqual(ids("ｂａｙｓｉｄｅ"), [idL, idR])   // 全角英字
    }

    func testFoldFunction() {
        XCTAssertEqual(TextNormalizer.fold("ｽｶｲﾗｲﾝ GT-R"), "スカイラインgtr")
        XCTAssertEqual(TextNormalizer.fold("ｶﾞﾔﾙﾄﾞ"), "ガヤルド")
        XCTAssertEqual(TextNormalizer.fold("ｳﾞｪﾙｻｲﾕ"), "ヴェルサイユ")
        XCTAssertEqual(TextNormalizer.fold("ﾊﾟｲｵﾆｱ･ｾﾀﾞﾝ"), "パイオニアセダン")
        XCTAssertEqual(TextNormalizer.fold("らんぼるぎーに"), "ランボルギーニ")   // 長音は残す
        XCTAssertEqual(TextNormalizer.fold("Ｍｅｒｃｅｄｅｓ－Ｂｅｎｚ"), "mercedesbenz")
        XCTAssertEqual(TextNormalizer.fold(" - ・ "), "")
        XCTAssertEqual(ids(" - ・ "), [])                 // 区切り文字だけの検索は何も返さない
    }
}
