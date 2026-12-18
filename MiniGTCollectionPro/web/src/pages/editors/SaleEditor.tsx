// 個体の売却（iPhone 版 SaleEditorView）。利益 = 売却価格 − 購入価格 − 販売手数料 − 送料。不明があれば未確定
import { useState } from "react";
import { ProfitCalculator } from "../../core";
import type { ProductRecord, UnitRecord } from "../../data/db";
import { CollectionRepository } from "../../data/repository";
import { dateInput, Format } from "../../ui/format";
import { Sheet } from "../../ui/sheet";
import { errorMessage, useToast } from "../../ui/toast";
import { DateField, Section, TextArea, TextField, YenField } from "./fields";

export function SaleEditor({ unit, product, onClose }: { unit: UnitRecord; product: ProductRecord; onClose: () => void }) {
  const toast = useToast();
  const [price, setPrice] = useState<number | null>(null);
  const [fee, setFee] = useState<number | null>(null);
  const [shipping, setShipping] = useState<number | null>(null);
  const [date, setDate] = useState(dateInput.today());
  const [channel, setChannel] = useState("");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const profit = price === null ? null : ProfitCalculator.profit(price, unit.purchasePrice, fee, shipping);

  const save = async () => {
    if (price === null) return setError("売却価格を入力してください");
    const soldAt = dateInput.fromValue(date);
    if (!soldAt) return setError("売却日を入力してください");
    setBusy(true);
    try {
      await CollectionRepository.sell(unit.unitID, { price, soldAt, channel, fee, shipping, memo });
      toast.show("売却を記録しました");
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Sheet title="個体を売却" onClose={onClose}
      leading={<button type="button" className="btn" onClick={onClose}>キャンセル</button>}
      trailing={<button type="button" className="btn btn-primary" onClick={save} disabled={busy} data-testid="save-sale">記録</button>}>
      <div className="form">
        <Section title={`売却 · ${product.productNumber}`}>
          <YenField label="売却価格" value={price} onChange={setPrice} testid="field-sale-price" />
          <YenField label="販売手数料" value={fee} onChange={setFee} testid="field-fee" />
          <YenField label="送料" value={shipping} onChange={setShipping} testid="field-shipping" />
          <DateField label="売却日" value={date} onChange={setDate} />
          <TextField label="販売先" value={channel} onChange={setChannel} placeholder="例: メルカリ" />
          <TextArea label="メモ" value={memo} onChange={setMemo} />
        </Section>
        <Section note="利益 = 売却価格 − 購入価格 − 販売手数料 − 送料。不明な項目があると利益は確定しません。">
          <div className="field"><span className="label">購入価格</span><span className="spacer" /><span className="mono">{Format.yen(unit.purchasePrice)}</span></div>
          <div className="field"><span className="label">利益</span><span className="spacer" />
            <span className="mono" data-testid="profit" style={{ fontWeight: 600, color: (profit ?? 0) < 0 ? "var(--accent)" : undefined }}>{profit === null ? "未確定" : Format.yen(profit)}</span>
          </div>
        </Section>
        {error ? <div className="form-group"><div className="form-error" role="alert">{error}</div></div> : null}
      </div>
    </Sheet>
  );
}
