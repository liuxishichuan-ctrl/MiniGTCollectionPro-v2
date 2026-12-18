// 線のアイコン（外部のアイコン素材は使わない。オフラインでも表示できるように SVG を直接書く）
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const base = (props: P) => ({
  viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const, "aria-hidden": true, ...props,
});

export const Gauge = (p: P) => <svg {...base(p)}><path d="M4.5 17a8 8 0 1 1 15 0" /><path d="M12 13l4-4" /><circle cx="12" cy="13" r="1.4" fill="currentColor" /><path d="M7 9.5l.9.6M12 6.5v1M17 9.5l-.9.6" /></svg>;
export const Grid = (p: P) => <svg {...base(p)}><rect x="4" y="4" width="7" height="7" rx="1.6" /><rect x="13" y="4" width="7" height="7" rx="1.6" /><rect x="4" y="13" width="7" height="7" rx="1.6" /><rect x="13" y="13" width="7" height="7" rx="1.6" /></svg>;
export const Cars = (p: P) => <svg {...base(p)}><path d="M3 15.5v-2.2c0-.6.3-1.1.8-1.4l1.6-.9 1.7-2.6c.3-.5.9-.8 1.5-.8h5.2c.6 0 1.1.3 1.5.8l1.9 2.6 2.4.6c.8.2 1.4.9 1.4 1.7v2.2" /><path d="M2.5 15.5h19" /><circle cx="7" cy="16" r="1.8" /><circle cx="17" cy="16" r="1.8" /></svg>;
export const Chart = (p: P) => <svg {...base(p)}><path d="M4 19h16" /><path d="M5 15l4.5-4.5 3.5 3L19 7" /><path d="M15 7h4v4" /></svg>;
export const Sliders = (p: P) => <svg {...base(p)}><path d="M5 7h9M18 7h1M5 17h3M12 17h7" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>;
export const Heart = ({ filled, ...p }: P & { filled?: boolean }) => <svg {...base(p)} fill={filled ? "currentColor" : "none"}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>;
export const Star = ({ filled, ...p }: P & { filled?: boolean }) => <svg {...base(p)} fill={filled ? "currentColor" : "none"}><path d="M12 4l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z" /></svg>;
export const Plus = (p: P) => <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>;
export const PlusCircle = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M12 8v8M8 12h8" /></svg>;
export const Search = (p: P) => <svg {...base(p)}><circle cx="11" cy="11" r="6" /><path d="M16 16l4 4" /></svg>;
export const More = (p: P) => <svg {...base(p)}><circle cx="5.5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="18.5" cy="12" r="1.3" fill="currentColor" /></svg>;
export const Back = (p: P) => <svg {...base(p)}><path d="M15 5l-7 7 7 7" /></svg>;
export const List = (p: P) => <svg {...base(p)}><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" fill="currentColor" /><circle cx="4.5" cy="12" r="1" fill="currentColor" /><circle cx="4.5" cy="18" r="1" fill="currentColor" /></svg>;
export const Trash = (p: P) => <svg {...base(p)}><path d="M4 7h16M9 7V4.8h6V7M6.5 7l.8 12.2h9.4l.8-12.2" /></svg>;
export const Pencil = (p: P) => <svg {...base(p)}><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 6l3 3" /></svg>;
export const Merge = (p: P) => <svg {...base(p)}><path d="M6 4v5a5 5 0 0 0 5 5h7" /><path d="M18 4v5" /><path d="M15 11l3 3-3 3" /></svg>;
export const Yen = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M8.5 7.5L12 12l3.5-4.5M12 12v5M9 12.5h6M9 15h6" /></svg>;
export const Undo = (p: P) => <svg {...base(p)}><path d="M9 7L5 11l4 4" /><path d="M5 11h9a5 5 0 0 1 0 10h-2" /></svg>;
export const CarSide = (p: P) => <svg {...base(p)} strokeWidth={1.2}><path d="M2.5 15v-1.8c0-.7.4-1.3 1-1.6L7 10l2.2-2.6c.4-.5 1-.7 1.6-.7h4.4c.7 0 1.3.3 1.7.8L19 10l1.6.4c.9.2 1.4 1 1.4 1.8V15h-1.6" /><path d="M8.6 15h6.8" /><path d="M5 15H2.5" /><circle cx="6.8" cy="15.4" r="1.9" /><circle cx="17.2" cy="15.4" r="1.9" /></svg>;
export const PhotoAlert = (p: P) => <svg {...base(p)} strokeWidth={1.2}><rect x="3" y="5" width="15" height="12" rx="2" /><path d="M3 14l4-4 4 4 2-2 5 5" /><path d="M20 9v5M20 17v.5" /></svg>;
export const Check = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12.5l2.4 2.3 4.6-5" /></svg>;
export const Bag = (p: P) => <svg {...base(p)}><path d="M5.5 8h13l-1 12h-11z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></svg>;
export const Clock = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>;
export const Alert = (p: P) => <svg {...base(p)}><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.3" /></svg>;
export const Info = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.3" /></svg>;
export const Offline = (p: P) => <svg {...base(p)}><path d="M3 9a14 14 0 0 1 18 0M6 12.5a9 9 0 0 1 12 0M9 16a4 4 0 0 1 6 0" /><path d="M4 4l16 16" /></svg>;
export const Download = (p: P) => <svg {...base(p)}><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" /></svg>;
export const Upload = (p: P) => <svg {...base(p)}><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19h14" /></svg>;
export const Close = (p: P) => <svg {...base(p)}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const Box = (p: P) => <svg {...base(p)}><path d="M4 8l8-4 8 4v8l-8 4-8-4z" /><path d="M4 8l8 4 8-4M12 12v8" /></svg>;
