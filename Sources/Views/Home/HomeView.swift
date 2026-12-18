import SwiftUI
import SwiftData
import MiniGTCore

struct HomeView: View {
    @Query(sort: \Product.createdAt, order: .reverse) private var products: [Product]
    @Query(sort: \OwnedUnit.createdAt, order: .reverse) private var units: [OwnedUnit]
    @AppStorage("catalogMarkedComplete") private var catalogMarkedComplete = false

    private var stats: CollectionStats {
        CollectionStats.compute(products.map(\.statsInput), catalogMarkedComplete: catalogMarkedComplete)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                let s = stats
                VStack(alignment: .leading, spacing: 18) {
                    header(s)
                    numbers(s)
                    if s.lbwk.total > 0 {
                        Panel { RateBar(title: "LBWK", stats: s.lbwk, highlight: true) }
                    }
                    if !s.bySeries.isEmpty { seriesPanel(s) }
                    recentUnits
                    newArrivals
                    marketPanel
                }
                .padding(.horizontal, Theme.gutter)
                .padding(.bottom, 32)
            }
            .screenBackground()
            .navigationTitle("GARAGE")
            .navigationDestination(for: Product.self) { ProductDetailView(product: $0) }
        }
    }

    private func header(_ s: CollectionStats) -> some View {
        Panel {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Eyebrow("登録済みカタログ内の所有率")
                    Spacer()
                    if s.isProvisional { Tag(text: "暫定", tint: Theme.warning) }
                }
                HStack(alignment: .lastTextBaseline, spacing: 6) {
                    Text(s.catalog.rate.map { String(format: "%.1f", $0) } ?? "—")
                        .font(.display(64, weight: .heavy))
                        .monospacedDigit()
                        .foregroundStyle(Theme.textPrimary)
                        .contentTransition(.numericText())
                    Text("%").font(.display(24)).foregroundStyle(Theme.textSecondary)
                }
                RateBar(title: "正式登録 \(s.catalog.total) 商品中 \(s.catalog.owned) 種類", stats: s.catalog)
                Text(provisionalNote(s))
                    .font(.system(size: 11))
                    .foregroundStyle(Theme.textTertiary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.top, 4)
    }

    private func provisionalNote(_ s: CollectionStats) -> String {
        var parts = ["MINI GT全商品に対する割合ではありません。"]
        if s.unconfirmedProducts > 0 {
            parts.append("仮登録・候補の \(s.unconfirmedProducts) 商品（うち所有 \(s.unconfirmedOwned)）は分母に含めていません。")
        }
        if !catalogMarkedComplete { parts.append("カタログの網羅を確認するまで暫定値です。") }
        return parts.joined(separator: " ")
    }

    private func numbers(_ s: CollectionStats) -> some View {
        Panel {
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 18) {
                GridRow {
                    StatBlock(label: "所有台数", value: "\(s.totalUnits)")
                    StatBlock(label: "所有種類", value: "\(s.catalog.owned + s.unconfirmedOwned)")
                    StatBlock(label: "欲しい", value: "\(s.wishCount)")
                }
                Divider().overlay(Theme.hairline).gridCellColumns(3)
                GridRow {
                    StatBlock(label: "未所有", value: "\(s.catalog.unowned)", footnote: "正式登録のうち")
                    StatBlock(label: "購入金額", value: Format.yen(s.purchaseTotal),
                              footnote: s.unknownPriceUnits > 0 ? "価格未入力 \(s.unknownPriceUnits) 台を除く" : "送料込み")
                        .gridCellColumns(2)
                }
            }
        }
    }

    private func seriesPanel(_ s: CollectionStats) -> some View {
        Panel {
            VStack(alignment: .leading, spacing: 14) {
                Eyebrow("シリーズ別（正式登録のみ）")
                ForEach(s.bySeries.prefix(8)) { RateBar(title: $0.series, stats: $0.stats) }
            }
        }
    }

    @ViewBuilder private var recentUnits: some View {
        let recent = Array(units.prefix(10)).compactMap(\.product)
        if !recent.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Eyebrow("最近追加した所有品")
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 12) {
                        ForEach(Array(recent.enumerated()), id: \.offset) { _, p in
                            NavigationLink(value: p) { ProductCard(product: p).frame(width: 150) }
                                .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder private var newArrivals: some View {
        let items = products.filter { $0.status.isNewArrival }.prefix(10)
        VStack(alignment: .leading, spacing: 10) {
            Eyebrow("新着商品")
            if items.isEmpty {
                Panel {
                    Text("新商品の自動検出はPhase 4で実装します。現在は手動・CSVで登録した商品のうち、ステータスが「新商品・発売予定・予約受付中」のものを表示します。")
                        .font(.system(size: 12)).foregroundStyle(Theme.textSecondary)
                }
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 12) {
                        ForEach(Array(items)) { p in
                            NavigationLink(value: p) { ProductCard(product: p).frame(width: 150) }.buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    private var marketPanel: some View {
        Panel {
            VStack(alignment: .leading, spacing: 8) {
                Eyebrow("市場価値・価格変動")
                Text("未取得").font(.display(22)).foregroundStyle(Theme.textSecondary)
                Text("価格データの取得はPhase 5〜6で実装します。それまで推定値は表示しません。")
                    .font(.system(size: 12)).foregroundStyle(Theme.textTertiary)
            }
        }
    }
}
