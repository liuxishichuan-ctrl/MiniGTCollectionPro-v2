// 商品・所有個体・売却・欲しい・検索履歴の読み書き（iPhone 版の CatalogRepository / CollectionRepository /
// BackupService に相当）。判定は共通ロジック（src/core）に任せ、ここでは IndexedDB への読み書きだけを行う。
//
// 書き込みはすべて IndexedDB のトランザクションの中で行う。途中でエラーが起きると、そのトランザクションの変更は
// 全部取り消される（SwiftData の rollback と同じ）。既存データを削除・初期化する処理は入れていない。
import {
  BackupCodec, type BackupFile, CatalogCSV, CSV, type ExistingData, FileSnapshot, JANCode, MergeRules, newUUID,
  ProductNumber, type ProductDraft, type ProductRef, RegistrationError, RegistrationRules, type RegistrationWarning,
  type RestorePlan, RestorePlanner, RestoreRunner, type RestoreSummary, type RestoreTarget, type RowError, SaleRules,
  type UnitCondition, describeWarning, trimWS, trimWSNL,
} from "../core";
import { getDB, type MiniGTDatabase, type ProductRecord, SCHEMA_VERSION, type SaleRecord, type UnitRecord } from "./db";
import { draftOf, Library, refOf, steeringOf, statusOf, catalogStateOf } from "./model";
import { IndexedDBSnapshotFolder } from "./snapshotFolder";

export class RepoError extends Error {
  constructor(readonly kind: "hasPersonalData" | "sameProduct" | "mergeIncomplete" | "notFound", message: string) {
    super(message);
    this.name = "RepoError";
  }
  static hasPersonalData(n: string) {
    return new RepoError("hasPersonalData", `${n} には所有・欲しい・売却の記録があるため削除できません。重複なら「統合」を使ってください`);
  }
  static sameProduct() {
    return new RepoError("sameProduct", "同じ商品どうしは統合できません");
  }
  static mergeIncomplete() {
    return new RepoError("mergeIncomplete", "所有個体の付け替えを確認できなかったため、統合を中止しました（データは変更していません）");
  }
  static notFound(what: string) {
    return new RepoError("notFound", `${what}が見つかりません（ほかの画面で削除された可能性があります）`);
  }
}

const db = (d?: MiniGTDatabase) => d ?? getDB();
const all = (d: MiniGTDatabase) => [d.products, d.units, d.sales, d.wishes];

/** 秒より細かい部分を落とす（JSON バックアップは秒までなので、書き出し・復元で値が変わらないようにする） */
export const nowSeconds = (now = new Date()) => new Date(Math.floor(now.getTime() / 1000) * 1000);

// ---------------- 読み出し ----------------

export async function loadLibrary(d?: MiniGTDatabase): Promise<Library> {
  const x = db(d);
  const [products, units, sales, wishes] = await Promise.all([x.products.toArray(), x.units.toArray(), x.sales.toArray(), x.wishes.toArray()]);
  return new Library({ products, units, sales, wishes });
}

async function relatedRefs(x: MiniGTDatabase, draft: ProductDraft): Promise<ProductRef[]> {
  const found: ProductRecord[] = [];
  found.push(...(await x.products.where("normalizedNumber").equals(ProductNumber.normalize(draft.productNumber)).toArray()));
  if (draft.jan !== null) {
    const r = JANCode.validate(draft.jan);
    if (r.ok) found.push(...(await x.products.where("jan").equals(r.value).toArray()));
  }
  const seen = new Set<string>();
  return found.filter((p) => !seen.has(p.productID) && (seen.add(p.productID), true)).map(refOf);
}

function recordFromDraft(d: ProductDraft, productID: string, now: Date): ProductRecord {
  return {
    productID, productNumber: trimWS(d.productNumber), normalizedNumber: ProductNumber.normalize(d.productNumber),
    jan: d.jan, name: d.name, manufacturer: d.manufacturer, carModel: d.carModel, color: d.color, series: d.series,
    isLBWK: d.isLBWK, steering: d.steering, status: d.status, catalogState: d.catalogState, scaleConfirmed: d.scaleConfirmed,
    limitedInfo: d.limitedInfo, collabInfo: d.collabInfo, releaseDate: d.releaseDate, imageURL: d.imageURL,
    imageSourceName: d.imageSourceName, imageSourceURL: d.imageSourceURL, officialURL: d.officialURL,
    sourceName: d.sourceName, sourceURL: d.sourceURL, lastVerifiedAt: d.lastVerifiedAt, createdAt: now,
    remoteID: null, masterRevision: 0, masterUpdatedAt: null, mergedProductIDs: [], isFavorite: false,
  };
}

