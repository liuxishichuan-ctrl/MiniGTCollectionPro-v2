import SwiftUI
import SwiftData
import MiniGTCore

struct ProductDetailView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @Bindable var product: Product

    @State private var showingEditor = false
    @State private var showingAddUnit = false
    @State private var showingWishEditor = false
    @State private var showingMerge = false
    @State private var sellingUnit: OwnedUnit?
    @State private var alertMessage: String?
    @State private var confirmDelete = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                ProductImageView(urlString: product.imageURL, productNumber: product.productNumber, cornerRadius: 18)
                    .aspectRatio(4 / 3, contentMode: .fit)
                    .overlay(alignment: .topTrailing) {
                        HeartButton(isOn: product.isWished) {
                            withAnimation(.spring(duration: 0.3)) { CollectionRepository.toggleWish(product, in: context) }
                        }
                        .padding(10)
                    }
                titleBlock
                actionRow
                if product.catalogState != .confirmed { reviewPanel }
                unitsPanel
                if let wish = product.wish { wishPanel(wish) }
                specPanel
                marketPanel
                sourcePanel
            }
            .padding(.horizontal, Theme.gutter)
            .padding(.bottom, 40)
        }
        .screenBackground()
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("商品情報を編集", systemImage: "pencil") { showingEditor = true }
                    Button("重複商品を統合…", systemImage: "arrow.triangle.merge") { showingMerge = true }
                    Button("削除", systemImage: "trash", role: .destructive) { confirmDelete = true }
                } label: { Image(systemName: "ellipsis.circle") }
            }
        }
        .sheet(isPresented: $showingEditor) { ProductEditorView(product: product) }
        .sheet(isPresented: $showingAddUnit) { UnitEditorView(product: product) }
        .sheet(isPresented: $showingWishEditor) { WishEditorView(product: product) }
        .sheet(isPresented: $showingMerge) { MergePickerView(target: product) }
        .sheet(item: $sellingUnit) { SaleEditorView(unit: $0) }
        .alert("確認", isPresented: Binding(get: { alertMessage != nil }, set: { if !$0 { alertMessage = nil } })) {
            Button("OK") {}
        } message: { Text(alertMessage ?? "") }
        .confirmationDialog("この商品を削除しますか？", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("削除", role: .destructive) { deleteProduct() }
        } message: { Text("所有・欲しい・売却の記録がある商品は削除できません。") }
    }

    /// 削除できるか先に確かめ、画面を閉じてから削除する（削除済みの商品を表示中の画面が読まないように）
    private func deleteProduct() {
        guard product.units.isEmpty, product.wish == nil else {
            alertMessage = "\(CatalogRepository.RepoError.hasPersonalData(product.productNumber))"
            return
        }
        let target = product
        let ctx = context
        dismiss()
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(400))
            do { try CatalogRepository.delete(target, in: ctx); try ctx.save() }
            catch { print("Product delete failed: \(error)") }
        }
    }

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(product.productNumber).font(.number(13, weight: .semibold)).foregroundStyle(Theme.silver)
                    .lineLimit(1).minimumScaleFactor(0.7).layoutPriority(1)
                if product.isLBWK { Tag(text: "LBWK", tint: Theme.accent) }
                Tag(text: product.status.label)
                if product.catalogState != .confirmed { Tag(text: product.catalogState.label, tint: Theme.warning) }
            }
            Text(product.name).font(.display(26)).foregroundStyle(Theme.textPrimary).fixedSize(horizontal: false, vertical: true)
            if let jan = product.jan {
                Text("JAN \(jan)").font(.number(11)).foregroundStyle(Theme.textTertiary).textSelection(.enabled)
            }
        }
    }

    private var actionRow: some View {
        HStack(spacing: 10) {
            Button { showingAddUnit = true } label: {
                Label(product.isOwned ? "もう1台追加" : "所有済みにする", systemImage: "plus.circle.fill")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent).tint(Theme.textPrimary).foregroundStyle(Theme.background)

            Button {
                product.isFavorite.toggle()
            } label: {
                Image(systemName: product.isFavorite ? "star.fill" : "star")
                    .foregroundStyle(product.isFavorite ? Theme.warning : Theme.textPrimary)
                    .contentTransition(.symbolEffect(.replace))
            }
            .buttonStyle(.bordered).tint(Theme.silver)
            .accessibilityLabel(product.isFavorite ? "お気に入りを解除" : "お気に入り")

            if product.isWished {
                Button { showingWishEditor = true } label: { Image(systemName: "heart.text.square") }
                    .buttonStyle(.bordered).tint(Theme.accent)
                    .accessibilityLabel("欲しい商品の設定")
            }
        }
        .controlSize(.large)
    }

    private var reviewPanel: some View {
        Panel {
            VStack(alignment: .leading, spacing: 10) {
                Eyebrow("要確認", color: Theme.warning)
                Text("この商品は\(product.catalogState.label)です。所有率の分母には含めていません。情報を確認し、1/64であることを確かめてから正式登録してください。")
                    .font(.system(size: 13)).foregroundStyle(Theme.textSecondary)
                Button("正式登録する") {
                    do { try CatalogRepository.promote(product, in: context); try context.save() }
                    catch { alertMessage = "\(error)" }
                }
                .buttonStyle(.bordered).tint(Theme.warning)
            }
        }
    }

    private var unitsPanel: some View {
        Panel {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Eyebrow("所有個体")
                    Spacer()
                    Text("所有 \(product.ownedCount) / 記録 \(product.units.count)").font(.number(11)).foregroundStyle(Theme.textTertiary)
                }
                if product.units.isEmpty {
                    Text("まだ所有していません。").font(.system(size: 13)).foregroundStyle(Theme.textSecondary)
                }
                ForEach(product.units.sorted { $0.createdAt < $1.createdAt }) { unit in
                    UnitRow(unit: unit,
                            onSell: { sellingUnit = unit },
                            onCancelSale: { if let s = unit.activeSale { CollectionRepository.cancelSale(s) } },
                            onDelete: {
                                do { try CollectionRepository.deleteUnit(unit, in: context) }
                                catch { alertMessage = "\(error)" }
                            })
                    if unit.persistentModelID != product.units.sorted(by: { $0.createdAt < $1.createdAt }).last?.persistentModelID {
                        Divider().overlay(Theme.hairline)
                    }
                }
            }
        }
    }

    private func wishPanel(_ wish: WishItem) -> some View {
        Panel {
            VStack(alignment: .leading, spacing: 8) {
                Eyebrow("欲しい❤️", color: Theme.accent)
                HStack {
                    VStack(alignment: .leading) {
                        Text("希望価格").font(.system(size: 11)).foregroundStyle(Theme.textTertiary)
                        Text(Format.yen(wish.targetPrice)).font(.number(15, weight: .semibold))
                    }
                    Spacer()
                    VStack(alignment: .trailing) {
                        Text("優先度").font(.system(size: 11)).foregroundStyle(Theme.textTertiary)
                        Text(["", "高", "中", "低"][max(1, min(3, wish.priority))]).font(.system(size: 15, weight: .semibold))
                    }
                }
                if !wish.memo.isEmpty { Text(wish.memo).font(.system(size: 13)).foregroundStyle(Theme.textSecondary) }
            }
        }
    }

    private var specPanel: some View {
        Panel {
            VStack(spacing: 0) {
                spec("メーカー", product.manufacturer)
                spec("車種", product.carModel)
                spec("カラー", product.color)
                spec("シリーズ", product.series)
                spec("ハンドル", product.steering.label)
                spec("発売日", product.releaseDate.map { Format.date($0) } ?? "")
                spec("限定", product.limitedInfo ?? "")
                spec("コラボ", product.collabInfo ?? "")
                spec("1/64確認", product.scaleConfirmed ? "確認済み" : "未確認")
            }
        }
    }

    private func spec(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).font(.system(size: 12)).foregroundStyle(Theme.textTertiary).frame(width: 80, alignment: .leading)
            Text(value.isEmpty ? "未確認" : value)
                .font(.system(size: 14))
                .foregroundStyle(value.isEmpty ? Theme.textTertiary : Theme.textPrimary)
            Spacer()
        }
        .padding(.vertical, 8)
        .overlay(alignment: .bottom) { Rectangle().fill(Theme.hairline).frame(height: 0.5) }
    }

    private var marketPanel: some View {
        Panel {
            VStack(alignment: .leading, spacing: 10) {
                Eyebrow("価格")
                HStack(spacing: 10) {
                    Button {} label: { Label("最安値を探す", systemImage: "magnifyingglass").frame(maxWidth: .infinity) }
                    Button {} label: { Label("価格推移", systemImage: "chart.xyaxis.line").frame(maxWidth: .infinity) }
                }
                .buttonStyle(.bordered).tint(Theme.silver).disabled(true)
                Text("店舗比較はPhase 5、価格推移はPhase 6で実装します。").font(.system(size: 11)).foregroundStyle(Theme.textTertiary)
            }
        }
    }

    private var sourcePanel: some View {
        VStack(alignment: .leading, spacing: 6) {
            Eyebrow("出典")
            Group {
                Text("商品情報：\(product.sourceName)") + Text(product.lastVerifiedAt.map { "（最終確認 \(Format.date($0))）" } ?? "（最終確認日なし）")
                if product.imageURL != nil {
                    Text("画像：\(product.imageSourceName ?? product.imageSourceURL ?? "出典未記録")")
                }
            }
            .font(.system(size: 11)).foregroundStyle(Theme.textTertiary)
            if let s = product.officialURL, let url = URL(string: s) {
                Link("公式ページを開く", destination: url).font(.system(size: 12, weight: .medium))
            }
        }
    }
}

