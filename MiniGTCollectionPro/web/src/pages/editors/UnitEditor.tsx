// 所有個体の登録（iPhone 版 UnitEditorView）：1回の保存で台数分の別々の記録を作る
import { useState } from "react";
import { UnitCondition } from "../../core";
import type { ProductRecord } from "../../data/db";
import { CollectionRepository } from "../../data/repository";
import { dateInput } from "../../ui/format";
import { Sheet } from "../../ui/sheet";
import { errorMessage, useToast } from "../../ui/toast";
import { DateField, Section, SelectField, TextArea, TextField, YenField } from "./fields";

export function UnitEditor({ product, onClose }: { product: ProductRecord; onClose: () => void }) {
  const toast = useToast();
  const [count, setCount] = useState(1);
  const [price, setPrice] = useState<number | null>(null);
  const [shipping, setShipping] = useState<number | null>(null);
  const [date, setDate] = useState(dateInput.today());
  const [store, setStore] = useState("");
  const [condition, setCondition] = useState<UnitCondition>("sealed");
  const [location, setLocation] = useState("");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await CollectionRepository.addUnits(product.productID, {
        purchasePrice: price, purchaseShipping: shipping, purchasedAt: dateInput.fromValue(date), purchaseStore: store,
        condition, storageLocation: location, memo,
      }, count);
      toast.show(count > 1 ? `${count} 台を記録しました` : "所有を記録しました");
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Sheet title="所有を記録" onClose={onClose}
      leading={<button type="button" className="btn" onClick={onClose}>キャンセル</button>}
      trailing={<button type="button" className="btn btn-primary" onClick={save} disabled={busy} data-testid="save-unit">保存</button>}>
      <div className="form">
        <Section note="1台ずつ個別の記録になります。あとから1台だけ売却できます。">
          <div className="field"><span className="label mono">{product.productNumber}</span></div>
          <div className="field">
            <span className="label" style={{ color: "var(--text1)" }}>同じ条件で <b data-testid="unit-count">{count}</b> 台</span>
            <div className="stepper">
              <button type="button" aria-label="1台減らす" onClick={() => setCount((c) => Math.max(1, c - 1))}>−</button>
              <button type="button" aria-label="1台増やす" onClick={() => setCount((c) => Math.min(20, c + 1))}>＋</button>
            </div>
          </div>
        </Section>
        <Section title="購入" note="購入日・購入先・価格は分かる分だけ入れてください。空欄は「不明」として扱い、0円にはしません。">
          <YenField label="購入価格（1台）" value={price} onChange={setPrice} testid="field-price" />
          <YenField label="送料（1台あたり）" value={shipping} onChange={setShipping} />
          <DateField label="購入日" value={date} onChange={setDate} />
          <TextField label="購入先" value={store} onChange={setStore} />
        </Section>
        <Section title="状態・保管">
          <SelectField label="状態" value={condition} onChange={setCondition} options={UnitCondition.all.map((c) => ({ value: c, label: UnitCondition.label(c) }))} />
          <TextField label="保管場所" value={location} onChange={setLocation} />
          <TextArea label="メモ" value={memo} onChange={setMemo} />
        </Section>
        {error ? <div className="form-group"><div className="form-error" role="alert">{error}</div></div> : null}
      </div>
    </Sheet>
  );
}
