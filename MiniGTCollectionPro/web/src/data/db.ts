// IndexedDB のデータベース（iPhone 版の SwiftData・SchemaV1 に相当）。
// 1件の形は JSON バックアップ（format 1）の DTO と同じにしてあるので、書き出し・復元で値が変わらない。
//
// スキーマを変えるときは、version(1) を書き換えず version(2) を足し、upgrade で移行する（MIGRATION_WEB.md 参照）。
// データベースを削除・初期化する処理はこのアプリには入れない。
import Dexie, { type EntityTable } from "dexie";
import type { ProductDTO, SaleDTO, UnitDTO, WishDTO } from "../core";

/** 商品。productID は不変。normalizedNumber は照合用（一意かどうかはリポジトリが登録前に確認する） */
export type ProductRecord = ProductDTO & { normalizedNumber: string };
/** 所有個体（実物1個 = 1件） */
export type UnitRecord = UnitDTO;
/** 売却記録（削除しない。取り消しは cancelledAt） */
export type SaleRecord = SaleDTO;
/** 欲しい❤️（商品1つにつき1件。所有とは独立） */
export type WishRecord = WishDTO;

export interface SearchHistoryRecord {
  query: string;
  searchedAt: Date;
}

export interface SettingRecord {
  key: string;
  value: unknown;
}

/** バックアップの世代（iPhone 版の StoreSnapshots フォルダに相当） */
export interface SnapshotEntryRecord {
  /** folder + "\n" + name */
  id: string;
  folder: string;
  name: string;
  isFile: boolean;
  files: Record<string, Uint8Array>;
  createdAt: Date;
}

export const DB_NAME = "MiniGTCollectionPro";
export const SCHEMA_VERSION = "1.0.0";

export class MiniGTDatabase extends Dexie {
  products!: EntityTable<ProductRecord, "productID">;
  units!: EntityTable<UnitRecord, "unitID">;
  sales!: EntityTable<SaleRecord, "saleID">;
  wishes!: EntityTable<WishRecord, "productID">;
  searchHistory!: EntityTable<SearchHistoryRecord, "query">;
  settings!: EntityTable<SettingRecord, "key">;
  snapshots!: EntityTable<SnapshotEntryRecord, "id">;

  constructor(name = DB_NAME) {
    super(name);
    this.version(1).stores({
      products: "&productID, normalizedNumber, jan, createdAt",
      units: "&unitID, productID, createdAt",
      sales: "&saleID, unitID, soldAt",
      wishes: "&productID, priority",
      searchHistory: "&query, searchedAt",
      settings: "&key",
      snapshots: "&id, folder",
    });
  }
}

/** アプリで使うデータベース（テストでは名前を変えて別のものを作る） */
let current: MiniGTDatabase | null = null;

export function getDB(): MiniGTDatabase {
  if (!current) current = new MiniGTDatabase();
  return current;
}

export function setDBForTesting(db: MiniGTDatabase | null) {
  current = db;
}
