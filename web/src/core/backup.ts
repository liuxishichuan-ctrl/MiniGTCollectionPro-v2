// MiniGTCore/Sources/MiniGTCore/JSONBackup.swift の移植。
// JSON バックアップ形式（format 1）。キー名は iPhone アプリと同じ。変えると過去のバックアップが読めなくなる。
//
// iPhone アプリ（Swift の JSONDecoder）との互換のため、書き出しは次の形にそろえる：
//   - 日付は ISO 8601 の秒まで（例 2026-12-19T00:00:00Z）。Swift の .iso8601 は小数秒を読めない
//   - UUID は大文字（Swift の uuidString と同じ）
//   - 値がない（nil）項目はキーごと省略（Swift の Codable と同じ）
//   - キーは名前順、インデント2つ、"key" : value（Swift の prettyPrinted + sortedKeys と同じ）
import { ProductNumber } from "./productIdentifier";
import { SaleRules } from "./sale";
import { normalizeUUID } from "./text";

export const CURRENT_FORMAT = 1;

export interface ProductDTO {
  productID: string;
  productNumber: string;
  jan: string | null;
  name: string;
  manufacturer: string;
  carModel: string;
  color: string;
  series: string;
  isLBWK: boolean;
  steering: string;
  status: string;
  catalogState: string;
  scaleConfirmed: boolean;
  limitedInfo: string | null;
  collabInfo: string | null;
  releaseDate: Date | null;
  imageURL: string | null;
  imageSourceName: string | null;
  imageSourceURL: string | null;
  officialURL: string | null;
  sourceName: string;
  sourceURL: string | null;
  lastVerifiedAt: Date | null;
  createdAt: Date;
  remoteID: string | null;
  masterRevision: number;
  masterUpdatedAt: Date | null;
  mergedProductIDs: string[];
  isFavorite: boolean;
}

export interface UnitDTO {
  unitID: string;
  productID: string | null;
  purchasePrice: number | null;
  purchaseShipping: number | null;
  purchasedAt: Date | null;
  purchaseStore: string;
  condition: string;
  storageLocation: string;
  memo: string;
  createdAt: Date;
}

export interface SaleDTO {
  saleID: string;
  unitID: string | null;
  productIDSnapshot: string | null;
  productNumberSnapshot: string;
  salePrice: number;
  soldAt: Date;
  channel: string;
  fee: number | null;
  shipping: number | null;
  memo: string;
  createdAt: Date;
  cancelledAt: Date | null;
}

export interface WishDTO {
  productID: string;
  targetPrice: number | null;
  priority: number;
  memo: string;
  createdAt: Date;
}

export interface BackupFile {
  format: number;
  schemaVersion: string;
  exportedAt: Date;
  products: ProductDTO[];
  units: UnitDTO[];
  sales: SaleDTO[];
  wishes: WishDTO[];
}

export class BackupError extends Error {
  readonly kind: "unsupportedFormat" | "unreadable";
  readonly format?: number;
  readonly detail?: string;
  private constructor(kind: BackupError["kind"], message: string, extra: { format?: number; detail?: string }) {
    super(message);
    this.name = "BackupError";
    this.kind = kind;
    this.format = extra.format;
    this.detail = extra.detail;
  }
  static unsupportedFormat(f: number) {
    return new BackupError("unsupportedFormat", `このバックアップ形式（${f}）には対応していません`, { format: f });
  }
  static unreadable(detail: string) {
    return new BackupError("unreadable", `バックアップファイルを読み取れませんでした：${detail}`, { detail });
  }
}

// ---------- 読み込み（Swift の Codable と同じ厳しさで型を確かめる） ----------

/** Swift の .iso8601（インターネット日時）。小数秒も読めるようにしておく（書き出しでは使わない） */
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

class Reader {
  constructor(private readonly path: string, private readonly obj: Record<string, unknown>) {}

