// MiniGTCore/Sources/MiniGTCore/ValidationRules.swift の移植（商品の入力検証と登録の判定）。
import type { CatalogState, ProductStatus, SteeringSide } from "./enums";
import { JANCode, type JANValidationError, ProductNumber, type ProductRef } from "./productIdentifier";
import { trimWS, trimWSNL } from "./text";

/** 商品の入力値（手動入力・CSV取り込み・将来のマスタ同期で共通） */
export interface ProductDraft {
  productNumber: string;
  jan: string | null;
  name: string;
  manufacturer: string;
  carModel: string;
  color: string;
  series: string;
  isLBWK: boolean;
  steering: SteeringSide;
  status: ProductStatus;
  catalogState: CatalogState;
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
}

export function makeDraft(fields: Partial<ProductDraft> = {}): ProductDraft {
  return {
    productNumber: "", jan: null, name: "", manufacturer: "", carModel: "", color: "", series: "",
    isLBWK: false, steering: "unknown", status: "unverified", catalogState: "provisional", scaleConfirmed: false,
    limitedInfo: null, collabInfo: null, releaseDate: null, imageURL: null, imageSourceName: null,
    imageSourceURL: null, officialURL: null, sourceName: "手動入力", sourceURL: null, lastVerifiedAt: null,
    ...fields,
  };
}

export type DraftIssue =
  | { kind: "missingNumber" }
  | { kind: "missingName" }
  | { kind: "invalidJAN"; error: JANValidationError }
  | { kind: "invalidURL"; field: string }
  | { kind: "imageWithoutSource" }
  | { kind: "confirmedWithoutScale" };

export function describeIssue(i: DraftIssue): string {
  switch (i.kind) {
    case "missingNumber": return "商品番号が空です";
    case "missingName": return "商品名が空です";
    case "invalidJAN":
      return i.error === "notDigits" ? "JANコードに数字以外が含まれています"
        : i.error === "wrongLength" ? "JANコードは13桁または8桁です"
        : "JANコードのチェックディジットが一致しません";
    case "invalidURL": return `${i.field}のURLが正しくありません`;
    case "imageWithoutSource": return "画像URLを入れる場合は画像の出典も入れてください";
    case "confirmedWithoutScale": return "正式登録には1/64の確認が必要です";
  }
}

function urlScheme(v: string): string | null {
  // Swift の URL(string:)?.scheme と同じく、"scheme:" の形を見る
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(v);
  return m ? m[1].toLowerCase() : null;
}

/** 問題がなければ空配列。空文字を null にし、JAN を数字だけに正規化する（draft を書き換える） */
export function validateDraft(d: ProductDraft): DraftIssue[] {
  const clean = (s: string | null): string | null => {
    if (s === null) return null;
    const t = trimWSNL(s);
    return t.length === 0 ? null : t;
  };
  d.jan = clean(d.jan);
  d.limitedInfo = clean(d.limitedInfo);
  d.collabInfo = clean(d.collabInfo);
  d.imageURL = clean(d.imageURL);
  d.imageSourceName = clean(d.imageSourceName);
  d.imageSourceURL = clean(d.imageSourceURL);
  d.officialURL = clean(d.officialURL);
  d.sourceURL = clean(d.sourceURL);
  if (trimWS(d.sourceName).length === 0) d.sourceName = "手動入力";

  const issues: DraftIssue[] = [];
  if (ProductNumber.normalize(d.productNumber).length === 0) issues.push({ kind: "missingNumber" });
  if (trimWS(d.name).length === 0) issues.push({ kind: "missingName" });
  if (d.jan !== null) {
    const r = JANCode.validate(d.jan);
    if (r.ok) d.jan = r.value;
    else issues.push({ kind: "invalidJAN", error: r.error });
  }
  const urls: [string, string | null][] = [
    ["画像", d.imageURL], ["画像出典", d.imageSourceURL], ["公式ページ", d.officialURL], ["出典", d.sourceURL],
  ];
  for (const [label, value] of urls) {
    if (value === null) continue;
    const scheme = urlScheme(value);
    if (scheme !== "http" && scheme !== "https") issues.push({ kind: "invalidURL", field: label });
  }
  if (d.imageURL !== null && d.imageSourceName === null && d.imageSourceURL === null) issues.push({ kind: "imageWithoutSource" });
  if (d.catalogState === "confirmed" && !d.scaleConfirmed) issues.push({ kind: "confirmedWithoutScale" });
  return issues;
}