/** マスタ項目だけを書き換える（個人データ・productID・同期メタは触らない） */
function applyMaster(p: ProductRecord, d: ProductDraft): ProductRecord {
  return {
    ...p, productNumber: trimWS(d.productNumber), normalizedNumber: ProductNumber.normalize(d.productNumber), jan: d.jan,
    name: d.name, manufacturer: d.manufacturer, carModel: d.carModel, color: d.color, series: d.series, isLBWK: d.isLBWK,
    steering: d.steering, status: d.status, catalogState: d.catalogState, scaleConfirmed: d.scaleConfirmed,
    limitedInfo: d.limitedInfo, collabInfo: d.collabInfo, releaseDate: d.releaseDate, imageURL: d.imageURL,
    imageSourceName: d.imageSourceName, imageSourceURL: d.imageSourceURL, officialURL: d.officialURL,
    sourceName: d.sourceName, sourceURL: d.sourceURL, lastVerifiedAt: d.lastVerifiedAt,
  };
}

// ---------------- 商品 ----------------

export const CatalogRepository = {
  /** 商品番号の正規化キーが重複したら拒否。JAN の重複は拒否せず、仮登録にして警告を返す */
  async insert(draft: ProductDraft, opts: { productID?: string; now?: Date } = {}, d?: MiniGTDatabase): Promise<{ product: ProductRecord; warnings: RegistrationWarning[] }> {
    const x = db(d);
    return x.transaction("rw", x.products, async () => {
      const decision = RegistrationRules.evaluateInsert(draft, await relatedRefs(x, draft));
      const p = recordFromDraft(decision.draft, opts.productID ?? newUUID(), nowSeconds(opts.now));
      await x.products.add(p);
      return { product: p, warnings: decision.warnings };
    });
  },

  /** 商品情報の修正。productID・所有・欲しい・売却の紐付けはそのまま */
  async update(productID: string, draft: ProductDraft, d?: MiniGTDatabase): Promise<RegistrationWarning[]> {
    const x = db(d);
    return x.transaction("rw", x.products, async () => {
      const p = await x.products.get(productID);
      if (!p) throw RepoError.notFound("商品");
      const decision = RegistrationRules.evaluateUpdate(productID, draft, await relatedRefs(x, draft));
      await x.products.put(applyMaster(p, decision.draft));
      return decision.warnings;
    });
  },

  /** 仮登録・新商品候補を正式登録にする条件を確認してから昇格する */
  async promote(productID: string, d?: MiniGTDatabase): Promise<void> {
    const x = db(d);
    await x.transaction("rw", x.products, async () => {
      const p = await x.products.get(productID);
      if (!p) throw RepoError.notFound("商品");
      const others = p.jan ? await x.products.where("jan").equals(p.jan).toArray() : [];
      const reasons = RegistrationRules.promotionBlockers(productID, p.scaleConfirmed, p.jan, others.map(refOf));
      if (reasons.length > 0) throw RegistrationError.candidateNotReady(reasons);
      await x.products.update(productID, { catalogState: "confirmed" });
    });
  },

  /** 重複商品を target に統合する。所有個体・売却・欲しい・お気に入りは target に移し、何も捨てない */
  async merge(duplicateID: string, targetID: string, d?: MiniGTDatabase): Promise<void> {
    if (duplicateID === targetID) throw RepoError.sameProduct();
    const x = db(d);
    await x.transaction("rw", all(x), async () => {
      const dup = await x.products.get(duplicateID);
      const target = await x.products.get(targetID);
      if (!dup || !target) throw RepoError.notFound("統合する商品");
      const moving = await x.units.where("productID").equals(duplicateID).toArray();
      for (const u of moving) await x.units.update(u.unitID, { productID: targetID });
      // 付け替えが済んだことを確かめてから消す（済んでいなければトランザクションごと取り消す）
      const left = await x.units.where("productID").equals(duplicateID).count();
      const moved = await x.units.bulkGet(moving.map((u) => u.unitID));
      if (left !== 0 || !moved.every((u) => u?.productID === targetID)) throw RepoError.mergeIncomplete();

      const dupWish = await x.wishes.get(duplicateID);
      if (dupWish) {
        const tWish = await x.wishes.get(targetID);
        if (tWish) {
          const c = MergeRules.combineWishes(tWish, dupWish);
          await x.wishes.put({ ...tWish, targetPrice: c.targetPrice, priority: c.priority, memo: c.memo });
        } else {
          await x.wishes.add({ ...dupWish, productID: targetID });
        }
        await x.wishes.delete(duplicateID);
      }
      await x.products.put({
        ...target,
        isFavorite: target.isFavorite || dup.isFavorite,
        mergedProductIDs: MergeRules.mergedIDs(target.mergedProductIDs, dup.productID, dup.mergedProductIDs),
      });
      await x.products.delete(duplicateID);
    });
  },

  /** 個人データが付いている商品は削除させない（統合を使う） */
  async delete(productID: string, d?: MiniGTDatabase): Promise<void> {
    const x = db(d);
    await x.transaction("rw", all(x), async () => {
      const p = await x.products.get(productID);
      if (!p) return;
      const units = await x.units.where("productID").equals(productID).count();
      const wish = await x.wishes.get(productID);
      if (units > 0 || wish) throw RepoError.hasPersonalData(p.productNumber);
      await x.products.delete(productID);
    });
  },

  async setFavorite(productID: string, value: boolean, d?: MiniGTDatabase) {
    await db(d).products.update(productID, { isFavorite: value });
  },

  /** JAN が重複している商品のグループ（要確認一覧用） */
  janDuplicateIDs(products: ProductRecord[]): Set<string> {
    const groups = new Map<string, string[]>();
    for (const p of products) if (p.jan) groups.set(p.jan, [...(groups.get(p.jan) ?? []), p.productID]);
    return new Set([...groups.values()].filter((g) => g.length > 1).flat());
  },
};

