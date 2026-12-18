<#
  MINI GT Collection Pro - Windows テスト実行スクリプト（第2版）
  共通ロジック（MiniGTCore）の Swift Package テストを実行し、結果を画面と TestResults フォルダに出します。

  使い方：windows-test.bat をダブルクリック、または PowerShell で  .\windows-test.ps1
          一部だけ：.\windows-test.ps1 -Filter CSVMatrixTests
  このスクリプトは何もダウンロード・インストールしません。Swift がなければ公式の案内を表示して終わります。
  Mac / Linux では mac-test.sh が同じ形式の結果を出します。
#>
param(
    [string]$Filter = ""
)

Set-StrictMode -Version 2.0
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$Root         = Split-Path -Parent $MyInvocation.MyCommand.Path
$PackageDir   = Join-Path $Root 'MiniGTCore'
$ResultsDir   = Join-Path $Root 'TestResults'
$MacTestFile  = Join-Path $Root 'Tests\RepositoryTests.swift'
$BaselineFile = Join-Path $PackageDir 'Tests\baseline-tests.txt'
$ExpectedDigest = '931b7e4560663371'
$MinSwift     = [version]'5.10'
$Started      = Get-Date
$Stamp        = $Started.ToString('yyyyMMdd-HHmmss')
$ResultFile   = Join-Path $ResultsDir ("windows-test-$Stamp.txt")

function Write-Section([string]$text) {
    Write-Host ""
    Write-Host ("=" * 70) -ForegroundColor DarkGray
    Write-Host $text -ForegroundColor Cyan
    Write-Host ("=" * 70) -ForegroundColor DarkGray
}

function Show-InstallHelp([string]$reason) {
    Write-Section "Swift の準備が必要です"
    Write-Host $reason -ForegroundColor Yellow
    Write-Host ""
    Write-Host "必要なもの：Swift $MinSwift 以上（最新の Swift 6 系を推奨）、Visual Studio 2022 の C++ ツールと Windows SDK、Git"
    Write-Host "公式の案内：https://www.swift.org/install/windows/"
    Write-Host ""
    Write-Host "公式ページにある WinGet での手順（管理者の PowerShell で実行）："
    Write-Host '  1) winget install --id Microsoft.VisualStudio.2022.Community --exact --force --custom "--add Microsoft.VisualStudio.Component.Windows11SDK.22621 --add Microsoft.VisualStudio.Component.VC.Tools.x86.x64" --source winget'
    Write-Host '  2) winget install --id Swift.Toolchain -e --source winget'
    Write-Host ""
    Write-Host "インストール後は、PowerShell（またはこの画面）を開き直してから、もう一度実行してください。"
    Write-Host "このスクリプトは自動でダウンロード・インストールを行いません。"
}

# ---- 1. Swift の確認 ------------------------------------------------------
Write-Section "MINI GT Collection Pro - Windows テスト"
Write-Host ("実行日時：" + $Started.ToString('yyyy-MM-dd HH:mm:ss'))

if (-not (Test-Path (Join-Path $PackageDir 'Package.swift'))) {
    Write-Host "MiniGTCore\Package.swift が見つかりません。このスクリプトはプロジェクトの一番上のフォルダに置いて実行してください。" -ForegroundColor Red
    exit 2
}

$swiftCmd = Get-Command swift -ErrorAction SilentlyContinue
if ($null -eq $swiftCmd) {
    Show-InstallHelp "swift コマンドが見つかりませんでした。"
    exit 2
}

$prevPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$swiftVersionText = ((& swift --version 2>&1) | ForEach-Object { "$_" }) -join "`n"
$ErrorActionPreference = $prevPref

$swiftVersion = $null
if ($swiftVersionText -match 'Swift version (\d+\.\d+(\.\d+)?)') { $swiftVersion = [version]$Matches[1] }
if ($null -eq $swiftVersion) {
    Show-InstallHelp ("Swift のバージョンを読み取れませんでした：`n" + $swiftVersionText)
    exit 2
}
if ($swiftVersion -lt $MinSwift) {
    Show-InstallHelp ("Swift $swiftVersion が入っていますが、$MinSwift 以上が必要です。")
    exit 2
}
Write-Host ("Swift：" + ($swiftVersionText -split "`n")[0])