struct UnitRow: View {
    let unit: OwnedUnit
    let onSell: () -> Void
    let onCancelSale: () -> Void
    let onDelete: () -> Void

    var body: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(Format.yen(unit.purchasePrice)).font(.number(14, weight: .semibold))
                    if let s = unit.purchaseShipping { Text("＋送料 \(Format.yen(s))").font(.system(size: 11)).foregroundStyle(Theme.textTertiary) }
                    if unit.isSold { Tag(text: "売却済み", tint: Theme.textSecondary) }
                }
                Text([Format.date(unit.purchasedAt), unit.purchaseStore, unit.condition.label, unit.storageLocation]
                        .filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.system(size: 11)).foregroundStyle(Theme.textSecondary)
                if let sale = unit.activeSale {
                    Text("売却 \(Format.yen(sale.salePrice)) · \(sale.channel) · 利益 \(Format.yen(sale.profit))")
                        .font(.system(size: 11)).foregroundStyle(Theme.textSecondary)
                }
                if !unit.memo.isEmpty { Text(unit.memo).font(.system(size: 11)).foregroundStyle(Theme.textTertiary) }
            }
            Spacer()
            Menu {
                if unit.isSold {
                    Button("売却を取り消す", systemImage: "arrow.uturn.backward", action: onCancelSale)
                } else {
                    Button("この個体を売却", systemImage: "yensign.circle", action: onSell)
                }
                if unit.sales.isEmpty {
                    Button("記録を削除", systemImage: "trash", role: .destructive, action: onDelete)
                }
            } label: {
                Image(systemName: "ellipsis").frame(width: 32, height: 32)
            }
            .foregroundStyle(Theme.textSecondary)
        }
        .opacity(unit.isSold ? 0.6 : 1)
    }
}
