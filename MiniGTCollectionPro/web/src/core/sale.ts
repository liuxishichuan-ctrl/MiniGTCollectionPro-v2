// MiniGTCore/Sources/MiniGTCore/SaleRules.swift の移植（利益・売却・統合のルール）。

export const ProfitCalculator = {
  /** 利益 = 売却価格 − 購入価格 − 販売手数料 − 送料。不明な値が1つでもあれば null（0円扱いしない） */
  profit(salePrice: number, purchasePrice: number | null, fee: number | null, shipping: number | null): number | null {
    if (purchasePrice === null || fee === null || shipping === null) return null;
    return salePrice - purchasePrice - fee - shipping;
  },
};

export class SaleError extends Error {
  readonly kind: "alreadySold" | "hasSaleHistory";
  constructor(kind: SaleError["kind"]) {
    super(kind === "alreadySold" ? "この個体は売却済みです" : "売却履歴がある個体は削除できません（履歴を残すため）");
    this.name = "SaleError";
    this.kind = kind;
  }
}

/** 売却記録のルール。売却記録は消さず、取り消しは日時を付けるだけ */
export const SaleRules = {
  isActive: (cancelledAt: Date | null) => cancelledAt === null,

  isSold: (saleCancelledAts: (Date | null)[]) => saleCancelledAts.some((c) => SaleRules.isActive(c)),

  /** 新しい売却を記録してよいか。有効な売却が既にあれば二重計上になるので不可 */
  checkCanSell(saleCancelledAts: (Date | null)[]): void {
    if (SaleRules.isSold(saleCancelledAts)) throw new SaleError("alreadySold");
  },

  /** 取り消し日時。既に取り消してあれば元の日時のまま */
  cancelledAt: (current: Date | null, now: Date): Date => current ?? now,

  /** 売却履歴（取り消し済みを含む）がある個体は消さない */
  checkCanDeleteUnit(saleCount: number): void {
    if (saleCount > 0) throw new SaleError("hasSaleHistory");
  },

  /** 所有数 = 有効な売却がない個体の数 */
  ownedCount: (unitSaleHistories: (Date | null)[][]) => unitSaleHistories.filter((h) => !SaleRules.isSold(h)).length,

  /** 有効な売却の確定利益の合計と、利益が確定しない件数 */
  profitTotal(sales: { cancelledAt: Date | null; profit: number | null }[]): { total: number; undetermined: number } {
    let total = 0;
    let undetermined = 0;
    for (const s of sales) {
      if (!SaleRules.isActive(s.cancelledAt)) continue;
      if (s.profit !== null) total += s.profit;
      else undetermined += 1;
    }
    return { total, undetermined };
  },
};

export interface WishValues {
  targetPrice: number | null;
  priority: number;
  memo: string;
}

/** 重複商品の統合ルール。何も捨てずに統合先へまとめる */
export const MergeRules = {
  /** 優先度は高い方（数字が小さい方）、希望価格は低い方、メモはつなげる */
  combineWishes(target: WishValues, duplicate: WishValues): WishValues {
    const a = target.targetPrice;
    const b = duplicate.targetPrice;
    const price = a !== null && b !== null ? Math.min(a, b) : a ?? b;
    const memo = [target.memo, duplicate.memo].filter((m) => m.length > 0).join("\n");
    return { targetPrice: price, priority: Math.min(target.priority, duplicate.priority), memo };
  },

  /** 統合先が持つ「吸収した商品の ID」の一覧（重複なし・順序維持） */
  mergedIDs(target: string[], duplicateID: string, duplicateMerged: string[]): string[] {
    const result = [...target];
    for (const id of [duplicateID, ...duplicateMerged]) if (!result.includes(id)) result.push(id);
    return result;
  },
};