  private missing(key: string): never {
    throw BackupError.unreadable(`必須項目 "${key}" がありません（${this.path}）`);
  }
  private wrong(key: string, expected: string): never {
    throw BackupError.unreadable(`"${key}" の型が違います。${expected} が必要です（${this.path}）`);
  }
  private raw(key: string, required: boolean): unknown {
    if (!(key in this.obj) || this.obj[key] === undefined) {
      if (required) this.missing(key);
      return null;
    }
    const v = this.obj[key];
    if (v === null && required) this.wrong(key, "値");
    return v;
  }

  string(key: string): string {
    const v = this.raw(key, true);
    return typeof v === "string" ? v : this.wrong(key, "文字列");
  }
  optString(key: string): string | null {
    const v = this.raw(key, false);
    if (v === null) return null;
    return typeof v === "string" ? v : this.wrong(key, "文字列");
  }
  bool(key: string): boolean {
    const v = this.raw(key, true);
    return typeof v === "boolean" ? v : this.wrong(key, "true / false");
  }
  int(key: string): number {
    const v = this.raw(key, true);
    return typeof v === "number" && Number.isSafeInteger(v) ? v : this.wrong(key, "整数");
  }
  optInt(key: string): number | null {
    const v = this.raw(key, false);
    if (v === null) return null;
    return typeof v === "number" && Number.isSafeInteger(v) ? v : this.wrong(key, "整数");
  }
  uuid(key: string): string {
    const v = this.string(key);
    return normalizeUUID(v) ?? this.wrong(key, "UUID");
  }
  optUUID(key: string): string | null {
    const v = this.optString(key);
    if (v === null) return null;
    return normalizeUUID(v) ?? this.wrong(key, "UUID");
  }
  date(key: string): Date {
    const v = this.string(key);
    return parseISODate(v) ?? this.wrong(key, "ISO 8601 の日時");
  }
  optDate(key: string): Date | null {
    const v = this.optString(key);
    if (v === null) return null;
    return parseISODate(v) ?? this.wrong(key, "ISO 8601 の日時");
  }
  array(key: string): unknown[] {
    const v = this.raw(key, true);
    return Array.isArray(v) ? v : this.wrong(key, "配列");
  }
  uuidArray(key: string): string[] {
    return this.array(key).map((x, i) => {
      const u = typeof x === "string" ? normalizeUUID(x) : null;
      return u ?? this.wrong(`${key}[${i}]`, "UUID");
    });
  }
}

export function parseISODate(s: string): Date | null {
  const m = ISO_RE.exec(s);
  if (!m) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  // 2026-02-30 のような存在しない日付を受け付けない
  const [, y, mo, day] = m;
  const offset = m[8] === "Z" ? 0 : (m[8][0] === "-" ? -1 : 1) * (Number(m[8].slice(1, 3)) * 60 + Number(m[8].slice(-2)));
  const local = new Date(d.getTime() + offset * 60000);
  if (local.getUTCFullYear() !== Number(y) || local.getUTCMonth() + 1 !== Number(mo) || local.getUTCDate() !== Number(day)) return null;
  return d;
}

function asObject(v: unknown, path: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw BackupError.unreadable(`${path} はオブジェクトである必要があります`);
  }
  return v as Record<string, unknown>;
}

