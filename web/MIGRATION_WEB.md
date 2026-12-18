# iPhone 版 → Web 版 移行の記録

2026-12-19 に iPhone 版のソース（Swift 約6,100行）を調べ、Web 版に移した内容と、その方法・違いをまとめたものです。
iPhone 版のコードとテストは削除・変更していません（変更は Swift のテストを1件追加しただけ。下の「テスト」参照）。

## 1. 機能の対応表

| iPhone 版（ファイル） | Web 版 | 備考 |
| --- | --- | --- |
| HomeView：所有率（正式登録のみを分母・暫定表示）、所有台数・種類・欲しい・未所有・購入金額、LBWK、シリーズ別、最近の所有品、新着、市場価値（未取得） | `pages/HomePage.tsx` | 同じ。登録商品数・売却済み台数・記録した個体数を追加 |
| CatalogView：全商品・新商品・要確認、検索、検索履歴、＋で追加 | `pages/CatalogPage.tsx` | 同じ。並び替え（番号・名前・登録日・発売日）とメーカー・所有状況の絞り込みを追加。PC は一覧と詳細の2列 |
| ProductEditorView：全項目、JAN 重複の警告 | `pages/editors/ProductEditor.tsx` | 同じ。名前に LBWK とあるとき、スイッチを促す案内（自動では変えない） |
| ProductDetailView：所有個体（売却・取り消し・削除）、お気に入り、欲しい、要確認と正式登録、仕様、価格（未実装）、出典、統合、削除 | `pages/ProductDetailPage.tsx` | 同じ。取り消した売却も個体の下に表示 |
| UnitEditorView（台数分の記録）・SaleEditorView（利益の計算）・WishEditorView・MergePickerView | `pages/editors/*` | 同じ。欲しい❤️の画面から「欲しいから外す」も可 |
| CollectionView：所有（グリッド/リスト、メーカー別、LBWK 集計）、欲しい、購入履歴 | `pages/CollectionPage.tsx` | 同じ。欲しい❤️に検索・並び替え・所有状況の表示を追加 |
| MarketView：店舗比較・市場価格（未実装と表示）、売却履歴・確定利益 | `pages/MarketPage.tsx` | 同じ。取得先ごとの対応状況と、各サイトの検索ページへのリンクを追加（自動取得はしない） |
| SettingsView：網羅の確認、件数、JSON バックアップ・復元、CSV 取り込み・書き出し、店舗連携の予定、通知（未実装） | `pages/SettingsPage.tsx` | 同じ。復元・CSV 取り込みの前の確認画面、世代バックアップ、整合性の確認、保存領域の状態を追加 |
| StartupFailureView（DB を開けなくても消さない） | `App.tsx` の StartupFailure | 同じ |
| StoreSnapshot（起動時に DB ファイルを5世代コピー） | `SnapshotService`（IndexedDB 内に全データの JSON を10世代） | 下の「違い」参照 |

## 2. データモデル

| SwiftData（SchemaV1） | IndexedDB（Dexie、version 1） | 主キー・索引 |
| --- | --- | --- |
| Product | `products` | productID／normalizedNumber・jan・createdAt |
| OwnedUnit（product への関連） | `units`（productID を持つ） | unitID／productID・createdAt |
| SaleRecord（unit への関連） | `sales`（unitID を持つ） | saleID／unitID・soldAt |
| WishItem（product への関連、1商品1件） | `wishes` | productID |
| SearchHistoryEntry | `searchHistory` | query／searchedAt |
| UserDefaults（catalogMarkedComplete など） | `settings` | key |
| Application Support/StoreSnapshots | `snapshots` | id／folder |

1件の形は JSON バックアップ（format 1）の DTO と同じです（商品だけ照合用の normalizedNumber を追加）。
関連は ID で持ち、SwiftData の `.nullify` と同じく、商品の削除・統合はリポジトリ側で個人データが残らないことを確かめてから行います。

## 3. JSON バックアップ（format 1）

- キー名・型・必須/省略可は iPhone 版の `BackupFile` と同じ。読み込みでは Swift の Codable と同じ厳しさで確かめる（必須項目の欠け、型違い、UUID・日時の形式、format 1 以外は拒否）
- 書き出しは Swift の `JSONEncoder`（prettyPrinted・sortedKeys・.iso8601）に合わせた：
  - 日時は秒まで（`2026-12-19T00:00:00Z`）。Swift の .iso8601 は小数秒を読めないため。Web 版は保存時点で秒より細かい部分を落としている
  - UUID は大文字、値のない項目はキーごと省略、キーは名前順
