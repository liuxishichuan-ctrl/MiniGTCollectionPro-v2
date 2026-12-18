// MiniGTCore/Sources/MiniGTCore/ProductMatcher.swift の移植（検索・表記揺れ・ブランド分類）。
import { ProductNumber } from "./productIdentifier";
import { compareStrings, trimWSNL } from "./text";

export interface SearchableProduct {
  /** 正規化した商品番号（並び順に使う） */
  key: string;
  productNumber: string;
  jan: string | null;
  name: string;
  carModel: string;
  color: string;
  manufacturer: string;
  /** 商品の productID */
  id: string;
}

/** 小さいほど上位 */
export const SearchRank = {
  exact: 0,
  numberPrefix: 1,
  numberContains: 2,
  janContains: 3,
  text: 4,
} as const;
export type SearchRank = (typeof SearchRank)[keyof typeof SearchRank];

export interface SearchHit {
  item: SearchableProduct;
  rank: SearchRank;
}

export const ProductSearch = {
  /** 全商品から検索し、ランク順 → 商品番号順で返す。空の検索語なら空配列 */
  search(query: string, items: SearchableProduct[]): SearchHit[] {
    const trimmed = trimWSNL(query);
    if (trimmed.length === 0) return [];
    const qNorm = ProductNumber.normalize(trimmed);
    const qDigits = ProductNumber.digits(trimmed);
    const isDigitsOnly = qDigits.length > 0 && qDigits === qNorm;
    const qText = trimmed.toLowerCase();
    const results: SearchHit[] = [];
    for (const item of items) {
      const r = rank(item, qNorm, qDigits, isDigitsOnly, qText);
      if (r !== null) results.push({ item, rank: r });
    }
    return results.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : compareStrings(a.item.key, b.item.key)));
  },
};

function rank(item: SearchableProduct, qNorm: string, qDigits: string, isDigitsOnly: boolean, qText: string): SearchRank | null {
  const jan = item.jan ?? "";
  if (qNorm.length > 0) {
    if (item.key === qNorm || (jan.length > 0 && jan === qNorm)) return SearchRank.exact;
    if (item.key.startsWith(qNorm)) return SearchRank.numberPrefix;
    if (item.key.includes(qNorm)) return SearchRank.numberContains;
    if (isDigitsOnly) {
      if (ProductNumber.digits(item.productNumber).includes(qDigits)) return SearchRank.numberContains;
      if (jan.length > 0 && jan.includes(qDigits)) return SearchRank.janContains;
    }
  }
  const qFold = TextNormalizer.fold(qText);
  if (qFold.length === 0) return null;
  const fields = [item.name, item.carModel, item.color, item.manufacturer];
  if (fields.some((f) => TextNormalizer.fold(f).includes(qFold))) return SearchRank.text;
  return null;
}

/** U+FF61〜U+FF9F（半角の句読点・カタカナ）に対応する全角文字 */
const halfwidthKana = Array.from(
  "。「」、・ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン゛゜",
);
const voicable = new Set(Array.from("カキクケコサシスセソタチツテトハヒフヘホ"));
const semiVoicable = new Set(Array.from("ハヒフヘホ"));
/** 比べるときに無視する区切り文字（長音「ー」は意味があるので残す） */
const separators = new Set([
  " ", "\t", "-", "_", "/", ".", "・", "･", "·",
  "\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2015", "\u2212", "\u3000",
]);

export const TextNormalizer = {
  /** 半角カナを全角に（濁点・半濁点は前の文字と合成） */
  widenKana(s: string): string {
    const out: string[] = [];
    for (const ch of s) {
      const v = ch.codePointAt(0)!;
      if (v < 0xff61 || v > 0xff9f) {
        out.push(ch);
        continue;
      }
      const mapped = halfwidthKana[v - 0xff61];
      const last = out[out.length - 1];
      if (mapped === "゛" && last !== undefined) {
        if (voicable.has(last)) {
          out[out.length - 1] = String.fromCodePoint(last.codePointAt(0)! + 1);
          continue;
        }
        if (last === "ウ") {
          out[out.length - 1] = "ヴ";
          continue;
        }
      }
      if (mapped === "゜" && last !== undefined && semiVoicable.has(last)) {
        out[out.length - 1] = String.fromCodePoint(last.codePointAt(0)! + 2);
        continue;
      }
      out.push(mapped);
    }
    return out.join("");
  },

  /** 比較用：全角英数→半角、半角カナ→全角、ひらがな→カタカナ、小文字化、区切り文字を除去 */
  fold(s: string): string {
    const widened = TextNormalizer.widenKana(ProductNumber.toHalfwidth(s)).toLowerCase();
    let out = "";
    for (const ch of widened) {
      if (separators.has(ch)) continue;
      const v = ch.codePointAt(0)!;
      if (v >= 0x3041 && v <= 0x3096) {
        out += String.fromCodePoint(v + 0x60);
        continue;
      }
      out += ch;
    }
    return out;
  },
};

export const BrandFilterValues = ["all", "lbwk", "nissan", "mercedes", "lamborghini", "porsche", "other"] as const;
export type BrandFilter = (typeof BrandFilterValues)[number];

const brandLabels: Record<BrandFilter, string> = {
  all: "すべて",
  lbwk: "LBWK",
  nissan: "Nissan",
  mercedes: "Mercedes-Benz",
  lamborghini: "Lamborghini",
  porsche: "Porsche",
  other: "その他",
};

const brandKeywords: Partial<Record<BrandFilter, string[]>> = {
  nissan: ["nissan", "日産", "ニッサン", "datsun", "ダットサン"],
  mercedes: ["mercedes", "benz", "メルセデス", "ベンツ", "amg"],
  lamborghini: ["lamborghini", "ランボルギーニ"],
  porsche: ["porsche", "ポルシェ"],
};

/** マイコレクションのシリーズ別フィルター。LBWK はメーカーとは別の軸 */
export const BrandFilter = {
  all: BrandFilterValues,
  label: (b: BrandFilter) => brandLabels[b],
  brandOf(manufacturer: string): BrandFilter | null {
    const m = manufacturer.toLowerCase();
    for (const brand of ["nissan", "mercedes", "lamborghini", "porsche"] as BrandFilter[]) {
      if ((brandKeywords[brand] ?? []).some((k) => m.includes(k))) return brand;
    }
    return null;
  },
  matches(filter: BrandFilter, manufacturer: string, isLBWK: boolean): boolean {
    switch (filter) {
      case "all": return true;
      case "lbwk": return isLBWK;
      case "other": return BrandFilter.brandOf(manufacturer) === null;
      default: return BrandFilter.brandOf(manufacturer) === filter;
    }
  },
  /** 商品名・シリーズに LBWK / Liberty Walk が含まれるか（入力補助用。最終判断はユーザー） */
  looksLikeLBWK(name: string, series: string): boolean {
    const s = (name + " " + series).toLowerCase();
    return s.includes("lbwk") || s.includes("liberty walk") || s.includes("lb-works") || s.includes("lb works")
      || s.includes("リバティーウォーク") || s.includes("リバティウォーク");
  },
};