export type RegistrationWarning = { kind: "janShared"; jan: string; with: string[] };

export function describeWarning(w: RegistrationWarning): string {
  return `JAN ${w.jan} は ${w.with.join("、")} と同じです。重複の可能性があるため仮登録にしました`;
}

export class RegistrationError extends Error {
  readonly kind: "duplicateNumber" | "invalid" | "candidateNotReady";
  readonly number?: string;
  readonly issues?: DraftIssue[];
  readonly reasons?: string[];

  private constructor(kind: RegistrationError["kind"], message: string, extra: Partial<RegistrationError>) {
    super(message);
    this.name = "RegistrationError";
    this.kind = kind;
    Object.assign(this, extra);
  }

  static duplicateNumber(n: string) {
    return new RegistrationError("duplicateNumber",
      `商品番号 ${n} は登録済みです（-L / -R など末尾の違いは別商品として登録できます）`, { number: n });
  }

  static invalid(issues: DraftIssue[]) {
    return new RegistrationError("invalid", issues.map(describeIssue).join("、"), { issues });
  }

  static candidateNotReady(reasons: string[]) {
    return new RegistrationError("candidateNotReady", reasons.join("、"), { reasons });
  }
}

export interface Decision {
  draft: ProductDraft;
  warnings: RegistrationWarning[];
}

/** 商品の登録・修正・正式登録の判定。データベースには触らず、判定結果だけを返す */
export const RegistrationRules = {
  /** 新規登録。正規化キーの重複は拒否。JAN の重複は拒否せず、仮登録にして警告を返す */
  evaluateInsert(draft: ProductDraft, existing: ProductRef[]): Decision {
    const d: ProductDraft = { ...draft };
    const issues = validateDraft(d);
    if (issues.length > 0) throw RegistrationError.invalid(issues);
    const key = ProductNumber.normalize(d.productNumber);
    if (existing.some((r) => r.normalizedNumber === key)) throw RegistrationError.duplicateNumber(d.productNumber);
    const warnings: RegistrationWarning[] = [];
    if (d.jan !== null) {
      const others = existing.filter((r) => r.jan === d.jan);
      if (others.length > 0) {
        warnings.push({ kind: "janShared", jan: d.jan, with: others.map((r) => r.productNumber) });
        if (d.catalogState === "confirmed") d.catalogState = "provisional";
      }
    }
    return { draft: d, warnings };
  },

  /** 修正。自分自身は重複とみなさない。修正では登録状態を勝手に変えない */
  evaluateUpdate(productID: string, draft: ProductDraft, existing: ProductRef[]): Decision {
    const d: ProductDraft = { ...draft };
    const issues = validateDraft(d);
    if (issues.length > 0) throw RegistrationError.invalid(issues);
    const others = existing.filter((r) => r.productID !== productID);
    const key = ProductNumber.normalize(d.productNumber);
    if (others.some((r) => r.normalizedNumber === key)) throw RegistrationError.duplicateNumber(d.productNumber);
    const warnings: RegistrationWarning[] = [];
    if (d.jan !== null) {
      const sameJAN = others.filter((r) => r.jan === d.jan);
      if (sameJAN.length > 0) warnings.push({ kind: "janShared", jan: d.jan, with: sameJAN.map((r) => r.productNumber) });
    }
    return { draft: d, warnings };
  },

  /** 正式登録できない理由。空なら正式登録してよい */
  promotionBlockers(productID: string, scaleConfirmed: boolean, jan: string | null, existing: ProductRef[]): string[] {
    const reasons: string[] = [];
    if (!scaleConfirmed) reasons.push("1/64の確認が済んでいません");
    if (jan !== null) {
      const others = existing.filter((r) => r.productID !== productID && r.jan === jan);
      if (others.length > 0) reasons.push(`JANが ${others.map((r) => r.productNumber).join("、")} と重複しています`);
    }
    return reasons;
  },
};
