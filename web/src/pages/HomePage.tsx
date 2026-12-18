// HOME（GARAGE）：iPhone 版 HomeView と同じ内容。PC では2列に並べる
import { CollectionStats, ProductStatus, SubsetStats } from "../core";
import { statusOf } from "../data/model";
import { Eyebrow, Panel, ProductCard, RateBar, StatBlock, Tag } from "../ui/components";
import { Format } from "../ui/format";
import { useLibrary } from "../ui/library";
import { TopBar } from "./Shell";

export function HomePage() {
  const { lib, catalogMarkedComplete } = useLibrary();
  const s = CollectionStats.compute(lib.products.map((p) => lib.statsInput(p)), catalogMarkedComplete);
  const rate = SubsetStats.rate(s.catalog);

  const notes = ["MINI GT全商品に対する割合ではありません。"];
  if (s.unconfirmedProducts > 0) notes.push(`仮登録・候補の ${s.unconfirmedProducts} 商品（うち所有 ${s.unconfirmedOwned}）は分母に含めていません。`);
  if (!catalogMarkedComplete) notes.push("カタログの網羅を確認するまで暫定値です。");

  const recentUnits = [...lib.data.units].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 10);
  const recent = recentUnits.map((u) => (u.productID ? lib.productByID.get(u.productID) : undefined)).filter((p) => p !== undefined);
  const arrivals = [...lib.products].filter((p) => ProductStatus.isNewArrival(statusOf(p)))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 10);

  return (
    <>
      <TopBar title="GARAGE" />
      <div className="page">
        <div className="home-grid">
          <Panel>
            <div className="stack-s" style={{ gap: 14 }}>
              <div className="row">
                <Eyebrow>登録済みカタログ内の所有率</Eyebrow>
                <span className="spacer" />
                {s.isProvisional ? <Tag text="暫定" tint="var(--warning)" /> : null}
              </div>
              <div className="hero-rate" data-testid="ownership-rate">
                <span className="big display num">{rate === null ? "—" : rate.toFixed(1)}</span>
                <span className="display muted" style={{ fontSize: 24 }}>%</span>
              </div>
              <RateBar title={`正式登録 ${s.catalog.total} 商品中 ${s.catalog.owned} 種類`} stats={s.catalog} />
              <div className="tiny faint">{notes.join(" ")}</div>
            </div>
          </Panel>

          <Panel>
            <div className="numbers">
              <StatBlock label="所有台数" value={String(s.totalUnits)} />
              <StatBlock label="所有種類" value={String(s.catalog.owned + s.unconfirmedOwned)} />
              <StatBlock label="欲しい" value={String(s.wishCount)} />
              <hr className="hr" />
              <StatBlock label="未所有" value={String(SubsetStats.unowned(s.catalog))} foot="正式登録のうち" />
              <div className="wide">
                <StatBlock label="購入金額" value={Format.yen(s.purchaseTotal)}
                  foot={s.unknownPriceUnits > 0 ? `価格未入力 ${s.unknownPriceUnits} 台を除く` : "送料込み"} />
              </div>
              <hr className="hr" />
              <StatBlock label="登録商品" value={String(lib.products.length)} foot={`正式 ${s.catalog.total}・仮/候補 ${s.unconfirmedProducts}`} />
              <StatBlock label="売却済み" value={String(lib.data.units.filter((u) => lib.isSold(u.unitID)).length)} foot="台" />
              <StatBlock label="記録した個体" value={String(lib.data.units.length)} foot="売却済み含む" />
            </div>
          </Panel>

          {s.lbwk.total > 0 ? <Panel><RateBar title="LBWK" stats={s.lbwk} highlight /></Panel> : null}

          {s.bySeries.length > 0 ? (
            <Panel>
              <div className="stack-s" style={{ gap: 14 }}>
                <Eyebrow>シリーズ別（正式登録のみ）</Eyebrow>
                {s.bySeries.slice(0, 8).map((x) => <RateBar key={x.series} title={x.series} stats={x.stats} />)}
              </div>
            </Panel>
          ) : null}

          {recent.length > 0 ? (
            <div className="stack-s span-all">
              <Eyebrow>最近追加した所有品</Eyebrow>
              <div className="hscroll">
                {recent.map((p, i) => <ProductCard key={`${p.productID}-${i}`} p={p} lib={lib} />)}
              </div>
            </div>
          ) : null}

          <div className="stack-s span-all">
            <Eyebrow>新着商品</Eyebrow>
            {arrivals.length === 0 ? (
              <Panel>
                <div className="small muted">新商品の自動検出は未実装です（公式サイトの利用条件を確認してから対応します）。現在は手動・CSVで登録した商品のうち、ステータスが「新商品・発売予定・予約受付中」のものを表示します。</div>
              </Panel>
            ) : (
              <div className="hscroll">{arrivals.map((p) => <ProductCard key={p.productID} p={p} lib={lib} />)}</div>
            )}
          </div>

          <Panel className="span-all">
            <div className="stack-s">
              <Eyebrow>市場価値・価格変動</Eyebrow>
              <div className="display muted" style={{ fontSize: 22 }}>未取得</div>
              <div className="small faint">価格データの取得は未実装です。取得できるまで推定値は表示しません。</div>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
