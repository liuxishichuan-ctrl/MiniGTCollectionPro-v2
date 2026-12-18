// MiniGTCore/Sources/MiniGTCore/ProductIdentifier.swift の移植。
import { isWhitespaceChar, lessThan } from "./text";

export const ProductNumber = {
  /** 全角の英数字・記号（U+FF01〜U+FF5E）と全角スペース（U+3000）を半角にする */
  toHalfwidth(raw: string): string {
    let out = "";
    for (const ch of raw) {
      const v = ch.codePointAt(0)!;
      if (v >= 0xff01 && v <= 0xff5e) out += String.fromCodePoint(v - 0xfee0);
      else if (v === 0x3000) out += " ";
      else out += ch;
    }
    return out;
  },

  /** 全角→半角、英字を大文字に、英数字以外を除去。"mgt 01335-r" → "MGT01335R" */
  normalize(raw: string): string {
    let out = "";
    for (const ch of ProductNumber.toHalfwidth(raw)) {
      const v = ch.codePointAt(0)!;
      if ((v >= 48 && v <= 57) || (v >= 65 && v <= 90)) out += ch;
      else if (v >= 97 && v <= 122) out += String.fromCodePoint(v - 32);
    }
    return out;
  },

  /** 数字だけを取り出す。"MGT01335-R" → "01335" */
  digits(raw: string): string {
    let out = "";
    for (const ch of ProductNumber.toHalfwidth(raw)) {
      const v = ch.codePointAt(0)!;
      if (v >= 48 && v <= 57) out += ch;
    }
    return out;
  },
};

export type JANValidationError = "notDigits" | "wrongLength" | "badCheckDigit";
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

export const JANCode = {
  /** JAN（EAN-13 / EAN-8）のチェックディジットを検証し、数字だけの文字列を返す */
  validate(raw: string): Result<string, JANValidationError> {
    const code = ProductNumber.digits(raw);
    const meaningful = Array.from(raw).filter((c) => !isWhitespaceChar(c) && c !== "-");
    if (code.length === 0 || code.length !== meaningful.length) return { ok: false, error: "notDigits" };
    if (code.length !== 13 && code.length !== 8) return { ok: false, error: "wrongLength" };
    const nums = Array.from(code).map(Number);
    let sum = 0;
    nums.slice(0, -1).reverse().forEach((n, i) => {
      sum += i % 2 === 0 ? n * 3 : n;
    });
    const check = (10 - (sum % 10)) % 10;
    return check === nums[nums.length - 1] ? { ok: true, value: code } : { ok: false, error: "badCheckDigit" };
  },
};

/** 登録済み商品の識別情報。照合・重複チェックはこの値だけで行う */
export interface ProductRef {
  productID: string;
  productNumber: string;
  normalizedNumber: string;
  jan: string | null;
}

export function makeProductRef(productID: string, productNumber: string, jan: string | null, normalizedNumber?: string): ProductRef {
  return { productID, productNumber, normalizedNumber: normalizedNumber ?? ProductNumber.normalize(productNumber), jan };
}

export const ProductIdentity = {
  /** 同じ商品番号か（正規化キーで比較。-L と -R は別） */
  isSameNumber(a: string, b: string): boolean {
    const ka = ProductNumber.normalize(a);
    return ka.length > 0 && ka === ProductNumber.normalize(b);
  },

  /** JAN が重複している商品のグループ（要確認一覧用）。各グループは正規化キー順 */
  janDuplicateGroups(refs: ProductRef[]): ProductRef[][] {
    const byJAN = new Map<string, ProductRef[]>();
    for (const r of refs) {
      if (!r.jan) continue;
      const list = byJAN.get(r.jan) ?? [];
      list.push(r);
      byJAN.set(r.jan, list);
    }
    return [...byJAN.values()]
      .filter((g) => g.length > 1)
      .map((g) => [...g].sort((a, b) => (lessThan(a.normalizedNumber, b.normalizedNumber) ? -1 : lessThan(b.normalizedNumber, a.normalizedNumber) ? 1 : 0)))
      .sort((a, b) => (lessThan(a[0].normalizedNumber, b[0].normalizedNumber) ? -1 : lessThan(b[0].normalizedNumber, a[0].normalizedNumber) ? 1 : 0));
  },
};
