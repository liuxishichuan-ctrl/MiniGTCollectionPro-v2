// URL の # 以降で画面を切り替える（GitHub Pages など、サーバーの設定を変えられない場所でも動くように）
import { useEffect, useState } from "react";

export interface Route {
  path: string;
  parts: string[];
  query: URLSearchParams;
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, "") || "/";
  const [path, qs = ""] = raw.split("?");
  const clean = path.startsWith("/") ? path : `/${path}`;
  return { path: clean, parts: clean.split("/").filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(qs) };
}

export function href(path: string): string {
  return `#${path}`;
}

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  const url = href(path);
  if (opts.replace) history.replaceState(history.state, "", url);
  else history.pushState(null, "", url);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** アプリを開いた最初の履歴に印を付ける（そこから先は「戻る」で前の画面へ、最初の画面なら fallback へ） */
export function markEntryPoint() {
  history.replaceState({ minigtRoot: true }, "", location.href);
}

export function goBack(fallback: string) {
  if (history.state && (history.state as { minigtRoot?: boolean }).minigtRoot) navigate(fallback, { replace: true });
  else history.back();
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const fn = () => setRoute(parseHash(location.hash));
    window.addEventListener("hashchange", fn);
    window.addEventListener("popstate", fn);
    return () => { window.removeEventListener("hashchange", fn); window.removeEventListener("popstate", fn); };
  }, []);
  return route;
}
