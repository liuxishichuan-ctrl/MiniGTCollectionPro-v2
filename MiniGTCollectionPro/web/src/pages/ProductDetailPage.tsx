// 商品詳細：iPhone 版 ProductDetailView と同じ内容（所有個体ごとの売却・取り消し・削除、欲しい、統合、削除）。
// PC では画像と情報を左右に並べる。
import { useState } from "react";
import { CatalogState, ProductStatus, SteeringSide, UnitCondition } from "../core";
import type { ProductRecord, UnitRecord } from "../data/db";
import { catalogStateOf, steeringOf, statusOf } from "../data/model";
import { CatalogRepository, CollectionRepository } from "../data/repository";
import { EmptyState, Eyebrow, HeartButton, Menu, Panel, ProductImage, Tag, useMediaQuery } from "../ui/components";
import { Format } from "../ui/format";
import * as I from "../ui/icons";
import { useLibrary } from "../ui/library";
import { goBack, navigate } from "../ui/router";
import { Confirm } from "../ui/sheet";
import { useToast } from "../ui/toast";
import { MergePicker } from "./editors/MergePicker";
import { ProductEditor } from "./editors/ProductEditor";
import { SaleEditor } from "./editors/SaleEditor";
import { UnitEditor } from "./editors/UnitEditor";
import { WishEditor } from "./editors/WishEditor";
import { TopBar } from "./Shell";

export function ProductDetailPage({ productID, from }: { productID: string; from: string }) {
  const { lib } = useLibrary();
  const product = lib.productByID.get(productID);
  const fallback = from === "home" ? "/" : `/${from}`;
  return (
    <>
      <TopBar title={product?.productNumber ?? "商品"} small
        leading={<button type="button" className="iconbtn" aria-label="戻る" onClick={() => goBack(fallback)}><I.Back /></button>}
        actions={<span style={{ width: 40 }} />} />
      <div className="page">
        {product ? <ProductDetail product={product} /> : (
          <EmptyState icon={<I.CarSide />} title="商品が見つかりません" message="削除または統合された可能性があります。" />
        )}
      </div>
    </>
  );
}

type Dialog =
  | { kind: "edit" } | { kind: "addUnit" } | { kind: "wish" } | { kind: "merge" } | { kind: "delete" }
  | { kind: "sell"; unit: UnitRecord } | { kind: "deleteUnit"; unit: UnitRecord } | { kind: "cancelSale"; saleID: string };

