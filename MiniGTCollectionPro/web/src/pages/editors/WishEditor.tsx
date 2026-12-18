// 欲しい❤️の設定（iPhone 版 WishEditorView）：希望購入価格・優先度・メモ。登録解除もここから
import { useState } from "react";
import type { ProductRecord, WishRecord } from "../../data/db";
import { CollectionRepository } from "../../data/repository";
import { Segmented } from "../../ui/components";
import { Sheet } from "../../ui/sheet";
import { errorMessage, useToast } from "../../ui/toast";
import { Section, TextArea, YenField } from "./fields";

export function WishEditor({ product, wish, onClose }: { product: ProductRecord; wish: WishRecord; onClose: () => void }) {
  const toast = useToast();
  const [target, setTarget] = useState<number | null>(wish.targetPrice);
  const [priority, setPriority] = useState(String(wish.priority) as "1" | "2" | "3");
  const [memo, setMemo] = useState(wish.memo);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    try {
      await CollectionRepository.updateWish(product.productID, { targetPrice: target, priority: Number(priority), memo });
      toast.show("保存しました");
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const remove = async () => {
    try {
      await CollectionRepository.toggleWish(product.productID);
      toast.show("欲しいから外しました");
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Sheet title="欲しい❤️" onClose={onClose}
      leading={<button type="button" className="btn" onClick={onClose}>キャンセル</button>}
      trailing={<button type="button" className="btn btn-primary" onClick={save} data-testid="save-wish">保存</button>}>
      <div className="form">
        <Section title={product.productNumber}>
          <YenField label="希望購入価格" value={target} onChange={setTarget} testid="field-target" />
        </Section>
        <div className="form-section">
          <span className="eyebrow">優先度</span>
          <Segmented label="優先度" value={priority} onChange={setPriority} options={[{ value: "1", label: "高" }, { value: "2", label: "中" }, { value: "3", label: "低" }]} />
        </div>
        <Section note="希望価格以下になったときの通知は未実装です（価格の取得ができてから対応します）。">
          <TextArea label="メモ" value={memo} onChange={setMemo} />
        </Section>
        <button type="button" className="btn btn-danger btn-block" onClick={remove}>欲しいから外す</button>
        {error ? <div className="form-group"><div className="form-error" role="alert">{error}</div></div> : null}
      </div>
    </Sheet>
  );
}
