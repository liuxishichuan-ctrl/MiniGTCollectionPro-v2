#!/usr/bin/env bash
# MINI GT Collection Pro - Mac / Linux 用テスト実行スクリプト
# windows-test.ps1 と同じ MiniGTCore のテストを実行し、同じ形式の結果を TestResults/ に保存する。
#
# 使い方：
#   ./mac-test.sh                      # すべて実行
#   ./mac-test.sh CSVMatrixTests       # 名前で絞り込み（swift test --filter と同じ）
#   ./mac-test.sh --parse 出力ファイル   # 既にある swift test の出力を読み取るだけ（確認用）
#
# このスクリプトは何もダウンロード・インストールしない。
set -u

ROOT="$(cd "$(dirname "$0")" && pwd)"
PACKAGE_DIR="$ROOT/MiniGTCore"
RESULTS_DIR="$ROOT/TestResults"
MAC_TEST_FILE="$ROOT/Tests/RepositoryTests.swift"
BASELINE_FILE="$PACKAGE_DIR/Tests/baseline-tests.txt"
EXPECTED_DIGEST="931b7e4560663371"
STARTED="$(date '+%Y-%m-%d %H:%M:%S')"
STAMP="$(date '+%Y%m%d-%H%M%S')"
case "$(uname -s)" in
  Darwin) PLATFORM="mac"; OS_TEXT="macOS $(sw_vers -productVersion 2>/dev/null) ($(uname -m))" ;;
  *)      PLATFORM="linux"; OS_TEXT="$(uname -sr) ($(uname -m))" ;;
esac
RESULT_FILE="$RESULTS_DIR/$PLATFORM-test-$STAMP.txt"

PARSE_ONLY=""
FILTER=""
if [ "${1:-}" = "--parse" ]; then PARSE_ONLY="${2:?出力ファイルを指定してください}"; else FILTER="${1:-}"; fi

RAW="$(mktemp)"
trap 'rm -f "$RAW"' EXIT

if [ -n "$PARSE_ONLY" ]; then
  cp "$PARSE_ONLY" "$RAW"
  SWIFT_VERSION_TEXT="（読み取りのみ。swift は実行していません）"
  EXIT_CODE=0
  grep -q "with [1-9][0-9]* failure" "$RAW" && EXIT_CODE=1
else
  if ! command -v swift >/dev/null 2>&1; then
    echo "swift コマンドが見つかりません。Mac は Xcode（または Command Line Tools）、Linux は https://www.swift.org/install/ の手順で入れてください。"
    exit 2
  fi
  SWIFT_VERSION_TEXT="$(swift --version 2>&1 | head -n 1)"
  echo "実行日時：$STARTED"
  echo "Swift：$SWIFT_VERSION_TEXT"
  echo "OS：$OS_TEXT"
  echo "swift test を実行しています…"
  ARGS=(test)
  [ -n "$FILTER" ] && ARGS+=(--filter "$FILTER")
  (cd "$PACKAGE_DIR" && swift "${ARGS[@]}" 2>&1) | tee "$RAW"
  EXIT_CODE=${PIPESTATUS[0]}
fi

# 行の末尾の CR を外してから読む（Windows の出力を読む場合）
CLEAN="$(mktemp)"
trap 'rm -f "$RAW" "$CLEAN"' EXIT
tr -d '\r' < "$RAW" > "$CLEAN"

# テスト名を "クラス.メソッド" にそろえて、名前<TAB>状態 の一覧を作る
STATUS_LIST="$(sed -nE "s/^Test Case '(-\[)?([^]']+)\]?' (passed|failed|skipped) \(.*/\2	\3/p" "$CLEAN" \
  | sed -E 's/^[A-Za-z0-9_]+Tests\.([A-Za-z0-9_]+[ .]test)/\1/; s/ /./')"

count() { printf '%s\n' "$STATUS_LIST" | grep -c "	$1\$" || true; }
PASSED=$(count passed); FAILED=$(count failed); SKIPPED=$(count skipped)
TOTAL=$(printf '%s\n' "$STATUS_LIST" | grep -c '	' || true)

