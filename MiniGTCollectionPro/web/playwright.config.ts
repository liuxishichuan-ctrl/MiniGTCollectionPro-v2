// 画面操作のテスト（E2E）。本番と同じビルドを起動して、ブラウザで実際に操作する。
// - desktop：PC の Chrome（1440×900）
// - iphone ：iPhone 13 の画面サイズ・タッチ操作（エンジンは Chromium。本物の Safari ではない）
// - webkit-iphone：Safari と同じ WebKit で確かめる（npx playwright install webkit が必要。E2E_WEBKIT=1 のときだけ実行）
import { defineConfig, devices } from "@playwright/test";

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;
const chromium = { launchOptions: executablePath ? { executablePath } : {} };

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "test-results/e2e-results.json" }]],
  use: {
    baseURL: "http://localhost:4173/",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, ...chromium } },
    { name: "iphone", use: { ...devices["iPhone 13"], browserName: "chromium", ...chromium } },
    ...(process.env.E2E_WEBKIT ? [{ name: "webkit-iphone", use: { ...devices["iPhone 13"] } }] : []),
  ],
  webServer: {
    command: "npm run build && npm run preview -- --port 4173 --strictPort",
    url: "http://localhost:4173/",
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
