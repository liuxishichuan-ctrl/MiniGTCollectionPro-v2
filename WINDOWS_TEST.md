# Windows でのテスト

iPhone アプリのうち、画面とデータベース（SwiftUI・SwiftData）に関係しない計算や判定は、
`MiniGTCore` という Swift Package に分けてあります。iPhone アプリもこのパッケージの同じコードを使っているので、
Windows でこのテストが通れば、アプリ内の同じ処理も同じ結果になります。Windows 用の別の実装はありません。

## 状態（2026-12-19）

| 回 | 環境 | 結果 |
| --- | --- | --- |
| 第1版 | Windows 11 Home、Swift 6.4.4 | 82件中 81件成功・1件失敗。失敗は `CSVFileTests.testDateIsJapanTime` |
| 第2版 | Windows 11 Home、Swift 6.4.4 | 123件中 122件成功・1件失敗。失敗は `FileSystemTests.testLongPathOver260Characters` |
| 第3版 | Windows 11 Home、Swift 6.4.4 | **124件すべて成功**（既存82・追加42、失敗0・スキップ0）。OS間一致の確認値 `931b7e4560663371` は期待値と一致 |

第1版の失敗は、Windows の DateFormatter が `2026/12/19` を `yyyy-MM-dd` の日付として受け付けてしまうことが原因でした。
同じ入力で iPhone と Windows の結果が変わる問題だったので、日付の読み取りを DateFormatter を使わない方式に変えました（テストは変えていません）。

第2版の失敗は、スナップショットの世代管理が、フォルダかどうかを `resourceValues(.isDirectoryKey)` で判定していたことが原因でした。
Windows では 260 文字を超えるパスでこの判定が読めず、古い世代が1つも消えないまま、エラーにもなっていませんでした。
判定に頼らず、FileSnapshot が付けた名前の形（`yyyyMMddTHHmmss_ラベル`）で対象を選ぶ方式に変えました。
同じ名前の形でも中身がファイルだと分かるものは消しません。スナップショット以外のフォルダやファイルには触りません（追加テストで確認）。

## 必要なもの

| もの | 内容 |
| --- | --- |
| Windows 11 | |
| Swift 5.10 以上 | 最新の Swift 6 系を推奨。公式：https://www.swift.org/install/windows/ |
| Visual Studio 2022 の C++ ツールと Windows SDK | Swift の公式手順で一緒に入れる |
| PowerShell | Windows に最初から入っているもの（5.1）で動きます |
| Git | ソースを取得する場合 |

### Swift のインストール（公式の WinGet 手順）

管理者として PowerShell を開き、次の2つを順に実行します（swift.org の Windows 向けページに載っている手順です）。

```powershell
winget install --id Microsoft.VisualStudio.2022.Community --exact --force --custom "--add Microsoft.VisualStudio.Component.Windows11SDK.22621 --add Microsoft.VisualStudio.Component.VC.Tools.x86.x64" --source winget
winget install --id Swift.Toolchain -e --source winget
```

終わったら PowerShell を開き直し、`swift --version` でバージョンが出ることを確認します。
テスト用のスクリプトは、何もダウンロード・インストールしません。Swift が見つからないときは、この案内を表示して終わります。

## 実行のしかた

1. zip を展開します（例：`C:\dev\MiniGTCollectionPro`）。
2. フォルダの中の **`windows-test.bat` をダブルクリック**します。
   - PowerShell から実行する場合：`cd C:\dev\MiniGTCollectionPro` のあと `.\windows-test.ps1`
   - 一部のテストだけ実行する場合：`.\windows-test.ps1 -Filter CSVFileTests`
3. 初回はビルドに数分かかります。終わると結果が表示され、ウィンドウはキー入力まで開いたままになります。

`windows-test.bat` は、このスクリプトに限って PowerShell の実行ポリシーを一時的に回避（`-ExecutionPolicy Bypass`）して起動します。
システムの設定は変えません。インターネットから取得した zip で「ブロック」と出る場合は、
zip のプロパティで「許可する」にチェックしてから展開してください。

## 結果の見方

画面と `TestResults\windows-test-YYYYMMDD-HHMMSS.txt` に、次の内容が出ます。

- 実行日時・Swift のバージョン・OS
- 判定（成功／失敗あり／テストを実行できなかった）
- 成功・失敗・スキップの件数と合計
- 失敗したテストの名前・理由・場所（ファイル名と行番号）
- スキップしたテストと理由
- ビルドに失敗した場合はビルドエラー
- テスト一覧と、`swift test` の出力全部

失敗があっても隠さずすべて出します。終了コードは、成功なら 0、失敗があれば 1、Swift の準備ができていなければ 2 です。

### テスト数の内訳

結果には、次の3つを分けて表示します。

- **既存**：第1版の 82 件（`MiniGTCore/Tests/baseline-tests.txt` に名前を記録）。1件でも実行されなければ「既存テストの一部が実行されていません」と表示します
- **追加**：第2版で足した 41 件と第3版の 1 件
- **Mac専用**：`Tests/RepositoryTests.swift` の 18 件。Windows では実行せず、成功にも数えません

### OS間の一致の確認

`CrossPlatformGoldenTests` は、決まった入力の計算結果を決まった期待値と比べ、確認値（`GOLDEN-DIGEST`）を出します。
Windows と Mac の結果ファイルで「OS間一致の確認値」が同じ `931b7e4560663371` になり、どちらもテストが通っていれば、
同じ入力に対して同じ結果になっています。

### Mac・Linux で同じテストを実行する

