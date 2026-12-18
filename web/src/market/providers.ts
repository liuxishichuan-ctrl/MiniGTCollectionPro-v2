// 価格情報の取得先（相場・価格比較）。将来の連携のための入口だけを用意し、いまはどれも接続していない。
//
// 新しい取得先を足すときは MarketProvider を実装して providers に登録する。
// - API キーや秘密の値はブラウザに置かない。取得はバックエンド（例：Supabase Edge Functions）から行い、
//   ここではバックエンドの結果（OfferInput / PriceObservation）を受け取るだけにする（README「バックエンドを使う場合」）。
// - 取得した値は src/core/offers.ts の判定（在庫・照合・古さ・為替・送料不明）を通してからランキングに載せる。
// - 架空の価格・推定値は作らない。取得できなかったら「未対応」「取得できず」と表示する。
import type { OfferInput } from "../core";

/** 価格の種類を区別する（出品中と売却済みを混ぜない） */
export type PriceKind = "listing" | "sold";

/** 1件の価格情報。送料・在庫・取得日時・一致の確度・取得元を別々に持つ */
export interface PriceObservation {
  kind: PriceKind;
  source: string;
  sourceURL: string | null;
  offer: OfferInput;
}

export type ProviderStatus = "notConnected" | "linkOnly" | "paused";

export interface MarketProvider {
  id: string;
  name: string;
  status: ProviderStatus;
  /** 取得の方法と、確認した利用条件のメモ */
  method: string;
  /** 取得できる価格の種類 */
  kinds: PriceKind[];
  /** 接続したら実装する。いまはすべて未実装 */
  fetch?: (query: { productNumber: string; jan: string | null; name: string }) => Promise<PriceObservation[]>;
  /** 検索ページへのリンク（ユーザーが自分で開く。自動で読み取らない） */
  searchURL?: (q: string) => string;
}

const enc = encodeURIComponent;

export const providers: MarketProvider[] = [
  { id: "rakuten", name: "楽天市場", status: "notConnected", kinds: ["listing"],
    method: "公式 API（楽天ウェブサービス）で取得予定。アプリ ID はバックエンドで管理する", searchURL: (q) => `https://search.rakuten.co.jp/search/mall/${enc(q)}/` },
  { id: "yahoo-shopping", name: "Yahoo!ショッピング", status: "notConnected", kinds: ["listing"],
    method: "公式 API（商品検索 v3、JAN 検索あり）で取得予定。Client ID はバックエンドで管理する", searchURL: (q) => `https://shopping.yahoo.co.jp/search?p=${enc(q)}` },
  { id: "ebay", name: "eBay", status: "notConnected", kinds: ["listing"],
    method: "Browse API で出品価格のみ取得予定。売却済み価格の API は利用が制限されているため使わない", searchURL: (q) => `https://www.ebay.com/sch/i.html?_nkw=${enc(q)}` },
  { id: "amazon", name: "Amazon", status: "paused", kinds: ["listing"],
    method: "API の利用には審査・販売実績が必要なため保留" },
  { id: "mercari", name: "メルカリ", status: "linkOnly", kinds: ["listing", "sold"],
    method: "公開 API がないため、検索ページへのリンクのみ（自動取得はしない）", searchURL: (q) => `https://jp.mercari.com/search?keyword=${enc(q)}` },
  { id: "yahoo-auction", name: "Yahoo!オークション", status: "linkOnly", kinds: ["listing", "sold"],
    method: "検索ページへのリンクのみ（自動取得はしない）", searchURL: (q) => `https://auctions.yahoo.co.jp/search/search?p=${enc(q)}` },
  { id: "yahoo-fleamarket", name: "Yahoo!フリマ", status: "linkOnly", kinds: ["listing"],
    method: "検索ページへのリンクのみ（自動取得はしない）", searchURL: (q) => `https://paypayfleamarket.yahoo.co.jp/search/${enc(q)}` },
  { id: "official", name: "MINI GT公式・サンリッチジャパン", status: "linkOnly", kinds: ["listing"],
    method: "利用規約を確認するまで手動確認のみ" },
];

export const providerStatusLabel: Record<ProviderStatus, string> = {
  notConnected: "未対応（API 連携予定）",
  linkOnly: "検索リンクのみ",
  paused: "保留",
};