$osText = ""
try { $osText = (Get-CimInstance Win32_OperatingSystem).Caption + " (" + [Environment]::OSVersion.Version.ToString() + ")" } catch { $osText = [Environment]::OSVersion.VersionString }
Write-Host ("OS：" + $osText)

# ---- 2. テスト実行 --------------------------------------------------------
Write-Section "swift test を実行しています（初回はビルドに数分かかります）"
$swiftArgs = @('test')
if ($Filter -ne "") { $swiftArgs += @('--filter', $Filter) }

# PowerShell 5.1 は、外部コマンドのエラー出力を ErrorRecord として渡してくる。
# そのまま文字列にすると空行が "System.Management.Automation.RemoteException" になるので、元の文字列を取り出す。
function Convert-OutputLine($item) {
    if ($item -is [System.Management.Automation.ErrorRecord]) {
        $text = $item.Exception.Message
        if ($null -eq $text) { $text = "" }
        if ($text -eq 'System.Management.Automation.RemoteException' -or $text -match '^Exception of type .*RemoteException') { $text = "" }
        return $text
    }
    return "$item"
}

$lines = New-Object System.Collections.Generic.List[string]
$exitCode = $null
Push-Location $PackageDir
$ErrorActionPreference = 'Continue'
try {
    & swift @swiftArgs 2>&1 | ForEach-Object {
        $s = Convert-OutputLine $_
        $lines.Add($s)
        Write-Host $s
    }
    $exitCode = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $prevPref
    Pop-Location
}
if ($null -eq $exitCode) { $exitCode = 1 }

# ---- 3. 結果の読み取り ----------------------------------------------------
# XCTest の出力例
#   Windows/Linux : Test Case 'LogicTests.testX' passed (0.001 seconds)
#   macOS         : Test Case '-[MiniGTCoreTests.LogicTests testX]' passed (0.001 seconds).
#   失敗          : C:\...\LogicTests.swift:12: error: LogicTests.testX : XCTAssertEqual failed: ...
#   スキップ      : C:\...\CoreRulesTests.swift:30: LogicTests.testX : Test skipped - 理由
function Normalize-TestName([string]$name) {
    $n = $name.Trim()
    if ($n.StartsWith('-[')) { $n = $n.Substring(2) }
    $n = $n.TrimEnd(']')
    $n = $n -replace '^[A-Za-z0-9_]+Tests\.(?=[A-Za-z0-9_]+[ .]test)', ''
    return ($n -replace ' ', '.')
}

$results  = [ordered]@{}   # テスト名 -> passed / failed / skipped
$failures = New-Object System.Collections.Generic.List[object]
$skips    = New-Object System.Collections.Generic.List[object]
$buildErrors = New-Object System.Collections.Generic.List[string]
$ownWarnings = New-Object System.Collections.Generic.List[string]
$toolchainWarnings = 0
$executedLine = ""
$goldenDigest = ""
$swiftTestingLine = ""

foreach ($line in $lines) {
    if ($line -match "^Test Case '(?<name>.+?)' (?<status>passed|failed|skipped) \(") {
        $results[(Normalize-TestName $Matches['name'])] = $Matches['status']
        continue
    }
    if ($line -match '^(?<loc>.+?:\d+): error: (?<name>[^\s:]+(?: [^\s:\]]+\])?) : (?<msg>.*)$') {
        $failures.Add([pscustomobject]@{ Name = (Normalize-TestName $Matches['name']); Location = $Matches['loc']; Message = $Matches['msg'] })
        continue
    }
    if ($line -match '^(?<loc>.+?:\d+): (?<name>[^\s:]+(?: [^\s:\]]+\])?) : Test skipped(?: - (?<msg>.*))?$') {
        $msg = ""
        if ($Matches.ContainsKey('msg')) { $msg = $Matches['msg'] }
        $skips.Add([pscustomobject]@{ Name = (Normalize-TestName $Matches['name']); Location = $Matches['loc']; Message = $msg })
        continue
    }
    if ($line -match '^GOLDEN-DIGEST: (?<d>[0-9a-f]{16})') { $goldenDigest = $Matches['d']; continue }
    if ($line -match 'Executed \d+ tests?, with') { $executedLine = $line.Trim() }
    if ($line -match 'Test run with \d+ tests?') { $swiftTestingLine = $line.Trim() }
    if ($line -match "warning: reference to type 'wchar_t' broken by a context change") { $toolchainWarnings++; continue }
    if ($line -match '[\\/]MiniGTCore[\\/](Sources|Tests)[\\/].+: warning: ') { $ownWarnings.Add($line.Trim()) }
    if ($line -match '(^|\s)error:' -and $line -notmatch ': error: .+ : ') { $buildErrors.Add($line) }
}