// ---------------- CSV ----------------

export interface ImportSummary {
  added: number;
  skipped: string[];
  warnings: string[];
  errors: RowError[];
  duplicatesInFile: string[];
  /** 保存に失敗した場合のメッセージ（このとき追加分は取り消している） */
  saveError: string | null;
}

export const CSVRepository = {
  /** 既存商品は上書きしない（同じ productID または商品番号ならスキップ）。全部を1つのトランザクションで行う */
  async importCatalog(text: string, d?: MiniGTDatabase): Promise<ImportSummary> {
    const x = db(d);
    const parsed = CatalogCSV.parse(text);
    const summary: ImportSummary = { added: 0, skipped: [], warnings: [], errors: parsed.errors, duplicatesInFile: CatalogCSV.duplicateRows(parsed), saveError: null };
    try {
      await x.transaction("rw", x.products, async () => {
        for (const row of parsed.rows) {
          if (row.productID && (await x.products.get(row.productID))) {
            summary.skipped.push(`${row.draft.productNumber}：登録済み（同じID）`);
            continue;
          }
          try {
            const decision = RegistrationRules.evaluateInsert(row.draft, await relatedRefs(x, row.draft));
            await x.products.add(recordFromDraft(decision.draft, row.productID ?? newUUID(), nowSeconds()));
            summary.added += 1;
            summary.warnings.push(...decision.warnings.map((w) => `${row.draft.productNumber}：${describeWarning(w)}`));
          } catch (e) {
            if (e instanceof RegistrationError) summary.skipped.push(`${row.draft.productNumber}：${e.message}`);
            else throw e;
          }
        }
      });
    } catch (e) {
      summary.added = 0;
      summary.warnings = [];
      summary.saveError = `保存に失敗したため、今回の取り込みを取り消しました：${e instanceof Error ? e.message : String(e)}`;
    }
    return summary;
  },

  exportCatalog(products: ProductRecord[]): string {
    const lines = [CSV.line(CatalogCSV.header)];
    for (const p of [...products].sort((a, b) => (a.normalizedNumber < b.normalizedNumber ? -1 : a.normalizedNumber > b.normalizedNumber ? 1 : 0))) {
      lines.push(CSV.line([
        p.productNumber, p.jan ?? "", p.name, p.manufacturer, p.carModel, p.color, p.series,
        p.isLBWK ? "1" : "0", steeringOf(p), statusOf(p), catalogStateOf(p),
        p.scaleConfirmed ? "1" : "0", CatalogCSV.string(p.releaseDate),
        p.limitedInfo ?? "", p.collabInfo ?? "", p.imageURL ?? "", p.imageSourceName ?? "",
        p.imageSourceURL ?? "", p.officialURL ?? "", p.sourceName, p.sourceURL ?? "",
        CatalogCSV.string(p.lastVerifiedAt), p.productID,
      ]));
    }
    return lines.join("\n") + "\n";
  },

  /** 購入履歴（売却済みの個体も含む） */
  exportUnits(lib: Library): string {
    const lines = [CSV.line(["unit_id", "product_id", "product_number", "name", "purchase_price", "purchase_shipping",
      "purchased_at", "purchase_store", "condition", "storage_location", "memo", "sold"])];
    for (const u of [...lib.data.units].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
      const p = u.productID ? lib.productByID.get(u.productID) : undefined;
      lines.push(CSV.line([
        u.unitID, p?.productID ?? "", p?.productNumber ?? "", p?.name ?? "",
        u.purchasePrice === null ? "" : String(u.purchasePrice), u.purchaseShipping === null ? "" : String(u.purchaseShipping),
        CatalogCSV.string(u.purchasedAt), u.purchaseStore, u.condition, u.storageLocation, u.memo, lib.isSold(u.unitID) ? "1" : "0",
      ]));
    }
    return lines.join("\n") + "\n";
  },

  /** 売却履歴（取り消したものも含む） */
  exportSales(lib: Library): string {
    const lines = [CSV.line(["sale_id", "unit_id", "product_number", "sale_price", "sold_at", "channel", "fee",
      "shipping", "profit", "memo", "cancelled_at"])];
    for (const s of [...lib.data.sales].sort((a, b) => a.soldAt.getTime() - b.soldAt.getTime())) {
      const profit = lib.profitOf(s);
      lines.push(CSV.line([
        s.saleID, s.unitID && lib.unitByID.has(s.unitID) ? s.unitID : "", s.productNumberSnapshot, String(s.salePrice),
        CatalogCSV.string(s.soldAt), s.channel, s.fee === null ? "" : String(s.fee), s.shipping === null ? "" : String(s.shipping),
        profit === null ? "" : String(profit), s.memo, CatalogCSV.string(s.cancelledAt),
      ]));
    }
    return lines.join("\n") + "\n";
  },
};

