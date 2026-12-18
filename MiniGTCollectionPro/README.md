# MINI GT Collection Pro（Phase 1）

MINI GT 1/64 専用の個人用コレクション管理アプリ（iPhone / SwiftUI / SwiftData / iOS 17 以上）。

## 状態

- **Web 版（`web/`）を追加しました（2026-12-19）。** iPhone・iPad・Windows のブラウザで動き、Mac・Xcode・署名・Sideloadly は不要です。
  iPhone アプリ版と同じ機能・JSON バックアップ・CSV を引き継いでいます。手順は `web/README.md`、移行の記録は `web/MIGRATION_WEB.md`。
- iPhone アプリ版（このフォルダの `Sources`）は残してあります。**iOS アプリはまだ一度もビルドしていません**（作成環境に Xcode がないため）。
- 共通ロジック `MiniGTCore` のテストは、2026-12-19 に Windows 11 + Swift 6.4.4 で124件すべて成功しています（`WINDOWS_TEST.md`）。
  その後、Web 版が書いた JSON を読めるかを確かめるテストを1件追加しました（`WebCompatibilityTests`、合計125件）。**この1件はまだ実行していません。**
- GitHub Actions の macOS ランナーでテスト・ビルド・IPA 作成を行うワークフロー（`.github/workflows/ios-build.yml`）は**まだ一度も実行していません**。
- 外部サイトからのデータ取得（公式・店舗・市場価格）は未実装です。画面にもそう表示しています。

## Windows だけで iPhone に入れる（Mac なし）

Mac を使わずに、次の流れで進めます。

```
Windows で編集・テスト → GitHub に push → Actions で「Run workflow」
  → macOS ランナー：テスト 125 件 → テスト 18 件 → Release ビルド → 署名なし IPA → 検査
  → Windows で IPA をダウンロード → Sideloadly が無料 Apple ID で署名して iPhone に入れる
```

### 1. 最初に1回だけ

1. **バンドルID を自分専用にする**（いちばん大事）
   `project.yml` の `com.yourname` を、ほかの人と重ならない自分の名前に変えます（2か所。例：`com.taro-yamada.minigt`）。
   - 無料の Apple ID では、ほかの人が先に使っているバンドルID では署名できないことがあります。
   - **最初にインストールした後は変えないでください。** 変えると iPhone では別のアプリとして扱われ、それまでのデータは新しいアプリに引き継がれません。
2. **GitHub にリポジトリを作る**（GitHub の無料アカウントで可）
   - 非公開（Private）：無料枠は月 2,000 分ですが、macOS は 10 倍で数えるため、実際に使えるのは macOS で約 200 分。1回 15〜25 分の見込みなので、月 8〜13 回ほど。
   - 公開（Public）：標準のランナーは無料・時間無制限。ただしソースコードが誰でも見られます（このリポジトリに秘密の情報は入っていません）。
3. **Windows から push する**。Git は公式の WinGet パッケージで入れます。
   ```powershell
   winget install --id Git.Git -e --source winget
   # 新しい PowerShell を開いて
   cd C:\作業場所\MiniGTCollectionPro
   git init -b main
   git add .
   git commit -m "Phase 1"
   git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
   git push -u origin main
   ```
   初回の push で GitHub へのサインイン画面が開きます。`.gitattributes` で改行コードを固定しているので、Windows から push しても macOS で動きます。
4. **Windows に入れるもの**
   - iTunes と iCloud：**Apple の Web サイトから**入れる（Microsoft Store 版では Sideloadly が iPhone とやり取りできません）
   - Sideloadly：公式サイト https://sideloadly.io から
5. **iPhone の準備**：設定 → プライバシーとセキュリティ → デベロッパモード をオンにして再起動（iOS 16 以降で必要）

### 2. ビルドする（毎回）

1. GitHub のリポジトリ → **Actions** → 左の **iOS build (tests → IPA)** → **Run workflow** → **Run workflow**
   - 「テストを実行する」は普段はオンのまま。外すと IPA だけ作り、テストは「未実施」と記録されます（無料枠の節約用）。
2. 終わったら実行結果の **Summary** に表が出ます。テスト 125 件・18 件・IPA 検査のどれかが「失敗」なら IPA は作られません。
3. 同じ画面下の **Artifacts** から `MiniGTCollectionPro-ipa-run<番号>` をダウンロードして展開すると、`.ipa` が出てきます。
   - 保存期間は7日です。必要なら自分の PC に残しておいてください。
   - `SHA256.txt` の値と、PowerShell の `Get-FileHash <ファイル名>.ipa` の値が同じなら、途中で壊れていません。
