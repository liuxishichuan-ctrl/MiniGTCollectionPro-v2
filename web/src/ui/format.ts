// 表示の書式（iPhone 版の Format と同じ考え方：不明は「—」、0 と区別する）
import { CatalogCSV } from "../core";

const yenFormat = new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY", maximumFractionDigits: 0 });

export const Format = {
  yen: (v: number | null | undefined) => (v === null || v === undefined ? "—" : yenFormat.format(v)),
  percent: (v: number | null) => (v === null ? "—" : `${v.toFixed(1)}%`),
  /** 日本時間の yyyy/MM/dd。null なら「未記録」 */
  date: (d: Date | null | undefined) => (d ? CatalogCSV.string(d).replaceAll("-", "/") : "未記録"),
  dateTime: (d: Date | null | undefined) => {
    if (!d) return "—";
    return new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tokyo" }).format(d);
  },
  bytes: (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`),
};

/** 金額の入力欄の文字 → 数値（空欄 = 不明 = null。数字以外は無視） */
export function parseYen(text: string): number | null {
  const digits = text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^0-9]/g, "");
  if (digits.length === 0) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}

/** 日付入力（yyyy-MM-dd）⇔ 日付（日本時間の 0 時） */
export const dateInput = {
  toValue: (d: Date | null) => (d ? CatalogCSV.string(d) : ""),
  fromValue: (v: string) => (v ? CatalogCSV.date(v) : null),
  today: () => CatalogCSV.string(new Date()),
};
