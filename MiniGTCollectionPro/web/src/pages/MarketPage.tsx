// MARKET：iPhone 版 MarketView（店舗比較・市場価格は未実装と明示、売却履歴と確定利益）に、取得先ごとの対応状況と
// 検索リンクを加えたもの。架空の価格は表示しない。
import { useState } from "react";
import { trimWS } from "../core";
import { providers, providerStatusLabel } from "../market/providers";
import { Banner, Eyebrow, Panel, StatBlock, Tag, useMediaQuery, useOnline } from "../ui/components";
import { Format } from "../ui/format";
import * as I from "../ui/icons";
import { useLibrary } from "../ui/library";
import { TopBar } from "./Shell";

export function MarketPage() {
  const { lib } = useLibrary();
  const online = useOnline();
  const wide = useMediaQuery("(min-width: 960px)");
  const [q, setQ] = useState("");
  const sales = [...lib.data.sales].sort((a, b) => b.soldAt.getTime() - a.soldAt.getTime());
  const active = sales.filter((s) => s.cancelledAt === null);
  let total = 0;
  let undetermined = 0;
  for (const s of active) {
    const p = lib.profitOf(s);
    if (p === null) undetermined += 1;
    else total += p;
  }
  const revenue = active.reduce((sum, s) => sum + s.salePrice, 0);

  return (
    <>
      <TopBar title="MARKET" />
      <div className="page">
        <div className="settings-grid">
          <div className="stack">
            {!online ? <Banner kind="warn">オフラインです。検索リンクは開けません。売却履歴は端末内のデータなので見られます。</Banner> : null}
            <Panel>
              <div className="stack-s">
                <div className="row"><Eyebrow>店舗最安値比較・相場</Eyebrow><span className="spacer" /><Tag text="未実装" tint="var(--text2)" /></div>
                <div className="small muted">価格の自動取得はまだ行っていません。取得できるようになっても、次のものは最安値ランキングに入れません：在庫切れ・在庫未確認・販売終了、商品の一致が未確定（表記ゆれ・候補）、取得から48時間を超えた価格、為替レートがない・古い海外価格。送料が分からない店舗は「送料込みの最安値」に入れず、別に表示します。</div>
                <div className="small muted">出品中の価格と売却済みの価格は分けて扱い、取得元・取得日時・一致の確度を一緒に記録します。</div>
              </div>
            </Panel>
            <Panel>
              <div className="stack-s">
                <Eyebrow>取得先ごとの対応状況</Eyebrow>
                <form className="search" role="search" onSubmit={(e) => e.preventDefault()}>
                  <I.Search />
                  <input type="search" placeholder="検索リンク用：商品番号や車種" aria-label="検索リンクに使う言葉" value={q} onChange={(e) => setQ(e.target.value)} />
                </form>
                <div className="tiny faint">リンクは各サイトの検索ページを開くだけです。このアプリは他サイトの内容を読み取りません。</div>
                <div>
                  {providers.map((p) => (
                    <div key={p.id} className="kv" style={{ alignItems: "flex-start" }}>
                      <div className="stack-s" style={{ gap: 4, minWidth: 0 }}>
                        <span style={{ fontWeight: 600 }}>{p.name}</span>
                        <span className="tiny faint">{p.method}</span>
                      </div>
                      <div className="stack-s" style={{ gap: 6, alignItems: "flex-end", flex: "none" }}>
                        <Tag text={providerStatusLabel[p.status]} tint={p.status === "paused" ? "var(--warning)" : "var(--text2)"} />
                        {p.searchURL && trimWS(q) && online ? <a className="small" href={p.searchURL(trimWS(q))} target="_blank" rel="noreferrer noopener">検索を開く</a> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </Panel>
          </div>

          <Panel>
            <div className="stack-s" style={{ gap: 12 }}>
              <Eyebrow>売却履歴</Eyebrow>
              <div className="numbers">
                <StatBlock label="売却件数" value={String(active.length)} />
                <StatBlock label="売上" value={Format.yen(revenue)} />
                <StatBlock label="確定利益" value={Format.yen(total)} foot={undetermined > 0 ? `未確定 ${undetermined} 件を除く` : null} />
              </div>
              {sales.length === 0 ? <div className="small faint">所有個体のメニューから「この個体を売却」で記録できます。</div> : null}
              {wide && sales.length > 0 ? (
                <table className="table" data-testid="sales-table">
                  <thead><tr><th>商品番号</th><th>売却日</th><th>販売先</th><th className="r">売却価格</th><th className="r">利益</th></tr></thead>
                  <tbody>
                    {sales.map((s) => {
                      const profit = lib.profitOf(s);
                      return (
                        <tr key={s.saleID} style={{ opacity: s.cancelledAt ? 0.5 : 1 }}>
                          <td className="mono">{s.productNumberSnapshot}</td>
                          <td>{Format.date(s.soldAt)}</td>
                          <td>{s.channel || "未記録"}</td>
                          <td className="r mono">{Format.yen(s.salePrice)}</td>
                          <td className="r mono">{s.cancelledAt ? "取り消し済み" : profit === null ? "未確定" : Format.yen(profit)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                sales.map((s) => {
                  const profit = lib.profitOf(s);
                  return (
                    <div key={s.saleID} className="kv" style={{ opacity: s.cancelledAt ? 0.5 : 1 }}>
                      <div className="stack-s" style={{ gap: 3 }}>
                        <span className="mono tiny" style={{ color: "var(--silver)" }}>{s.productNumberSnapshot}</span>
                        <span className="tiny faint">{Format.date(s.soldAt)} · {s.channel || "販売先未記録"}</span>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div className="mono" style={{ fontWeight: 600 }}>{Format.yen(s.salePrice)}</div>
                        <div className="mono tiny faint">{s.cancelledAt ? "取り消し済み" : `利益 ${profit === null ? "未確定" : Format.yen(profit)}`}</div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
