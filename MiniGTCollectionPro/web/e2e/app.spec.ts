// 実際の画面操作のテスト。各テストは新しいブラウザ（空のデータ）から始まる。
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { addProduct, addUnits, isMobile, openTab } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("h1")).toHaveText("GARAGE");
});

test("商品の登録・表記揺れ検索・個体ごとの売却と取り消し", async ({ page }) => {
  await addProduct(page, { number: "MGT01335-R", name: "日産 スカイライン GT-R（R34）", maker: "日産" });
  await expect(page.getByTestId("product-detail").first()).toBeVisible();

  // 2台所有 → 1台だけ売却 → 所有は1台
  await addUnits(page, 2, 1800);
  await expect(page.getByText("所有 2 / 記録 2")).toBeVisible();
  await page.getByTestId("unit-row").first().getByRole("button", { name: "個体のメニュー" }).click();
  await page.getByRole("menuitem", { name: "この個体を売却" }).click();
  await page.getByTestId("field-sale-price").fill("3000");
  await page.getByTestId("field-fee").fill("300");
  await page.getByTestId("field-shipping").fill("210");
  await expect(page.getByTestId("profit")).toHaveText("￥690");
  await page.getByTestId("save-sale").click();
  await expect(page.getByText("所有 1 / 記録 2")).toBeVisible();

  // 売却を取り消すと所有に戻り、記録は残る
  await page.getByTestId("unit-row").first().getByRole("button", { name: "個体のメニュー" }).click();
  await page.getByRole("menuitem", { name: "売却を取り消す" }).click();
  await page.getByRole("button", { name: "売却を取り消す" }).click();
  await expect(page.getByText("所有 2 / 記録 2")).toBeVisible();
  await expect(page.getByText(/取り消した売却 ￥3,000/)).toBeVisible();

  // 表記揺れのある検索（半角カナ・全角英数・ハイフンなし）
  await openTab(page, "CATALOG");
  for (const q of ["ｽｶｲﾗｲﾝ", "ＭＧＴ０１３３５ｒ", "mgt 01335 r", "1335"]) {
    await page.getByLabel("商品を検索").fill(q);
    await expect(page.getByTestId("catalog-list").locator(".prow")).toHaveCount(1);
  }
  await page.getByLabel("商品を検索").fill("MGT01335-L");
  await expect(page.getByText("見つかりません")).toBeVisible();
});

test("JAN重複は自動で統合せず仮登録になり、-L/-R は別商品", async ({ page }) => {
  await addProduct(page, { number: "MGT01335-L", name: "Skyline LHD", jan: "4901234567894", confirmed: true });
  await expect(page.getByTestId("product-detail").first()).toBeVisible();
  await addProduct(page, { number: "MGT01335-R", name: "Skyline RHD", jan: "4901234567894", confirmed: true });
  await expect(page.getByTestId("form-warning")).toContainText("仮登録にしました");
  await page.getByRole("button", { name: "閉じる" }).click();
  // 同じ番号は登録できない
  await addProduct(page, { number: "mgt-01335-r", name: "重複" });
  await expect(page.getByTestId("form-error")).toContainText("登録済み");
  await page.getByRole("button", { name: "キャンセル" }).click();
  await openTab(page, "CATALOG");
  await page.getByRole("button", { name: "要確認" }).click();
  await expect(page.getByTestId("catalog-list").locator(".prow")).toHaveCount(2);
});

test("欲しい❤️の登録・設定・所有状況との連携", async ({ page }) => {
  await addProduct(page, { number: "MGT00600", name: "LB-Silhouette WORKS GT 35GT-RR", maker: "Nissan" });
  await page.getByTestId("product-detail").first().getByRole("button", { name: "欲しいに追加" }).click();
  await page.getByRole("button", { name: "欲しい商品の設定" }).click();
  await page.getByTestId("field-target").fill("1500");
  await page.getByRole("button", { name: "高" }).click();
  await page.getByTestId("save-wish").click();
  await expect(page.getByText("￥1,500").first()).toBeVisible();
  await openTab(page, "COLLECTION");
  await page.getByRole("button", { name: "欲しい❤️" }).click();
  await expect(page.getByTestId("wish-list")).toContainText("希望 ￥1,500");
  await expect(page.getByTestId("wish-list")).toContainText("未所有");
});

test("所有率は正式登録だけを分母にし、暫定と表示する", async ({ page }) => {
  await addProduct(page, { number: "MGT00001", name: "A", confirmed: true });
  await addUnits(page, 3, 1000);
  await addProduct(page, { number: "MGT00002", name: "B", confirmed: true });
  await expect(page.getByTestId("product-detail").first()).toBeVisible();
  await addProduct(page, { number: "MGT00003", name: "仮", confirmed: false });
  await expect(page.getByTestId("product-detail").first()).toBeVisible();
  await openTab(page, "HOME");
  await expect(page.getByTestId("ownership-rate")).toContainText("50.0");
  await expect(page.getByText("暫定", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/仮登録・候補の 1 商品/)).toBeVisible();
});