function readProduct(v: unknown, path: string): ProductDTO {
  const r = new Reader(path, asObject(v, path));
  return {
    productID: r.uuid("productID"), productNumber: r.string("productNumber"), jan: r.optString("jan"),
    name: r.string("name"), manufacturer: r.string("manufacturer"), carModel: r.string("carModel"),
    color: r.string("color"), series: r.string("series"), isLBWK: r.bool("isLBWK"),
    steering: r.string("steering"), status: r.string("status"), catalogState: r.string("catalogState"),
    scaleConfirmed: r.bool("scaleConfirmed"), limitedInfo: r.optString("limitedInfo"),
    collabInfo: r.optString("collabInfo"), releaseDate: r.optDate("releaseDate"), imageURL: r.optString("imageURL"),
    imageSourceName: r.optString("imageSourceName"), imageSourceURL: r.optString("imageSourceURL"),
    officialURL: r.optString("officialURL"), sourceName: r.string("sourceName"), sourceURL: r.optString("sourceURL"),
    lastVerifiedAt: r.optDate("lastVerifiedAt"), createdAt: r.date("createdAt"), remoteID: r.optString("remoteID"),
    masterRevision: r.int("masterRevision"), masterUpdatedAt: r.optDate("masterUpdatedAt"),
    mergedProductIDs: r.uuidArray("mergedProductIDs"), isFavorite: r.bool("isFavorite"),
  };
}

function readUnit(v: unknown, path: string): UnitDTO {
  const r = new Reader(path, asObject(v, path));
  return {
    unitID: r.uuid("unitID"), productID: r.optUUID("productID"), purchasePrice: r.optInt("purchasePrice"),
    purchaseShipping: r.optInt("purchaseShipping"), purchasedAt: r.optDate("purchasedAt"),
    purchaseStore: r.string("purchaseStore"), condition: r.string("condition"),
    storageLocation: r.string("storageLocation"), memo: r.string("memo"), createdAt: r.date("createdAt"),
  };
}

function readSale(v: unknown, path: string): SaleDTO {
  const r = new Reader(path, asObject(v, path));
  return {
    saleID: r.uuid("saleID"), unitID: r.optUUID("unitID"), productIDSnapshot: r.optUUID("productIDSnapshot"),
    productNumberSnapshot: r.string("productNumberSnapshot"), salePrice: r.int("salePrice"), soldAt: r.date("soldAt"),
    channel: r.string("channel"), fee: r.optInt("fee"), shipping: r.optInt("shipping"), memo: r.string("memo"),
    createdAt: r.date("createdAt"), cancelledAt: r.optDate("cancelledAt"),
  };
}

function readWish(v: unknown, path: string): WishDTO {
  const r = new Reader(path, asObject(v, path));
  return {
    productID: r.uuid("productID"), targetPrice: r.optInt("targetPrice"), priority: r.int("priority"),
    memo: r.string("memo"), createdAt: r.date("createdAt"),
  };
}

// ---------- 書き出し ----------

/** 日付を秒までの ISO 8601（UTC）に */
export function formatISODate(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

type JSONValue = string | number | boolean | JSONValue[] | { [k: string]: JSONValue };

function toJSONValue(v: unknown): JSONValue | undefined {
  if (v === null || v === undefined) return undefined;
  if (v instanceof Date) return formatISODate(v);
  if (Array.isArray(v)) return v.map((x) => toJSONValue(x) as JSONValue);
  if (typeof v === "object") {
    const out: { [k: string]: JSONValue } = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const j = toJSONValue(x);
      if (j !== undefined) out[k] = j;
    }
    return out;
  }
  return v as JSONValue;
}

/** Swift の JSONEncoder（prettyPrinted + sortedKeys）と同じ形で書く */
function stringifySwiftStyle(v: JSONValue, indent: string): string {
  const next = indent + "  ";
  if (Array.isArray(v)) {
    if (v.length === 0) return "[\n\n" + indent + "]";
    return "[\n" + v.map((x) => next + stringifySwiftStyle(x, next)).join(",\n") + "\n" + indent + "]";
  }
  if (typeof v === "object") {
    const keys = Object.keys(v).sort();
    if (keys.length === 0) return "{\n\n" + indent + "}";
    return "{\n" + keys.map((k) => next + JSON.stringify(k) + " : " + stringifySwiftStyle(v[k], next)).join(",\n") + "\n" + indent + "}";
  }
  return JSON.stringify(v);
}

