// COLLECTION：iPhone 版 CollectionView（所有・欲しい❤️・購入履歴、メーカー別、LBWK 集計、グリッド/リスト）。
// PC では左に絞り込み、右に一覧。
import { useMemo, useState } from "react";
import { BrandFilter, CollectionStats, ProductSearch, SubsetStats, trimWS } from "../core";
import { searchableOf } from "../data/model";
import { EmptyState, Eyebrow, Panel, ProductCard, ProductRow, RateBar, Segmented, StatBlock, Tag } from "../ui/components";
import { Format } from "../ui/format";
import * as I from "../ui/icons";
import { useLibrary } from "../ui/library";
import { href } from "../ui/router";
import { TopBar } from "./Shell";

type Mode = "owned" | "wish" | "purchases";
type WishSort = "priority" | "target" | "newest";

export function CollectionPage() {
  const { lib, catalogMarkedComplete } = useLibrary();
  const [mode, setMode] = useState<Mode>("owned");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [filter, setFilter] = useState<BrandFilter>("all");
  const [wishQuery, setWishQuery] = useState("");
  const [wishSort, setWishSort] = useState<WishSort>("priority");

  const owned = useMemo(() => lib.products
    .filter((p) => lib.ownedCount(p.productID) > 0 && BrandFilter.matches(filter, p.manufacturer, p.isLBWK))
    .sort((a, b) => (a.normalizedNumber < b.normalizedNumber ? -1 : 1)), [lib, filter]);

  const stats = CollectionStats.compute(lib.products.map((p) => lib.statsInput(p)), catalogMarkedComplete);

  const chips = (
    <div className="chips" role="group" aria-label="メーカー">
      {BrandFilter.all.map((f) => (
        <button key={f} type="button" className={`chip ${f === "lbwk" ? "lbwk" : ""}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
          {BrandFilter.label(f)}
        </button>
      ))}
    </div>
  );

  const ownedSection = (
    <div className="stack">
      {filter === "lbwk" ? (
        <Panel>
          <div className="stack-s" style={{ gap: 12 }}>
            <div className="row"><Eyebrow color="var(--accent)">LBWK（正式登録のみ）</Eyebrow><span className="spacer" />{stats.isProvisional ? <Tag text="暫定" tint="var(--warning)" /> : null}</div>
            <div className="numbers">
              <StatBlock label="収集率" value={Format.percent(SubsetStats.rate(stats.lbwk))} />
              <StatBlock label="所有" value={String(stats.lbwk.owned)} />
              <StatBlock label="未所有" value={String(SubsetStats.unowned(stats.lbwk))} />
            </div>
            <RateBar title={`登録済み LBWK ${stats.lbwk.total} 商品`} stats={stats.lbwk} highlight />
          </div>
        </Panel>
      ) : null}
      {owned.length === 0 ? (
        <EmptyState icon={<I.CarSide />} title="所有品はまだありません" message="カタログの商品詳細で「所有済みにする」を押すと、ここに並びます。" />
      ) : layout === "grid" ? (
        <div className="grid-cards" data-testid="owned-grid">{owned.map((p) => <ProductCard key={p.productID} p={p} lib={lib} />)}</div>
      ) : (
        <div className="list" data-testid="owned-list">
          {owned.map((p) => (
            <ProductRow key={p.productID} p={p} lib={lib} showStatus={false} to={`/product/${p.productID}?from=collection`}
              trailing={
                <span style={{ textAlign: "right" }}>
                  <div className="mono" style={{ fontWeight: 600 }}>×{lib.ownedCount(p.productID)}</div>
                  <div className="mono tiny faint">{Format.yen(lib.ownedUnits(p.productID).reduce((s, u) => s + (u.purchasePrice ?? 0), 0))}</div>
                </span>
              } />
          ))}
        </div>
      )}
    </div>
  );

  const wishEntries = useMemo(() => {
    let entries = lib.data.wishes.map((w) => ({ wish: w, product: lib.productByID.get(w.productID) })).filter((e) => e.product !== undefined) as
      { wish: (typeof lib.data.wishes)[number]; product: NonNullable<ReturnType<typeof lib.productByID.get>> }[];
    if (trimWS(wishQuery).length > 0) {
      const ids = new Set(ProductSearch.search(wishQuery, entries.map((e) => searchableOf(e.product))).map((h) => h.item.id));
      entries = entries.filter((e) => ids.has(e.product.productID));
    }
    entries.sort((a, b) => {
      if (wishSort === "priority") return a.wish.priority - b.wish.priority || (a.product.normalizedNumber < b.product.normalizedNumber ? -1 : 1);
      if (wishSort === "target") return (a.wish.targetPrice ?? Infinity) - (b.wish.targetPrice ?? Infinity);
      return b.wish.createdAt.getTime() - a.wish.createdAt.getTime();
    });
    return entries;
  }, [lib, wishQuery, wishSort]);

  const wishSection = lib.data.wishes.length === 0 ? (
    <EmptyState icon={<I.Heart />} title="欲しい商品はまだありません" message="商品画像のハートをタップすると追加されます。所有状態とは別に管理します。" />
  ) : (
    <div className="stack-s" style={{ gap: 12 }}>
      <div className="toolbar">
        <div className="search" style={{ flex: 1, minWidth: 200 }}><I.Search /><input type="search" placeholder="欲しい❤️の中を検索" aria-label="欲しい商品を検索" value={wishQuery} onChange={(e) => setWishQuery(e.target.value)} /></div>
        <select aria-label="欲しい❤️の並び順" value={wishSort} onChange={(e) => setWishSort(e.target.value as WishSort)}>
          <option value="priority">優先度順</option>
          <option value="target">希望価格が安い順</option>
          <option value="newest">追加が新しい順</option>
        </select>
      </div>
      <div className="list" data-testid="wish-list">
        {wishEntries.map(({ wish, product: p }) => {
          const ownedCount = lib.ownedCount(p.productID);
          return (
            <div key={p.productID}>
              <ProductRow p={p} lib={lib} showStatus={false} to={`/product/${p.productID}?from=collection`} />
              <div className="row tiny" style={{ padding: "0 0 10px 90px", gap: 12, flexWrap: "wrap", borderBottom: "1px solid var(--hairline)", marginTop: -1 }}>
                <span className="mono">希望 {Format.yen(wish.targetPrice)}</span>
                <span>優先度 {["", "高", "中", "低"][Math.max(1, Math.min(3, wish.priority))]}</span>
                <span className="mono faint">最安値 未取得</span>
                {ownedCount > 0 ? <Tag text={`所有済み ×${ownedCount}`} tint="var(--positive)" /> : <span className="faint">未所有</span>}
                {wish.memo ? <span className="faint" style={{ flexBasis: "100%" }}>{wish.memo}</span> : null}
              </div>
            </div>
          );
        })}
        {wishEntries.length === 0 ? <div className="small faint" style={{ padding: 16 }}>一致する商品はありません。</div> : null}
      </div>
    </div>
  );

  const units = [...lib.data.units].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const purchaseSection = units.length === 0 ? (
    <EmptyState icon={<I.Bag />} title="購入履歴はありません" message="所有を記録すると1台ずつここに残ります。" />
  ) : (
    <div className="list" data-testid="purchase-list">
      {units.map((u) => {
        const p = u.productID ? lib.productByID.get(u.productID) : undefined;
        if (!p) return null;
        const sold = lib.isSold(u.unitID);
        return (
          <a key={u.unitID} className="prow" href={href(`/product/${p.productID}?from=collection`)} style={{ alignItems: "flex-start" }}>
            <span className="info">
              <span className="num mono">{p.productNumber}</span>
              <span className="name" style={{ WebkitLineClamp: 1 }}>{p.name}</span>
              <span className="tiny faint">{[u.purchasedAt ? Format.date(u.purchasedAt) : "購入日未記録", u.purchaseStore].filter(Boolean).join(" · ")}</span>
            </span>
            <span style={{ textAlign: "right" }} className="stack-s">
              <span className="mono" style={{ fontWeight: 600 }}>{Format.yen(u.purchasePrice)}</span>
              {sold ? <Tag text="売却済み" tint="var(--text2)" /> : null}
            </span>
          </a>
        );
      })}
    </div>
  );

  return (
    <>
      <TopBar title="COLLECTION" actions={mode === "owned" ? (
        <button type="button" className="iconbtn" aria-label={layout === "grid" ? "リスト表示にする" : "グリッド表示にする"} onClick={() => setLayout(layout === "grid" ? "list" : "grid")}>
          {layout === "grid" ? <I.List /> : <I.Grid />}
        </button>
      ) : undefined} />
      <div className="page">
        <div className="collection-layout">
          <div className="side stack-s" style={{ gap: 14, marginBottom: 16 }}>
            <Segmented<Mode> label="表示" value={mode} onChange={setMode}
              options={[{ value: "owned", label: "所有" }, { value: "wish", label: "欲しい❤️" }, { value: "purchases", label: "購入履歴" }]} />
            {mode === "owned" ? chips : null}
            <div className="desktop-only tiny faint">所有 {stats.totalUnits} 台・欲しい {stats.wishCount} 件・記録 {lib.data.units.length} 台</div>
          </div>
          <div>
            {mode === "owned" ? ownedSection : mode === "wish" ? wishSection : purchaseSection}
          </div>
        </div>
      </div>
    </>
  );
}