// ---------------- 所有・売却・欲しい ----------------

export interface UnitInput {
  purchasePrice?: number | null;
  purchaseShipping?: number | null;
  purchasedAt?: Date | null;
  purchaseStore?: string;
  condition?: UnitCondition;
  storageLocation?: string;
  memo?: string;
}

export const CollectionRepository = {
  /** 所有個体を追加する（count 台なら count 件の別々の記録）。追加した個体を返す */
  async addUnits(productID: string, input: UnitInput, count = 1, opts: { now?: Date } = {}, d?: MiniGTDatabase): Promise<UnitRecord[]> {
    const x = db(d);
    return x.transaction("rw", x.products, x.units, async () => {
      if (!(await x.products.get(productID))) throw RepoError.notFound("商品");
      const created: UnitRecord[] = [];
      const base = nowSeconds(opts.now).getTime();
      for (let i = 0; i < Math.max(1, count); i++) {
        const u: UnitRecord = {
          unitID: newUUID(), productID, purchasePrice: input.purchasePrice ?? null, purchaseShipping: input.purchaseShipping ?? null,
          purchasedAt: input.purchasedAt ?? null, purchaseStore: input.purchaseStore ?? "", condition: input.condition ?? "unknown",
          storageLocation: input.storageLocation ?? "", memo: input.memo ?? "",
          // 同じ時刻だと並び順が決まらないので1秒ずつずらす（秒までしか保存しないため）
          createdAt: new Date(base + i * 1000),
        };
        await x.units.add(u);
        created.push(u);
      }
      return created;
    });
  },

  async updateUnit(unitID: string, input: UnitInput, d?: MiniGTDatabase) {
    const x = db(d);
    await x.transaction("rw", x.units, async () => {
      const u = await x.units.get(unitID);
      if (!u) throw RepoError.notFound("個体");
      await x.units.put({ ...u, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) });
    });
  },

  /** 1台だけ売却する。有効な売却が既にある個体は売れない（二重計上の防止） */
  async sell(unitID: string, sale: { price: number; soldAt: Date; channel: string; fee: number | null; shipping: number | null; memo: string }, opts: { now?: Date } = {}, d?: MiniGTDatabase): Promise<SaleRecord> {
    const x = db(d);
    return x.transaction("rw", x.products, x.units, x.sales, async () => {
      const unit = await x.units.get(unitID);
      if (!unit) throw RepoError.notFound("個体");
      const history = await x.sales.where("unitID").equals(unitID).toArray();
      SaleRules.checkCanSell(history.map((s) => s.cancelledAt));
      const product = unit.productID ? await x.products.get(unit.productID) : undefined;
      const record: SaleRecord = {
        saleID: newUUID(), unitID, productIDSnapshot: product?.productID ?? null, productNumberSnapshot: product?.productNumber ?? "",
        salePrice: sale.price, soldAt: nowSeconds(sale.soldAt), channel: sale.channel, fee: sale.fee, shipping: sale.shipping,
        memo: sale.memo, createdAt: nowSeconds(opts.now), cancelledAt: null,
      };
      await x.sales.add(record);
      return record;
    });
  },

  /** 売却の取り消し。記録は消さず cancelledAt を付ける（個体は所有に戻る）。2回目以降は何も変えない */
  async cancelSale(saleID: string, opts: { now?: Date } = {}, d?: MiniGTDatabase) {
    const x = db(d);
    await x.transaction("rw", x.sales, async () => {
      const s = await x.sales.get(saleID);
      if (!s) throw RepoError.notFound("売却記録");
      await x.sales.update(saleID, { cancelledAt: SaleRules.cancelledAt(s.cancelledAt, nowSeconds(opts.now)) });
    });
  },

  /** 誤登録の個体を消す。売却履歴（取り消し済みを含む）がある個体は消さない */
  async deleteUnit(unitID: string, d?: MiniGTDatabase) {
    const x = db(d);
    await x.transaction("rw", x.units, x.sales, async () => {
      SaleRules.checkCanDeleteUnit(await x.sales.where("unitID").equals(unitID).count());
      await x.units.delete(unitID);
    });
  },

  async toggleWish(productID: string, opts: { now?: Date } = {}, d?: MiniGTDatabase): Promise<boolean> {
    const x = db(d);
    return x.transaction("rw", x.products, x.wishes, async () => {
      if (await x.wishes.get(productID)) {
        await x.wishes.delete(productID);
        return false;
      }
      if (!(await x.products.get(productID))) throw RepoError.notFound("商品");
      await x.wishes.add({ productID, targetPrice: null, priority: 2, memo: "", createdAt: nowSeconds(opts.now) });
      return true;
    });
  },

  async updateWish(productID: string, values: { targetPrice: number | null; priority: number; memo: string }, d?: MiniGTDatabase) {
    const x = db(d);
    await x.transaction("rw", x.wishes, async () => {
      const w = await x.wishes.get(productID);
      if (!w) throw RepoError.notFound("欲しい❤️");
      await x.wishes.put({ ...w, targetPrice: values.targetPrice, priority: Math.max(1, Math.min(3, values.priority)), memo: values.memo });
    });
  },

  /** 検索語を履歴に残す（最新50件） */
  async recordSearch(query: string, d?: MiniGTDatabase) {
    const q = trimWSNL(query);
    if (q.length === 0) return;
    const x = db(d);
    await x.transaction("rw", x.searchHistory, async () => {
      await x.searchHistory.put({ query: q, searchedAt: new Date() });
      const old = await x.searchHistory.orderBy("searchedAt").reverse().offset(50).primaryKeys();
      await x.searchHistory.bulkDelete(old);
    });
  },
};

