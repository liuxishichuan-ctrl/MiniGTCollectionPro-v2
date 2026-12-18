// iPhone 版（Swift）のテスト名の一覧を tests/swift-test-names.json に書き出す。
// Web 版のテストが Swift 版のテストを1件ずつ引き継いでいるかを、run-tests.mjs がこの一覧と突き合わせる。
// web フォルダだけを配布した場合でも確かめられるよう、一覧はファイルにして一緒に置いておく。
// 実行：node scripts/sync-swift-test-names.mjs （iPhone 版のソースが隣にあるときだけ）
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const coreDir = join(root, "MiniGTCore", "Tests", "MiniGTCoreTests");
const repoFile = join(root, "Tests", "RepositoryTests.swift");
const outFile = join(here, "..", "tests", "swift-test-names.json");

/** Swift ファイルから "クラス名.テスト名" を取り出す */
export function extractSwiftTests(text) {
  const names = [];
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const c = /^\s*(?:@\w+\s+)*(?:final\s+)?class\s+(\w+)\s*:\s*XCTestCase/.exec(line);
    if (c) current = c[1];
    const f = /^\s*func\s+(test\w+)\s*\(/.exec(line);
    if (f && current) names.push(`${current}.${f[1]}`);
  }
  return names;
}

/** iPhone 版のソースから一覧を作る。ソースがなければ null */
export function readSwiftTestNames() {
  if (!existsSync(coreDir) || !existsSync(repoFile)) return null;
  const core = [];
  let swiftOnly = [];
  for (const f of readdirSync(coreDir).filter((x) => x.endsWith(".swift")).sort()) {
    const names = extractSwiftTests(readFileSync(join(coreDir, f), "utf8"));
    // WebCompatibilityTests は Swift 側だけで実行する確認（Web 版が書いた JSON を iPhone 版が読めるか）
    if (f === "WebCompatibilityTests.swift") swiftOnly = swiftOnly.concat(names);
    else core.push(...names);
  }
  const repository = extractSwiftTests(readFileSync(repoFile, "utf8"));
  const baselineFile = join(root, "MiniGTCore", "Tests", "baseline-tests.txt");
  const baseline = existsSync(baselineFile)
    ? readFileSync(baselineFile, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#"))
    : [];
  return { core: core.sort(), repository: repository.sort(), swiftOnly: swiftOnly.sort(), baseline: baseline.sort() };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const names = readSwiftTestNames();
  if (!names) {
    console.error("iPhone 版のソース（MiniGTCore と Tests）が見つかりません。web フォルダの1つ上に置いてください。");
    process.exit(2);
  }
  writeFileSync(outFile, JSON.stringify(names, null, 2) + "\n");
  console.log(`共通ロジック ${names.core.length} 件、SwiftData ${names.repository.length} 件、Swift 側だけの確認 ${names.swiftOnly.length} 件を書き出しました：${outFile}`);
}