export const BackupCodec = {
  encode(file: BackupFile): string {
    return stringifySwiftStyle(toJSONValue(file) as JSONValue, "");
  },

  /** 読み込みと形式チェック。不正な JSON・必須項目の欠け・新しすぎる形式はここで止める（データには触らない） */
  decode(text: string): BackupFile {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      throw BackupError.unreadable(`JSON として読めません（${e instanceof Error ? e.message : String(e)}）`);
    }
    const top = asObject(raw, "ファイル全体");
    const r = new Reader("ファイル全体", top);
    const format = r.int("format");
    const schemaVersion = r.string("schemaVersion");
    const exportedAt = r.date("exportedAt");
    const products = r.array("products").map((x, i) => readProduct(x, `products[${i}]`));
    const units = r.array("units").map((x, i) => readUnit(x, `units[${i}]`));
    const sales = r.array("sales").map((x, i) => readSale(x, `sales[${i}]`));
    const wishes = r.array("wishes").map((x, i) => readWish(x, `wishes[${i}]`));
    if (format < 1 || format > CURRENT_FORMAT) throw BackupError.unsupportedFormat(format);
    return { format, schemaVersion, exportedAt, products, units, sales, wishes };
  },

  /** バイト列から（UTF-8）。BOM があっても読む */
  decodeBytes(bytes: Uint8Array): BackupFile {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw BackupError.unreadable("UTF-8 の文字として読めません");
    }
    return BackupCodec.decode(text);
  },
};

// ---------- 復元の計画と適用 ----------

export interface RestoreSummary {
  productsAdded: number;
  productsSkipped: number;
  unitsAdded: number;
  unitsSkipped: number;
  salesAdded: number;
  salesSkipped: number;
  wishesAdded: number;
  wishesSkipped: number;
  /** 紐付け先の商品・個体が見つからず復元できなかった件数 */
  orphans: number;
  /** 二重計上になるため戻さなかった件数 */
  conflicts: number;
}

export function makeSummary(fields: Partial<RestoreSummary> = {}): RestoreSummary {
  return {
    productsAdded: 0, productsSkipped: 0, unitsAdded: 0, unitsSkipped: 0, salesAdded: 0, salesSkipped: 0,
    wishesAdded: 0, wishesSkipped: 0, orphans: 0, conflicts: 0, ...fields,
  };
}

/** 端末に今あるデータの要約（復元の計画に必要な分だけ） */
export interface ExistingData {
  products: { productID: string; normalizedNumber: string; mergedProductIDs: string[]; hasWish: boolean }[];
  unitIDs: Set<string>;
  /** 有効な売却がある（売却済みの）個体 */
  soldUnitIDs: Set<string>;
  saleIDs: Set<string>;
}

export function makeExisting(fields: Partial<ExistingData> = {}): ExistingData {
  return { products: [], unitIDs: new Set(), soldUnitIDs: new Set(), saleIDs: new Set(), ...fields };
}

export interface RestorePlan {
  newProducts: ProductDTO[];
  /** バックアップ内の商品 ID（統合前の ID を含む）→ 端末で紐付ける商品の productID */
  productTarget: Map<string, string>;
  newUnits: { unit: UnitDTO; productID: string }[];
  newSales: SaleDTO[];
  newWishes: { wish: WishDTO; productID: string }[];
  summary: RestoreSummary;
}

