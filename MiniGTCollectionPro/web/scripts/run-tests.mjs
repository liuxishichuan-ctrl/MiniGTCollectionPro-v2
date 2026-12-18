// Web 版のテストを実行して、結果を TestResults/web-test-YYYYMMDD-HHMMSS.txt に書く（test.bat から呼ばれる）。
//
// - 単体テスト（Vitest）：共通ロジック（iPhone 版から引き継いだ124件）、データ保存（SwiftData 版から引き継いだ18件）、Web 版で追加した分
// - iPhone 版のテスト名の一覧（tests/swift-test-names.json）と1件ずつ突き合わせ、引き継ぎ漏れがないかを確かめる
// - OS間一致の確認値（931b7e4560663371）が出ているかを確かめる
// - 画面操作のテスト（Playwright）：引数 --e2e のときだけ実行
//
// 実行していないテスト・スキップしたテストは成功に数えない。
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readSwiftTestNames } from "./sync-swift-test-names.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..");
const resultsDir = join(web, "TestResults");
mkdirSync(resultsDir, { recursive: true });
const runE2E = process.argv.includes("--e2e");
const EXPECTED_DIGEST = "931b7e4560663371";

const pad = (n) => String(n).padStart(2, "0");
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const started = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const run = (args, extraEnv = {}) => spawnSync(npx, args, { cwd: web, encoding: "utf8", shell: process.platform === "win32", env: { ...process.env, ...extraEnv }, maxBuffer: 64 * 1024 * 1024 });

// ---------- 単体テスト ----------
console.log("単体テスト（Vitest）を実行しています…");
const unitJSON = join(resultsDir, `vitest-${stamp}.json`);
// 出力先は web からの相対パスで渡す（Windows ではフォルダ名に空白があるとコマンドが分かれてしまうため）
const unit = run(["vitest", "run", "--reporter=default", "--reporter=json", `--outputFile.json=TestResults/vitest-${stamp}.json`]);
process.stdout.write(unit.stdout ?? "");
process.stderr.write(unit.stderr ?? "");

const tests = [];
if (existsSync(unitJSON)) {
  const report = JSON.parse(readFileSync(unitJSON, "utf8"));
  for (const file of report.testResults ?? []) {
    for (const a of file.assertionResults ?? []) {
      tests.push({
        file: file.name.replace(/\\/g, "/").split("/web/").pop(),
        name: `${a.ancestorTitles.join(".")}.${a.title}`,
        status: a.status === "passed" ? "passed" : a.status === "failed" ? "failed" : "skipped",
        message: (a.failureMessages ?? []).join("\n").split("\n").slice(0, 4).join("\n"),
      });
    }
  }
}
const digest = /GOLDEN-DIGEST: ([0-9a-f]{16})/.exec(unit.stdout ?? "")?.[1] ?? null;

// ---------- iPhone 版との突き合わせ ----------
let swift = readSwiftTestNames();
let swiftSource = "iPhone 版のソースから読み取り";
if (!swift) {
  swift = JSON.parse(readFileSync(join(web, "tests", "swift-test-names.json"), "utf8"));
  swiftSource = "tests/swift-test-names.json（iPhone 版のソースが見つからないため保存済みの一覧）";
}
const byGroup = (prefix) => tests.filter((t) => t.file.startsWith(prefix));
const coreTests = byGroup("tests/core/");
const repoTests = tests.filter((t) => t.file.endsWith("tests/data/RepositoryTests.test.ts"));
const webTests = tests.filter((t) => !coreTests.includes(t) && !repoTests.includes(t));

function compare(expected, actual) {
  const map = new Map(actual.map((t) => [t.name, t]));
  const missing = expected.filter((n) => !map.has(n));
  const notPassed = expected.filter((n) => map.has(n) && map.get(n).status !== "passed");
  const extra = actual.filter((t) => !expected.includes(t.name)).map((t) => t.name);
  const passed = expected.filter((n) => map.get(n)?.status === "passed").length;
  return { missing, notPassed, extra, passed };
}
const coreCmp = compare(swift.core, coreTests);
const repoCmp = compare(swift.repository, repoTests);
const baselineCmp = compare(swift.baseline, coreTests);

const count = (xs, s) => xs.filter((t) => t.status === s).length;
const totals = { passed: count(tests, "passed"), failed: count(tests, "failed"), skipped: count(tests, "skipped"), total: tests.length };

// ---------- 画面操作のテスト ----------
let e2e = null;
if (runE2E) {
  console.log("\n画面操作のテスト（Playwright）を実行しています…（最初はビルドに少し時間がかかります）");
  const e2eRun = run(["playwright", "test"]);
  process.stdout.write(e2eRun.stdout ?? "");
  process.stderr.write(e2eRun.stderr ?? "");
  const file = join(web, "test-results", "e2e-results.json");
  if (existsSync(file)) {
    const r = JSON.parse(readFileSync(file, "utf8"));
    const list = [];
    const walk = (suite, path) => {
      for (const s of suite.suites ?? []) walk(s, [...path, s.title]);
      for (const spec of suite.specs ?? []) for (const t of spec.tests ?? []) {
        const last = t.results?.[t.results.length - 1];
        const status = t.status === "expected" ? "passed" : t.status === "skipped" ? "skipped" : "failed";
        list.push({ name: `[${t.projectName}] ${spec.title}`, status, message: last?.error?.message?.split("\n").slice(0, 3).join("\n") ?? "" });
      }
    };
    for (const s of r.suites ?? []) walk(s, []);
    e2e = { list, exit: e2eRun.status, output: (e2eRun.stdout ?? "") + (e2eRun.stderr ?? "") };
  } else {
    e2e = { list: [], exit: e2eRun.status, output: (e2eRun.stdout ?? "") + (e2eRun.stderr ?? "") };
  }
}

