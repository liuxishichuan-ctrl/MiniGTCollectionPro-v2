#!/usr/bin/env bash
# MINI GT Collection Pro - SwiftData を使うアプリ側のテスト（Tests/RepositoryTests.swift）を
# iPhone シミュレーターで実行し、TestResults/app-tests-*.txt に結果を書く。
#
# 前提：macOS + Xcode、xcodegen generate 済み（MiniGTCollectionPro.xcodeproj がある）。
# 成功の条件：失敗 0、かつ成功した数が RepositoryTests.swift の test 関数の数（18）とぴったり同じ。
#   実行されなかった・スキップされたテストがあれば成功にしない。
set -u -o pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 2
TEST_FILE="Tests/RepositoryTests.swift"
EXPECTED=$(grep -cE '^\s*func test' "$TEST_FILE")
STAMP="$(date '+%Y%m%d-%H%M%S')"
mkdir -p TestResults logs build
LOG="logs/app-tests.log"
RESULT="TestResults/app-tests-$STAMP.txt"
BUNDLE="build/AppTests.xcresult"
rm -rf "$BUNDLE"

SIM="$(python3 ci/select_simulator.py)" || { echo "iPhone シミュレーターが見つからないため、テストを実行できません"; exit 2; }
UDID="$(printf '%s' "$SIM" | cut -f1)"; SIM_NAME="$(printf '%s' "$SIM" | cut -f2)"; SIM_OS="$(printf '%s' "$SIM" | cut -f3)"
echo "シミュレーター：$SIM_NAME（iOS $SIM_OS） $UDID"

# 並列実行を切る（出力の形をそろえ、件数を正しく数えるため）。シミュレーター用は署名しない。
xcodebuild test \
  -project MiniGTCollectionPro.xcodeproj \
  -scheme MiniGTCollectionPro \
  -destination "id=$UDID" \
  -derivedDataPath build/DerivedData \
  -resultBundlePath "$BUNDLE" \
  -parallel-testing-enabled NO \
  CODE_SIGNING_ALLOWED=NO \
  2>&1 | tee "$LOG"
EXIT_CODE=${PIPESTATUS[0]}

# "Test Case '-[MiniGTCollectionProTests.RepositoryTests testX]' passed (0.01 seconds)." を数える
LIST="$(sed -nE "s/^Test Case '-\[[A-Za-z0-9_]+\.([A-Za-z0-9_]+) ([A-Za-z0-9_]+)\]' (passed|failed|skipped) .*/\1.\2	\3/p" "$LOG" | sort -u)"
cnt() { printf '%s\n' "$LIST" | grep -c "	$1\$" || true; }
PASSED=$(cnt passed); FAILED=$(cnt failed); SKIPPED=$(cnt skipped)
TOTAL=$(printf '%s\n' "$LIST" | grep -c '	' || true)

# xcresult からも件数を読む（読めなければ「読めず」と書く。成功の判定はログの数え方と両方で行う）
XCR="読めず"
XCR_PASSED=""
if [ -d "$BUNDLE" ]; then
  if JSON="$(xcrun xcresulttool get test-results summary --path "$BUNDLE" --format json 2>/dev/null)"; then
    XCR="$(printf '%s' "$JSON" | python3 -c 'import json,sys; d=json.load(sys.stdin); print("全%s / 成功%s / 失敗%s / スキップ%s（%s）" % (d.get("totalTestCount"), d.get("passedTests"), d.get("failedTests"), d.get("skippedTests"), d.get("result")))' 2>/dev/null || echo 読めず)"
    XCR_PASSED="$(printf '%s' "$JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("passedTests",""))' 2>/dev/null || true)"
  fi
fi

STATUS="成功"
if [ "$TOTAL" -eq 0 ]; then STATUS="テストを実行できませんでした（ビルド失敗の可能性。$LOG を確認）"
elif [ "$FAILED" -gt 0 ] || [ "$EXIT_CODE" -ne 0 ]; then STATUS="失敗あり"
elif [ "$PASSED" -ne "$EXPECTED" ]; then STATUS="件数が合いません（成功 $PASSED / 期待 $EXPECTED）"
elif [ -n "$XCR_PASSED" ] && [ "$XCR_PASSED" != "$EXPECTED" ]; then STATUS="xcresult の件数が合いません（$XCR_PASSED / 期待 $EXPECTED）"
fi

{
  echo "MINI GT Collection Pro - アプリ側テスト（SwiftData）結果"
  echo "実行日時      : $(date '+%Y-%m-%d %H:%M:%S')"
  echo "Xcode         : $(xcodebuild -version | tr '\n' ' ')"
  echo "シミュレーター: $SIM_NAME（iOS $SIM_OS）"
  echo "対象          : $TEST_FILE（test 関数 $EXPECTED 件）"
  echo "終了コード    : $EXIT_CODE"
  echo
  echo "判定          : $STATUS"
  echo "成功 $PASSED / 失敗 $FAILED / スキップ $SKIPPED（成功には数えない） / 合計 $TOTAL"
  echo "xcresult      : $XCR"
  echo
  echo "---- テスト一覧 ----"
  printf '%s\n' "$LIST" | while IFS=$'\t' read -r n s; do
    [ -z "$n" ] && continue
    case $s in passed) l="[成功]";; failed) l="[失敗]";; *) l="[スキップ]";; esac
    echo "$l $n"
  done
  echo
  echo "---- 失敗の詳細 ----"
  grep -E ': error: -\[' "$LOG" || echo "なし"
} > "$RESULT"

cat "$RESULT"
[ "$STATUS" = "成功" ] && exit 0 || exit 1
