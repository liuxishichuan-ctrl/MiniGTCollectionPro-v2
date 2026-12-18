// CATALOG：iPhone 版 CatalogView（全商品・新商品・要確認、検索と履歴）に、並び替えと絞り込みを加えたもの。
// PC では左に一覧、右に選んだ商品の詳細を並べる。
import { useMemo, useState } from "react";
import { BrandFilter, compareStrings, ProductSearch, ProductStatus, trimWS } from "../core";
import type { ProductRecord } from "../data/db";
import { catalogStateOf, searchableOf, statusOf } from "../data/model";
import { CatalogRepository, CollectionRepository } from "../data/repository";
import { EmptyState, ProductRow, Segmented, useMediaQuery } from "../ui/components";
import * as I from "../ui/icons";
import { useLibrary } from "../ui/library";
import { ProductEditor } from "./editors/ProductEditor";
import { ProductDetail } from "./ProductDetailPage";
import { TopBar } from "./Shell";

type Section = "all" | "newArrivals" | "review";
type Sort = "number" | "name" | "newest" | "release";
type Ownership = "any" | "owned" | "unowned" | "wished";

export function CatalogPage({ selectedID }: { selectedID: string | null }) {
  const { lib, searchHistory } = useLibrary();
  const wide = useMediaQuery("(min-width: 1100px)");
  const [section, setSection] = useState<Section>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("number");
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [ownership, setOwnership] = useState<Ownership>("any");
  const [showEditor, setShowEditor] = useState(false);
  const [focused, setFocused] = useState(false);

  const visible = useMemo(() => {
    const products = lib.products;
    let base: ProductRecord[];
    if (section === "all") base = products.filter((p) => catalogStateOf(p) !== "candidate");
    else if (section === "newArrivals") base = products.filter((p) => ProductStatus.isNewArrival(statusOf(p)));
    else {
      const janDup = CatalogRepository.janDuplicateIDs(products);
      base = products.filter((p) => catalogStateOf(p) !== "confirmed" || janDup.has(p.productID));
    }
    base = base.filter((p) => BrandFilter.matches(brand, p.manufacturer, p.isLBWK));
    if (ownership === "owned") base = base.filter((p) => lib.ownedCount(p.productID) > 0);
    if (ownership === "unowned") base = base.filter((p) => lib.ownedCount(p.productID) === 0);
    if (ownership === "wished") base = base.filter((p) => lib.wishOf(p.productID) !== null);

    if (trimWS(query).length > 0) {
      // 検索中は、一致の強さ（完全一致 → 前方一致 → …）の順に並べる
      const byID = new Map(base.map((p) => [p.productID, p]));
      return ProductSearch.search(query, base.map(searchableOf)).map((h) => byID.get(h.item.id)!);
    }
    const sorted = [...base];
    if (sort === "number") sorted.sort((a, b) => compareStrings(a.normalizedNumber, b.normalizedNumber));
    if (sort === "name") sorted.sort((a, b) => a.name.localeCompare(b.name, "ja"));
    if (sort === "newest") sorted.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    if (sort === "release") sorted.sort((a, b) => (b.releaseDate?.getTime() ?? -Infinity) - (a.releaseDate?.getTime() ?? -Infinity));
    return sorted;
  }, [lib, section, query, sort, brand, ownership]);

  const rowLink = (id: string) => (wide ? `/catalog/${id}` : `/product/${id}?from=catalog`);
  const selected = selectedID ? lib.productByID.get(selectedID) ?? null : null;
  const suggestions = focused && query.length === 0 ? searchHistory : [];

  const list = (
    <div className="stack-s" style={{ gap: 12 }}>
      <Segmented<Section> label="表示" value={section} onChange={setSection}
        options={[{ value: "all", label: "全商品" }, { value: "newArrivals", label: "新商品" }, { value: "review", label: "要確認" }]} />
      <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); void CollectionRepository.recordSearch(query); (document.activeElement as HTMLElement)?.blur(); }}>
        <I.Search />
        <input type="search" inputMode="search" enterKeyHint="search" placeholder="商品番号・JAN・車種・カラー" aria-label="商品を検索"
          value={query} onChange={(e) => setQuery(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 150)} />
        {query ? <button type="button" className="iconbtn" aria-label="検索語を消す" onClick={() => setQuery("")}><I.Close /></button> : null}
      </form>
      {suggestions.length > 0 ? (
        <div className="panel" style={{ padding: 6 }}>
          {suggestions.map((h) => (
            <button key={h} type="button" className="linkbtn row" style={{ width: "100%", padding: "9px 10px" }} onClick={() => setQuery(h)}>
              <I.Clock width={16} height={16} />{h}
            </button>
          ))}
        </div>
      ) : null}
      <div className="toolbar">
        <select aria-label="並び替え" value={sort} onChange={(e) => setSort(e.target.value as Sort)} disabled={query.length > 0}>
          <option value="number">商品番号順</option>
          <option value="name">名前順</option>
          <option value="newest">登録が新しい順</option>
          <option value="release">発売日が新しい順</option>
        </select>
        <select aria-label="メーカー" value={brand} onChange={(e) => setBrand(e.target.value as BrandFilter)}>
          {BrandFilter.all.map((b) => <option key={b} value={b}>{BrandFilter.label(b)}</option>)}
        </select>
        <select aria-label="所有状況" value={ownership} onChange={(e) => setOwnership(e.target.value as Ownership)}>
          <option value="any">所有状況：すべて</option>
          <option value="owned">所有している</option>
          <option value="unowned">所有していない</option>
          <option value="wished">欲しい❤️</option>
        </select>
        <span className="spacer" />
        <span className="tiny faint">{visible.length} 件</span>
      </div>
      {section === "review" ? (
        <div className="small muted">仮登録・新商品候補・JAN重複の商品です。所有率の分母には入りません。詳細で確認して正式登録、または重複なら統合してください。</div>
      ) : null}
      {visible.length === 0 ? (
        lib.products.length === 0 ? (
          <EmptyState icon={<I.Grid />} title="カタログは空です" message="公式データの自動取り込みは未実装です。右上の＋から手動で追加するか、設定からCSV・バックアップを取り込めます。" />
        ) : query ? (
          <EmptyState icon={<I.Search />} title="見つかりません" message={`「${query}」に一致する商品は登録されていません。ハイフン・空白・全角半角・大文字小文字・ひらがなとカタカナの違いは無視して検索しています。`} />
        ) : (
          <EmptyState icon={<I.Check />} title="該当なし" message="この条件に当てはまる商品はありません。" />
        )
      ) : (
        <div className="list" data-testid="catalog-list">
          {visible.map((p) => <ProductRow key={p.productID} p={p} lib={lib} to={rowLink(p.productID)} current={wide && p.productID === selectedID} />)}
        </div>
      )}
    </div>
  );

  return (
    <>
      <TopBar title="CATALOG" actions={<button type="button" className="iconbtn" aria-label="商品を追加" onClick={() => setShowEditor(true)}><I.Plus /></button>} />
      <div className="page">
        <div className="catalog-layout">
          <div className="catalog-list-pane">{list}</div>
          {wide ? (
            <div className="catalog-detail-pane">
              {selected ? <ProductDetail product={selected} embedded /> : (
                <EmptyState icon={<I.CarSide />} title="商品を選んでください" message="左の一覧から商品を選ぶと、ここに詳細が表示されます。" />
              )}
            </div>
          ) : null}
        </div>
      </div>
      {showEditor ? <ProductEditor product={null} onClose={() => setShowEditor(false)} /> : null}
    </>
  );
}
