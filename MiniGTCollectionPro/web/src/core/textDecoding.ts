// MiniGTCore/Sources/MiniGTCore/Platform/TextDecoding.swift の移植。
// CSV ファイルの文字コード判定。UTF-8（BOM あり・なし）を優先し、読めなければ Shift_JIS を試す。
// ブラウザ標準の TextDecoder を使う（Safari・Chrome・Edge・Node.js とも Shift_JIS に対応）。

export type Encoding = "utf8" | "shiftJIS";

export interface Decoded {
  text: string;
  encoding: Encoding;
  hadBOM: boolean;
}

export type DecodeFailure = { kind: "unsupportedUnicodeVariant"; name: string } | { kind: "unknownEncoding" };

export function describeDecodeFailure(f: DecodeFailure): string {
  if (f.kind === "unsupportedUnicodeVariant") return `${f.name} のファイルには対応していません。UTF-8 で保存し直してください`;
  return "文字コードを判定できませんでした。UTF-8 として読めず、Shift_JIS としても読めませんでした"
    + "（この環境が Shift_JIS の変換に対応していない可能性もあります）。UTF-8 で保存し直してください";
}

const startsWith = (b: Uint8Array, prefix: number[]) => prefix.every((x, i) => b[i] === x);

function tryDecode(label: string, bytes: Uint8Array): string | null {
  try {
    return new TextDecoder(label, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export const TextDecoding = {
  /** 理由つきで判定する。アプリの CSV 取り込みはこちらを使う */
  decodeDetailed(bytes: Uint8Array): { ok: true; value: Decoded } | { ok: false; error: DecodeFailure } {
    if (startsWith(bytes, [0x00, 0x00, 0xfe, 0xff]) || startsWith(bytes, [0xff, 0xfe, 0x00, 0x00])) {
      return { ok: false, error: { kind: "unsupportedUnicodeVariant", name: "UTF-32" } };
    }
    if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) {
      return { ok: false, error: { kind: "unsupportedUnicodeVariant", name: "UTF-16" } };
    }
    const hadBOM = startsWith(bytes, [0xef, 0xbb, 0xbf]);
    const utf8 = tryDecode("utf-8", bytes);
    if (utf8 !== null) return { ok: true, value: { text: utf8, encoding: "utf8", hadBOM } };
    const sjis = tryDecode("shift_jis", bytes);
    if (sjis !== null) return { ok: true, value: { text: sjis, encoding: "shiftJIS", hadBOM: false } };
    return { ok: false, error: { kind: "unknownEncoding" } };
  },

  /** 以前からある簡易版（既存のテストが使う）。判定は decodeDetailed と同じ */
  decode(bytes: Uint8Array): { text: string; encoding: Encoding } | null {
    const r = TextDecoding.decodeDetailed(bytes);
    return r.ok ? { text: r.value.text, encoding: r.value.encoding } : null;
  },
};