// ---------------- 設定 ----------------

export const Settings = {
  async get<T>(key: string, fallback: T, d?: MiniGTDatabase): Promise<T> {
    const r = await db(d).settings.get(key);
    return r === undefined ? fallback : (r.value as T);
  },
  async set(key: string, value: unknown, d?: MiniGTDatabase) {
    await db(d).settings.put({ key, value });
  },
};

// ---------------- バックアップ ----------------

async function existingData(x: MiniGTDatabase): Promise<ExistingData> {
  const [products, units, sales, wishes] = await Promise.all([
    x.products.toArray(), x.units.toArray(), x.sales.toArray(), x.wishes.toArray(),
  ]);
  const wishIDs = new Set(wishes.map((w) => w.productID));
  const soldUnitIDs = new Set(sales.filter((s) => s.cancelledAt === null && s.unitID).map((s) => s.unitID!));
  return {
    products: products.map((p) => ({ productID: p.productID, normalizedNumber: p.normalizedNumber, mergedProductIDs: p.mergedProductIDs, hasWish: wishIDs.has(p.productID) })),
    unitIDs: new Set(units.map((u) => u.unitID)),
    soldUnitIDs,
    saleIDs: new Set(sales.map((s) => s.saleID)),
  };
}

/** 復元先としての IndexedDB。トランザクションの中で呼ぶ。例外が出るとトランザクションごと取り消される */
class IndexedDBRestoreTarget implements RestoreTarget {
  constructor(private readonly x: MiniGTDatabase) {}
  async insertProduct(dto: BackupFile["products"][number]) {
    // バックアップ内の値は検証せずそのまま戻す（過去に保存できた値を落とさないため）
    await this.x.products.add({ ...dto, productNumber: trimWS(dto.productNumber), normalizedNumber: ProductNumber.normalize(dto.productNumber) });
  }
  async insertUnit(dto: BackupFile["units"][number], productID: string) {
    if (!(await this.x.products.get(productID))) throw new Error("復元先の商品が見つかりませんでした。復元を取り消しました");
    await this.x.units.add({ ...dto, productID });
  }
  async insertSale(dto: BackupFile["sales"][number]) {
    if (!dto.unitID || !(await this.x.units.get(dto.unitID))) throw new Error("復元先の個体が見つかりませんでした。復元を取り消しました");
    await this.x.sales.add({ ...dto });
  }
  async insertWish(dto: BackupFile["wishes"][number], productID: string) {
    if (!(await this.x.products.get(productID))) throw new Error("復元先の商品が見つかりませんでした。復元を取り消しました");
    await this.x.wishes.add({ ...dto, productID });
  }
  commit() {
    // トランザクションが正常に終われば確定する
  }
  rollback() {
    // 例外がトランザクションの外まで伝わると、IndexedDB が変更を全部取り消す
  }
}