BASELINE="$(grep -v '^#' "$BASELINE_FILE" 2>/dev/null | sed '/^$/d')"
BASELINE_COUNT=$(printf '%s\n' "$BASELINE" | sed '/^$/d' | wc -l | tr -d ' ')
names_with() { printf '%s\n' "$STATUS_LIST" | awk -F'\t' -v s="$1" '$2==s{print $1}'; }
in_baseline() { printf '%s\n' "$BASELINE" | grep -Fxq "$1"; }

B_RUN=0; B_P=0; B_F=0; B_S=0; A_RUN=0; A_P=0; A_F=0; A_S=0
while IFS=$'\t' read -r name st; do
  [ -z "$name" ] && continue
  if in_baseline "$name"; then
    B_RUN=$((B_RUN+1)); case $st in passed) B_P=$((B_P+1));; failed) B_F=$((B_F+1));; skipped) B_S=$((B_S+1));; esac
  else
    A_RUN=$((A_RUN+1)); case $st in passed) A_P=$((A_P+1));; failed) A_F=$((A_F+1));; skipped) A_S=$((A_S+1));; esac
  fi
done <<< "$STATUS_LIST"
RUN_NAMES="$(printf '%s\n' "$STATUS_LIST" | cut -f1)"
NOT_RUN="$(printf '%s\n' "$BASELINE" | grep -Fxv -f <(printf '%s\n' "$RUN_NAMES") || true)"
NOT_RUN_COUNT=$(printf '%s\n' "$NOT_RUN" | sed '/^$/d' | wc -l | tr -d ' ')

MAC_ONLY=0
[ -f "$MAC_TEST_FILE" ] && MAC_ONLY=$(grep -cE '^\s*func test' "$MAC_TEST_FILE" || true)

FAILURES="$(sed -nE 's/^(.+:[0-9]+): error: ([^ :]+( [^ :]+\])?) : (.*)$/\2	\4	\1/p' "$CLEAN")"
SKIPS="$(sed -nE 's/^(.+:[0-9]+): ([^ :]+( [^ :]+\])?) : Test skipped( - (.*))?$/\2	\5	\1/p' "$CLEAN")"
# macOS 形式の名前（-[Module.Class test]）を Class.test にそろえる
normalize_names() { sed -E 's/^-\[//; s/^([^	]*)\]	/\1	/; s/^[A-Za-z0-9_]+Tests\.([A-Za-z0-9_]+ test)/\1/; s/^([A-Za-z0-9_]+) (test[^	]*)/\1.\2/'; }
FAILURES="$(printf '%s\n' "$FAILURES" | sed '/^$/d' | normalize_names)"
SKIPS="$(printf '%s\n' "$SKIPS" | sed '/^$/d' | normalize_names)"
DIGEST="$(sed -nE 's/^GOLDEN-DIGEST: ([0-9a-f]{16}).*/\1/p' "$CLEAN" | tail -n 1)"
EXECUTED="$(grep -E 'Executed [0-9]+ tests?, with' "$CLEAN" | tail -n 1 | sed -E 's/^[[:space:]]+//')"
OWN_WARN="$(grep -E '/MiniGTCore/(Sources|Tests)/.+: warning: ' "$CLEAN" || true)"
OWN_WARN_COUNT=$(printf '%s\n' "$OWN_WARN" | sed '/^$/d' | wc -l | tr -d ' ')

STATUS="成功"
if [ "$TOTAL" -eq 0 ]; then STATUS="テストを実行できませんでした（ビルド失敗の可能性）"
elif [ "$FAILED" -gt 0 ] || [ "$EXIT_CODE" -ne 0 ]; then STATUS="失敗あり"
elif [ -z "$FILTER" ] && [ "$NOT_RUN_COUNT" -gt 0 ]; then STATUS="既存テストの一部が実行されていません"
fi

if [ -z "$DIGEST" ]; then GOLDEN="出力なし（CrossPlatformGoldenTests が実行されていない）"
elif [ "$DIGEST" = "$EXPECTED_DIGEST" ]; then GOLDEN="$DIGEST（期待値と一致。Windows の結果と同じ値なら、同じ入力で同じ結果）"
else GOLDEN="$DIGEST（期待値 $EXPECTED_DIGEST と不一致）"; fi

