import SwiftUI
import SwiftData
import MiniGTCore

struct CatalogView: View {
    enum CatalogSection: String, CaseIterable, Identifiable {
        case all = "全商品", newArrivals = "新商品", review = "要確認"
        var id: String { rawValue }
    }

    @Environment(\.modelContext) private var context
    @Query(sort: \Product.normalizedNumber) private var products: [Product]
    @Query(sort: \SearchHistoryEntry.searchedAt, order: .reverse) private var history: [SearchHistoryEntry]

    @State private var query = ""
    @State private var section: CatalogSection = .all
    @State private var showingEditor = false

    private var visible: [Product] {
        let base: [Product]
        switch section {
        case .all: base = products.filter { $0.catalogState != .candidate }
        case .newArrivals: base = products.filter { $0.status.isNewArrival }
        case .review:
            let janDup = Set(CatalogRepository.janDuplicateGroups(products).flatMap { $0.map(\.productID) })
            base = products.filter { $0.catalogState != .confirmed || janDup.contains($0.productID) }
        }
        guard !query.trimmingCharacters(in: .whitespaces).isEmpty else { return base }
        let byID = Dictionary(base.map { ($0.productID, $0) }, uniquingKeysWith: { a, _ in a })
        return ProductSearch.search(query, in: base.map(\.searchable)).compactMap { byID[$0.item.id] }
    }

    var body: some View {
        NavigationStack {
            List {
                Picker("表示", selection: $section) {
                    ForEach(CatalogSection.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)

                if section == .review {
                    Text("仮登録・新商品候補・JAN重複の商品です。所有率の分母には入りません。詳細画面で確認して正式登録、または重複なら統合してください。")
                        .font(.system(size: 12)).foregroundStyle(Theme.textSecondary)
                        .listRowBackground(Color.clear)
                }

                let items = visible
                if items.isEmpty {
                    emptyState.listRowBackground(Color.clear)
                } else {
                    ForEach(items) { p in
                        NavigationLink(value: p) { ProductRow(product: p) }
                            .listRowBackground(Theme.background)
                            .listRowSeparatorTint(Theme.hairline)
                    }
                }
            }
            .listStyle(.plain)
            .screenBackground()
            .navigationTitle("CATALOG")
            .searchable(text: $query, prompt: "商品番号・JAN・車種・カラー")
            .searchSuggestions {
                if query.isEmpty {
                    ForEach(history.prefix(8)) { h in
                        Label(h.query, systemImage: "clock.arrow.circlepath").searchCompletion(h.query)
                    }
                }
            }
            .onSubmit(of: .search) { CollectionRepository.recordSearch(query, in: context) }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showingEditor = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel("商品を追加")
                }
            }
            .navigationDestination(for: Product.self) { ProductDetailView(product: $0) }
            .sheet(isPresented: $showingEditor) { ProductEditorView(product: nil) }
        }
    }

    @ViewBuilder private var emptyState: some View {
        if products.isEmpty {
            EmptyStateView(symbol: "square.grid.2x2",
                           title: "カタログは空です",
                           message: "公式データの取り込みはPhase 2で実装します。いまは右上の＋から手動で追加するか、設定からCSVを取り込めます。")
        } else if !query.isEmpty {
            EmptyStateView(symbol: "magnifyingglass", title: "見つかりません",
                           message: "「\(query)」に一致する商品は登録されていません。ハイフンや空白は無視して検索しています。")
        } else {
            EmptyStateView(symbol: "checkmark.circle", title: "該当なし", message: "この一覧に表示する商品はありません。")
        }
    }
}
