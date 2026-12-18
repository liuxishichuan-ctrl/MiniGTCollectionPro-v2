// 共通の部品（iPhone 版の Components.swift・Theme.swift に相当）
import { type ReactNode, useEffect, useRef, useState } from "react";
import { CatalogState, ProductStatus, SubsetStats } from "../core";
import type { ProductRecord } from "../data/db";
import { catalogStateOf, type Library, statusOf } from "../data/model";
import { CollectionRepository } from "../data/repository";
import * as I from "./icons";
import { Format } from "./format";
import { href } from "./router";
import { useToast } from "./toast";

export function Eyebrow({ children, color }: { children: ReactNode; color?: string }) {
  return <div className="eyebrow" style={color ? { color } : undefined}>{children}</div>;
}

export function Panel({ children, className = "", ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return <section className={`panel ${className}`} {...rest}>{children}</section>;
}

export function Tag({ text, tint }: { text: string; tint?: string }) {
  return <span className="tag" style={tint ? ({ "--tag": tint } as React.CSSProperties) : undefined}>{text}</span>;
}

export function StatBlock({ label, value, foot }: { label: string; value: string; foot?: string | null }) {
  return (
    <div className="stat">
      <Eyebrow>{label}</Eyebrow>
      <div className="value display num">{value}</div>
      {foot ? <div className="foot tiny faint">{foot}</div> : null}
    </div>
  );
}

export function RateBar({ title, stats, highlight = false }: { title: string; stats: SubsetStats; highlight?: boolean }) {
  const rate = SubsetStats.rate(stats);
  return (
    <div className={`ratebar ${highlight ? "hl" : ""}`}>
      <div className="head">
        <span className="title">{title}</span>
        <span className="mono tiny muted">{stats.owned} / {stats.total}</span>
        <span className="pct mono">{Format.percent(rate)}</span>
      </div>
      <div className="track" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate ?? 0}>
        <div className="fill" style={{ width: `${rate ?? 0}%` }} />
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, message }: { icon: ReactNode; title: string; message: string }) {
  return (
    <div className="empty">
      {icon}
      <div className="title display">{title}</div>
      <div className="msg">{message}</div>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** 商品画像。画像がなければ商品番号入りのプレースホルダー（架空の画像は出さない） */
export function ProductImage({ url, productNumber, className = "", radius }: { url: string | null; productNumber: string; className?: string; radius?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  return (
    <div className={`pimg ${className}`} style={radius ? { borderRadius: radius } : undefined}>
      {url && !failed ? (
        <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        <div className="ph">
          {url ? <I.PhotoAlert /> : <I.CarSide />}
          {productNumber ? <span className="mono">{productNumber}</span> : null}
        </div>
      )}
    </div>
  );
}

/** 欲しい❤️ボタン。タップで弾む */
export function HeartButton({ productID, on, size = 34 }: { productID: string; on: boolean; size?: number }) {
  const toast = useToast();
  const [pop, setPop] = useState(false);
  return (
    <button
      type="button"
      className={`heart ${on ? "on" : ""} ${pop ? "pop" : ""}`}
      style={{ width: size, height: size }}
      aria-label={on ? "欲しいを解除" : "欲しいに追加"}
      aria-pressed={on}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setPop(false);
        requestAnimationFrame(() => setPop(true));
        navigator.vibrate?.(8);
        CollectionRepository.toggleWish(productID).catch((err) => toast.error(err));
      }}
    >
      <I.Heart filled={on} />
    </button>
  );
}

export function ProductCard({ p, lib }: { p: ProductRecord; lib: Library }) {
  const owned = lib.ownedCount(p.productID);
  return (
    <a className="card" href={href(`/product/${p.productID}`)}>
      <div className="pimg-wrap" style={{ position: "relative" }}>
        <ProductImage url={p.imageURL} productNumber={p.productNumber} className="ratio-43" />
        <span className="overlay-tr"><HeartButton productID={p.productID} on={!!lib.wishOf(p.productID)} size={30} /></span>
        {owned > 0 ? <span className="overlay-bl owned-badge">{owned > 1 ? `所有 ×${owned}` : "所有"}</span> : null}
      </div>
      <div style={{ padding: "0 2px" }}>
        <div className="num mono">{p.productNumber}</div>
        <div className="name">{p.name}</div>
      </div>
    </a>
  );
}

export function ProductRow({ p, lib, showStatus = true, current = false, trailing, to }: { p: ProductRecord; lib: Library; showStatus?: boolean; current?: boolean; trailing?: ReactNode; to?: string }) {
  const owned = lib.ownedCount(p.productID);
  const state = catalogStateOf(p);
  const status = statusOf(p);
  return (
    <a className="prow" href={href(to ?? `/product/${p.productID}`)} aria-current={current ? "true" : undefined}>
      <ProductImage url={p.imageURL} productNumber="" radius={10} />
      <div className="info">
        <span className="num mono">{p.productNumber}</span>
        <span className="name">{p.name}</span>
        {showStatus && (owned > 0 || state !== "confirmed" || ProductStatus.isNewArrival(status)) ? (
          <span className="tags">
            {owned > 0 ? <Tag text={`所有 ×${owned}`} tint="var(--text1)" /> : null}
            {state !== "confirmed" ? <Tag text={CatalogState.label(state)} tint="var(--warning)" /> : null}
            {ProductStatus.isNewArrival(status) ? <Tag text={ProductStatus.label(status)} tint="var(--accent)" /> : null}
          </span>
        ) : null}
      </div>
      {trailing}
      <HeartButton productID={p.productID} on={!!lib.wishOf(p.productID)} size={30} />
    </a>
  );
}

/** 「…」メニュー */
export function Menu({ items, label = "メニュー" }: { items: ({ label: string; icon?: ReactNode; danger?: boolean; onSelect: () => void } | null)[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const list = items.filter((x): x is NonNullable<typeof x> => x !== null);
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="iconbtn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}><I.More /></button>
      {open ? (
        <div className="menu-pop" role="menu">
          {list.map((it) => (
            <button key={it.label} type="button" role="menuitem" className={it.danger ? "danger" : ""} onClick={() => { setOpen(false); it.onSelect(); }}>
              {it.icon}{it.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

export function Banner({ kind = "info", children }: { kind?: "info" | "warn"; children: ReactNode }) {
  return <div className={`banner ${kind}`}>{kind === "warn" ? <I.Alert /> : <I.Info />}<div>{children}</div></div>;
}

/** オンライン・オフラインの状態 */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const fn = () => setMatch(mq.matches);
    fn();
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [query]);
  return match;
}
