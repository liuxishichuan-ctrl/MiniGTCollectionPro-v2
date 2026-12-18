// 重複商品の統合（iPhone 版 MergePickerView）：選んだ商品の所有・欲しい・売却をこの商品に移し、選んだ商品を消す
import { useMemo, useState } from "react";
import { ProductSearch, trimWS } from "../../core";
import type { ProductRecord } from "../../data/db";
import { searchableOf } from "../../data/model";
import { CatalogRepository } from "../../data/repository";
import { ProductImage } from "../../ui/components";
import * as I from "../../ui/icons";
import { useLibrary } from "../../ui/library";
import { Confirm, Sheet } from "../../ui/sheet";
import { errorMessage, useToast } from "../../ui/toast";

export function MergePicker({ target, onClose }: { target: ProductRecord; onClose: () => void }) {
  const { lib } = useLibrary();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<ProductRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const others = lib.products.filter((p) => p.productID !== target.productID);
    const sameJAN = others.filter((p) => p.jan !== null && p.jan === target.jan);
    const rest = others.filter((p) => !(p.jan !== null && p.jan === target.jan)).sort((a, b) => (a.normalizedNumber < b.normalizedNumber ? -1 : 1));
    const list = [...sameJAN, ...rest];
    if (trimWS(query).length === 0) return list;
    const ids = new Set(ProductSearch.search(query, list.map(searchableOf)).map((h) => h.item.id));
    return list.filter((p) => ids.has(p.productID));
  }, [lib, target, query]);

  const merge = async () => {
    const p = pending;
    setPending(null);
    if (!p) return;
    try {
      await CatalogRepository.merge(p.productID, target.productID);
      toast.show(`${p.productNumber} を ${target.productNumber} に統合しました`);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <>
      <Sheet title="統合する商品を選ぶ" onClose={onClose}>
        <div className="stack-s">
          <div className="small muted">選んだ商品の所有個体・売却履歴・欲しい❤️を「{target.productNumber}」に移し、選んだ商品を削除します。商品情報は「{target.productNumber}」のものが残ります。同じ JAN の商品を先頭に表示しています。</div>
          <div className="search"><I.Search /><input type="search" placeholder="商品番号・名前で絞り込み" aria-label="統合する商品を検索" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          {error ? <div className="form-error" role="alert">{error}</div> : null}
          <div className="list">
            {candidates.map((p) => (
              <button key={p.productID} type="button" className="prow" style={{ background: "none", border: 0, borderBottom: "1px solid var(--hairline)", textAlign: "left" }} onClick={() => setPending(p)}>
                <ProductImage url={p.imageURL} productNumber="" radius={10} />
                <span className="info">
                  <span className="num mono">{p.productNumber}{p.jan && p.jan === target.jan ? "　（同じJAN）" : ""}</span>
                  <span className="name">{p.name}</span>
                  <span className="tiny faint">所有 {lib.ownedCount(p.productID)}・記録 {lib.unitsOf(p.productID).length}{lib.wishOf(p.productID) ? "・欲しい❤️" : ""}</span>
                </span>
              </button>
            ))}
            {candidates.length === 0 ? <div className="small faint" style={{ padding: 16 }}>統合できる商品がありません。</div> : null}
          </div>
        </div>
      </Sheet>
      {pending ? (
        <Confirm title="統合しますか？" confirmLabel={`${pending.productNumber} を統合`} danger onCancel={() => setPending(null)} onConfirm={merge}
          message={"この操作で個人データ（所有・売却・欲しい）は失われませんが、選んだ商品の商品情報は削除されます。"} />
      ) : null}
    </>
  );
}
