// アプリ本体：データベースを開き（失敗しても消さない）、画面を切り替える
import { useEffect, useState } from "react";
import { getDB } from "./data/db";
import { Settings, SnapshotService } from "./data/repository";
import { CatalogPage } from "./pages/CatalogPage";
import { CollectionPage } from "./pages/CollectionPage";
import { HomePage } from "./pages/HomePage";
import { MarketPage } from "./pages/MarketPage";
import { ProductDetailPage } from "./pages/ProductDetailPage";
import { SettingsPage } from "./pages/SettingsPage";
import { Shell } from "./pages/Shell";
import * as I from "./ui/icons";
import { LibraryProvider } from "./ui/library";
import { markEntryPoint, useRoute } from "./ui/router";
import { ToastProvider } from "./ui/toast";

type Startup = { state: "opening" } | { state: "ready" } | { state: "failed"; message: string };

export function App() {
  const [startup, setStartup] = useState<Startup>({ state: "opening" });
  useEffect(() => {
    markEntryPoint();
    (async () => {
      const db = getDB();
      await db.open();
      // アプリのバージョンが変わったら、開いた直後の全データを世代バックアップに残す（iPhone 版の StoreSnapshot と同じ考え方）
      const last = await Settings.get<string | null>("lastSnapshotVersion", null);
      if (last !== __APP_VERSION__) {
        if ((await db.products.count()) > 0) await SnapshotService.take(`v${__APP_VERSION__}`).catch(() => undefined);
        await Settings.set("lastSnapshotVersion", __APP_VERSION__);
      }
      setStartup({ state: "ready" });
    })().catch((e) => setStartup({ state: "failed", message: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }));
  }, []);

  if (startup.state === "failed") return <StartupFailure message={startup.message} />;
  if (startup.state === "opening") return <Loading />;
  return (
    <ToastProvider>
      <LibraryProvider fallback={<Loading />}>
        <Routes />
      </LibraryProvider>
    </ToastProvider>
  );
}

function Routes() {
  const route = useRoute();
  useEffect(() => { window.scrollTo(0, 0); }, [route.path]);
  const [first, second] = route.parts;
  let page;
  if (!first) page = <HomePage />;
  else if (first === "catalog") page = <CatalogPage selectedID={second ?? null} />;
  else if (first === "product" && second) page = <ProductDetailPage productID={second} from={route.query.get("from") ?? "catalog"} />;
  else if (first === "collection") page = <CollectionPage />;
  else if (first === "market") page = <MarketPage />;
  else if (first === "settings") page = <SettingsPage />;
  else page = <HomePage />;
  return <Shell route={route}><div key={route.path}>{page}</div></Shell>;
}

function Loading() {
  return <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }} className="eyebrow">読み込み中…</div>;
}

/** データベースを開けなかったときの画面。データには触らず、復旧方法だけを示す */
function StartupFailure({ message }: { message: string }) {
  return (
    <div className="page" style={{ paddingTop: 60, maxWidth: 640 }}>
      <div className="stack">
        <I.Alert width={40} height={40} style={{ color: "var(--warning)" }} />
        <h1 className="display" style={{ fontSize: 24, margin: 0 }}>データベースを開けませんでした</h1>
        <p className="muted">データは削除していません。ブラウザのデータを消したり、別のブラウザで開き直したりせず、このままにしてください。
          プライベートブラウズ（シークレットモード）では保存できないことがあります。通常のウィンドウで開き直してください。
          直前のバックアップファイルがあれば、開けるようになった後で「設定 → バックアップから復元」で戻せます。</p>
        <code className="mono tiny faint" style={{ userSelect: "text", wordBreak: "break-all" }}>{message}</code>
        <button type="button" className="btn" onClick={() => location.reload()}>もう一度開く</button>
      </div>
    </div>
  );
}
