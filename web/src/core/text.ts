// Swift の文字列処理を TypeScript で同じ結果にするための小さな道具。
// Swift の String は Unicode スカラー（コードポイント）単位で扱うことが多いので、こちらもコードポイントで処理する。

/** Swift の CharacterSet.whitespaces（Unicode の Zs とタブ）。改行は含まない */
const WS = /^[\t\p{Zs}]+|[\t\p{Zs}]+$/gu;
/** Swift の CharacterSet.whitespacesAndNewlines */
const WSNL = /^[\t\n\v\f\r\u0085\u2028\u2029\p{Zs}]+|[\t\n\v\f\r\u0085\u2028\u2029\p{Zs}]+$/gu;

/** trimmingCharacters(in: .whitespaces) */
export function trimWS(s: string): string {
  return s.replace(WS, "");
}

/** trimmingCharacters(in: .whitespacesAndNewlines) */
export function trimWSNL(s: string): string {
  return s.replace(WSNL, "");
}

/** Character.isWhitespace（Unicode の White_Space） */
export function isWhitespaceChar(c: string): boolean {
  return /^[\t\n\v\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]$/u.test(c);
}

/**
 * Swift の String の < と同じ順になる比較（正規化してからコードポイントで比べる）。
 * JavaScript の < は UTF-16 の単位で比べるため、絵文字などで順番が変わることがある。
 */
export function compareStrings(a: string, b: string): number {
  const x = Array.from(a.normalize("NFC"));
  const y = Array.from(b.normalize("NFC"));
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const d = x[i].codePointAt(0)! - y[i].codePointAt(0)!;
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
}

export function lessThan(a: string, b: string): boolean {
  return compareStrings(a, b) < 0;
}

/** UUID を Swift の uuidString と同じ大文字の形にする。UUID でなければ null */
export function normalizeUUID(s: string): string | null {
  const t = s.trim();
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(t) ? t.toUpperCase() : null;
}

/** 新しい UUID（大文字）。Swift の UUID().uuidString と同じ書き方 */
export function newUUID(): string {
  return crypto.randomUUID().toUpperCase();
}
