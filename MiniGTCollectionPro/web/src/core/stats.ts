// MiniGTCore/Sources/MiniGTCore/CollectionCalculator.swift の移植（所有率などの集計）。
import type { CatalogState } from "./enums";
import { compareStrings } from "./text";

export interface UnitValues {
  purchasePrice: number | null;
  purchaseShipping: number | null;
  isSold: boolean;
}

/** 収集率などの計算に使う入力。1商品につき1件 */
export interface StatsInput {
  key: string;
  series: string;
  isLBWK: boolean;
  state: CatalogState;
  /** 売却していない個体の数 */
  ownedCount: number;
  /** 価格が分かっている所有個体の購入額合計（分かっている送料を含む） */
  knownPurchaseTotal: number;
  /** 購入価格が未入力の所有個体の数 */
  unknownPriceCount: number;
  isWished: boolean;
}

export const StatsInput = {
  /** 個体の一覧から作る。売却済みの個体は所有数・購入額に入れない */
  make(key: string, series: string, isLBWK: boolean, state: CatalogState, units: UnitValues[], isWished: boolean): StatsInput {
    const owned = units.filter((u) => !u.isSold);
    return {
      key, series, isLBWK, state,
      ownedCount: owned.length,
      knownPurchaseTotal: owned.reduce((s, u) => s + (u.purchasePrice ?? 0) + (u.purchaseShipping ?? 0), 0),
      unknownPriceCount: owned.filter((u) => u.purchasePrice === null).length,
      isWished,
    };
  },
};

export interface SubsetStats {
  total: number;
  owned: number;
}

export const SubsetStats = {
  make: (total: number, owned: number): SubsetStats => ({ total, owned }),
  unowned: (s: SubsetStats) => s.total - s.owned,
  /** 0〜100。対象0件のときは null（0% と区別する） */
  rate: (s: SubsetStats): number | null => (s.total === 0 ? null : (s.owned / s.total) * 100),
};

export interface SeriesStat {
  series: string;
  stats: SubsetStats;
}

/** 所有率は「このアプリに正式登録されたカタログの中での割合」 */
export interface CollectionStats {
  totalUnits: number;
  catalog: SubsetStats;
  unconfirmedProducts: number;
  unconfirmedOwned: number;
  wishCount: number;
  lbwk: SubsetStats;
  bySeries: SeriesStat[];
  purchaseTotal: number;
  unknownPriceUnits: number;
  /** 暫定表示にするか：カタログの網羅を確認していない、または未確認の商品がある */
  isProvisional: boolean;
}

export const CollectionStats = {
  compute(inputs: StatsInput[], catalogMarkedComplete = false): CollectionStats {
    const confirmed = inputs.filter((x) => x.state === "confirmed");
    const unconfirmed = inputs.filter((x) => x.state !== "confirmed");
    const ownedKinds = (xs: StatsInput[]) => xs.filter((x) => x.ownedCount > 0).length;

    const grouped = new Map<string, StatsInput[]>();
    for (const x of confirmed) {
      const k = x.series.length === 0 ? "未分類" : x.series;
      grouped.set(k, [...(grouped.get(k) ?? []), x]);
    }
    const bySeries = [...grouped.entries()]
      .map(([series, xs]) => ({ series, stats: SubsetStats.make(xs.length, ownedKinds(xs)) }))
      .sort((a, b) => {
        const ra = SubsetStats.rate(a.stats) ?? 0;
        const rb = SubsetStats.rate(b.stats) ?? 0;
        return ra !== rb ? rb - ra : compareStrings(a.series, b.series);
      });
    const lbwk = confirmed.filter((x) => x.isLBWK);

    return {
      totalUnits: inputs.reduce((s, x) => s + x.ownedCount, 0),
      catalog: SubsetStats.make(confirmed.length, ownedKinds(confirmed)),
      unconfirmedProducts: unconfirmed.length,
      unconfirmedOwned: ownedKinds(unconfirmed),
      wishCount: inputs.filter((x) => x.isWished).length,
      lbwk: SubsetStats.make(lbwk.length, ownedKinds(lbwk)),
      bySeries,
      purchaseTotal: inputs.reduce((s, x) => s + x.knownPurchaseTotal, 0),
      unknownPriceUnits: inputs.reduce((s, x) => s + x.unknownPriceCount, 0),
      isProvisional: !catalogMarkedComplete || unconfirmed.length > 0,
    };
  },
};