4. 失敗したときは `logs-run<番号>`（ログとテスト結果）をダウンロードして、中の `logs/*.log` の `error:` の行を共有してください。

### 3. iPhone に入れる（Sideloadly）

1. iPhone を USB で Windows につなぎ、iPhone に「このコンピュータを信頼しますか」が出たら信頼する
2. Sideloadly を開き、IPA 欄に `.ipa` をドラッグ、Apple account 欄に Apple ID を入れて **Start**
3. Apple ID のパスワードと、届いた確認コードを **Sideloadly の画面に**入力する（GitHub には入れません）
4. iPhone で 設定 → 一般 → VPNとデバイス管理 → 自分の Apple ID を「信頼」
5. アプリを開いて動くか確認する（README 末尾の「実機で確認すること」）

### 4. 7日ごとにやること

無料の Apple ID で署名したアプリは7日で開けなくなります。期限が来る前に、または開けなくなったら：

1. （開けるうちに）アプリの設定タブ →「全データをバックアップ（JSON）」で書き出し、ファイル App などに保存しておく
2. Sideloadly で **同じ Apple ID・同じバンドルID の IPA** をもう一度入れる（上書きされます）

アプリ本体を iPhone から**削除しない**でください。削除するとアプリのデータも消えます。
期限切れで開けなくなっても、上書きで入れ直せばデータは残る想定です（一般的な iOS の動作。この端末ではまだ確認していません）。

### 無料で使う場合の制限

| 項目 | 内容 |
| --- | --- |
| 署名の有効期限 | 7日（無料の Apple ID）。有料の Apple Developer Program なら1年 |
| 入れられるアプリの数 | 無料の Apple ID で署名したアプリは1台につき3個まで |
| App ID（バンドルID）の登録 | 7日間で10個まで。バンドルID を何度も変えるとすぐ上限になる |
| 署名する端末 | 無料の Apple ID では自分の端末のみ。人に配ることはできない |
| GitHub Actions | 非公開リポジトリは macOS で月約 200 分。公開リポジトリは無料・無制限 |
| Artifacts の保存 | 7日で自動削除（設定値）。非公開リポジトリは保存容量 500 MB まで |
| 使えない機能 | プッシュ通知・iCloud 同期など、有料登録が必要な機能（このアプリは使っていません） |

### Windows だけでは確認できないこと

- iPhone 実機での動作・表示（Sideloadly で入れた後に自分で確認する）
- Sideloadly が手元の iOS バージョンで動くか（公式サイトに対応バージョンの一覧が見当たらないため）
- GitHub Actions のワークフロー自体（まだ一度も実行していない）

## Mac がある場合のビルド手順（参考）

ここから下は Mac で直接ビルドする場合の手順です。Windows だけで進める場合は上の手順を使ってください。

- Mac と Xcode 15 以上（iOS 17 以上の SDK）。Swift 言語モードは 5（`SWIFT_VERSION = 5.0`）
- 実機に入れる場合は Apple ID（無料でも7日間有効の署名で可。有料の開発者登録なら1年）

### A. XcodeGen を使う（おすすめ）

```sh
brew install xcodegen
cd MiniGTCollectionPro
xcodegen generate          # Config/Info.plist と MiniGTCollectionPro.xcodeproj が作られる
open MiniGTCollectionPro.xcodeproj
```

### B. Xcode で手作業

（MiniGTCore を使うため、手順 3 の後に File → Add Package Dependencies → Add Local… で `MiniGTCore` フォルダを追加し、
アプリのターゲットに `MiniGTCore` ライブラリを追加してください）

1. Xcode → New Project → iOS App（Interface: SwiftUI, Storage: None）、名前は MiniGTCollectionPro
   （テストで `@testable import MiniGTCollectionPro` を使うので、名前は変えない）
2. 自動で作られた `ContentView.swift` と `…App.swift` を削除
3. `Sources` フォルダと `Resources` フォルダをプロジェクトにドラッグ（Copy items if needed、ターゲットはアプリ）
4. Unit Testing Bundle ターゲットを追加し、`Tests` フォルダを入れる（ターゲットはテストだけ）
5. アプリターゲットの Deployment Target を iOS 17.0、Supported Destinations を iPhone のみにする
6. Build Settings の Swift Language Version を Swift 5 にする

### 実機に入れる

1. iPhone を Mac につなぐ → Xcode の実行先に iPhone を選ぶ
2. Signing & Capabilities で自分の Team を選ぶ（Bundle ID は他と重ならない名前に変える）
3. ⌘R。初回は iPhone の 設定 → 一般 → VPNとデバイス管理 で開発元を信頼する

