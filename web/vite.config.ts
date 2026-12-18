/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

/**
 * Service Worker（オフライン用）を作る。ビルドで出来たファイルの一覧を埋め込み、最初の表示で全部をキャッシュする。
 * 外部のライブラリ（workbox など）は使わず、public/sw-template.js に一覧を差し込むだけにしている。
 */
function serviceWorker(): Plugin {
  return {
    name: "minigt-service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const template = readFileSync(new URL("./src/sw-template.js", import.meta.url), "utf8");
      const assets = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
      const files = ["./", "./index.html", "./manifest.webmanifest", ...assets.map((f) => "./" + f),
        "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png"];
      const version = `${pkg.version}-${Date.now().toString(36)}`;
      const source = template
        .replace("__PRECACHE__", JSON.stringify([...new Set(files)], null, 2))
        .replace("__VERSION__", JSON.stringify(version));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    // GitHub Pages などでサブフォルダに置く場合は .env で VITE_BASE_PATH=/リポジトリ名/ を指定する
    base: env.VITE_BASE_PATH || "./",
    plugins: [react(), serviceWorker()],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    build: {
      target: "es2022",
      sourcemap: false,
    },
    server: { host: true, port: 5173 },
    preview: { host: true, port: 4173 },
    test: {
      globals: true,
      environment: "node",
      include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
      reporters: ["default"],
    },
  };
});
