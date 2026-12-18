#!/usr/bin/env bash
# MINI GT Collection Pro - iPhone 実機用の Release ビルドを署名なしで作り、IPA にまとめて検査する。
#
# 前提：macOS + Xcode、xcodegen generate 済み。
# できるもの：dist/MiniGTCollectionPro-<バージョン>-<ビルド番号>.ipa と dist/ipa-check.txt、dist/SHA256.txt
# 署名はしない。署名と iPhone へのインストールは Windows の Sideloadly で行う。
#
# IPA の形：zip の中が Payload/MiniGTCollectionPro.app/ だけ（Apple の .ipa と同じ構成）。
set -u -o pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 2
mkdir -p logs dist
rm -rf dist/*.ipa dist/Payload

PROJECT=MiniGTCollectionPro.xcodeproj
SCHEME=MiniGTCollectionPro
DERIVED=build/DerivedData
LOG=logs/ipa-build.log
SIGN_OFF=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="")

# プロジェクトの設定から、バンドルID・対応 iOS・バージョンを読む（決め打ちしない）
SETTINGS="$(xcodebuild -project "$PROJECT" -target "$SCHEME" -configuration Release -sdk iphoneos -showBuildSettings 2>/dev/null)"
setting() { printf '%s\n' "$SETTINGS" | sed -nE "s/^ +$1 = (.*)$/\1/p" | head -n 1; }
BUNDLE_ID="$(setting PRODUCT_BUNDLE_IDENTIFIER)"
MIN_OS="$(setting IPHONEOS_DEPLOYMENT_TARGET)"
VERSION="$(setting MARKETING_VERSION)"
BUILD_NO="$(setting CURRENT_PROJECT_VERSION)"
if [ -z "$BUNDLE_ID" ] || [ -z "$MIN_OS" ]; then
  echo "ビルド設定が読めませんでした（xcodegen generate を実行済みか確認）"; exit 2
fi
echo "バンドルID：$BUNDLE_ID / 対応 iOS：$MIN_OS 以降 / バージョン：$VERSION（$BUILD_NO）"

xcodebuild build \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath "$DERIVED" \
  "${SIGN_OFF[@]}" \
  2>&1 | tee "$LOG"
BUILD_EXIT=${PIPESTATUS[0]}
if [ "$BUILD_EXIT" -ne 0 ]; then
  echo "Release ビルドに失敗しました（終了コード $BUILD_EXIT）。$LOG の error: の行を確認してください。"
  grep -E ': error: ' "$LOG" | head -n 30
  exit 1
fi

APP="$DERIVED/Build/Products/Release-iphoneos/$SCHEME.app"
if [ ! -d "$APP" ]; then echo "ビルドはできたのに $APP が見つかりません"; exit 1; fi

# Payload/<アプリ>.app を zip にする。-y でシンボリックリンクをそのまま入れ、-X で macOS 固有の属性を入れない
STAGE="$(mktemp -d)"
mkdir -p "$STAGE/Payload"
ditto "$APP" "$STAGE/Payload/$SCHEME.app"
IPA_NAME="$SCHEME-$VERSION-$BUILD_NO-run${GITHUB_RUN_NUMBER:-local}.ipa"
(cd "$STAGE" && zip -qry -X "$ROOT/dist/$IPA_NAME" Payload)
rm -rf "$STAGE"

echo "IPA：dist/$IPA_NAME（$(du -h "dist/$IPA_NAME" | cut -f1)）"
{
  echo "実行ファイルの CPU：$(lipo -archs "$APP/$SCHEME" 2>/dev/null || echo 読めず)"
  echo "署名の状態：$(codesign -dv "$APP" 2>&1 | head -n 1)"
} | tee logs/ipa-binary.txt

python3 ci/check_ipa.py "dist/$IPA_NAME" --bundle-id "$BUNDLE_ID" --min-os "$MIN_OS" --report dist/ipa-check.txt || exit 1
(cd dist && shasum -a 256 "$IPA_NAME" > SHA256.txt)
cat dist/SHA256.txt
