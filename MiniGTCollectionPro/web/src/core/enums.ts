// MiniGTCore/Sources/MiniGTCore/Enums.swift の移植。値（rawValue）は JSON・CSV にそのまま入るので変えないこと。
import { trimWS } from "./text";

export const ProductStatusValues = [
  "new", "upcoming", "preorder", "released", "arrived", "discontinued", "endOfSale", "unverified",
] as const;
export type ProductStatus = (typeof ProductStatusValues)[number];

const productStatusLabels: Record<ProductStatus, string> = {
  new: "新商品",
  upcoming: "発売予定",
  preorder: "予約受付中",
  released: "発売済み",
  arrived: "入荷済み",
  discontinued: "廃盤",
  endOfSale: "販売終了",
  unverified: "未確認",
};

export const ProductStatus = {
  all: ProductStatusValues,
  label: (s: ProductStatus) => productStatusLabels[s],
  isNewArrival: (s: ProductStatus) => s === "new" || s === "upcoming" || s === "preorder",
  /** rawValue から。分からなければ null */
  fromRaw: (raw: string): ProductStatus | null =>
    (ProductStatusValues as readonly string[]).includes(raw) ? (raw as ProductStatus) : null,
  /** CSV の値（英字キー・日本語ラベルどちらでも受け付ける） */
  fromCSV(csvValue: string): ProductStatus | null {
    const v = trimWS(csvValue);
    const raw = ProductStatus.fromRaw(v);
    if (raw) return raw;
    return ProductStatusValues.find((s) => productStatusLabels[s] === v) ?? null;
  },
};

export const CatalogStateValues = ["confirmed", "provisional", "candidate"] as const;
export type CatalogState = (typeof CatalogStateValues)[number];

const catalogStateLabels: Record<CatalogState, string> = {
  confirmed: "正式登録",
  provisional: "仮登録",
  candidate: "新商品候補",
};

export const CatalogState = {
  all: CatalogStateValues,
  label: (s: CatalogState) => catalogStateLabels[s],
  fromRaw: (raw: string): CatalogState | null =>
    (CatalogStateValues as readonly string[]).includes(raw) ? (raw as CatalogState) : null,
  fromCSV(csvValue: string): CatalogState | null {
    const v = trimWS(csvValue);
    const raw = CatalogState.fromRaw(v);
    if (raw) return raw;
    return CatalogStateValues.find((s) => catalogStateLabels[s] === v) ?? null;
  },
};

export const SteeringSideValues = ["lhd", "rhd", "unknown"] as const;
export type SteeringSide = (typeof SteeringSideValues)[number];

const steeringLabels: Record<SteeringSide, string> = { lhd: "左ハンドル", rhd: "右ハンドル", unknown: "不明" };

export const SteeringSide = {
  all: SteeringSideValues,
  label: (s: SteeringSide) => steeringLabels[s],
  fromRaw: (raw: string): SteeringSide | null =>
    (SteeringSideValues as readonly string[]).includes(raw) ? (raw as SteeringSide) : null,
  fromCSV(csvValue: string): SteeringSide {
    switch (trimWS(csvValue).toUpperCase()) {
      case "LHD": case "L": case "左": case "左ハンドル": return "lhd";
      case "RHD": case "R": case "右": case "右ハンドル": return "rhd";
      default: return "unknown";
    }
  },
};

export const UnitConditionValues = ["sealed", "opened", "displayed", "damagedBox", "used", "unknown"] as const;
export type UnitCondition = (typeof UnitConditionValues)[number];

const conditionLabels: Record<UnitCondition, string> = {
  sealed: "未開封",
  opened: "開封済み",
  displayed: "展示中",
  damagedBox: "箱ダメージあり",
  used: "中古で入手",
  unknown: "未記録",
};

export const UnitCondition = {
  all: UnitConditionValues,
  label: (c: UnitCondition) => conditionLabels[c],
  fromRaw: (raw: string): UnitCondition | null =>
    (UnitConditionValues as readonly string[]).includes(raw) ? (raw as UnitCondition) : null,
};
