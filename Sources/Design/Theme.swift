import SwiftUI
import UIKit

/// 「高級自動車ブランドのデジタルガレージ」：黒とチャコールの面、銀のヘアライン、赤は要所だけ。
enum Theme {
    static let background = Color(red: 0.035, green: 0.035, blue: 0.04)
    static let surface = Color(red: 0.085, green: 0.085, blue: 0.095)
    static let surfaceRaised = Color(red: 0.13, green: 0.13, blue: 0.145)
    static let hairline = Color.white.opacity(0.08)
    static let silver = Color(red: 0.74, green: 0.75, blue: 0.78)
    static let textPrimary = Color(white: 0.96)
    static let textSecondary = Color(white: 0.62)
    static let textTertiary = Color(white: 0.42)
    /// 控えめなレッド（ハート・最安値・強調だけに使う）
    static let accent = Color(red: 0.80, green: 0.17, blue: 0.19)
    static let positive = Color(red: 0.45, green: 0.72, blue: 0.55)
    static let warning = Color(red: 0.86, green: 0.66, blue: 0.32)

    static let corner: CGFloat = 14
    static let gutter: CGFloat = 20

    static func configureAppearance() {
        let tab = UITabBarAppearance()
        tab.configureWithOpaqueBackground()
        tab.backgroundColor = UIColor(background)
        tab.shadowColor = UIColor(white: 1, alpha: 0.06)
        let item = tab.stackedLayoutAppearance
        let small = UIFont.systemFont(ofSize: 9.5, weight: .semibold)
        item.normal.titleTextAttributes = [.font: small, .kern: 1.1, .foregroundColor: UIColor(textTertiary)]
        item.selected.titleTextAttributes = [.font: small, .kern: 1.1, .foregroundColor: UIColor(textPrimary)]
        item.normal.iconColor = UIColor(textTertiary)
        item.selected.iconColor = UIColor(textPrimary)
        UITabBar.appearance().standardAppearance = tab
        UITabBar.appearance().scrollEdgeAppearance = tab

        let nav = UINavigationBarAppearance()
        nav.configureWithTransparentBackground()
        nav.backgroundColor = UIColor(background.opacity(0.92))
        nav.largeTitleTextAttributes = [
            .font: UIFont.systemFont(ofSize: 30, weight: .bold, width: .condensed),
            .kern: 1.6, .foregroundColor: UIColor(textPrimary),
        ]
        nav.titleTextAttributes = [
            .font: UIFont.systemFont(ofSize: 15, weight: .semibold, width: .condensed),
            .kern: 1.4, .foregroundColor: UIColor(textPrimary),
        ]
        UINavigationBar.appearance().standardAppearance = nav
        UINavigationBar.appearance().scrollEdgeAppearance = nav
    }
}

extension Font {
    /// 見出し：コンデンス体・字間広め（ブランドのカタログ風）
    static func display(_ size: CGFloat, weight: Font.Weight = .bold) -> Font {
        .system(size: size, weight: weight).width(.condensed)
    }
    /// 商品番号：等幅
    static func number(_ size: CGFloat, weight: Font.Weight = .medium) -> Font {
        .system(size: size, weight: weight, design: .monospaced)
    }
}

/// 小さな見出しラベル（大文字・字間広め）
struct Eyebrow: View {
    let text: String
    var color: Color = Theme.textTertiary
    init(_ text: String, color: Color = Theme.textTertiary) { self.text = text; self.color = color }
    var body: some View {
        Text(text.uppercased())
            .font(.system(size: 10.5, weight: .semibold).width(.expanded))
            .tracking(1.4)
            .foregroundStyle(color)
    }
}

struct Panel<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.corner, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.corner, style: .continuous).strokeBorder(Theme.hairline))
    }
}

/// 状態を表す小さなタグ
struct Tag: View {
    let text: String
    var tint: Color = Theme.silver
    var body: some View {
        Text(text)
            .font(.system(size: 10, weight: .semibold))
            .padding(.horizontal, 7).padding(.vertical, 3)
            .foregroundStyle(tint)
            .background(tint.opacity(0.12), in: Capsule())
            .overlay(Capsule().strokeBorder(tint.opacity(0.25), lineWidth: 0.5))
    }
}

extension View {
    func screenBackground() -> some View {
        background(Theme.background.ignoresSafeArea())
            .scrollContentBackground(.hidden)
    }
}

enum Format {
    static func yen(_ v: Int?) -> String {
        guard let v else { return "—" }
        return v.formatted(.currency(code: "JPY").precision(.fractionLength(0)))
    }
    static func percent(_ v: Double?) -> String {
        guard let v else { return "—" }
        return String(format: "%.1f%%", v)
    }
    static func date(_ d: Date?) -> String {
        guard let d else { return "未記録" }
        return d.formatted(.dateTime.year().month(.twoDigits).day(.twoDigits))
    }
}