`./mac-test.sh` で、同じ形式の結果が `TestResults/mac-test-YYYYMMDD-HHMMSS.txt`（Linux では `linux-test-…`）に出ます。

### スキップされる可能性があるテスト（成功には数えません）

- `CSVFileTests.testDecodeShiftJISData`・`CSVMatrixTests.testShiftJISFileWithCRLF`：その環境の Foundation が Shift_JIS の変換に対応していない場合。
  第1版の Windows 実行では Shift_JIS の変換は成功しています
- `FileSystemTests.testLongPathOver260Characters`：260 文字を超えるパスを作れない場合（Windows の長いパスの設定が無効なときなど）

### 表示上の注意

- Windows SDK の `wchar_t` に関する警告（ツールチェーン由来）は、件数だけを結果に出します。全文は「swift test の全出力」に残ります
- 第1版のスクリプトでは、エラー出力の空行が `System.Management.Automation.RemoteException` と表示されていました。第2版で直しました

## Windows で検証している範囲（MiniGTCore）

| 分類 | 内容 |
| --- | --- |
| 商品識別 | 大文字化、ハイフン・空白・全角の正規化、完全一致・前方一致・部分一致・数字だけの検索、JAN の検証と重複の検出、-L / -R の別商品判定 |
| 登録の判定 | 商品番号の重複拒否、JAN 重複時の仮登録、修正時に自分自身を重複と見なさないこと、正式登録の条件 |
| コレクション | 所有台数、所有種類数、複数台所有、売却済みを除く集計、シリーズ別、LBWK、暫定表示、統合前後の集計 |
| 価格比較 | 送料不明・在庫切れ・在庫未確認・販売終了・古い価格・照合未確定の除外、通貨と為替、購入総額、最安値の決定 |
| 売却 | 利益（手数料・送料）、売却取消、同じ個体への有効な売却の重複防止、売却済み個体の所有数 |
| ファイル処理 | JSON バックアップの生成・読み込み・旧形式の読み込み・不正な JSON・空・必須項目の欠けの検出、復元の計画と適用（上書きしない・重複・統合済み ID・売却済み/取消済み・二重計上の防止・途中のエラーで何も変わらないこと・前後の件数）、CSV（UTF-8 / BOM / Shift_JIS / UTF-16 の拒否、CRLF / LF / CR、日本語・英語、カンマ・引用符・空欄、不正な JAN、重複行）、スナップショットのコピーと5世代の削除 |
| パス | 英数字・空白入り・日本語入り・260文字超のフォルダで、CSV の読み書き、バックアップの書き出しと復元、スナップショット |
| 検索の表記揺れ | 大小文字、全角/半角、ハイフン・空白の有無、半角カナ、ひらがな/カタカナ、前方・部分一致、数字のみ、-L/-R、JAN 重複 |
| OS間の一致 | 決まった入力の結果を期待値と比べ、確認値を出す |

## Windows では実行しないもの（Mac 専用）

`Tests\RepositoryTests.swift` の 18 件は SwiftData が必要なため、Mac の Xcode でだけ実行します。
Windows のスクリプトは、この件数を「Mac専用（未実施）」として表示し、成功には数えません。

Mac で確認する項目は README.md の「Mac で最後に確認すること」にまとめています。

## 復元のロールバックについて

復元の「何を足して何を飛ばすか」は、データに触る前に `RestorePlanner` がすべて決めます。
適用の順番と「途中で失敗したら全部取り消す」動きは `RestoreRunner` にあり、iPhone アプリも同じものを使います。
Windows では、メモリ上の復元先（テスト用）で、途中や確定時に失敗させても既存データの件数と中身が変わらないことを確かめます。
SwiftData の `ModelContext.rollback` が実際に元に戻すかどうかは、Mac の `RepositoryTests` でだけ確かめられます。

## OS に依存する処理

`MiniGTCore/Sources/MiniGTCore/Platform/` に分けています。計算や判定のロジックは OS で分岐しません。

| ファイル | OS に依存する理由 |
| --- | --- |
| `TextDecoding.swift` | Shift_JIS の変換を Foundation に頼るため（対応していない環境では理由付きで失敗を返す） |
| `FileSnapshot.swift` | ファイルとフォルダの操作。パスの組み立ては OS に依存しない書き方にしている |

日付の読み書き・全角半角の変換・表記揺れの吸収は、OS ごとの差が出ないよう Foundation の変換機能を使わずに実装しています。

## CI の制限

`.github/workflows/core-tests.yml` に、GitHub Actions で Windows と Linux のテストを実行する設定を入れてあります。
ただし一度も実行して確認していないため、**手動実行（Actions タブの「Run workflow」）だけ**にしています。
次のような理由で失敗する可能性があります。

- GitHub の Windows ランナーに `winget` がない、または Swift のインストールが失敗する
- インストール後に `swift` コマンドの場所が PATH に入らない
- ランナーの Visual Studio の構成が Swift の要件と合わない

初回の実行が通ったら、`on:` に `push` を足して自動実行にしてください。通らない場合は、
ローカルの `windows-test.bat` の結果を正としてください。CI が失敗しているのに成功とは扱いません。

## 第4版（Web 版との互換テストを追加、2026-12-19）

`MiniGTCore/Tests/MiniGTCoreTests/WebCompatibilityTests.swift` を1件追加しました（合計125件：既存82・追加43）。
Web 版（`web/`）が書き出した JSON バックアップを、iPhone 版の読み込み・復元の処理で読めるかを確かめます。
**まだ実行していません。** `windows-test.bat` をもう一度実行すると、追加の1件として数えられます。
