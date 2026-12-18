// ファイルの書き出し（ダウンロード・共有）と読み込み
import { CatalogCSV } from "../core";

/** 「名前_yyyy-MM-dd.拡張子」（iPhone 版と同じ付け方） */
export function stampedName(name: string, ext: string, now = new Date()): string {
  return `${name}_${CatalogCSV.string(now)}.${ext}`;
}

const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * ファイルを保存する。iPhone・iPad では共有シート（「ファイルに保存」が選べる）を使い、
 * それ以外はダウンロードにする。共有をキャンセルした場合は "cancelled" を返す。
 */
export async function saveFile(content: string, fileName: string, mime: string, opts: { bom?: boolean } = {}): Promise<"shared" | "downloaded" | "cancelled"> {
  const parts: BlobPart[] = opts.bom ? ["\uFEFF", content] : [content];
  const blob = new Blob(parts, { type: mime });
  const file = new File([blob], fileName, { type: mime });
  if (isIOS() && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      // 共有できなければダウンロードに切り替える
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}

export async function readFileBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}
