import SwiftUI
import MiniGTCore

/// 商品画像。画像がない場合は商品番号入りのプレースホルダー（架空の画像は出さない）。
struct ProductImageView: View {
    let urlString: String?
    let productNumber: String
    var cornerRadius: CGFloat = 12

    var body: some View {
        ZStack {
            LinearGradient(colors: [Theme.surfaceRaised, Theme.surface], startPoint: .top, endPoint: .bottom)
            if let s = urlString, let url = URL(string: s) {
                AsyncImage(url: url, transaction: Transaction(animation: .easeOut(duration: 0.25))) { phase in
                    switch phase {
                    case .success(let image): image.resizable().scaledToFit().padding(10).transition(.opacity)
                    case .failure: placeholder(failed: true)
                    case .empty: ProgressView().tint(Theme.silver)
                    @unknown default: placeholder(failed: true)
                    }
                }
            } else {
                placeholder(failed: false)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous).strokeBorder(Theme.hairline))
    }

    private func placeholder(failed: Bool) -> some View {
        VStack(spacing: 8) {
            Image(systemName: failed ? "photo.badge.exclamationmark" : "car.side")
                .font(.system(size: 26, weight: .ultraLight))
                .foregroundStyle(Theme.silver.opacity(0.45))
            Text(productNumber)
                .font(.number(10))
                .foregroundStyle(Theme.textTertiary)
                .lineLimit(1)
        }
    }
}

/// 欲しい❤️ボタン。タップで弾むアニメーション
struct HeartButton: View {
    let isOn: Bool
    var size: CGFloat = 17
    let action: () -> Void
    @State private var bounce = 0

    var body: some View {
        Button {
            bounce += 1
            action()
        } label: {
            Image(systemName: isOn ? "heart.fill" : "heart")
                .font(.system(size: size, weight: .semibold))
                .foregroundStyle(isOn ? Theme.accent : Theme.textPrimary.opacity(0.85))
                .symbolEffect(.bounce, value: bounce)
                .contentTransition(.symbolEffect(.replace))
                .frame(width: size * 2.1, height: size * 2.1)
                .background(.ultraThinMaterial.opacity(0.9), in: Circle())
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.impact(weight: .light), trigger: bounce)
        .accessibilityLabel(isOn ? "欲しいを解除" : "欲しいに追加")
    }
}

/// グリッド用の商品カード（画像が主役）
struct ProductCard: View {
    @Environment(\.modelContext) private var context
    let product: Product

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ProductImageView(urlString: product.imageURL, productNumber: product.productNumber)
                .aspectRatio(4 / 3, contentMode: .fit)
                .overlay(alignment: .topTrailing) {
                    HeartButton(isOn: product.isWished, size: 13) {
                        withAnimation(.spring(duration: 0.3)) { CollectionRepository.toggleWish(product, in: context) }
                    }
                    .padding(6)
                }
                .overlay(alignment: .bottomLeading) {
                    if product.ownedCount > 0 {
                        Text(product.ownedCount > 1 ? "所有 ×\(product.ownedCount)" : "所有")
                            .font(.system(size: 10, weight: .bold))
                            .padding(.horizontal, 7).padding(.vertical, 3)
                            .background(Theme.textPrimary, in: Capsule())
                            .foregroundStyle(Theme.background)
                            .padding(8)
                    }
                }
            VStack(alignment: .leading, spacing: 3) {
                Text(product.productNumber)
                    .font(.number(10.5))
                    .foregroundStyle(Theme.silver)
                    .lineLimit(1).minimumScaleFactor(0.75)
                Text(product.name)
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(2, reservesSpace: true)
            }
            .padding(.horizontal, 2)
        }
    }
}

/// リスト用の商品行
struct ProductRow: View {
    @Environment(\.modelContext) private var context
    let product: Product
    var showStatus = true

    var body: some View {
        HStack(spacing: 14) {
            ProductImageView(urlString: product.imageURL, productNumber: "", cornerRadius: 10)
                .frame(width: 76, height: 57)
            VStack(alignment: .leading, spacing: 4) {
                Text(product.productNumber).font(.number(11)).foregroundStyle(Theme.silver)
                    .lineLimit(1).minimumScaleFactor(0.75)
                Text(product.name).font(.system(size: 14, weight: .medium)).foregroundStyle(Theme.textPrimary).lineLimit(2)
                if showStatus {
                    HStack(spacing: 6) {
                        if product.ownedCount > 0 { Tag(text: "所有 ×\(product.ownedCount)", tint: Theme.textPrimary) }
                        if product.catalogState != .confirmed { Tag(text: product.catalogState.label, tint: Theme.warning) }
                        if product.status.isNewArrival { Tag(text: product.status.label, tint: Theme.accent) }
                    }
                }
            }
            Spacer(minLength: 0)
            HeartButton(isOn: product.isWished, size: 13) {
                withAnimation(.spring(duration: 0.3)) { CollectionRepository.toggleWish(product, in: context) }
            }
        }
        .padding(.vertical, 4)
    }
}

/// 数字を大きく見せるメーター
struct StatBlock: View {
    let label: String
    let value: String
    var footnote: String? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Eyebrow(label)
            Text(value)
                .font(.display(26))
                .monospacedDigit()
                .foregroundStyle(Theme.textPrimary)
                .lineLimit(1).minimumScaleFactor(0.6)
                .contentTransition(.numericText())
            if let footnote {
                Text(footnote).font(.system(size: 11)).foregroundStyle(Theme.textTertiary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// 収集率のバー
struct RateBar: View {
    let title: String
    let stats: SubsetStats
    var highlight = false

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.textPrimary)
                Spacer()
                Text("\(stats.owned) / \(stats.total)").font(.number(11)).foregroundStyle(Theme.textSecondary)
                Text(Format.percent(stats.rate))
                    .font(.number(12, weight: .semibold))
                    .foregroundStyle(highlight ? Theme.accent : Theme.textPrimary)
                    .frame(minWidth: 52, alignment: .trailing)
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.surfaceRaised)
                    Capsule()
                        .fill(highlight ? Theme.accent : Theme.silver)
                        .frame(width: geo.size.width * CGFloat((stats.rate ?? 0) / 100))
                }
            }
            .frame(height: 4)
        }
    }
}

struct EmptyStateView: View {
    let symbol: String
    let title: String
    let message: String
    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: symbol).font(.system(size: 34, weight: .ultraLight)).foregroundStyle(Theme.silver.opacity(0.6))
            Text(title).font(.display(18)).tracking(1).foregroundStyle(Theme.textPrimary)
            Text(message).font(.system(size: 13)).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
        }
        .padding(32)
        .frame(maxWidth: .infinity)
    }
}