// ---------- 判定 ----------
const problems = [];
if (tests.length === 0) problems.push("テストを実行できませんでした（npm install が済んでいるか確認してください）");
if (totals.failed > 0) problems.push(`失敗 ${totals.failed} 件`);
if (totals.skipped > 0) problems.push(`スキップ ${totals.skipped} 件（成功には数えていません）`);
if (coreCmp.missing.length + coreCmp.notPassed.length > 0) problems.push("共通ロジックの引き継ぎに漏れ・不成功があります");
if (repoCmp.missing.length + repoCmp.notPassed.length > 0) problems.push("SwiftData 版から引き継いだテストに漏れ・不成功があります");
if (digest !== EXPECTED_DIGEST) problems.push(`OS間一致の確認値が ${digest ?? "出ていません"}（期待値 ${EXPECTED_DIGEST}）`);
if (e2e && (e2e.exit !== 0 || e2e.list.some((t) => t.status !== "passed") || e2e.list.length === 0)) problems.push("画面操作のテストに失敗・未実行があります");
const status = problems.length === 0 ? "成功" : "問題あり";

const lines = [];
lines.push("MINI GT Collection Pro（Web 版）テスト結果");
lines.push(`実行日時      : ${started}`);
lines.push(`Node.js       : ${process.version}`);
lines.push(`OS            : ${process.platform} ${process.arch}`);
lines.push("");
lines.push(`判定          : ${status}`);
for (const p of problems) lines.push(`  - ${p}`);
lines.push("");
lines.push("単体テスト（Vitest）");
lines.push(`  成功 ${totals.passed} / 失敗 ${totals.failed} / スキップ ${totals.skipped} / 合計 ${totals.total}`);
lines.push("  内訳");
lines.push(`    共通ロジック（iPhone 版 MiniGTCore の ${swift.core.length} 件を引き継ぎ）: 成功 ${coreCmp.passed} / 該当なし ${coreCmp.missing.length} / 不成功 ${coreCmp.notPassed.length}`);
lines.push(`      うち第1版の ${swift.baseline.length} 件                            : 成功 ${baselineCmp.passed}`);
lines.push(`    データ保存（iPhone 版 SwiftData の ${swift.repository.length} 件を引き継ぎ） : 成功 ${repoCmp.passed} / 該当なし ${repoCmp.missing.length} / 不成功 ${repoCmp.notPassed.length}`);
lines.push(`    Web 版で追加                                             : 成功 ${count(webTests, "passed")} / 失敗 ${count(webTests, "failed")} / スキップ ${count(webTests, "skipped")} / 合計 ${webTests.length}`);
lines.push(`  突き合わせに使った一覧 : ${swiftSource}`);
lines.push(`  iPhone 版だけで実行するもの : ${swift.swiftOnly.join("、") || "なし"}（windows-test.bat / mac-test.sh で実行）`);
lines.push(`  OS間一致の確認値 : ${digest ?? "出ていません"}${digest === EXPECTED_DIGEST ? "（iPhone 版の Windows・Mac と同じ期待値と一致）" : ""}`);
lines.push("");
if (e2e) {
  lines.push("画面操作のテスト（Playwright）");
  lines.push(`  成功 ${count(e2e.list, "passed")} / 失敗 ${count(e2e.list, "failed")} / スキップ ${count(e2e.list, "skipped")} / 合計 ${e2e.list.length}`);
  lines.push("  ※ iphone は iPhone 13 の画面サイズ・タッチ操作を Chromium で再現したもの。本物の Safari ではありません");
  for (const t of e2e.list) lines.push(`  [${t.status === "passed" ? "成功" : t.status === "failed" ? "失敗" : "スキップ"}] ${t.name}${t.message ? `\n      ${t.message.replace(/\n/g, "\n      ")}` : ""}`);
} else {
  lines.push("画面操作のテスト（Playwright）：未実行（test.bat e2e で実行できます）");
}
lines.push("");
for (const [title, c] of [["共通ロジック", coreCmp], ["データ保存", repoCmp]]) {
  if (c.missing.length) lines.push(`---- ${title}：Web 版に見つからないテスト ----`, ...c.missing, "");
  if (c.notPassed.length) lines.push(`---- ${title}：成功しなかったテスト ----`, ...c.notPassed, "");
}
const failed = tests.filter((t) => t.status !== "passed");
if (failed.length) {
  lines.push("---- 失敗・スキップの詳細 ----");
  for (const t of failed) lines.push(`[${t.status === "failed" ? "失敗" : "スキップ"}] ${t.name}（${t.file}）`, t.message ? `  ${t.message.replace(/\n/g, "\n  ")}` : "");
  lines.push("");
}
lines.push("---- テスト一覧 ----");
for (const t of tests) lines.push(`[${t.status === "passed" ? "成功" : t.status === "failed" ? "失敗" : "スキップ"}] ${t.name}`);

const resultFile = join(resultsDir, `web-test-${stamp}.txt`);
writeFileSync(resultFile, lines.join("\n") + "\n", "utf8");

console.log("\n" + "=".repeat(70));
console.log("結果");
console.log("=".repeat(70));
console.log(lines.slice(4, lines.indexOf("---- テスト一覧 ----")).join("\n").trim());
console.log(`\n結果ファイル：${resultFile}`);
process.exit(status === "成功" ? 0 : 1);