function Count-Status($names, [string]$status) {
    return @($names | Where-Object { $results.Contains($_) -and $results[$_] -eq $status }).Count
}

$allNames = @($results.Keys)
$passed  = Count-Status $allNames 'passed'
$failed  = Count-Status $allNames 'failed'
$skipped = Count-Status $allNames 'skipped'
$total   = $results.Count

# 既存（第1版の 82 件）と追加の区別
$baseline = @()
if (Test-Path $BaselineFile) {
    $baseline = @(Get-Content -Path $BaselineFile -Encoding UTF8 | Where-Object { $_ -ne "" -and -not $_.StartsWith('#') } | ForEach-Object { $_.Trim() })
}
$baselineRun   = @($baseline | Where-Object { $results.Contains($_) })
$baselineNotRun = @($baseline | Where-Object { -not $results.Contains($_) })
$addedNames    = @($allNames | Where-Object { $baseline -notcontains $_ })

$macOnly = 0
if (Test-Path $MacTestFile) {
    $macOnly = @(Select-String -Path $MacTestFile -Pattern '^\s*func test' -Encoding UTF8).Count
}

$status = "成功"
if ($total -eq 0) { $status = "テストを実行できませんでした（ビルド失敗の可能性）" }
elseif ($failed -gt 0 -or $exitCode -ne 0) { $status = "失敗あり" }
elseif ($Filter -eq "" -and $baselineNotRun.Count -gt 0) { $status = "既存テストの一部が実行されていません" }

$goldenText = "出力なし（CrossPlatformGoldenTests が実行されていない）"
if ($goldenDigest -ne "") {
    if ($goldenDigest -eq $ExpectedDigest) { $goldenText = "$goldenDigest（期待値と一致。Mac の結果と同じ値なら、同じ入力で同じ結果）" }
    else { $goldenText = "$goldenDigest（期待値 $ExpectedDigest と不一致）" }
}

# ---- 4. 報告 --------------------------------------------------------------
$report = New-Object System.Collections.Generic.List[string]
$report.Add("MINI GT Collection Pro - Windows テスト結果")
$report.Add("実行日時      : " + $Started.ToString('yyyy-MM-dd HH:mm:ss') + "（所要 " + [int]((Get-Date) - $Started).TotalSeconds + " 秒）")
$report.Add("Swift         : " + ($swiftVersionText -split "`n")[0])
$report.Add("OS            : " + $osText)
$report.Add("対象          : MiniGTCore（共通ロジック。iPhone アプリと同じソース）")
if ($Filter -ne "") { $report.Add("絞り込み      : " + $Filter + "（一部だけの実行）") }
$report.Add("終了コード    : " + $exitCode)
$report.Add("")
$report.Add("判定          : " + $status)
$report.Add("成功          : " + $passed)
$report.Add("失敗          : " + $failed)
$report.Add("スキップ      : " + $skipped + "（成功には数えていません）")
$report.Add("合計          : " + $total)
if ($executedLine -ne "") { $report.Add("XCTest の集計 : " + $executedLine) }
$report.Add("")
$report.Add("内訳")
$report.Add("  既存（第1版の " + $baseline.Count + " 件）: 実行 " + $baselineRun.Count + " / 成功 " + (Count-Status $baselineRun 'passed') + " / 失敗 " + (Count-Status $baselineRun 'failed') + " / スキップ " + (Count-Status $baselineRun 'skipped') + " / 実行されず " + $baselineNotRun.Count)
$report.Add("  追加（第2版）        : 実行 " + $addedNames.Count + " / 成功 " + (Count-Status $addedNames 'passed') + " / 失敗 " + (Count-Status $addedNames 'failed') + " / スキップ " + (Count-Status $addedNames 'skipped'))
$report.Add("  Mac専用（未実施）    : " + $macOnly + " 件（Tests\RepositoryTests.swift。SwiftData が必要。成功には数えていません）")
$report.Add("")
$report.Add("OS間一致の確認値 : " + $goldenText)
$report.Add("ツールチェーン由来の警告 : " + $toolchainWarnings + " 件（Windows SDK の wchar_t に関する警告。MiniGTCore のコードへの警告ではありません）")
$report.Add("MiniGTCore のコードへの警告 : " + $ownWarnings.Count + " 件")
if ($swiftTestingLine -ne "") { $report.Add("swift-testing : " + $swiftTestingLine + "（このプロジェクトは XCTest だけを使っています）") }
$report.Add("")

