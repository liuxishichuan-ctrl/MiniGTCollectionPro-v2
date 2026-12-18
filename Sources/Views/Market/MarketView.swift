import SwiftUI
import SwiftData
import MiniGTCore

/// MARKET。店舗比較・市場価格は未実装なので、その旨を表示する。売却履歴は Phase 1 の記録機能で見られる。
struct MarketView: View {
    @Query(sort: \SaleRecord.soldAt, order: .reverse) private var sales: [SaleRecord]

    private var active: [SaleRecord] { sales.filter { SaleRules.isActive(cancelledAt: $0.cancelledAt) } }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    roadmapPanel(title: "店舗最安値比較", phase: "Phase 5",
                                 detail: "楽天・Yahoo!ショッピングは公式APIで取得予定。送料不明・在庫未確認・照合未確定・古い価格はランキングから除外します。")
                    roadmapPanel(title: "市場価格・価格推移", phase: "Phase 6",
                                 detail: "eBayは出品価格のみAPIで取得可能。成約価格は手動入力で補います。メルカリ・ヤフオクは検索リンクのみ。")
                    salesPanel
                }
                .padding(.horizontal, Theme.gutter)
                .padding(.bottom, 32)
            }
            .screenBackground()
            .navigationTitle("MARKET")
        }
    }

    private func roadmapPanel(title: String, phase: String, detail: String) -> some View {
        Panel {
            VStack(alignment: .leading, spacing: 8) {
                HStack { Eyebrow(title); Spacer(); Tag(text: "未実装・\(phase)", tint: Theme.textSecondary) }
                Text(detail).font(.system(size: 12)).foregroundStyle(Theme.textSecondary)
            }
        }
    }

    private var salesPanel: some View {
        Panel {
            VStack(alignment: .leading, spacing: 12) {
                Eyebrow("売却履歴")
                let totals = SaleRules.profitTotal(sales.map { (cancelledAt: $0.cancelledAt, profit: $0.profit) })
                HStack {
                    StatBlock(label: "売却件数", value: "\(active.count)")
                    StatBlock(label: "確定利益", value: Format.yen(totals.total),
                              footnote: totals.undetermined > 0 ? "未確定 \(totals.undetermined) 件を除く" : nil)
                }
                if sales.isEmpty {
                    Text("所有個体の詳細メニューから「この個体を売却」で記録できます。").font(.system(size: 12)).foregroundStyle(Theme.textTertiary)
                }
                ForEach(sales) { s in
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(s.productNumberSnapshot).font(.number(11)).foregroundStyle(Theme.silver)
                            Text("\(Format.date(s.soldAt)) · \(s.channel.isEmpty ? "販売先未記録" : s.channel)")
                                .font(.system(size: 11)).foregroundStyle(Theme.textTertiary)
                        }
                        Spacer()
                        VStack(alignment: .trailing, spacing: 3) {
                            Text(Format.yen(s.salePrice)).font(.number(14, weight: .semibold))
                            Text(!SaleRules.isActive(cancelledAt: s.cancelledAt) ? "取り消し済み" : "利益 \(s.profit.map { Format.yen($0) } ?? "未確定")")
                                .font(.number(10)).foregroundStyle(Theme.textTertiary)
                        }
                    }
                    .opacity(SaleRules.isActive(cancelledAt: s.cancelledAt) ? 1 : 0.5)
                }
            }
        }
    }
}
