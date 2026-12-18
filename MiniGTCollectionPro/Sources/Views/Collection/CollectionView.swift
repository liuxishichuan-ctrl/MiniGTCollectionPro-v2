import SwiftUI
import SwiftData
import MiniGTCore

struct CollectionView: View {
    enum Mode: String, CaseIterable, Identifiable {
        case owned = "所有", wish = "欲しい❤️", purchases = "購入履歴"
        var id: String { rawValue }
    }
    enum Layout { case grid, list }

    @Query(sort: \Product.normalizedNumber) private var products: [Product]
    @Query(sort: \OwnedUnit.createdAt, order: .reverse) private var units: [OwnedUnit]
    @Query(sort: \WishItem.priority) private var wishes: [WishItem]

    @State private var mode: Mode = .owned
    @State private var layout: Layout = .grid
    @State private var filter: BrandFilter = .all
    @AppStorage("catalogMarkedComplete") private var catalogMarkedComplete = false

    private struct WishEntry: Identifiable {
        let wish: WishItem
        let product: Product
        var id: UUID { product.productID }
    }

    private var owned: [Product] {
        products.filter { $0.isOwned && filter.matches(manufacturer: $0.manufacturer, isLBWK: $0.isLBWK) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Picker("表示", selection: $mode) {
                        ForEach(Mode.allCases) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.segmented)

                    switch mode {
                    case .owned: ownedSection
                    case .wish: wishSection
                    case .purchases: purchaseSection
                    }
                }
                .padding(.horizontal, Theme.gutter)
                .padding(.bottom, 32)
            }
            .screenBackground()
            .navigationTitle("COLLECTION")
            .toolbar {
                if mode == .owned {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            withAnimation(.easeInOut(duration: 0.2)) { layout = layout == .grid ? .list : .grid }
                        } label: { Image(systemName: layout == .grid ? "list.bullet" : "square.grid.2x2") }
                    }
                }
            }
            .navigationDestination(for: Product.self) { ProductDetailView(product: $0) }
        }
    }

    // MARK: 所有

    @ViewBuilder private var ownedSection: some View {
        filterChips
        if filter == .lbwk { lbwkSummary }
        let items = owned
        if items.isEmpty {
            EmptyStateView(symbol: "car.side", title: "所有品はまだありません",
                           message: "カタログの商品詳細で「所有済みにする」を押すと、ここに並びます。")
        } else if layout == .grid {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)], spacing: 22) {
                ForEach(items) { p in
                    NavigationLink(value: p) { ProductCard(product: p) }.buttonStyle(.plain)
                }
            }
        } else {
            LazyVStack(spacing: 10) {
                ForEach(items) { p in
                    NavigationLink(value: p) {
                        HStack {
                            ProductRow(product: p, showStatus: false)
                            VStack(alignment: .trailing, spacing: 2) {
                                Text("×\(p.ownedCount)").font(.number(13, weight: .semibold))
                                Text(Format.yen(p.ownedUnits.compactMap(\.purchasePrice).reduce(0, +)))
                                    .font(.number(10)).foregroundStyle(Theme.textTertiary)
                            }
                        }
                    }
                    .buttonStyle(.plain)
                    Divider().overlay(Theme.hairline)
                }
            }
        }
    }

    private var filterChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(BrandFilter.allCases) { f in
                    let selected = filter == f
                    Button {
                        withAnimation(.snappy(duration: 0.2)) { filter = f }
                    } label: {
                        Text(f.label)
                            .font(.system(size: 12, weight: .semibold))
                            .padding(.horizontal, 14).padding(.vertical, 8)
                            .foregroundStyle(selected ? Theme.background : (f == .lbwk ? Theme.accent : Theme.textPrimary))
                            .background(selected ? (f == .lbwk ? Theme.accent : Theme.textPrimary) : Theme.surface, in: Capsule())
                            .overlay(Capsule().strokeBorder(Theme.hairline))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .sensoryFeedback(.selection, trigger: filter)
    }

    private var lbwkSummary: some View {
        let s = CollectionStats.compute(products.map(\.statsInput), catalogMarkedComplete: catalogMarkedComplete)
        return Panel {
            VStack(alignment: .leading, spacing: 12) {
                HStack { Eyebrow("LBWK（正式登録のみ）", color: Theme.accent); Spacer(); if s.isProvisional { Tag(text: "暫定", tint: Theme.warning) } }
                HStack {
                    StatBlock(label: "収集率", value: Format.percent(s.lbwk.rate))
                    StatBlock(label: "所有", value: "\(s.lbwk.owned)")
                    StatBlock(label: "未所有", value: "\(s.lbwk.unowned)")
                }
                RateBar(title: "登録済み LBWK \(s.lbwk.total) 商品", stats: s.lbwk, highlight: true)
            }
        }
    }

    // MARK: 欲しい

    @ViewBuilder private var wishSection: some View {
        let items = wishes.compactMap { w in w.product.map { WishEntry(wish: w, product: $0) } }
        if items.isEmpty {
            EmptyStateView(symbol: "heart", title: "欲しい商品はまだありません",
                           message: "商品画像のハートをタップすると追加されます。所有状態とは別に管理します。")
        } else {
            LazyVStack(spacing: 10) {
                ForEach(items) { entry in
                    let wish = entry.wish, p = entry.product
                    NavigationLink(value: p) {
                        VStack(alignment: .leading, spacing: 4) {
                            ProductRow(product: p, showStatus: false)
                            // 商品名と重ならないよう、価格は行の下に置く
                            HStack(spacing: 12) {
                                Text("希望 \(Format.yen(wish.targetPrice))").font(.number(10))
                                Text("最安値 未取得").font(.number(10)).foregroundStyle(Theme.textTertiary)
                            }
                            .padding(.leading, 90)
                        }
                    }
                    .buttonStyle(.plain)
                    Divider().overlay(Theme.hairline)
                }
            }
        }
    }

    // MARK: 購入履歴

    @ViewBuilder private var purchaseSection: some View {
        if units.isEmpty {
            EmptyStateView(symbol: "bag", title: "購入履歴はありません", message: "所有を記録すると1台ずつここに残ります。")
        } else {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(units) { u in
                    if let p = u.product {
                        NavigationLink(value: p) {
                            HStack(alignment: .top) {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(p.productNumber).font(.number(11)).foregroundStyle(Theme.silver)
                                    Text(p.name).font(.system(size: 14, weight: .medium)).lineLimit(1)
                                    Text([Format.date(u.purchasedAt), u.purchaseStore].filter { !$0.isEmpty }.joined(separator: " · "))
                                        .font(.system(size: 11)).foregroundStyle(Theme.textTertiary)
                                }
                                Spacer()
                                VStack(alignment: .trailing, spacing: 3) {
                                    Text(Format.yen(u.purchasePrice)).font(.number(14, weight: .semibold))
                                    if u.isSold { Tag(text: "売却済み", tint: Theme.textSecondary) }
                                }
                            }
                            .padding(.vertical, 10)
                        }
                        .buttonStyle(.plain)
                        Divider().overlay(Theme.hairline)
                    }
                }
            }
        }
    }
}
