// MiniGTCore/Sources/MiniGTCore/OfferValidator.swift と PriceCalculator.swift の移植。
// 店舗の販売情報が「最安値ランキングに載せてよいものか」の判定。データの取得はまだ実装していない。
// 金額は Swift の Decimal と同じく10進数で計算する（0.1 + 0.2 のような2進数の誤差を出さない）。
import Decimal from "decimal.js";
import { compareStrings } from "./text";

export { Decimal };

export const StockStatusValues = ["inStock", "low", "preorder", "backorder", "outOfStock", "endOfSale", "unknown"] as const;
export type StockStatus = (typeof StockStatusValues)[number];

const stockLabels: Record<StockStatus, string> = {
  inStock: "在庫あり", low: "残りわずか", preorder: "予約受付中", backorder: "入荷待ち",
  outOfStock: "在庫切れ", endOfSale: "販売終了", unknown: "在庫未確認",
};

export const StockStatus = {
  label: (s: StockStatus) => stockLabels[s],
  /** 注文できる状態か（在庫切れ・販売終了・在庫未確認は除外） */
  isOrderable: (s: StockStatus) => s === "inStock" || s === "low" || s === "preorder" || s === "backorder",
};

export type ItemCondition = "new" | "used";

/** 店舗の商品と、こちらの商品がどう一致したか */
export type MatchType = "jan" | "number" | "variation" | "candidate" | "userConfirmed";

export const MatchType = {
  isConfirmed: (m: MatchType) => m === "jan" || m === "number" || m === "userConfirmed",
  label: (m: MatchType) => ({
    jan: "JAN一致", number: "商品番号一致", variation: "表記ゆれ（要確認）", candidate: "候補（要確認）", userConfirmed: "確認済み",
  })[m],
};

export class ShippingRule {
  constructor(readonly flatFee: Decimal | null, readonly freeOver: Decimal | null) {}
  /** 送料。ルールが不明なら null（0 にしない） */
  shipping(subtotal: Decimal): Decimal | null {
    if (this.freeOver !== null && subtotal.greaterThanOrEqualTo(this.freeOver)) return new Decimal(0);
    return this.flatFee;
  }
}

/** 店舗1件分の販売情報。価格・送料・通貨・為替・在庫・取得日時を別々に持つ */
export interface OfferInput {
  storeName: string;
  isDomestic: boolean;
  currency: string;
  price: Decimal;
  /** null = 送料未確認 */
  shipping: Decimal | null;
  extraFees: Decimal | null;
  /** 海外価格の換算レート（1通貨単位あたりの円） */
  fxRateToJPY: Decimal | null;
  fxFetchedAt: Date | null;
  stock: StockStatus;
  condition: ItemCondition;
  match: MatchType;
  fetchedAt: Date;
  url: string | null;
}

export type Exclusion =
  | { kind: "notOrderable"; stock: StockStatus }
  | { kind: "matchNotConfirmed"; match: MatchType }
  | { kind: "stale" }
  | { kind: "noExchangeRate" }
  | { kind: "staleExchangeRate" };

/** Swift の "\(reason)" と同じ書き方（確認値の計算に使う） */
export function exclusionToString(e: Exclusion): string {
  switch (e.kind) {
    case "notOrderable": return `notOrderable(MiniGTCore.StockStatus.${e.stock})`;
    case "matchNotConfirmed": return `matchNotConfirmed(MiniGTCore.MatchType.${e.match})`;
    default: return e.kind;
  }
}

export function describeExclusion(e: Exclusion): string {
  switch (e.kind) {
    case "notOrderable": return `注文できない（${StockStatus.label(e.stock)}）`;
    case "matchNotConfirmed": return `商品の一致が未確定（${MatchType.label(e.match)}）`;
    case "stale": return "価格が古い";
    case "noExchangeRate": return "為替レートがない";
    case "staleExchangeRate": return "為替レートが古い";
  }
}

export type ValidateResult = { ok: true; rate: Decimal } | { ok: false; reason: Exclusion };

const HOURS_48 = 48 * 3600;

