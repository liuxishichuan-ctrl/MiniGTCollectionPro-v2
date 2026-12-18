import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// オフラインで使えるように Service Worker を登録する（本番ビルドだけ。開発中はキャッシュで混乱しないよう使わない）
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("Service Worker を登録できませんでした", e));
  });
}

// ブラウザがデータを自動で消さないよう、最初に許可を求める（ホーム画面に追加した PWA では許可されやすい）
navigator.storage?.persist?.().catch(() => undefined);
