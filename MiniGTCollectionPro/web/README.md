# MINI GT Collection Pro（Web 版）

MINI GT 1/64 専用のコレクション管理アプリの Web 版です。iPhone の Safari・ホーム画面に追加した PWA、iPad、Windows の Chrome・Edge で動きます。
Mac・Xcode・Apple の署名・IPA・Sideloadly は使いません。データはその端末のブラウザの中（IndexedDB）に保存し、インターネットにつながっていなくても使えます。

iPhone アプリ版（`../Sources`、SwiftUI・SwiftData）の機能・データ形式・テストをそのまま引き継いでいます。移行の調査結果と対応表は `MIGRATION_WEB.md` にあります。

## 状態（2026-12-19）

| 確認したこと | 結果 |
| --- | --- |
| 共通ロジック（iPhone 版 MiniGTCore のテスト124件を移植） | 124件すべて成功。OS間一致の確認値 `931b7e4560663371` も iPhone 版（Windows で確認済み）と一致 |
| データ保存（iPhone 版の SwiftData 専用テスト18件を IndexedDB 版に移植） | 18件すべて成功 |
| Web 版で追加したテスト（途中失敗の取り消し・復元前の確認・世代管理・整合性・JSON/CSV の形式） | 14件すべて成功 |
| 画面操作のテスト（Playwright、PC の画面と iPhone 13 の画面サイズ） | 9種類×2＝18件すべて成功 |
| 本物の iPhone（Safari・ホーム画面に追加）での確認 | **未実施** |
| 本物の WebKit（Safari と同じエンジン）でのテスト | **未実施**（作成環境から WebKit をダウンロードできなかったため） |
| Windows で start.bat / test.bat を実行 | **未実施**（作成環境は Linux。同じ Node.js のコマンドは実行済み） |
| GitHub Pages への公開（`.github/workflows/web-pages.yml`） | **未実施** |

上の「成功」は、作成環境（Linux、Node.js 22、Chrome）で実行した結果です。

## 必要なもの

- Windows 10 / 11
- Node.js **22.12 以上**（おすすめは 24 LTS）。入っていなければ PowerShell で：
  ```powershell
  winget install --id OpenJS.NodeJS.LTS -e --source winget
  ```
  入れたあと、新しいコマンドプロンプトを開き直してください。
- 有料のサービス・アカウントは不要です。

## 使い方（Windows）

`web` フォルダの中のファイルをダブルクリックするだけです。初回だけ、必要なパッケージを自動で入れます（数分かかります）。

| ファイル | すること |
| --- | --- |
| `start.bat` | アプリを起動して、ブラウザで http://localhost:5173/ を開く。止めるときは Ctrl+C |
| `build.bat` | 公開用にビルドして（`dist` フォルダ）、http://localhost:4173/ で確認する |
| `test.bat` | 単体テストを実行して、結果を `TestResults\web-test-日時.txt` に保存する |
| `test.bat e2e` | 画面操作のテストも実行する（初回だけテスト用のブラウザ Chromium を Playwright の公式配布から入れる） |

コマンドで行う場合：

```powershell
cd web
npm ci            # 初回だけ
npm run dev       # 開発用に起動
npm run build     # 公開用にビルド（dist）
npm run test:report      # 単体テスト＋結果ファイル
npm run test:all         # 単体テスト＋画面操作のテスト
```

## iPhone で使う

Web 版はインターネット上のどこかに置いて、iPhone の Safari で開きます。データは iPhone の中に保存され、置き場所のサーバーには送られません。

### A. GitHub Pages に置く（おすすめ・無料）

1. このリポジトリを GitHub に push する（公開リポジトリなら GitHub Pages は無料。非公開リポジトリでは有料プランが必要）
2. GitHub のリポジトリ → Settings → Pages → Source を「GitHub Actions」にする
3. Actions → 「Web app (tests → GitHub Pages)」→ Run workflow（テストが通ったときだけ公開されます）
4. 表示された URL（`https://<ユーザー名>.github.io/<リポジトリ名>/`）を iPhone の Safari で開く
5. 共有ボタン →「ホーム画面に追加」

公開されるのはアプリのプログラムだけです。コレクションのデータは各自のブラウザの中にあり、公開されません。

### B. 同じ Wi-Fi の PC から開く（試すとき）

`start.bat` を実行すると、画面に `Network: http://192.168.x.x:5173/` のような行が出ます。iPhone の Safari でその URL を開くと使えます。
ただし、この方法ではホーム画面に追加してもオフラインでは動きません（Service Worker は https か localhost でしか動かないため）。日常的に使うなら A にしてください。

### ホーム画面に追加すると

- アドレスバーのない全画面で、アプリのように起動します
- オフラインでも、商品登録・所有・欲しい・バックアップなどが使えます（商品画像と、他サイトの検索リンクは通信が必要）
- Safari は、ホーム画面に追加していないサイトのデータを、しばらく使わないと消すことがあります。必ずホーム画面に追加して使ってください

