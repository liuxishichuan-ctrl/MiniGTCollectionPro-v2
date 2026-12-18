// 全体の枠：スマホは下のタブ、PC は左のメニュー（同じ画面を縮めるのではなく、配置を変える）
import { type ReactNode, useEffect, useState } from "react";
import * as I from "../ui/icons";
import { href, type Route } from "../ui/router";
import { useOnline } from "../ui/components";

const tabs = [
  { key: "home", path: "/", label: "HOME", icon: <I.Gauge /> },
  { key: "catalog", path: "/catalog", label: "CATALOG", icon: <I.Grid /> },
  { key: "collection", path: "/collection", label: "COLLECTION", icon: <I.Cars /> },
  { key: "market", path: "/market", label: "MARKET", icon: <I.Chart /> },
  { key: "settings", path: "/settings", label: "SETTINGS", icon: <I.Sliders /> },
];

export function activeTab(route: Route): string {
  const first = route.parts[0];
  if (!first) return "home";
  if (first === "product") return route.query.get("from") ?? "catalog";
  return first;
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const active = activeTab(route);
  const online = useOnline();
  return (
    <div className="app">
      <nav className="sidebar" aria-label="メインメニュー">
        <div className="brand">
          <div className="brand-mark display">MINI GT</div>
          <div className="brand-sub eyebrow">Collection Pro</div>
        </div>
        {tabs.map((t) => (
          <a key={t.key} className="navlink" href={href(t.path)} aria-current={active === t.key ? "page" : undefined}>
            {t.icon}{t.label}
          </a>
        ))}
        <div className="sidebar-foot tiny faint">
          {online ? "オンライン" : "オフライン（端末内のデータで動いています）"}
          <div>v{__APP_VERSION__}</div>
        </div>
      </nav>
      <main className="main" id="main">{children}</main>
      <nav className="tabbar" aria-label="メインメニュー">
        {tabs.map((t) => (
          <a key={t.key} className="tab" href={href(t.path)} aria-current={active === t.key ? "page" : undefined}>
            {t.icon}<span>{t.label}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}

export function TopBar({ title, leading, actions, small }: { title: string; leading?: ReactNode; actions?: ReactNode; small?: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 4);
    fn();
    window.addEventListener("scroll", fn, { passive: true });
    return () => window.removeEventListener("scroll", fn);
  }, []);
  return (
    <header className={`topbar ${scrolled ? "scrolled" : ""}`}>
      {leading}
      <h1 className={`topbar-title display ${small ? "small-title" : ""}`} style={{ margin: 0 }}>{title}</h1>
      {actions ? <div className="topbar-actions">{actions}</div> : null}
    </header>
  );
}
