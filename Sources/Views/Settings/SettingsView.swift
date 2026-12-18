import SwiftUI
import SwiftData
import UniformTypeIdentifiers
import MiniGTCore

struct SettingsView: View {
    @Environment(\.modelContext) private var context
    @Query private var products: [Product]
    @Query private var units: [OwnedUnit]
    @Query private var sales: [SaleRecord]
    @AppStorage("catalogMarkedComplete") private var catalogMarkedComplete = false

    // ファイル選択の表示状態と種類は分けて持つ。選択後に isPresented が先に false になっても種類が失われないように
    @State private var showImporter = false
    @State private var importKind: ImportKind = .catalogCSV
    @State private var resultMessage: String?
    @State private var exportURL: URL?

    enum ImportKind { case catalogCSV, backup }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("カタログの網羅を確認済み", isOn: $catalogMarkedComplete)
                } header: { Text("所有率") } footer: {
                    Text("オンにするまで、所有率は「暫定」と表示されます。公式の全商品数を確認できるまではオフのままにしてください。")
                }

                Section("データ") {
                    LabeledContent("商品", value: "\(products.count)")
                    LabeledContent("所有個体（売却済み含む）", value: "\(units.count)")
                    LabeledContent("売却記録", value: "\(sales.count)")
                }

                Section {
                    Button("全データをバックアップ（JSON）") { export(name: "MiniGT_backup", ext: "json") { try BackupService.makeBackup(context: context) } }
                    Button("バックアップから復元") { importKind = .backup; showImporter = true }
                } header: { Text("バックアップ") } footer: {
                    Text("復元は追加のみです。いまあるデータは消えず、同じIDのデータは今のものを残します。起動時にもデータベースの自動コピーを取っています（直近5世代）。")
                }

                Section {
                    Button("商品カタログCSVを取り込む") { importKind = .catalogCSV; showImporter = true }
                    Button("商品カタログCSVを書き出す") {
                        export(name: "MiniGT_catalog", ext: "csv") { Data(CatalogRepository.exportCatalogCSV(products).utf8) }
                    }
                    Button("購入履歴CSVを書き出す") {
                        export(name: "MiniGT_purchases", ext: "csv") { Data(CatalogRepository.exportUnitsCSV(units).utf8) }
                    }
                    Button("売却履歴CSVを書き出す") {
                        export(name: "MiniGT_sales", ext: "csv") { Data(CatalogRepository.exportSalesCSV(sales).utf8) }
                    }
                } header: { Text("CSV") } footer: {
                    Text("取り込みは既存商品を上書きしません。同じ商品番号の行はスキップし、JANが重複する行は仮登録にします。")
                }

                if let exportURL {
                    Section("書き出したファイル") {
                        ShareLink(item: exportURL) { Label(exportURL.lastPathComponent, systemImage: "square.and.arrow.up") }
                    }
                }

                Section {
                    ForEach(StoreCatalog.initial, id: \.name) { s in
                        HStack {
                            Text(s.name)
                            Spacer()
                            Text(s.plannedStatus).font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                } header: { Text("店舗連携（予定）") } footer: {
                    Text("どの店舗もまだ接続していません。API連携はPhase 5でバックエンドから行います。")
                }

                Section("通知") {
                    Text("新商品・値下がり・在庫復活の通知はPhase 4で実装します。").font(.footnote).foregroundStyle(.secondary)
                }

                Section("このアプリ") {
                    LabeledContent("バージョン", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "-")
                    LabeledContent("データ形式", value: "Schema \(SchemaV1.versionIdentifier.major).\(SchemaV1.versionIdentifier.minor).\(SchemaV1.versionIdentifier.patch)")
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("SETTINGS")
            .fileImporter(isPresented: $showImporter,
                          allowedContentTypes: importKind == .backup ? [.json] : [.commaSeparatedText, .plainText]) { result in
                handleImport(result, kind: importKind)
            }
            .alert("結果", isPresented: Binding(get: { resultMessage != nil }, set: { if !$0 { resultMessage = nil } })) {
                Button("OK") {}
            } message: { Text(resultMessage ?? "") }
        }
    }

    private func export(name: String, ext: String, make: () throws -> Data) {
        do {
            let stamp = Date.now.formatted(.iso8601.year().month().day())
            let url = URL.temporaryDirectory.appending(path: "\(name)_\(stamp).\(ext)")
            try make().write(to: url, options: .atomic)
            exportURL = url
        } catch {
            resultMessage = "書き出しに失敗しました：\(error)"
        }
    }

    private func handleImport(_ result: Result<URL, Error>, kind: ImportKind) {
        do {
            let url = try result.get()
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            let data = try Data(contentsOf: url)
            switch kind {
            case .backup:
                let s = try BackupService.restore(data, into: context)
                resultMessage = """
                商品 追加\(s.productsAdded) / 既存\(s.productsSkipped)
                所有個体 追加\(s.unitsAdded) / 既存\(s.unitsSkipped)
                売却 追加\(s.salesAdded) / 既存\(s.salesSkipped)
                欲しい 追加\(s.wishesAdded) / 既存\(s.wishesSkipped)
                \(s.orphans > 0 ? "紐付け先が見つからず復元できなかったもの \(s.orphans) 件" : "")
                \(s.conflicts > 0 ? "二重計上になるため戻さなかった売却 \(s.conflicts) 件" : "")
                """
            case .catalogCSV:
                // 文字コードの判定は MiniGTCore（Windows でもテストしている処理）に任せる
                let text: String
                switch TextDecoding.decodeDetailed(data) {
                case .success(let decoded): text = decoded.text
                case .failure(let reason): resultMessage = reason.description; return
                }
                let s = CatalogRepository.importCatalogCSV(text, in: context)
                if let e = s.saveError { resultMessage = e; return }
                var lines = ["追加 \(s.added) 件、スキップ \(s.skipped.count) 件、エラー \(s.errors.count) 件"]
                lines += s.warnings.prefix(5)
                lines += s.errors.prefix(5).map { "\($0.line)行目：\($0.message)" }
                lines += s.skipped.prefix(5)
                resultMessage = lines.joined(separator: "\n")
            }
        } catch {
            resultMessage = "読み込みに失敗しました。データは変更していません：\(error)"
        }
    }
}

/// 調査時点での各店舗の連携方針（設計書「外部サイト調査結果」と対応）
enum StoreCatalog {
    struct Entry { let name: String; let plannedStatus: String }
    static let initial: [Entry] = [
        .init(name: "MINI GT公式", plannedStatus: "手動確認（規約確認後に判断）"),
        .init(name: "サンリッチジャパン", plannedStatus: "手動確認（規約確認後に判断）"),
        .init(name: "楽天市場", plannedStatus: "API連携予定"),
        .init(name: "Yahoo!ショッピング", plannedStatus: "API連携予定"),
        .init(name: "eBay", plannedStatus: "API連携予定（出品価格のみ）"),
        .init(name: "Amazon Japan", plannedStatus: "一時停止（承認が必要）"),
        .init(name: "メルカリ", plannedStatus: "検索リンクのみ"),
        .init(name: "Yahoo!オークション", plannedStatus: "検索リンクのみ"),
        .init(name: "Yahoo!フリマ", plannedStatus: "検索リンクのみ"),
        .init(name: "あみあみ・ホビーサーチ・Joshin", plannedStatus: "検索リンクのみ"),
    ]
}