### テスト

Xcode で ⌘U、またはターミナルで：

```sh
xcrun simctl list devices available | grep iPhone   # 入っているシミュレーター名を確認
xcodebuild test -scheme MiniGTCollectionPro -destination 'platform=iOS Simulator,name=<上で確認した名前>'
```

テストは2か所にあります。

| 場所 | 件数 | 実行できる環境 |
| --- | --- | --- |
| `MiniGTCore/Tests/MiniGTCoreTests` | 125（第1版 82 ＋ 第2版以降 42 ＋ Web 版との互換 1） | Windows（`windows-test.bat`）・macOS / Linux（`./mac-test.sh`）・GitHub Actions の `ios-build.yml` |
| `Tests/RepositoryTests.swift` | 18 | macOS の Xcode のみ（SwiftData を使うため）。GitHub Actions の `ios-build.yml` で実行 |

Xcode の ⌘U で動くのは `Tests` の 18 件です。MiniGTCore のテストは、Xcode で `MiniGTCore/Package.swift` を開いて ⌘U、
またはターミナルで `cd MiniGTCore && swift test` で実行します。

### 確認すること（GitHub Actions と実機）

GitHub Actions（`ios-build.yml`）で自動的に確認されるもの：

1. `xcodegen generate` が通り、Swift Package（MiniGTCore）が読み込まれるか
2. `MiniGTCore` のテスト 125 件が macOS でも通り、「OS間一致の確認値」が Windows と同じ `931b7e4560663371` になるか
3. `Tests` の 18 件が iPhone シミュレーターで通るか（SwiftData のモデルと関連、統合時の関連の付け替え、復元のロールバック）
4. iPhone 実機用の Release ビルドが通り、IPA の形・バンドルID・対応 iOS・arm64 が正しいか

iPhone 実機で自分で確認するもの（Sideloadly で入れた後）：

5. iPhone SE などの小さい画面で、ホーム・コレクションのリスト表示・商品詳細が崩れないか
6. カタログのリストで、ハートをタップしたときに詳細画面へ移動せず、欲しいだけが切り替わるか
7. 商品を1件追加 → 所有を記録 → 設定タブの「全データをバックアップ（JSON）」で書き出せるか
8. 7日後に入れ直したとき、データが残っているか
9. データベースの移行：今は SchemaV1 だけなので対象なし。SchemaV2 を作るときに MIGRATION.md の手順で確認する

## 構成

| フォルダ | 内容 |
| --- | --- |
| `Sources/Models` | SwiftData モデル（`SchemaV1`：商品・所有個体・売却・欲しい・検索履歴） |
| `MiniGTCore` | 共通ロジックの Swift Package（Foundation のみ）。商品番号の正規化、検索、登録の判定、収集率、売却・統合のルール、CSV、JSON バックアップの形式と復元の計画、最安値判定、スナップショット |
| `Sources/Data` | SwiftData との読み書き（判定は MiniGTCore を呼ぶ）、起動時スナップショット |
| `Sources/Views` | 5タブの画面と詳細・入力画面 |
| `Sources/Design` | 色・文字・共通部品 |
| `Tests` | SwiftData を使うテスト（macOS の Xcode 専用。GitHub Actions で実行） |
| `windows-test.bat`・`windows-test.ps1`・`WINDOWS_TEST.md` | Windows でのテスト実行 |
| `web/` | Web 版（React・TypeScript・IndexedDB・PWA）。`start.bat`・`build.bat`・`test.bat` |
| `.github/workflows/web-pages.yml` | Web 版のテスト → GitHub Pages に公開（手動実行。未検証） |
| `.github/workflows/ios-build.yml` | macOS ランナーでテスト 125＋18 件 → Release ビルド → 署名なし IPA（手動実行。未検証） |
| `ci/` | 上のワークフローが使うスクリプト（シミュレーターの選択、アプリ側テスト、IPA 作成、IPA 検査とその自己テスト） |
| `.github/workflows/core-tests.yml` | Windows / Linux で MiniGTCore だけをテストする CI（手動実行のみ。未検証） |
| `backend/schema_draft.sql` | バックエンドのスキーマ案（Supabase では未適用。ローカルの PostgreSQL 16 では適用と RLS を確認済み） |
| `backend/rls_check.sql`・`local_supabase_stub.sql` | 上の確認に使ったスクリプト |
| `Resources/catalog_template.csv` | 商品取り込み用 CSV のヘッダー |

データ保護と移行の手順は `MIGRATION.md` を参照。
