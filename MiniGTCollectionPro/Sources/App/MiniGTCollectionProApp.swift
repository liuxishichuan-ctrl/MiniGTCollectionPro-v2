import SwiftUI
import SwiftData
import MiniGTCore

@main
struct MiniGTCollectionProApp: App {
    /// 開けなかった場合は nil。ストアを削除して作り直すことはしない（データ保護のため）
    let container: ModelContainer?
    let startupError: String?

    init() {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0"
        try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
        // ストアを開く前に、前回バージョンのデータベースを丸ごと退避しておく
        StoreSnapshot.takeIfNeeded(appVersion: version)
        do {
            let schema = Schema(versionedSchema: SchemaV1.self)
            let config = ModelConfiguration(schema: schema, url: StoreSnapshot.storeURL)
            container = try ModelContainer(for: schema, migrationPlan: AppMigrationPlan.self, configurations: [config])
            startupError = nil
        } catch {
            container = nil
            startupError = "\(error)"
        }
        Theme.configureAppearance()
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if let container {
                    RootTabView().modelContainer(container)
                } else {
                    StartupFailureView(message: startupError ?? "不明なエラー")
                }
            }
            .preferredColorScheme(.dark)
            .tint(Theme.accent)
        }
    }
}

struct RootTabView: View {
    var body: some View {
        TabView {
            HomeView()
                .tabItem { Label("HOME", systemImage: "gauge.with.dots.needle.67percent") }
            CatalogView()
                .tabItem { Label("CATALOG", systemImage: "square.grid.2x2") }
            CollectionView()
                .tabItem { Label("COLLECTION", systemImage: "car.2") }
            MarketView()
                .tabItem { Label("MARKET", systemImage: "chart.line.uptrend.xyaxis") }
            SettingsView()
                .tabItem { Label("SETTINGS", systemImage: "slider.horizontal.3") }
        }
    }
}

/// データベースを開けなかったときの画面。データには触らず、復旧方法だけを示す（MIGRATION.md 参照）
struct StartupFailureView: View {
    let message: String
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Image(systemName: "externaldrive.badge.exclamationmark")
                    .font(.system(size: 40, weight: .light)).foregroundStyle(Theme.warning)
                Text("データベースを開けませんでした").font(.display(24)).foregroundStyle(Theme.textPrimary)
                Text("データは削除していません。アプリを再インストールせず、このままにしてください。直前のデータベースのコピーが Application Support/StoreSnapshots にあります。復旧手順は MIGRATION.md を参照してください。")
                    .font(.system(size: 14)).foregroundStyle(Theme.textSecondary)
                Text(message)
                    .font(.number(11)).foregroundStyle(Theme.textTertiary)
                    .textSelection(.enabled)
            }
            .padding(24)
        }
        .background(Theme.background.ignoresSafeArea())
    }
}
