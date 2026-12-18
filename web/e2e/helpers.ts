import { expect, type Page } from "@playwright/test";

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1000) < 960;

/** メニューから画面を開く（スマホは下のタブ、PC は左のメニュー） */
export async function openTab(page: Page, label: "HOME" | "CATALOG" | "COLLECTION" | "MARKET" | "SETTINGS") {
  const nav = isMobile(page) ? page.locator("nav.tabbar") : page.locator("nav.sidebar");
  await nav.getByRole("link", { name: label }).click();
  await expect(page.locator("h1")).toHaveText(label === "HOME" ? "GARAGE" : label);
}

/** 商品を1件登録し、詳細画面を開いた状態にする */
export async function addProduct(page: Page, p: { number: string; name: string; jan?: string; maker?: string; confirmed?: boolean }) {
  await openTab(page, "CATALOG");
  await page.getByRole("button", { name: "商品を追加" }).click();
  await page.getByTestId("field-number").fill(p.number);
  if (p.jan) await page.getByTestId("field-jan").fill(p.jan);
  await page.getByTestId("field-name").fill(p.name);
  if (p.maker) await page.getByTestId("field-maker").fill(p.maker);
  if (p.confirmed) {
    await page.getByRole("switch", { name: "1/64であることを確認済み" }).check();
    await page.getByLabel("登録状態").selectOption("confirmed");
  }
  await page.getByTestId("save-product").click();
}

export async function addUnits(page: Page, count: number, price?: number) {
  await page.getByRole("button", { name: /所有済みにする|もう1台追加/ }).click();
  for (let i = 1; i < count; i++) await page.getByRole("button", { name: "1台増やす" }).click();
  if (price !== undefined) await page.getByTestId("field-price").fill(String(price));
  await page.getByTestId("save-unit").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