## iPhone アプリ版からデータを移す

1. iPhone アプリの「設定 → 全データをバックアップ（JSON）」で書き出す
2. Web 版の「SETTINGS → バックアップから復元…」でそのファイルを選ぶ
3. 追加される件数・飛ばされる件数を確認してから「復元する」

復元は追加だけで、いまあるデータは消えません。Web 版で書き出したバックアップも、iPhone アプリ版で読めます（iPhone 版のテスト `WebCompatibilityTests` で確認できます。`windows-test.bat` で実行）。

## バックアップと復元

- **JSON バックアップ**：SETTINGS →「全データをバックアップ（JSON）」。iPhone・iPad では共有シートから「ファイルに保存」できます
- **復元**：ファイルを選ぶと、形式・バージョン・中身を確かめてから、追加・既存・紐付けできない件数を表示します。「復元する」を押すまでデータは変わりません。復元の途中で失敗した場合は、すべて取り消して元のままにします
- **世代バックアップ**：アプリの更新時・復元の前・CSV 取り込みの前に、その時点の全データをブラウザの中に自動で保存します（新しい順に10世代）。SETTINGS から書き出し・復元できます
- **CSV**：商品カタログの取り込み（UTF-8 / Shift_JIS、取り込む前に確認画面あり）、商品カタログ・購入履歴・売却履歴の書き出し（Excel で文字化けしないよう BOM 付き UTF-8）

データはそのブラウザの中にだけあります。ほかの端末やブラウザとは同期しません。ブラウザの「サイトデータを削除」をすると消えるので、定期的に JSON バックアップを書き出して、iCloud Drive や PC に保存してください。

## 画面

| 画面 | スマホ | PC（幅 960px 以上） |
| --- | --- | --- |
| 全体 | 下のタブ | 左のメニュー |
| HOME | 1列 | 2列（所有率と数字を横並び） |
| CATALOG | 一覧 → 詳細へ移動 | 左に一覧、右に詳細（幅 1100px 以上） |
| 商品詳細 | 1列 | 画像と情報を左右に |
| COLLECTION | 上に切り替えとメーカー | 左に切り替えとメーカー、右に一覧 |
| MARKET | 1列 | 2列、売却履歴は表 |

## 構成

| 場所 | 内容 |
| --- | --- |
| `src/core` | 共通ロジック（iPhone 版 MiniGTCore を1対1で移植。画面・保存場所に依存しない） |
| `src/data` | IndexedDB（Dexie）への読み書き。iPhone 版の CatalogRepository・CollectionRepository・BackupService に相当 |
| `src/pages`・`src/ui` | 画面（React） |
| `src/market/providers.ts` | 価格の取得先の一覧と、将来の連携の入口（いまはどれも接続していない） |
| `src/sw-template.js` | オフライン用の Service Worker（ビルド時にファイル一覧が入る） |
| `tests/core` | 共通ロジックのテスト（Swift 版と同じテスト名・期待値） |
| `tests/data` | データ保存のテスト（SwiftData 版の18件＋Web 版の追加分） |
| `e2e` | 画面操作のテスト（Playwright） |
| `tests/swift-test-names.json` | iPhone 版のテスト名の一覧（引き継ぎ漏れの確認に使う） |

## 将来バックエンドを使う場合

初期版はバックエンドなし（端末内だけ）で動きます。アカウント・同期・価格取得を足すときは、次の分け方にします。

- **静的ホスティング（いま）**：GitHub Pages などにビルド結果（`dist`）を置くだけ。秘密の値は一切持たない
- **バックエンド（将来）**：例えば Supabase。設計案と、他人のデータを読めないようにする設定（RLS）の確認用 SQL が `../backend` にあります（ローカルの PostgreSQL 16 で確認済み・Supabase では未適用）
  - 価格取得の API キー（楽天・Yahoo!・eBay など）はバックエンドの環境変数に置き、ブラウザには渡さない
  - 所有・購入履歴・欲しい・売却は「本人だけが読める・書ける」行にする
  - 共有するのは商品マスタだけ
- `.env.example` にある値（`VITE_` で始まるもの）はブラウザから見える値です。API キーやパスワードは書かないでください

## 未実装のもの

正直に書いておきます。次の機能は iPhone 版でも未実装で、Web 版でも未実装です。画面にも「未実装」「未取得」と表示し、架空の値は出しません。

- 公式サイトからの新商品の自動取り込み・自動検出
- 店舗の最安値比較・相場（楽天・Yahoo!・eBay・Amazon・メルカリなど）。MARKET には取得先ごとの対応予定と、各サイトの検索ページへのリンクだけがあります
- 価格推移・値下がり通知・新商品通知
- アカウント・クラウド同期・複数端末の同期