export const RestorePlanner = {
  /** 追加だけの復元計画を作る。既存の商品・個体・売却・欲しいは上書きしない */
  plan(file: BackupFile, existing: ExistingData): RestorePlan {
    const plan: RestorePlan = { newProducts: [], productTarget: new Map(), newUnits: [], newSales: [], newWishes: [], summary: makeSummary() };
    const s = plan.summary;
    const target = new Map<string, string>();
    const byNumber = new Map<string, string>();
    const hasWish = new Set<string>();
    for (const p of existing.products) {
      target.set(p.productID, p.productID);
      for (const old of p.mergedProductIDs) if (!target.has(old)) target.set(old, p.productID);
      if (!byNumber.has(p.normalizedNumber)) byNumber.set(p.normalizedNumber, p.productID);
      if (p.hasWish) hasWish.add(p.productID);
    }

    for (const dto of file.products) {
      let resolved: string;
      const existingTarget = target.get(dto.productID);
      if (existingTarget !== undefined) {
        resolved = existingTarget;
        s.productsSkipped += 1;
      } else {
        const key = ProductNumber.normalize(dto.productNumber);
        const sameNumber = byNumber.get(key);
        if (sameNumber !== undefined) {
          resolved = sameNumber;
          s.productsSkipped += 1;
        } else {
          resolved = dto.productID;
          plan.newProducts.push(dto);
          byNumber.set(key, dto.productID);
          s.productsAdded += 1;
        }
      }
      target.set(dto.productID, resolved);
      for (const old of dto.mergedProductIDs) if (!target.has(old)) target.set(old, resolved);
    }

    const unitIDs = new Set(existing.unitIDs);
    for (const dto of file.units) {
      if (unitIDs.has(dto.unitID)) {
        s.unitsSkipped += 1;
        continue;
      }
      const resolved = dto.productID === null ? undefined : target.get(dto.productID);
      if (resolved === undefined) {
        s.orphans += 1;
        continue;
      }
      plan.newUnits.push({ unit: dto, productID: resolved });
      unitIDs.add(dto.unitID);
      s.unitsAdded += 1;
    }

    const saleIDs = new Set(existing.saleIDs);
    const soldUnits = new Set(existing.soldUnitIDs);
    for (const dto of file.sales) {
      if (saleIDs.has(dto.saleID)) {
        s.salesSkipped += 1;
        continue;
      }
      if (dto.unitID === null || !unitIDs.has(dto.unitID)) {
        s.orphans += 1;
        continue;
      }
      const active = SaleRules.isActive(dto.cancelledAt);
      if (active && soldUnits.has(dto.unitID)) {
        s.conflicts += 1;
        continue;
      }
      plan.newSales.push(dto);
      saleIDs.add(dto.saleID);
      if (active) soldUnits.add(dto.unitID);
      s.salesAdded += 1;
    }

    for (const dto of file.wishes) {
      const resolved = target.get(dto.productID);
      if (resolved === undefined) {
        s.orphans += 1;
        continue;
      }
      if (hasWish.has(resolved)) {
        s.wishesSkipped += 1;
        continue;
      }
      plan.newWishes.push({ wish: dto, productID: resolved });
      hasWish.add(resolved);
      s.wishesAdded += 1;
    }

    plan.productTarget = target;
    return plan;
  },
};

/** 復元先（Web 版では IndexedDB、テストではメモリ上の入れ物）。commit まで確定させず、rollback で全部取り消せること */
export interface RestoreTarget {
  insertProduct(product: ProductDTO): void | Promise<void>;
  insertUnit(unit: UnitDTO, productID: string): void | Promise<void>;
  insertSale(sale: SaleDTO): void | Promise<void>;
  insertWish(wish: WishDTO, productID: string): void | Promise<void>;
  commit(): void | Promise<void>;
  rollback(): void | Promise<void>;
}

/** 復元計画を適用する手順。順番（商品 → 個体 → 売却 → 欲しい）と、失敗時に全部取り消す動きを共通にしている */
export const RestoreRunner = {
  async run(plan: RestorePlan, target: RestoreTarget): Promise<RestoreSummary> {
    try {
      for (const p of plan.newProducts) await target.insertProduct(p);
      for (const u of plan.newUnits) await target.insertUnit(u.unit, u.productID);
      for (const s of plan.newSales) await target.insertSale(s);
      for (const w of plan.newWishes) await target.insertWish(w.wish, w.productID);
      await target.commit();
      return plan.summary;
    } catch (e) {
      await target.rollback();
      throw e;
    }
  },
};
