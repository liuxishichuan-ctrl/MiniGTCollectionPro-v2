// 画面とリポジトリで共通に使う「読み出した全データ」と、そこから導く値（iPhone 版の Product の計算プロパティに相当）。
import {
  CatalogState, makeDraft, makeProductRef, ProductStatus, type ProductDraft, type ProductRef, SaleRules,
  type SearchableProduct, StatsInput, SteeringSide, ProfitCalculator,
} from "../core";
import type { ProductRecord, SaleRecord, UnitRecord, WishRecord } from "./db";

export interface DataSnapshot {
  products: ProductRecord[];
  units: UnitRecord[];
  sales: SaleRecord[];
  wishes: WishRecord[];
}

/** 読み出したデータに、よく使う索引を付けたもの */
export class Library {
  readonly productByID = new Map<string, ProductRecord>();
  readonly unitsByProduct = new Map<string, UnitRecord[]>();
  readonly unitByID = new Map<string, UnitRecord>();
  readonly salesByUnit = new Map<string, SaleRecord[]>();
  readonly wishByProduct = new Map<string, WishRecord>();

  constructor(readonly data: DataSnapshot) {
    for (const p of data.products) this.productByID.set(p.productID, p);
    for (const u of data.units) {
      this.unitByID.set(u.unitID, u);
      if (u.productID) this.unitsByProduct.set(u.productID, [...(this.unitsByProduct.get(u.productID) ?? []), u]);
    }
    for (const s of data.sales) if (s.unitID) this.salesByUnit.set(s.unitID, [...(this.salesByUnit.get(s.unitID) ?? []), s]);
    for (const w of data.wishes) this.wishByProduct.set(w.productID, w);
  }

  get products() { return this.data.products; }

  unitsOf(productID: string): UnitRecord[] {
    return [...(this.unitsByProduct.get(productID) ?? [])].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }
  salesOf(unitID: string): SaleRecord[] {
    return this.salesByUnit.get(unitID) ?? [];
  }
  isSold(unitID: string): boolean {
    return SaleRules.isSold(this.salesOf(unitID).map((s) => s.cancelledAt));
  }
  activeSale(unitID: string): SaleRecord | null {
    return this.salesOf(unitID).find((s) => SaleRules.isActive(s.cancelledAt)) ?? null;
  }
  ownedUnits(productID: string): UnitRecord[] {
    return this.unitsOf(productID).filter((u) => !this.isSold(u.unitID));
  }
  ownedCount(productID: string): number {
    return this.ownedUnits(productID).length;
  }
  wishOf(productID: string): WishRecord | null {
    return this.wishByProduct.get(productID) ?? null;
  }
  /** 売却の利益。購入価格は個体から読む（個体がなければ不明） */
  profitOf(sale: SaleRecord): number | null {
    const unit = sale.unitID ? this.unitByID.get(sale.unitID) : undefined;
    return ProfitCalculator.profit(sale.salePrice, unit?.purchasePrice ?? null, sale.fee, sale.shipping);
  }
  statsInput(p: ProductRecord): StatsInput {
    return StatsInput.make(p.normalizedNumber, p.series, p.isLBWK, catalogStateOf(p),
      this.unitsOf(p.productID).map((u) => ({ purchasePrice: u.purchasePrice, purchaseShipping: u.purchaseShipping, isSold: this.isSold(u.unitID) })),
      this.wishByProduct.has(p.productID));
  }
}

export const statusOf = (p: ProductRecord): ProductStatus => ProductStatus.fromRaw(p.status) ?? "unverified";
export const catalogStateOf = (p: ProductRecord): CatalogState => CatalogState.fromRaw(p.catalogState) ?? "provisional";
export const steeringOf = (p: ProductRecord): SteeringSide => SteeringSide.fromRaw(p.steering) ?? "unknown";

export const refOf = (p: ProductRecord): ProductRef => makeProductRef(p.productID, p.productNumber, p.jan, p.normalizedNumber);

export const searchableOf = (p: ProductRecord): SearchableProduct => ({
  key: p.normalizedNumber, productNumber: p.productNumber, jan: p.jan, name: p.name, carModel: p.carModel,
  color: p.color, manufacturer: p.manufacturer, id: p.productID,
});

export const draftOf = (p: ProductRecord): ProductDraft => makeDraft({
  productNumber: p.productNumber, jan: p.jan, name: p.name, manufacturer: p.manufacturer, carModel: p.carModel,
  color: p.color, series: p.series, isLBWK: p.isLBWK, steering: steeringOf(p), status: statusOf(p),
  catalogState: catalogStateOf(p), scaleConfirmed: p.scaleConfirmed, limitedInfo: p.limitedInfo, collabInfo: p.collabInfo,
  releaseDate: p.releaseDate, imageURL: p.imageURL, imageSourceName: p.imageSourceName, imageSourceURL: p.imageSourceURL,
  officialURL: p.officialURL, sourceName: p.sourceName, sourceURL: p.sourceURL, lastVerifiedAt: p.lastVerifiedAt,
});