if ($failures.Count -gt 0) {
    $report.Add("---- 失敗の詳細 ----")
    foreach ($f in $failures) {
        $report.Add("テスト : " + $f.Name)
        $report.Add("理由   : " + $f.Message)
        $report.Add("場所   : " + $f.Location)
        $report.Add("")
    }
}
if ($skips.Count -gt 0) {
    $report.Add("---- スキップの理由 ----")
    foreach ($s in $skips) { $report.Add($s.Name + " : " + $s.Message + "（" + $s.Location + "）") }
    $report.Add("")
}
if ($baselineNotRun.Count -gt 0) {
    $report.Add("---- 実行されなかった既存テスト ----")
    foreach ($n in $baselineNotRun) { $report.Add($n) }
    $report.Add("")
}
if ($ownWarnings.Count -gt 0) {
    $report.Add("---- MiniGTCore のコードへの警告 ----")
    foreach ($w in $ownWarnings) { $report.Add($w) }
    $report.Add("")
}
if ($total -eq 0 -and $buildErrors.Count -gt 0) {
    $report.Add("---- ビルドエラー ----")
    foreach ($b in $buildErrors) { $report.Add($b) }
    $report.Add("")
}
$report.Add("---- テスト一覧（既存 / 追加） ----")
foreach ($name in $results.Keys) {
    $label = switch ($results[$name]) { 'passed' { '[成功]    ' } 'failed' { '[失敗]    ' } default { '[スキップ]' } }
    $kind = '追加'
    if ($baseline -contains $name) { $kind = '既存' }
    $report.Add($label + " " + $kind + " " + $name)
}
$report.Add("")
$report.Add("---- swift test の全出力 ----")
foreach ($l in $lines) { $report.Add($l) }

if (-not (Test-Path $ResultsDir)) { New-Item -ItemType Directory -Path $ResultsDir | Out-Null }
$utf8Bom = New-Object System.Text.UTF8Encoding($true)
[System.IO.File]::WriteAllLines($ResultFile, $report.ToArray(), $utf8Bom)

Write-Section "結果"
$color = 'Green'
if ($status -ne "成功") { $color = 'Red' }
Write-Host ("判定：" + $status) -ForegroundColor $color
Write-Host ("成功 " + $passed + " / 失敗 " + $failed + " / スキップ " + $skipped + " / 合計 " + $total)
Write-Host ("  既存 " + $baselineRun.Count + " 件（実行されず " + $baselineNotRun.Count + "）、追加 " + $addedNames.Count + " 件、Mac専用で未実施 " + $macOnly + " 件")
Write-Host ("OS間一致の確認値：" + $goldenText)
foreach ($f in $failures) {
    Write-Host ""
    Write-Host ("[失敗] " + $f.Name) -ForegroundColor Red
    Write-Host ("  理由：" + $f.Message)
    Write-Host ("  場所：" + $f.Location)
}
foreach ($s in $skips) { Write-Host ("[スキップ] " + $s.Name + " : " + $s.Message) -ForegroundColor Yellow }
if ($total -eq 0) {
    Write-Host "テストが1件も実行されませんでした。上のビルドエラーを確認してください。" -ForegroundColor Red
}
Write-Host ""
Write-Host ("結果ファイル：" + $ResultFile)

if ($status -eq "成功") { exit 0 } else { exit 1 }