export interface RestorePreview {
  file: BackupFile;
  plan: RestorePlan;
  /** バックアップに入っている件数 */
  counts: { products: number; units: number; sales: number; wishes: number };
}

export const SNAPSHOT_FOLDER = "StoreSnapshots";
export const SNAPSHOT_FILE = "MiniGTCollectionPro.json";
export const SNAPSHOT_KEEP = 10;

export const BackupService = {
  async makeBackupFile(opts: { now?: Date } = {}, d?: MiniGTDatabase): Promise<BackupFile> {
    const x = db(d);
    return x.transaction("r", all(x), async () => {
      const [products, units, sales, wishes] = await Promise.all([x.products.toArray(), x.units.toArray(), x.sales.toArray(), x.wishes.toArray()]);
      const productIDs = new Set(products.map((p) => p.productID));
      const unitIDs = new Set(units.map((u) => u.unitID));
      return {
        format: 1,
        schemaVersion: SCHEMA_VERSION,
        exportedAt: nowSeconds(opts.now),
        products: products.map(({ normalizedNumber: _n, ...dto }) => dto),
        units: units.map((u) => ({ ...u, productID: u.productID && productIDs.has(u.productID) ? u.productID : null })),
        sales: sales.map((s) => ({ ...s, unitID: s.unitID && unitIDs.has(s.unitID) ? s.unitID : null })),
        wishes: wishes.filter((w) => productIDs.has(w.productID)),
      };
    });
  },

  async makeBackup(opts: { now?: Date } = {}, d?: MiniGTDatabase): Promise<string> {
    return BackupCodec.encode(await BackupService.makeBackupFile(opts, d));
  },

  /** 復元内容の確認用。データには触らない（形式の確認 → 検証 → 計画まで） */
  async preview(text: string, d?: MiniGTDatabase): Promise<RestorePreview> {
    const file = BackupCodec.decode(text);
    const x = db(d);
    const plan = await x.transaction("r", all(x), async () => RestorePlanner.plan(file, await existingData(x)));
    return { file, plan, counts: { products: file.products.length, units: file.units.length, sales: file.sales.length, wishes: file.wishes.length } };
  },

  /** 復元は追加のみ。途中で失敗したら、この復元の変更を全部取り消す（前のデータはそのまま） */
  async restore(text: string, opts: { snapshot?: boolean } = {}, d?: MiniGTDatabase): Promise<RestoreSummary> {
    const file = BackupCodec.decode(text);
    const x = db(d);
    if (opts.snapshot !== false) await SnapshotService.take("before-restore", x);
    return x.transaction("rw", all(x), async () => {
      const plan = RestorePlanner.plan(file, await existingData(x));
      return RestoreRunner.run(plan, new IndexedDBRestoreTarget(x));
    });
  },
};