test("JSONバックアップを書き出し、別のブラウザで確認してから復元できる", async ({ page, browser }, info) => {
  await addProduct(page, { number: "MGT01335-R", name: "Skyline" });
  await addUnits(page, 2, 1980);
  await openTab(page, "SETTINGS");
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-backup").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^MiniGT_backup_\d{4}-\d{2}-\d{2}\.json$/);
  const path = info.outputPath("backup.json");
  await download.saveAs(path);
  const json = readFileSync(path, "utf8");
  expect(JSON.parse(json).format).toBe(1);

  // 新しい（空の）ブラウザで復元
  const ctx = await browser.newContext({ ...info.project.use, baseURL: info.project.use.baseURL });
  const p2 = await ctx.newPage();
  await p2.goto("./");
  await openTab(p2, "SETTINGS");
  await p2.getByTestId("restore-input").setInputFiles({ name: "MiniGT_backup 2026-12-19.json", mimeType: "application/json", buffer: Buffer.from(json) });
  await expect(p2.getByTestId("restore-preview")).toContainText("format 1");
  await expect(p2.getByTestId("count-products")).toHaveText("0"); // プレビューでは何も変わらない
  await p2.getByTestId("confirm-restore").click();
  await expect(p2.getByTestId("result-body")).toContainText("商品 追加 1 / 既存 0");
  await expect(p2.getByTestId("result-body")).toContainText("所有個体 追加 2 / 既存 0");
  await p2.getByRole("button", { name: "OK" }).click();
  await expect(p2.getByTestId("count-units")).toHaveText("2");

  // 壊れたファイルは読み込みで止まり、データは変わらない
  await p2.getByTestId("restore-input").setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{ broken") });
  await expect(p2.getByTestId("result-body")).toContainText("データは変更していません");
  await p2.getByRole("button", { name: "OK" }).click();
  await expect(p2.getByTestId("count-products")).toHaveText("1");
  await ctx.close();
});

test("Shift_JIS の CSV を確認してから取り込み、書き出せる", async ({ page }) => {
  await openTab(page, "SETTINGS");
  // 「MGT00001,日産」を Shift_JIS で
  const sjis = Buffer.concat([
    Buffer.from("product_number,name\r\nMGT00001,"), Buffer.from([0x93, 0xfa, 0x8e, 0x59]), Buffer.from("\r\nMGT00002,Porsche 911\r\nMGT00003,\r\n"),
  ]);
  await page.getByTestId("csv-input").setInputFiles({ name: "カタログ catalog.csv", mimeType: "text/csv", buffer: sjis });
  await expect(page.getByText("Shift_JIS", { exact: true })).toBeVisible();
  await expect(page.getByTestId("csv-rows")).toHaveText("2");
  await page.getByTestId("confirm-csv").click();
  await expect(page.getByTestId("result-body")).toContainText("追加 2 件");
  await page.getByRole("button", { name: "OK" }).click();
  await openTab(page, "CATALOG");
  await page.getByLabel("商品を検索").fill("日産");
  await expect(page.getByTestId("catalog-list").locator(".prow")).toHaveCount(1);

  await openTab(page, "SETTINGS");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "商品カタログCSVを書き出す" }).click();
  const csv = await (await downloadPromise).createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of csv) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  expect(text.startsWith("\uFEFFproduct_number,jan,name")).toBe(true);
  expect(text).toContain("MGT00001,,日産");
});

test("再読み込みしてもデータが残る・個人データのある商品は削除できない", async ({ page }) => {
  await addProduct(page, { number: "MGT00001", name: "残る商品" });
  await addUnits(page, 1);
  await page.reload();
  await openTab(page, "CATALOG");
  await expect(page.getByText("残る商品")).toBeVisible();
  await page.getByText("残る商品").click();
  await page.getByTestId("product-detail").first().getByRole("button", { name: "商品のメニュー" }).click();
  await page.getByRole("menuitem", { name: "削除" }).click();
  await expect(page.getByRole("dialog")).toContainText("削除できません");
  await page.getByRole("button", { name: "削除" }).click();
  await expect(page.getByRole("alert")).toContainText("削除できません");
  await openTab(page, "SETTINGS");
  await expect(page.getByTestId("count-products")).toHaveText("1");
});

test("スマホは下のタブ、PC は左のメニュー（配置が変わる）", async ({ page }) => {
  if (isMobile(page)) {
    await expect(page.locator("nav.tabbar")).toBeVisible();
    await expect(page.locator("nav.sidebar")).toBeHidden();
  } else {
    await expect(page.locator("nav.sidebar")).toBeVisible();
    await expect(page.locator("nav.tabbar")).toBeHidden();
  }
});

test("PWA：マニフェスト・アイコン・Service Worker があり、オフラインでも起動して記録できる", async ({ page, context }) => {
  const manifest = await (await page.request.get("./manifest.webmanifest")).json();
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons) expect((await page.request.get(`./${icon.src}`)).status()).toBe(200);
  expect((await page.request.get("./icons/apple-touch-icon.png")).status()).toBe(200);

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // Service Worker が画面を管理している状態にする
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("h1")).toHaveText("GARAGE");
  await addProduct(page, { number: "MGT09999", name: "オフラインで登録" });
  await expect(page.getByTestId("product-detail").first()).toBeVisible();
  await openTab(page, "MARKET");
  await expect(page.getByText("オフラインです")).toBeVisible();
  await context.setOffline(false);
});
