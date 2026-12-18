// 商品の手動登録・修正（iPhone 版 ProductEditorView と同じ項目）。確認できない情報は空欄のまま（推測で埋めない）
import { useState } from "react";
import { BrandFilter, CatalogState, describeWarning, makeDraft, type ProductDraft, ProductStatus, SteeringSide } from "../../core";
import type { ProductRecord } from "../../data/db";
import { draftOf } from "../../data/model";
import { CatalogRepository } from "../../data/repository";
import { dateInput } from "../../ui/format";
import { navigate } from "../../ui/router";
import { Sheet } from "../../ui/sheet";
import { errorMessage, useToast } from "../../ui/toast";
import { DateField, Section, SelectField, TextField, ToggleField } from "./fields";

export function ProductEditor({ product, onClose }: { product: ProductRecord | null; onClose: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<ProductDraft>(() => (product ? draftOf(product) : makeDraft()));
  const [jan, setJan] = useState(product?.jan ?? "");
  const [release, setRelease] = useState(dateInput.toValue(product?.releaseDate ?? null));
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [savedID, setSavedID] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ProductDraft>(k: K, v: ProductDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const opt = (v: string) => (v.length === 0 ? null : v);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    const draft: ProductDraft = { ...d, jan: opt(jan), releaseDate: dateInput.fromValue(release) };
    try {
      let warnings;
      let id: string;
      if (product) {
        warnings = await CatalogRepository.update(product.productID, draft);
        id = product.productID;
      } else {
        const r = await CatalogRepository.insert(draft);
        warnings = r.warnings;
        id = r.product.productID;
      }
      if (warnings.length === 0) {
        toast.show(product ? "保存しました" : `${draft.productNumber.trim()} を追加しました`);
        onClose();
        if (!product) navigate(`/product/${id}?from=catalog`);
      } else {
        setError(null);
        setSavedID(id);
        setWarning("保存しました。" + warnings.map(describeWarning).join("\n"));
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const lbwkHint = !d.isLBWK && BrandFilter.looksLikeLBWK(d.name, d.series);

  return (
    <Sheet title={product ? "商品を編集" : "商品を追加"} onClose={onClose}
      leading={<button type="button" className="btn" onClick={onClose}>キャンセル</button>}
      trailing={warning
        ? <button type="button" className="btn btn-primary" onClick={() => { onClose(); if (!product && savedID) navigate(`/product/${savedID}?from=catalog`); }}>閉じる</button>
        : <button type="button" className="btn btn-primary" onClick={save} disabled={busy} data-testid="save-product">保存</button>}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Section title="識別" note="-L / -R など末尾が違う番号は別商品として登録されます。">
          <TextField label="商品番号" value={d.productNumber} onChange={(v) => set("productNumber", v)} placeholder="例: MGT01335-R" mono autoCapitalize="characters" testid="field-number" />
          <TextField label="JANコード" value={jan} onChange={setJan} placeholder="任意・13桁" mono inputMode="numeric" testid="field-jan" />
        </Section>
        <Section title="商品" note={lbwkHint ? "名前かシリーズに LBWK / Liberty Walk とあります。LBWK の商品なら上のスイッチをオンにしてください（自動では変えません）。" : undefined}>
          <TextField label="商品名" value={d.name} onChange={(v) => set("name", v)} testid="field-name" />
          <TextField label="メーカー" value={d.manufacturer} onChange={(v) => set("manufacturer", v)} placeholder="例: Nissan" testid="field-maker" />
          <TextField label="車種" value={d.carModel} onChange={(v) => set("carModel", v)} />
          <TextField label="カラー" value={d.color} onChange={(v) => set("color", v)} />
          <TextField label="シリーズ" value={d.series} onChange={(v) => set("series", v)} />
          <ToggleField label="LBWK" checked={d.isLBWK} onChange={(v) => set("isLBWK", v)} />
          <SelectField label="ハンドル" value={d.steering} onChange={(v) => set("steering", v)} options={SteeringSide.all.map((s) => ({ value: s, label: SteeringSide.label(s) }))} />
          <TextField label="限定情報" value={d.limitedInfo ?? ""} onChange={(v) => set("limitedInfo", opt(v))} />
          <TextField label="コラボ情報" value={d.collabInfo ?? ""} onChange={(v) => set("collabInfo", opt(v))} />
        </Section>
        <Section title="発売・登録状態" note="正式登録にすると所有率の分母に入ります。1/64の確認が必要です。">
          <SelectField label="ステータス" value={d.status} onChange={(v) => set("status", v)} options={ProductStatus.all.map((s) => ({ value: s, label: ProductStatus.label(s) }))} />
          <DateField label="発売日" value={release} onChange={setRelease} />
          <ToggleField label="1/64であることを確認済み" checked={d.scaleConfirmed} onChange={(v) => set("scaleConfirmed", v)} />
          <SelectField label="登録状態" value={d.catalogState} onChange={(v) => set("catalogState", v)} options={CatalogState.all.map((s) => ({ value: s, label: CatalogState.label(s) }))} />
        </Section>
        <Section title="画像" note="画像を使う場合は出典を記録してください。各サイトの利用規約を守って利用してください。">
          <TextField label="画像URL" type="url" value={d.imageURL ?? ""} onChange={(v) => set("imageURL", opt(v))} placeholder="https://" />
          <TextField label="画像の出典名" value={d.imageSourceName ?? ""} onChange={(v) => set("imageSourceName", opt(v))} placeholder="例: MINI GT公式" />
          <TextField label="画像の出典URL" type="url" value={d.imageSourceURL ?? ""} onChange={(v) => set("imageSourceURL", opt(v))} placeholder="https://" />
        </Section>
        <Section title="商品情報の出典">
          <TextField label="出典名" value={d.sourceName} onChange={(v) => set("sourceName", v)} />
          <TextField label="出典URL" type="url" value={d.sourceURL ?? ""} onChange={(v) => set("sourceURL", opt(v))} placeholder="https://" />
          <TextField label="公式ページURL" type="url" value={d.officialURL ?? ""} onChange={(v) => set("officialURL", opt(v))} placeholder="https://" />
        </Section>
        {error ? <div className="form-group"><div className="form-error" role="alert" data-testid="form-error">{error}</div></div> : null}
        {warning ? <div className="form-group"><div className="form-warning" role="status" data-testid="form-warning">{warning}</div></div> : null}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