mkdir -p "$RESULTS_DIR"
{
  echo "MINI GT Collection Pro - $PLATFORM テスト結果"
  echo "実行日時      : $STARTED"
  echo "Swift         : $SWIFT_VERSION_TEXT"
  echo "OS            : $OS_TEXT"
  echo "対象          : MiniGTCore（共通ロジック。iPhone アプリと同じソース）"
  [ -n "$FILTER" ] && echo "絞り込み      : $FILTER（一部だけの実行）"
  [ -n "$PARSE_ONLY" ] && echo "読み取り元    : $PARSE_ONLY"
  echo "終了コード    : $EXIT_CODE"
  echo
  echo "判定          : $STATUS"
  echo "成功          : $PASSED"
  echo "失敗          : $FAILED"
  echo "スキップ      : $SKIPPED（成功には数えていません）"
  echo "合計          : $TOTAL"
  [ -n "$EXECUTED" ] && echo "XCTest の集計 : $EXECUTED"
  echo
  echo "内訳"
  echo "  既存（第1版の $BASELINE_COUNT 件）: 実行 $B_RUN / 成功 $B_P / 失敗 $B_F / スキップ $B_S / 実行されず $NOT_RUN_COUNT"
  echo "  追加（第2版）        : 実行 $A_RUN / 成功 $A_P / 失敗 $A_F / スキップ $A_S"
  echo "  Mac専用（Xcode で実行）: $MAC_ONLY 件（Tests/RepositoryTests.swift。このスクリプトでは実行していません）"
  echo
  echo "OS間一致の確認値 : $GOLDEN"
  echo "MiniGTCore のコードへの警告 : $OWN_WARN_COUNT 件"
  echo
  if [ -n "$FAILURES" ]; then
    echo "---- 失敗の詳細 ----"
    printf '%s\n' "$FAILURES" | while IFS=$'\t' read -r n m loc; do
      echo "テスト : $n"; echo "理由   : $m"; echo "場所   : $loc"; echo
    done
  fi
  if [ -n "$SKIPS" ]; then
    echo "---- スキップの理由 ----"
    printf '%s\n' "$SKIPS" | while IFS=$'\t' read -r n m loc; do echo "$n : $m（$loc）"; done
    echo
  fi
  if [ "$NOT_RUN_COUNT" -gt 0 ]; then echo "---- 実行されなかった既存テスト ----"; printf '%s\n' "$NOT_RUN"; echo; fi
  if [ "$OWN_WARN_COUNT" -gt 0 ]; then echo "---- MiniGTCore のコードへの警告 ----"; printf '%s\n' "$OWN_WARN"; echo; fi
  echo "---- テスト一覧（既存 / 追加） ----"
  printf '%s\n' "$STATUS_LIST" | while IFS=$'\t' read -r n st; do
    [ -z "$n" ] && continue
    case $st in passed) l="[成功]    ";; failed) l="[失敗]    ";; *) l="[スキップ]";; esac
    if in_baseline "$n"; then k="既存"; else k="追加"; fi
    echo "$l $k $n"
  done
  echo
  echo "---- swift test の全出力 ----"
  cat "$CLEAN"
} > "$RESULT_FILE"

echo
echo "判定：$STATUS"
echo "成功 $PASSED / 失敗 $FAILED / スキップ $SKIPPED / 合計 $TOTAL"
echo "  既存 $B_RUN 件（実行されず $NOT_RUN_COUNT）、追加 $A_RUN 件、Mac専用（Xcode） $MAC_ONLY 件"
echo "OS間一致の確認値：$GOLDEN"
[ -n "$FAILURES" ] && printf '%s\n' "$FAILURES" | while IFS=$'\t' read -r n m loc; do echo "[失敗] $n"; echo "  理由：$m"; echo "  場所：$loc"; done
echo "結果ファイル：$RESULT_FILE"

[ "$STATUS" = "成功" ] && exit 0 || exit 1
