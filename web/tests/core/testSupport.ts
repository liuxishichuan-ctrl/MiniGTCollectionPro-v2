// MiniGTCore/Tests/MiniGTCoreTests/TestSupport.swift の移植（テスト用の道具。テストそのものではない）。
import {
  BackupCodec, type BackupFile, type ExistingData, ProductNumber, type ProductDTO, RestorePlanner, RestoreRunner,
  type RestoreSummary, type RestoreTarget, type SaleDTO, SaleRules, type UnitDTO, type WishDTO, newUUID,
} from "../../src/core";

export class StoreError extends Error {
  constructor(readonly kind: "injected" | "missingProduct" | "missingUnit" | "duplicate", readonly detail = "") {
    super(kind === "injected" ? `injected(${detail})` : kind);
  }
}

export interface Counts {
  products: number;
  units: number;
  sales: number;
  wishes: number;
}

export const counts = (c: Partial<Counts> = {}): Counts => ({ products: 0, units: 0, sales: 0, wishes: 0, ...c });

/** メモリ上の復元先。insert は commit まで確定せず、rollback で全部取り消す */
export class InMemoryStore implements RestoreTarget {
  products = new Map<string, ProductDTO>();
  units = new Map<string, { dto: UnitDTO; productID: string }>();
  sales = new Map<string, SaleDTO>();
  wishes = new Map<string, { dto: WishDTO; productID: string }>();

  private pProducts = new Map<string, ProductDTO>();
  private pUnits = new Map<string, { dto: UnitDTO; productID: string }>();
  private pSales = new Map<string, SaleDTO>();
  private pWishes = new Map<string, { dto: WishDTO; productID: string }>();

  failOnInsert: number | null = null;
  failOnCommit = false;
  insertCalls = 0;
  rollbackCalls = 0;

  get counts(): Counts {
    return { products: this.products.size, units: this.units.size, sales: this.sales.size, wishes: this.wishes.size };
  }

  get hasPendingChanges(): boolean {
    return this.pProducts.size + this.pUnits.size + this.pSales.size + this.pWishes.size > 0;
  }

  private step(what: string) {
    this.insertCalls += 1;
    if (this.failOnInsert !== null && this.insertCalls === this.failOnInsert) throw new StoreError("injected", `${what} #${this.failOnInsert}`);
  }

  insertProduct(product: ProductDTO) {
    this.step("product");
    if (this.products.has(product.productID) || this.pProducts.has(product.productID)) throw new StoreError("duplicate");
    this.pProducts.set(product.productID, product);
  }

  insertUnit(unit: UnitDTO, productID: string) {
    this.step("unit");
    if (!this.products.has(productID) && !this.pProducts.has(productID)) throw new StoreError("missingProduct");
    if (this.units.has(unit.unitID) || this.pUnits.has(unit.unitID)) throw new StoreError("duplicate");
    this.pUnits.set(unit.unitID, { dto: unit, productID });
  }

  insertSale(sale: SaleDTO) {
    this.step("sale");
    const uid = sale.unitID;
    if (uid === null || (!this.units.has(uid) && !this.pUnits.has(uid))) throw new StoreError("missingUnit");
    if (this.sales.has(sale.saleID) || this.pSales.has(sale.saleID)) throw new StoreError("duplicate");
    this.pSales.set(sale.saleID, sale);
  }

  insertWish(wish: WishDTO, productID: string) {
    this.step("wish");
    if (!this.products.has(productID) && !this.pProducts.has(productID)) throw new StoreError("missingProduct");
    if (this.wishes.has(productID) || this.pWishes.has(productID)) throw new StoreError("duplicate");
    this.pWishes.set(productID, { dto: wish, productID });
  }

  commit() {
    if (this.failOnCommit) throw new StoreError("injected", "commit");
    for (const [k, v] of this.pProducts) if (!this.products.has(k)) this.products.set(k, v);
    for (const [k, v] of this.pUnits) if (!this.units.has(k)) this.units.set(k, v);
    for (const [k, v] of this.pSales) if (!this.sales.has(k)) this.sales.set(k, v);
    for (const [k, v] of this.pWishes) if (!this.wishes.has(k)) this.wishes.set(k, v);
    this.clearPending();
  }

