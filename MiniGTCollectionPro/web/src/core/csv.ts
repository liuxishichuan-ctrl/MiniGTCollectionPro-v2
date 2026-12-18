// MiniGTCore/Sources/MiniGTCore/CSVImporter.swift の移植（RFC 4180 の CSV と商品カタログ CSV）。
import { CatalogState, ProductStatus, SteeringSide } from "./enums";
import { ProductNumber } from "./productIdentifier";
import { normalizeUUID, trimWS } from "./text";
import { describeIssue, makeDraft, type ProductDraft, validateDraft } from "./validation";

export const CSV = {
  /** ダブルクォート・セル内の改行・CRLF / LF / CR に対応 */
  parse(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = "";
    let inQuotes = false;
    const scalars = Array.from(text.startsWith("\uFEFF") ? text.slice(1) : text);
    const last = scalars[scalars.length - 1];
    if (last !== undefined && last !== "\n" && last !== "\r") scalars.push("\n");
    const endRow = () => {
      row.push(field);
      field = "";
      if (!(row.length === 1 && row[0] === "")) rows.push(row);
      row = [];
    };
    for (let i = 0; i < scalars.length; i++) {
      const c = scalars[i];
      if (inQuotes) {
        if (c === '"') {
          if (i + 1 < scalars.length && scalars[i + 1] === '"') {
            field += '"';
            i += 1;
          } else inQuotes = false;
        } else field += c;
      } else {
        switch (c) {
          case '"': inQuotes = true; break;
          case ",": row.push(field); field = ""; break;
          case "\r":
            if (i + 1 < scalars.length && scalars[i + 1] === "\n") i += 1;
            endRow();
            break;
          case "\n": endRow(); break;
          default: field += c;
        }
      }
    }
    return rows;
  },

  escape(value: string): string {
    if (/[,"\n\r]/.test(value)) return '"' + value.replaceAll('"', '""') + '"';
    return value;
  },

  line: (values: string[]) => values.map(CSV.escape).join(","),
};

export interface CatalogRow {
  draft: ProductDraft;
  /** エクスポートした CSV を戻すときに同じ商品として扱うための ID（任意） */
  productID: string | null;
}

export interface RowError {
  line: number;
  message: string;
}

export interface ParseResult {
  rows: CatalogRow[];
  errors: RowError[];
}

const JST_OFFSET_MS = 9 * 3600 * 1000;

export const CatalogCSV = {
  header: [
    "product_number", "jan", "name", "manufacturer", "car_model", "color", "series",
    "lbwk", "steering", "status", "catalog_state", "scale_confirmed", "release_date",
    "limited_info", "collab_info", "image_url", "image_source_name", "image_source_url",
    "official_url", "source_name", "source_url", "last_verified_at", "product_id",
  ],

  bool: (s: string) => ["1", "true", "yes", "y", "○", "lbwk"].includes(trimWS(s).toLowerCase()),

  /** 日本時間（+09:00）の yyyy-MM-dd を厳密に読む。月日は1桁でもよい。存在しない日付は null */
  date(s: string): Date | null {
    const parts = trimWS(s).split("-");
    if (parts.length !== 3) return null;
    const [ys, ms, ds] = parts;
    if (ys.length !== 4 || ms.length < 1 || ms.length > 2 || ds.length < 1 || ds.length > 2) return null;
    if (!parts.every((p) => /^[0-9]+$/.test(p))) return null;
    const y = Number(ys), m = Number(ms), d = Number(ds);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const utc = new Date(0);
    utc.setUTCFullYear(y, m - 1, d);
    utc.setUTCHours(0, 0, 0, 0);
    if (utc.getUTCFullYear() !== y || utc.getUTCMonth() !== m - 1 || utc.getUTCDate() !== d) return null;
    return new Date(utc.getTime() - JST_OFFSET_MS);
  },

  /** 日付を日本時間の yyyy-MM-dd に。null なら空文字 */
  string(d: Date | null): string {
    if (d === null) return "";
    const j = new Date(d.getTime() + JST_OFFSET_MS);
    const pad = (n: number, w: number) => String(n).padStart(w, "0");
    return `${pad(j.getUTCFullYear(), 4)}-${pad(j.getUTCMonth() + 1, 2)}-${pad(j.getUTCDate(), 2)}`;
  },

  /** ヘッダー行の列名で値を拾うので、列の順番が違っても読める */
  parse(text: string): ParseResult {
    const rows = CSV.parse(text);
    const head = rows[0];
    if (!head) return { rows: [], errors: [{ line: 0, message: "空のファイルです" }] };
    const index = new Map<string, number>();
    head.forEach((name, i) => {
      const key = trimWS(name).toLowerCase();
      if (!index.has(key)) index.set(key, i);
    });
    if (!index.has("product_number") || !index.has("name")) {
      return { rows: [], errors: [{ line: 1, message: "product_number と name の列が必要です" }] };
    }

    const result: ParseResult = { rows: [], errors: [] };
    rows.slice(1).forEach((row, offset) => {
      const lineNo = offset + 2;
      const v = (key: string) => {
        const i = index.get(key);
        return i === undefined || i >= row.length ? "" : trimWS(row[i]);
      };
      const opt = (key: string) => {
        const s = v(key);
        return s.length === 0 ? null : s;
      };
      const fail = (message: string) => result.errors.push({ line: lineNo, message });

      const d = makeDraft();
      d.productNumber = v("product_number");
      d.jan = opt("jan");
      d.name = v("name");
      d.manufacturer = v("manufacturer");
      d.carModel = v("car_model");
      d.color = v("color");
      d.series = v("series");
      d.isLBWK = CatalogCSV.bool(v("lbwk"));
      d.scaleConfirmed = CatalogCSV.bool(v("scale_confirmed"));
      const stateText = v("catalog_state");
      if (stateText.length === 0) d.catalogState = "provisional";
      else {
        const s = CatalogState.fromCSV(stateText);
        if (s === null) return fail(`catalog_state「${stateText}」が不明です`);
        d.catalogState = s;
      }
      d.steering = SteeringSide.fromCSV(v("steering"));
      const statusText = v("status");
      if (statusText.length === 0) d.status = "unverified";
      else {
        const s = ProductStatus.fromCSV(statusText);
        if (s === null) return fail(`status「${statusText}」が不明です`);
        d.status = s;
      }
      const rd = v("release_date");
      d.releaseDate = CatalogCSV.date(rd);
      if (rd.length > 0 && d.releaseDate === null) return fail("release_date は yyyy-MM-dd 形式にしてください");
      d.limitedInfo = opt("limited_info");
      d.collabInfo = opt("collab_info");
      d.imageURL = opt("image_url");
      d.imageSourceName = opt("image_source_name");
      d.imageSourceURL = opt("image_source_url");
      d.officialURL = opt("official_url");
      d.sourceName = opt("source_name") ?? "CSV取り込み";
      d.sourceURL = opt("source_url");
      d.lastVerifiedAt = CatalogCSV.date(v("last_verified_at"));
      const idText = v("product_id");
      const pid = idText.length === 0 ? null : normalizeUUID(idText);
      if (idText.length > 0 && pid === null) return fail("product_id が UUID 形式ではありません");

      const issues = validateDraft(d);
      if (issues.length === 0) result.rows.push({ draft: d, productID: pid });
      else fail(issues.map(describeIssue).join("、"));
    });
    return result;
  },

  /** CSV の中で商品番号（正規化キー）や product_id が重複している行の商品番号（2回目以降） */
  duplicateRows(result: ParseResult): string[] {
    const seenKeys = new Set<string>();
    const seenIDs = new Set<string>();
    const dups: string[] = [];
    for (const row of result.rows) {
      const key = ProductNumber.normalize(row.draft.productNumber);
      if (seenKeys.has(key)) dups.push(row.draft.productNumber);
      else seenKeys.add(key);
      if (row.productID !== null) {
        if (seenIDs.has(row.productID)) dups.push(row.draft.productNumber);
        else seenIDs.add(row.productID);
      }
    }
    return dups;
  },
};