export function ProductDetail({ product: p, embedded = false }: { product: ProductRecord; embedded?: boolean }) {
  const { lib } = useLibrary();
  const toast = useToast();
  const wide = useMediaQuery("(min-width: 960px)");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);

  const units = lib.unitsOf(p.productID);
  const owned = lib.ownedCount(p.productID);
  const wish = lib.wishOf(p.productID);
  const state = catalogStateOf(p);
  const status = statusOf(p);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) toast.show(done);
    } catch (e) {
      toast.error(e);
    }
  };

  const deleteProduct = async () => {
    close();
    try {
      await CatalogRepository.delete(p.productID);
      toast.show(`${p.productNumber} を削除しました`);
      navigate("/catalog", { replace: true });
    } catch (e) {
      toast.error(e);
    }
  };

  const spec = (k: string, v: string) => (
    <div className="spec" key={k}><span className="k">{k}</span><span className={`v ${v ? "" : "none"}`}>{v || "未確認"}</span></div>
  );

  const media = (
    <div className="detail-media" style={{ position: "relative" }}>
      <ProductImage url={p.imageURL} productNumber={p.productNumber} className="ratio-43" radius={18} />
      <span style={{ position: "absolute", top: 10, right: 10 }}><HeartButton productID={p.productID} on={!!wish} size={40} /></span>
    </div>
  );

  const info = (
    <div className="stack">
      <div className="stack-s" style={{ gap: 8 }}>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <span className="mono" style={{ fontSize: 13, fontWeight: 600, color: "var(--silver)" }}>{p.productNumber}</span>
          {p.isLBWK ? <Tag text="LBWK" tint="var(--accent)" /> : null}
          <Tag text={ProductStatus.label(status)} />
          {state !== "confirmed" ? <Tag text={CatalogState.label(state)} tint="var(--warning)" /> : null}
          <span className="spacer" />
          <Menu label="商品のメニュー" items={[
            { label: "商品情報を編集", icon: <I.Pencil />, onSelect: () => setDialog({ kind: "edit" }) },
            { label: "重複商品を統合…", icon: <I.Merge />, onSelect: () => setDialog({ kind: "merge" }) },
            { label: "削除", icon: <I.Trash />, danger: true, onSelect: () => setDialog({ kind: "delete" }) },
          ]} />
        </div>
        <h2 className="detail-title display" style={{ margin: 0 }}>{p.name}</h2>
        {p.jan ? <div className="mono tiny faint" style={{ userSelect: "text" }}>JAN {p.jan}</div> : null}
      </div>

      <div className="row">
        <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => setDialog({ kind: "addUnit" })}>
          <I.PlusCircle />{owned > 0 || units.length > 0 ? "もう1台追加" : "所有済みにする"}
        </button>
        <button type="button" className="btn" aria-label={p.isFavorite ? "お気に入りを解除" : "お気に入り"} aria-pressed={p.isFavorite}
          style={{ color: p.isFavorite ? "var(--warning)" : undefined }}
          onClick={() => run(() => CatalogRepository.setFavorite(p.productID, !p.isFavorite))}>
          <I.Star filled={p.isFavorite} />
        </button>
        {wish ? (
          <button type="button" className="btn" style={{ color: "var(--accent)" }} aria-label="欲しい商品の設定" onClick={() => setDialog({ kind: "wish" })}><I.Heart filled /></button>
        ) : null}
      </div>

      {state !== "confirmed" ? (
        <Panel>
          <div className="stack-s">
            <Eyebrow color="var(--warning)">要確認</Eyebrow>
            <div className="small muted">この商品は{CatalogState.label(state)}です。所有率の分母には含めていません。情報を確認し、1/64であることを確かめてから正式登録してください。</div>
            <div><button type="button" className="btn btn-warning" onClick={() => run(() => CatalogRepository.promote(p.productID), "正式登録しました")}>正式登録する</button></div>
          </div>
        </Panel>
      ) : null}

      <Panel>
        <div className="row">
          <Eyebrow>所有個体</Eyebrow>
          <span className="spacer" />
          <span className="mono tiny faint">所有 {owned} / 記録 {units.length}</span>
        </div>
        {units.length === 0 ? <div className="small muted" style={{ marginTop: 10 }}>まだ所有していません。</div> : null}
        <div style={{ marginTop: 4 }}>
          {units.map((u) => {
            const sold = lib.isSold(u.unitID);
            const sale = lib.activeSale(u.unitID);
            const history = lib.salesOf(u.unitID);
            return (
              <div key={u.unitID} className={`unit-row ${sold ? "sold" : ""}`} data-testid="unit-row">
                <div style={{ flex: 1, minWidth: 0 }} className="stack-s">
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    <span className="mono" style={{ fontWeight: 600 }}>{u.purchasePrice === null ? "購入価格 未入力" : Format.yen(u.purchasePrice)}</span>
                    {u.purchaseShipping !== null ? <span className="tiny faint">＋送料 {Format.yen(u.purchaseShipping)}</span> : null}
                    {sold ? <Tag text="売却済み" tint="var(--text2)" /> : null}
                  </div>
                  <div className="tiny muted">{[u.purchasedAt ? `購入 ${Format.date(u.purchasedAt)}` : "購入日未記録", u.purchaseStore, (UnitCondition.fromRaw(u.condition) ?? "unknown") === "unknown" ? "" : UnitCondition.label(UnitCondition.fromRaw(u.condition)!), u.storageLocation].filter(Boolean).join(" · ")}</div>
                  {sale ? <div className="tiny muted">売却 {Format.yen(sale.salePrice)} · {sale.channel || "販売先未記録"} · 利益 {Format.yen(lib.profitOf(sale))}</div> : null}
                  {history.filter((s) => s.cancelledAt !== null).map((s) => (
                    <div key={s.saleID} className="tiny faint">取り消した売却 {Format.yen(s.salePrice)}（{Format.date(s.soldAt)}、取消 {Format.date(s.cancelledAt)}）</div>
                  ))}
                  {u.memo ? <div className="tiny faint">{u.memo}</div> : null}
                </div>
                <Menu label="個体のメニュー" items={[
                  sold && sale
                    ? { label: "売却を取り消す", icon: <I.Undo />, onSelect: () => setDialog({ kind: "cancelSale", saleID: sale.saleID }) }
                    : { label: "この個体を売却", icon: <I.Yen />, onSelect: () => setDialog({ kind: "sell", unit: u }) },
                  history.length === 0 ? { label: "記録を削除", icon: <I.Trash />, danger: true, onSelect: () => setDialog({ kind: "deleteUnit", unit: u }) } : null,
                ]} />
              </div>
            );
          })}
        </div>
      </Panel>

      {wish ? (
        <Panel>
          <div className="stack-s">
            <Eyebrow color="var(--accent)">欲しい❤️</Eyebrow>
            <div className="row">
              <div><div className="tiny faint">希望価格</div><div className="mono" style={{ fontWeight: 600 }}>{Format.yen(wish.targetPrice)}</div></div>
              <span className="spacer" />
              <div style={{ textAlign: "right" }}><div className="tiny faint">優先度</div><div style={{ fontWeight: 600 }}>{["", "高", "中", "低"][Math.max(1, Math.min(3, wish.priority))]}</div></div>
            </div>
            {wish.memo ? <div className="small muted" style={{ whiteSpace: "pre-line" }}>{wish.memo}</div> : null}
          </div>
        </Panel>
      ) : null}

      <Panel>
        {spec("メーカー", p.manufacturer)}
        {spec("車種", p.carModel)}
        {spec("カラー", p.color)}
        {spec("シリーズ", p.series)}
        {spec("ハンドル", SteeringSide.label(steeringOf(p)))}
        {spec("発売日", p.releaseDate ? Format.date(p.releaseDate) : "")}
        {spec("限定", p.limitedInfo ?? "")}
        {spec("コラボ", p.collabInfo ?? "")}
        {spec("1/64確認", p.scaleConfirmed ? "確認済み" : "未確認")}
      </Panel>

      <Panel>
        <div className="stack-s">
          <Eyebrow>価格</Eyebrow>
          <div className="row">
            <button type="button" className="btn" style={{ flex: 1 }} disabled><I.Search />最安値を探す</button>
            <button type="button" className="btn" style={{ flex: 1 }} disabled><I.Chart />価格推移</button>
          </div>
          <div className="tiny faint">店舗比較・価格推移は未実装です（MARKET を参照）。架空の価格は表示しません。</div>
        </div>
      </Panel>

      <div className="stack-s" style={{ gap: 6 }}>
        <Eyebrow>出典</Eyebrow>
        <div className="tiny faint">商品情報：{p.sourceName}{p.lastVerifiedAt ? `（最終確認 ${Format.date(p.lastVerifiedAt)}）` : "（最終確認日なし）"}</div>
        {p.imageURL ? <div className="tiny faint">画像：{p.imageSourceName ?? p.imageSourceURL ?? "出典未記録"}</div> : null}
        {p.officialURL ? <a className="small" href={p.officialURL} target="_blank" rel="noreferrer noopener">公式ページを開く</a> : null}
      </div>
    </div>
  );

  return (
    <>
      <div className={`detail-layout ${wide && !embedded ? "two" : ""}`} data-testid="product-detail">
        {media}
        {info}
      </div>

      {dialog?.kind === "edit" ? <ProductEditor product={p} onClose={close} /> : null}
      {dialog?.kind === "addUnit" ? <UnitEditor product={p} onClose={close} /> : null}
      {dialog?.kind === "wish" && wish ? <WishEditor product={p} wish={wish} onClose={close} /> : null}
      {dialog?.kind === "merge" ? <MergePicker target={p} onClose={close} /> : null}
      {dialog?.kind === "sell" ? <SaleEditor unit={dialog.unit} product={p} onClose={close} /> : null}
      {dialog?.kind === "delete" ? (
        <Confirm title="この商品を削除しますか？" confirmLabel="削除" danger onCancel={close} onConfirm={deleteProduct}
          message={units.length > 0 || wish ? `${p.productNumber} には所有・欲しい・売却の記録があるため削除できません。重複なら「統合」を使ってください。` : "所有・欲しい・売却の記録がある商品は削除できません。この商品には記録がないので削除できます。"} />
      ) : null}
      {dialog?.kind === "deleteUnit" ? (
        <Confirm title="この個体の記録を削除しますか？" confirmLabel="記録を削除" danger onCancel={close}
          message="誤って登録した個体を消すときに使います。売却した個体は、履歴を残すため削除できません（売却を取り消すと所有に戻ります）。"
          onConfirm={() => { const id = dialog.unit.unitID; close(); void run(() => CollectionRepository.deleteUnit(id), "記録を削除しました"); }} />
      ) : null}
      {dialog?.kind === "cancelSale" ? (
        <Confirm title="売却を取り消しますか？" confirmLabel="売却を取り消す" onCancel={close}
          message="売却の記録は消さずに「取り消し」として残し、この個体は所有に戻ります。"
          onConfirm={() => { const id = dialog.saleID; close(); void run(() => CollectionRepository.cancelSale(id), "売却を取り消しました"); }} />
      ) : null}
    </>
  );
}

