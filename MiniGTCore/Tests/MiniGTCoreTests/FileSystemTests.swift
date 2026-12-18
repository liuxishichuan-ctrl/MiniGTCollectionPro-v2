// 第2版で追加：いろいろなフォルダ名でのファイル操作（読み込み・書き込み・バックアップ・復元・スナップショット）。
// Windows では、空白・日本語・長いパス（260文字超）で問題が出やすいので、それぞれ同じ手順で確かめる。
import XCTest
@testable import MiniGTCore

final class FileSystemTests: XCTestCase {
    var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("minigt-fs-\(UUID().uuidString.prefix(8))", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    /// 決まった手順をそのフォルダで実行する。どこかで失敗すればテストの失敗になる。
    func exerciseFileOperations(in base: URL, file: StaticString = #filePath, line: UInt = #line) throws {
        let fm = FileManager.default
        try fm.createDirectory(at: base, withIntermediateDirectories: true)

        // 1. CSV の書き込みと読み込み（日本語を含む UTF-8）
        let csvURL = base.appendingPathComponent("カタログ catalog.csv")
        try Data("product_number,name\r\nMGT00001,日産 スカイライン\r\nMGT00002,Porsche 911\r\n".utf8).write(to: csvURL)
        let decoded = try TextDecoding.decodeDetailed(Data(contentsOf: csvURL)).get()
        XCTAssertEqual(CatalogCSV.parse(decoded.text).rows.map(\.draft.name), ["日産 スカイライン", "Porsche 911"], file: file, line: line)

        // 2. バックアップの書き出し → 読み込み → 復元
        let p = Fixtures.product("MGT00001")
        let u = Fixtures.unit(product: p.productID)
        let backupURL = base.appendingPathComponent("MiniGT_backup 2026-12-19.json")
        try Fixtures.data(Fixtures.file(products: [p], units: [u], sales: [Fixtures.sale(unit: u.unitID)])).write(to: backupURL)
        let store = InMemoryStore()
        let summary = try store.restore(Data(contentsOf: backupURL))
        XCTAssertEqual(summary, RestoreSummary(productsAdded: 1, unitsAdded: 1, salesAdded: 1), file: file, line: line)

        // 3. データベースファイルのスナップショットと世代管理（6回取って5世代残る）
        let storeFile = base.appendingPathComponent("MiniGTCollectionPro.store")
        try Data("db".utf8).write(to: storeFile)
        try Data("wal".utf8).write(to: base.appendingPathComponent("MiniGTCollectionPro.store-wal"))
        let snaps = base.appendingPathComponent("StoreSnapshots", isDirectory: true)
        var last: URL?
        for i in 0..<6 {
            last = try FileSnapshot.take(store: storeFile, into: snaps, label: "v\(i)", now: Date(timeIntervalSince1970: Double(1_000_000_000 + i)))
        }
        let removed = try FileSnapshot.rotate(snaps, keep: 5)
        XCTAssertEqual(removed.count, 1, file: file, line: line)
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: snaps.path).count, 5, file: file, line: line)
        let newest = try XCTUnwrap(last)
        XCTAssertEqual(try Data(contentsOf: newest.appendingPathComponent("MiniGTCollectionPro.store-wal")), Data("wal".utf8), file: file, line: line)
        XCTAssertEqual(try Data(contentsOf: storeFile), Data("db".utf8), file: file, line: line)   // 元は変わらない
    }

    func testPlainASCIIPath() throws {
        try exerciseFileOperations(in: root.appendingPathComponent("MiniGT01", isDirectory: true))
    }

    func testPathWithSpaces() throws {
        try exerciseFileOperations(in: root.appendingPathComponent("My Collection Data", isDirectory: true)
                                            .appendingPathComponent("sub folder", isDirectory: true))
    }

    func testPathWithJapanese() throws {
        try exerciseFileOperations(in: root.appendingPathComponent("ミニカー コレクション", isDirectory: true)
                                            .appendingPathComponent("バックアップ", isDirectory: true))
    }

    func testLongPathOver260Characters() throws {
        var base = root!
        while base.path.count < 300 {
            base = base.appendingPathComponent("long_folder_name_for_path_test_\(base.pathComponents.count)", isDirectory: true)
        }
        let length = base.path.count
        // まず作れるかだけ確かめる。作れないのが OS の設定（長いパスが無効）によるものなら、理由を付けてスキップする
        do {
            try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
            try Data("probe".utf8).write(to: base.appendingPathComponent("probe.txt"))
        } catch {
            throw XCTSkip("\(length) 文字のパスを作れませんでした（Windows の長いパスの設定が無効な可能性）：\(error)")
        }
        XCTAssertGreaterThan(length, 260)
        try exerciseFileOperations(in: base)
    }

    func testRotationTouchesOnlySnapshotFolders() throws {
        let fm = FileManager.default
        let parent = root.appendingPathComponent("snaps", isDirectory: true)
        for i in 1...3 {
            try fm.createDirectory(at: parent.appendingPathComponent("2026010\(i)T000000_v\(i)", isDirectory: true), withIntermediateDirectories: true)
        }
        // スナップショットではないフォルダ・ファイル（名前が似ていても形が違うもの）は消さない
        try fm.createDirectory(at: parent.appendingPathComponent("ユーザーのフォルダ", isDirectory: true), withIntermediateDirectories: true)
        try fm.createDirectory(at: parent.appendingPathComponent("20260101-000000_v0", isDirectory: true), withIntermediateDirectories: true)
        try Data("x".utf8).write(to: parent.appendingPathComponent("20260100T000000_file"))
        let removed = try FileSnapshot.rotate(parent, keep: 1)
        XCTAssertEqual(removed, ["20260102T000000_v2", "20260101T000000_v1"])
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: parent.path).sorted(),
                       ["20260100T000000_file", "20260101-000000_v0", "20260103T000000_v3", "ユーザーのフォルダ"])
        XCTAssertTrue(FileSnapshot.isSnapshotFolderName(FileSnapshot.folderName(now: Date(timeIntervalSince1970: 0), label: "v1")))
    }
}