export const OfferValidator = {
  defaultMaxAge: HOURS_48,
  defaultMaxFxAge: HOURS_48,

  /** 判定の順番は 在庫 → 照合 → 価格の古さ → 為替。秒単位 */
  validate(o: OfferInput, now: Date, maxAge = HOURS_48, maxFxAge = HOURS_48): ValidateResult {
    if (!StockStatus.isOrderable(o.stock)) return { ok: false, reason: { kind: "notOrderable", stock: o.stock } };
    if (!MatchType.isConfirmed(o.match)) return { ok: false, reason: { kind: "matchNotConfirmed", match: o.match } };
    if ((now.getTime() - o.fetchedAt.getTime()) / 1000 > maxAge) return { ok: false, reason: { kind: "stale" } };
    if (o.currency === "JPY") return { ok: true, rate: new Decimal(1) };
    if (o.fxRateToJPY === null || o.fxFetchedAt === null) return { ok: false, reason: { kind: "noExchangeRate" } };
    if ((now.getTime() - o.fxFetchedAt.getTime()) / 1000 > maxFxAge) return { ok: false, reason: { kind: "staleExchangeRate" } };
    return { ok: true, rate: o.fxRateToJPY };
  },

  /** 円換算の購入総額 = (商品価格 + 送料 + 確認できた手数料) × 為替。送料が不明なら null */
  totalJPY(o: OfferInput, rate: Decimal): Decimal | null {
    if (o.shipping === null) return null;
    return o.price.plus(o.shipping).plus(o.extraFees ?? 0).times(rate);
  },
};

export interface RankedOffer {
  offer: OfferInput;
  priceJPY: Decimal;
  /** 送料未確認なら null */
  totalJPY: Decimal | null;
}

export interface PriceRankingResult {
  /** 商品価格の安い順（注文可能・照合確定・新しい価格のみ） */
  byItemPrice: RankedOffer[];
  /** 送料込み総額の安い順（送料が分かっているものだけ） */
  byTotal: RankedOffer[];
  /** 送料未確認（総額ランキングには入れない） */
  shippingUnknown: RankedOffer[];
  excluded: { offer: OfferInput; reason: Exclusion }[];
}

/** 送料込みで一番安い店舗。送料の分かる店舗がなければ null */
export const cheapestTotal = (r: PriceRankingResult) => r.byTotal[0] ?? null;
export const cheapestItemPrice = (r: PriceRankingResult) => r.byItemPrice[0] ?? null;

export type Region = "domestic" | "overseas" | "all";

function byPriceThenStore(a: RankedOffer, b: RankedOffer) {
  const c = a.priceJPY.comparedTo(b.priceJPY);
  return c !== 0 ? c : compareStrings(a.offer.storeName, b.offer.storeName);
}

export const PriceRanking = {
  rank(offers: OfferInput[], opts: { now?: Date; maxAge?: number; maxFxAge?: number; region?: Region; condition?: ItemCondition | null } = {}): PriceRankingResult {
    const now = opts.now ?? new Date();
    const region = opts.region ?? "all";
    const condition = opts.condition === undefined ? "new" : opts.condition;
    const r: PriceRankingResult = { byItemPrice: [], byTotal: [], shippingUnknown: [], excluded: [] };
    for (const o of offers) {
      if (region === "domestic" && !o.isDomestic) continue;
      if (region === "overseas" && o.isDomestic) continue;
      if (condition !== null && o.condition !== condition) continue;
      const v = OfferValidator.validate(o, now, opts.maxAge ?? HOURS_48, opts.maxFxAge ?? HOURS_48);
      if (!v.ok) {
        r.excluded.push({ offer: o, reason: v.reason });
        continue;
      }
      const ranked: RankedOffer = { offer: o, priceJPY: o.price.times(v.rate), totalJPY: OfferValidator.totalJPY(o, v.rate) };
      r.byItemPrice.push(ranked);
      if (ranked.totalJPY !== null) r.byTotal.push(ranked);
      else r.shippingUnknown.push(ranked);
    }
    r.byItemPrice.sort(byPriceThenStore);
    r.byTotal.sort((a, b) => {
      const c = (a.totalJPY ?? new Decimal(0)).comparedTo(b.totalJPY ?? new Decimal(0));
      return c !== 0 ? c : compareStrings(a.offer.storeName, b.offer.storeName);
    });
    r.shippingUnknown.sort(byPriceThenStore);
    return r;
  },
};