// ---------------- 世代管理（スナップショット） ----------------

export interface SnapshotInfo {
  name: string;
  createdAt: Date | null;
  label: string;
  size: number;
}

export const SnapshotService = {
  folder: (x: MiniGTDatabase) => new IndexedDBSnapshotFolder(x, SNAPSHOT_FOLDER),

  /** いまの全データを JSON にして保存し、新しい順に SNAPSHOT_KEEP 世代残す */
  async take(label: string, d?: MiniGTDatabase, now = new Date()): Promise<string> {
    const x = db(d);
    const json = await BackupService.makeBackup({ now }, x);
    const bytes = new TextEncoder().encode(json);
    const source = { baseName: SNAPSHOT_FILE, read: async (n: string) => (n === SNAPSHOT_FILE ? bytes : null) };
    const folder = SnapshotService.folder(x);
    const name = await FileSnapshot.take(source, folder, label.replace(/[^A-Za-z0-9._-]/g, "-"), now);
    await FileSnapshot.rotate(folder, SNAPSHOT_KEEP);
    return name;
  },

  async list(d?: MiniGTDatabase): Promise<SnapshotInfo[]> {
    const x = db(d);
    const rows = await x.snapshots.where("folder").equals(SNAPSHOT_FOLDER).toArray();
    return rows
      .filter((r) => !r.isFile && FileSnapshot.isSnapshotFolderName(r.name))
      .sort((a, b) => (a.name < b.name ? 1 : -1))
      .map((r) => {
        const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})_(.*)$/.exec(r.name);
        const createdAt = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
        return { name: r.name, createdAt, label: m?.[7] ?? "", size: r.files[SNAPSHOT_FILE]?.byteLength ?? 0 };
      });
  },

  async read(name: string, d?: MiniGTDatabase): Promise<string | null> {
    const bytes = await SnapshotService.folder(db(d)).readFile(name, SNAPSHOT_FILE);
    return bytes ? new TextDecoder().decode(bytes) : null;
  },
};

// ---------------- 整合性の確認 ----------------

export interface IntegrityIssue {
  level: "error" | "warning" | "info";
  message: string;
}

/** 保存されているデータの食い違いを調べる（直さない。見つけて知らせるだけ） */
export function checkIntegrity(lib: Library): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const { products, units, sales, wishes } = lib.data;
  const byNumber = new Map<string, string[]>();
  for (const p of products) {
    byNumber.set(p.normalizedNumber, [...(byNumber.get(p.normalizedNumber) ?? []), p.productNumber]);
    if (p.normalizedNumber !== ProductNumber.normalize(p.productNumber)) {
      issues.push({ level: "warning", message: `${p.productNumber}：照合用キーが商品番号と合っていません` });
    }
  }
  for (const [key, list] of byNumber) if (list.length > 1) issues.push({ level: "error", message: `商品番号 ${key} が ${list.length} 件あります（${list.join("、")}）。統合してください` });
  for (const u of units) {
    if (!u.productID || !lib.productByID.has(u.productID)) issues.push({ level: "error", message: `所有個体 ${u.unitID.slice(0, 8)} の商品が見つかりません` });
  }
  for (const s of sales) {
    if (!s.unitID || !lib.unitByID.has(s.unitID)) issues.push({ level: "warning", message: `売却記録 ${s.productNumberSnapshot || s.saleID.slice(0, 8)} の個体が見つかりません（履歴は残しています）` });
  }
  for (const u of units) {
    const active = lib.salesOf(u.unitID).filter((s) => s.cancelledAt === null).length;
    if (active > 1) issues.push({ level: "error", message: `所有個体 ${u.unitID.slice(0, 8)} に有効な売却が ${active} 件あります（二重計上）` });
  }
  for (const w of wishes) if (!lib.productByID.has(w.productID)) issues.push({ level: "warning", message: "商品が見つからない欲しい❤️があります" });
  const janDup = CatalogRepository.janDuplicateIDs(products);
  if (janDup.size > 0) issues.push({ level: "info", message: `JAN が重複している商品が ${janDup.size} 件あります（カタログの「要確認」で確認できます）` });
  return issues;
}

export { draftOf, refOf };