  rollback() {
    this.rollbackCalls += 1;
    this.clearPending();
  }

  private clearPending() {
    this.pProducts = new Map();
    this.pUnits = new Map();
    this.pSales = new Map();
    this.pWishes = new Map();
  }

  saleHistory(unitID: string): (Date | null)[] {
    return [...this.sales.values()].filter((s) => s.unitID === unitID).map((s) => s.cancelledAt);
  }

  ownedCount(productID: string): number {
    const ids = [...this.units.values()].filter((u) => u.productID === productID).map((u) => u.dto.unitID);
    return SaleRules.ownedCount(ids.map((id) => this.saleHistory(id)));
  }

  existingData(): ExistingData {
    return {
      products: [...this.products.values()].map((p) => ({
        productID: p.productID, normalizedNumber: ProductNumber.normalize(p.productNumber),
        mergedProductIDs: p.mergedProductIDs, hasWish: this.wishes.has(p.productID),
      })),
      unitIDs: new Set(this.units.keys()),
      soldUnitIDs: new Set([...this.units.keys()].filter((id) => SaleRules.isSold(this.saleHistory(id)))),
      saleIDs: new Set(this.sales.keys()),
    };
  }

  /** 読み込み → 計画 → 適用（アプリの復元と同じ流れ） */
  async restore(data: string): Promise<RestoreSummary> {
    const file = BackupCodec.decode(data);
    const plan = RestorePlanner.plan(file, this.existingData());
    return RestoreRunner.run(plan, this);
  }
}

export const t = new Date(1_800_000_000 * 1000);

export const Fixtures = {
  t,
  product(number: string, opts: { id?: string; name?: string; merged?: string[] } = {}): ProductDTO {
    return {
      productID: opts.id ?? newUUID(), productNumber: number, jan: null, name: opts.name ?? `名前 ${number}`, manufacturer: "日産",
      carModel: "", color: "", series: "", isLBWK: false, steering: "unknown", status: "unverified",
      catalogState: "provisional", scaleConfirmed: false, limitedInfo: null, collabInfo: null, releaseDate: null,
      imageURL: null, imageSourceName: null, imageSourceURL: null, officialURL: null, sourceName: "手動入力",
      sourceURL: null, lastVerifiedAt: null, createdAt: t, remoteID: null, masterRevision: 0, masterUpdatedAt: null,
      mergedProductIDs: opts.merged ?? [], isFavorite: false,
    };
  },
  unit(id: string | undefined, product: string | null, price: number | null = 1800): UnitDTO {
    return {
      unitID: id ?? newUUID(), productID: product, purchasePrice: price, purchaseShipping: null, purchasedAt: null,
      purchaseStore: "", condition: "sealed", storageLocation: "", memo: "", createdAt: t,
    };
  },
  sale(id: string | undefined, unit: string | null, opts: { price?: number; fee?: number | null; shipping?: number | null; cancelled?: Date | null } = {}): SaleDTO {
    return {
      saleID: id ?? newUUID(), unitID: unit, productIDSnapshot: null, productNumberSnapshot: "", salePrice: opts.price ?? 3000,
      soldAt: t, channel: "メルカリ", fee: opts.fee === undefined ? 300 : opts.fee, shipping: opts.shipping === undefined ? 210 : opts.shipping,
      memo: "", createdAt: t, cancelledAt: opts.cancelled ?? null,
    };
  },
  wish(product: string): WishDTO {
    return { productID: product, targetPrice: 1500, priority: 1, memo: "", createdAt: t };
  },
  file(parts: { products?: ProductDTO[]; units?: UnitDTO[]; sales?: SaleDTO[]; wishes?: WishDTO[] } = {}): BackupFile {
    return {
      format: 1, schemaVersion: "1.0.0", exportedAt: t, products: parts.products ?? [], units: parts.units ?? [],
      sales: parts.sales ?? [], wishes: parts.wishes ?? [],
    };
  },
  data: (f: BackupFile) => BackupCodec.encode(f),
};

/** Swift の XCTAssertThrowsError に相当。投げた値を返す */
export async function expectThrows(fn: () => unknown | Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error("エラーが投げられるはずが、投げられませんでした");
}
