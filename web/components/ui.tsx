"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export const PALETTE = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-surface p-5 sm:p-6 ${className}`}>{children}</div>;
}

export function Stat({ label, value, sub, tone }: { label: ReactNode; value: string; sub?: string; tone?: "pos" | "neg" }) {
  const color = tone === "pos" ? "text-pos" : tone === "neg" ? "text-neg" : "text-text";
  return (
    <div className="min-w-0">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

/** The one number that answers the calculator's question, with room for a sentence or a progress bar. */
export function Highlight({
  label,
  value,
  tone,
  children,
}: {
  label: string;
  value: string;
  tone?: "pos" | "neg";
  children?: ReactNode;
}) {
  const color = tone === "pos" ? "text-pos" : tone === "neg" ? "text-neg" : "text-text";
  return (
    <div className="rounded-2xl border border-line bg-gradient-to-b from-surface-2 to-surface p-5 sm:p-6" aria-live="polite">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-1 text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl ${color}`}>{value}</p>
      {children && <div className="mt-4 text-sm leading-relaxed text-muted">{children}</div>}
    </div>
  );
}

/** Thin progress bar: how much of a target is already covered. */
export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const f = max > 0 ? Math.min(1, Math.max(0, value / max)) : 1;
  return (
    <div>
      <div
        className="h-2 overflow-hidden rounded-full bg-bg"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(f * 100)}
      >
        <div className={`h-full rounded-full ${f >= 1 ? "bg-pos" : "bg-accent"}`} style={{ width: `${f * 100}%` }} />
      </div>
      <p className="mt-2 text-xs text-muted">{label}</p>
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = "primary",
  size = "md",
  disabled,
  type = "button",
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost";
  size?: "md" | "lg";
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  const pad = size === "lg" ? "px-6 py-3 text-base" : "px-5 py-2.5 text-sm";
  const base = `inline-flex items-center justify-center gap-2 rounded-full font-medium transition disabled:opacity-40 ${pad}`;
  const style =
    variant === "primary"
      ? "bg-text text-bg hover:bg-white"
      : "border border-line text-text hover:border-muted hover:bg-surface-2";
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`${base} ${style} ${className}`}>
      {children}
    </button>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  suffix = "€",
  step = 1,
  min = 0,
  max,
  hint,
  labelClassName = "",
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  suffix?: string;
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
  /** Extra classes for the label, e.g. "sm:sr-only" when a table header already names the column. */
  labelClassName?: string;
}) {
  return (
    <label className="block">
      <span className={`mb-1 block text-sm text-muted ${labelClassName}`}>{label}</span>
      <div className="flex items-center rounded-xl border border-line bg-surface-2 focus-within:border-accent">
        <input
          type="number"
          inputMode="decimal"
          className="w-full bg-transparent px-3 py-2.5 text-text tabular-nums outline-none"
          value={Number.isFinite(value) ? value : ""}
          step={step}
          min={min}
          max={max}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
        />
        {suffix && <span className="pr-3 text-sm text-muted">{suffix}</span>}
      </div>
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div>
      <div className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-surface p-1" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={`whitespace-nowrap rounded-full px-4 py-1.5 text-sm transition ${
              value === o.value ? "bg-text text-bg" : "text-muted hover:text-text"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Page level tabs: one row that scrolls sideways on phones instead of wrapping. */
export function Tabs<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
      <div role="tablist" aria-label={label} className="inline-flex gap-1 rounded-full border border-line bg-surface p-1">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={value === o.value}
            onClick={(e) => {
              onChange(o.value);
              e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
            className={`whitespace-nowrap rounded-full px-4 py-2 text-sm transition ${
              value === o.value ? "bg-text text-bg" : "text-muted hover:text-text"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "warn" | "pos";
  title?: string;
  children: ReactNode;
}) {
  const border = tone === "warn" ? "border-warn/50" : tone === "pos" ? "border-pos/40" : "border-line";
  const dot = tone === "warn" ? "bg-warn" : tone === "pos" ? "bg-pos" : "bg-muted";
  return (
    <div className={`flex gap-3 rounded-xl border ${border} bg-surface-2 px-4 py-3 text-sm leading-relaxed`}>
      <span aria-hidden className={`mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
      <div className="min-w-0">
        {title && <strong className="font-medium">{title}: </strong>}
        {children}
      </div>
    </div>
  );
}

/** A word with a short explanation that opens on tap or hover. Keyboard and screen reader friendly. */
export function Term({ children, tip }: { children: ReactNode; tip: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <span ref={ref} className="relative inline">
      <button
        type="button"
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        className="cursor-help underline decoration-muted decoration-dotted underline-offset-4 [text-transform:inherit]"
      >
        {children}
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className="absolute left-0 top-full z-30 mt-2 block w-64 max-w-[80vw] rounded-xl border border-line bg-surface-2 p-3 text-left text-sm font-normal leading-relaxed text-text shadow-xl shadow-black/40"
        >
          {tip}
        </span>
      )}
    </span>
  );
}

/** Five steps from cautious to aggressive with the current profile highlighted. */
export function RiskMeter({ level, labels }: { level: number; labels: [string, string] }) {
  return (
    <div>
      <div className="flex gap-1" role="img" aria-label={`${level}/5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className={`h-2 flex-1 rounded-full ${i <= level ? "" : "bg-surface-2"}`}
            style={i <= level ? { background: `color-mix(in srgb, var(--c1) ${40 + i * 12}%, var(--surface-2))` } : undefined}
          />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-muted">
        <span>{labels[0]}</span>
        <span>{labels[1]}</span>
      </div>
    </div>
  );
}

/** Horizontal stacked bar with legend. */
export function AllocationBar({
  items,
  format = (v) => `${(v * 100).toFixed(1)} %`,
  columns = 2,
}: {
  items: { label: string; value: number }[];
  format?: (v: number) => string;
  columns?: 1 | 2;
}) {
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-2">
        {items.map((it, i) => (
          <div
            key={it.label}
            title={`${it.label}: ${format(it.value)}`}
            style={{ width: `${it.value * 100}%`, background: PALETTE[i % PALETTE.length] }}
            className="h-full border-r-2 border-surface last:border-r-0"
          />
        ))}
      </div>
      <ul className={`mt-4 grid grid-cols-1 gap-x-6 gap-y-2 ${columns === 2 ? "sm:grid-cols-2" : ""}`}>
        {items.map((it, i) => (
          <li key={it.label} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
              <span className="truncate">{it.label}</span>
            </span>
            <span className="tabular-nums text-muted">{format(it.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Measures an element's width so SVG text can be drawn at real pixel sizes on any screen. */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Minimal responsive line chart (one or two series) drawn as SVG. */
export function LineChart({
  series,
  xLabel,
  format,
}: {
  series: { name: string; values: number[]; color?: string; dashed?: boolean }[];
  xLabel?: (i: number) => string;
  format: (v: number) => string;
}) {
  const [ref, W] = useWidth<HTMLElement>(640);
  const H = W < 480 ? 200 : 240;
  const fs = 12;
  const pad = { l: 2, r: 2, t: 20, b: 26 };
  const n = Math.max(...series.map((s) => s.values.length), 1);
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (i: number) => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const ticks = [0, 0.5, 1].map((f) => f * max);
  const first = series[0];
  return (
    <figure ref={ref}>
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="img"
        aria-label={series.map((s) => s.name).join(", ")}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray="2 4" />
            <text x={W - pad.r} y={y(t) - 6} textAnchor="end" fontSize={fs} fill="var(--muted)">
              {format(t)}
            </text>
          </g>
        ))}
        {first && first.values.length > 1 && (
          <polygon
            fill={first.color ?? PALETTE[0]}
            fillOpacity={0.08}
            points={`${x(0)},${y(0)} ${first.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} ${x(first.values.length - 1)},${y(0)}`}
          />
        )}
        {series.map((s, si) => (
          <polyline
            key={s.name}
            fill="none"
            stroke={s.color ?? PALETTE[si]}
            strokeWidth={series.length > 3 ? 2 : 2.5}
            strokeDasharray={s.dashed ? "6 5" : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
          />
        ))}
        {xLabel &&
          [0, Math.floor((n - 1) / 2), n - 1].map((i) => (
            <text key={i} x={x(i)} y={H - 6} fontSize={fs} fill="var(--muted)" textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>
              {xLabel(i)}
            </text>
          ))}
      </svg>
      {series.length > 1 && (
        <figcaption className="mt-2 flex flex-wrap gap-4 text-xs text-muted">
          {series.map((s, si) => (
            <span key={s.name} className="flex items-center gap-1.5">
              <span
                className="h-0.5 w-4 rounded"
                style={
                  s.dashed
                    ? { backgroundImage: `linear-gradient(90deg, ${s.color ?? PALETTE[si]} 60%, transparent 60%)`, backgroundSize: "6px 2px" }
                    : { background: s.color ?? PALETTE[si] }
                }
              />
              {s.name}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}