- 確認したこと：
  - iPhone 版の書き出し形式（`/` が `\/`、小文字の UUID を含む）を Web 版で読んで復元できる（`WebJSONCompatibilityTests`）
  - Web 版が書き出した JSON（`tests/fixtures/web-backup-sample.json`）が、決まったデータから毎回まったく同じ内容で作られる（`WebFixtureTests`）
  - 同じ JSON を iPhone 版の読み込み処理で読むテストを Swift 側に追加した（`MiniGTCore/Tests/MiniGTCoreTests/WebCompatibilityTests.swift`）。**このテストはまだ実行していません**（Windows の `windows-test.bat` で実行できます）

## 4. CSV

- 商品カタログ CSV：列（23列）・値の書き方（1/0、日本時間の yyyy-MM-dd、大文字の UUID、LF 改行）は iPhone 版と同じ。違いは、書き出しの先頭に BOM を付けたこと（Excel で文字化けしないため。iPhone 版・Web 版とも BOM 付きを読める）
- 購入履歴 CSV・売却履歴 CSV：列は iPhone 版と同じ
- 取り込み：UTF-8（BOM あり・なし）・Shift_JIS。UTF-16/32 は理由を示して拒否（iPhone 版と同じ）

## 5. テスト

| iPhone 版 | 件数 | Web 版 | 結果（作成環境） |
| --- | --- | --- | --- |
| MiniGTCore のテスト（第1版82件＋第2版以降42件） | 124 | `tests/core/*.test.ts`（同じクラス名・テスト名・入力・期待値） | 124件成功 |
| Tests/RepositoryTests.swift（SwiftData） | 18 | `tests/data/RepositoryTests.test.ts`（同じテスト名。SwiftData の代わりに IndexedDB） | 18件成功 |
| — | — | `tests/data/WebDataTests.test.ts`（Web 版で追加） | 14件成功 |
| — | — | `e2e/app.spec.ts`（画面操作、PC と iPhone の画面サイズ） | 18件成功 |
| WebCompatibilityTests.swift（今回追加） | 1 | Web 版が書いた JSON を Swift で読む | **未実行** |

`node scripts/run-tests.mjs` は、Swift のソースからテスト名を読み取り、Web 版に同じ名前のテストがあって成功しているかを1件ずつ突き合わせます。

### パス処理のテストの置き換え

iPhone 版の `FileSystemTests`（空白・日本語・260文字を超えるフォルダでのファイル操作）は、OS のフォルダに対するテストです。ブラウザには OS のフォルダがないため、同じ手順を次のものに対して行うようにしました。

- ファイルの読み込み：ブラウザの File（`カタログ catalog.csv`、`MiniGT_backup 2026-12-19.json` のように日本語・空白を含む名前）
- スナップショットと世代管理：IndexedDB の保存先。保存先の名前に同じフォルダ名（空白・日本語・300文字）を使う

`FileSnapshotTests` も同じく、フォルダの代わりに保存先の抽象（`SnapshotFolder`）で、名前の付け方・新しい順に残す・ほかの物に触らない、を確かめています。

## 6. iPhone 版との違い

- **世代バックアップ**：iPhone 版はデータベースファイルそのもの（.store・-wal・-shm）をコピーしていた。Web 版は全データを JSON バックアップの形でブラウザ内に保存する（IndexedDB のファイルは直接コピーできないため）。保存する時機を「アプリの更新時」に加えて「復元の前」「CSV 取り込みの前」にも広げ、10世代に増やした
- **書き込みの単位**：SwiftData は save まで確定しない。Web 版は操作ごとに IndexedDB のトランザクションで確定し、途中で失敗したらその操作の変更をすべて取り消す
- **日時の精度**：保存時点で秒までに丸める（JSON の形式に合わせるため）
- **ハプティクス**：iPhone 版のハートの振動は、対応するブラウザ（Android など）でだけ動く。iPhone の Safari は Web からの振動に対応していない

## 7. データ形式を変えるとき

- IndexedDB：`src/data/db.ts` の `version(1)` は書き換えず、`version(2).stores(...).upgrade(...)` を足す。ユーザーのデータを消す・初期化する処理は入れない
- JSON バックアップ：format を 2 に上げる場合は、format 1 の読み込みを残し、変換処理を足す（iPhone 版と同時に）。iPhone 版の MIGRATION.md の方針と同じ
