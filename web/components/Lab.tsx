"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  api,
  type Holding,
  type LabHistory,
  type LabResult,
  type RebalanceRule,
  type Strategy,
} from "@/lib/api";
import { eur, pct } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { KEYS, load, save, type SavedModel } from "@/lib/storage";
import { useCalc } from "@/lib/useCalc";
import { AllocationBar, Button, Card, LineChart, Notice, NumberField, PALETTE, Segmented, Tabs, Term } from "./ui";

type Catalog = { symbol: string; name: string; short: string; kind: string; isin: string }[];
type Row = { identifier: string; name: string; kind: Holding["kind"]; rate: number | null; weight: number };
type Source = "portfolio" | "model" | "own";

interface Settings {
  strategies: Strategy[];
  maxWeight: number; // %
  startYear: number | null;
  rebalance: RebalanceRule;
  initial: number;
  monthly: number;
  costPct: number; // % per trade
  walkForward: boolean;
  lookback: number; // years
}

const STORE = "po.lab";
const ALL: Strategy[] = ["min_variance", "max_sharpe", "max_diversification", "risk_parity", "inverse_volatility", "equal_weight"];
const DEFAULTS: Settings = {
  strategies: ["min_variance", "max_sharpe", "equal_weight"],
  maxWeight: 100,
  startYear: null,
  rebalance: "quarterly",
  initial: 10000,
  monthly: 0,
  costPct: 0.1,
  walkForward: false,
  lookback: 3,
};
const SAMPLE: Row[] = [
  { identifier: "EUNL.DE", name: "", kind: "", rate: null, weight: 60 },
  { identifier: "IS3N.DE", name: "", kind: "", rate: null, weight: 10 },
  { identifier: "SXRQ.DE", name: "", kind: "", rate: null, weight: 20 },
  { identifier: "4GLD.DE", name: "", kind: "", rate: null, weight: 10 },
];
// One colour per portfolio, the same in the cards, the risk chart and the history chart.
const COLOR: Record<string, string> = {
  current: "#E7E7EB",
  min_variance: PALETTE[0],
  max_sharpe: PALETTE[2],
  max_diversification: PALETTE[6],
  risk_parity: PALETTE[1],
  inverse_volatility: PALETTE[3],
  equal_weight: PALETTE[4],
};
const colorOf = (id: string) => COLOR[id.replace(/^wf_/, "")] ?? PALETTE[5];

const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

function fromPortfolio(h: Holding[]): Row[] {
  const total = h.reduce((s, x) => s + (x.value > 0 ? x.value : 0), 0);
  return h
    .filter((x) => x.value > 0 && (x.identifier || x.name))
    .map((x) => ({
      identifier: x.identifier,
      name: x.name,
      kind: x.kind,
      rate: x.rate,
      weight: total > 0 ? Math.round((x.value / total) * 1000) / 10 : 0,
    }));
}

function fromModel(m: SavedModel): Row[] {
  return Object.entries(m.allocation)
    .filter(([c, w]) => w > 0 && m.suggestions[c])
    .map(([c, w]) => ({ identifier: m.suggestions[c], name: "", kind: "" as const, rate: null, weight: Math.round(w * 1000) / 10 }));
}

export function Lab() {
  const mounted = useMounted();
  const { tx } = useLang();
  return (
    <div className="py-10 sm:py-16">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{tx("Optimizar y probar", "Optimise and test")}</h1>
      <p className="mt-3 max-w-2xl text-muted">
        {tx(
          "Elige unos productos y compara formas de repartir el dinero entre ellos: la que tienes, la de menos riesgo y la que más rentabilidad espera por cada punto de riesgo. Después mira qué habría pasado con cada una en los últimos años.",
          "Pick a few products and compare ways of splitting money between them: yours, the lowest-risk one and the one with the most expected return per unit of risk. Then see how each would have done in recent years.",
        )}
      </p>
      {mounted ? <Page /> : <div className="mt-8 h-64 animate-pulse rounded-2xl bg-surface" />}
    </div>
  );
}

function Page() {
  const { tx, lang } = useLang();
  const saved = useMemo(() => load<{ rows: Row[]; settings: Settings; source: Source } | null>(STORE, null), []);
  const portfolio = useMemo(() => fromPortfolio(load<Holding[]>(KEYS.portfolio, [])), []);
  const model = useMemo(() => load<SavedModel | null>(KEYS.model, null), []);
  const [source, setSource] = useState<Source>(
    () => saved?.source ?? (portfolio.length >= 2 ? "portfolio" : model ? "model" : "own"),
  );
  const [rows, setRows] = useState<Row[]>(() => {
    if (saved?.rows?.length) return saved.rows;
    if (portfolio.length >= 2) return portfolio;
    if (model) return fromModel(model);
    return SAMPLE;
  });
  const [settings, setSettings] = useState<Settings>(() => ({ ...DEFAULTS, ...(saved?.settings ?? {}) }));
  const set = (p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p }));
  useEffect(() => save(STORE, { rows, settings, source }), [rows, settings, source]);

  const pick = (s: Source) => {
    setSource(s);
    if (s === "portfolio") setRows(portfolio);
    if (s === "model" && model) setRows(fromModel(model));
  };

  const positions = useMemo<Holding[]>(
    () =>
      rows
        .filter((r) => r.identifier.trim() || r.name.trim())
        .map((r) => ({ identifier: r.identifier.trim(), name: r.name.trim(), value: Math.max(0, r.weight), cost: 0, kind: r.kind, rate: r.rate })),
    [rows],
  );
  const request = {
    positions,
    strategies: settings.strategies.length ? settings.strategies : DEFAULTS.strategies,
    max_weight: Math.min(1, Math.max(0.05, settings.maxWeight / 100)),
    start_year: settings.startYear,
    rebalance: settings.rebalance,
    initial: Math.max(1, settings.initial),
    monthly: Math.max(0, settings.monthly),
    cost_bps: Math.max(0, settings.costPct * 100),
    walk_forward_years: settings.walkForward ? Math.min(10, Math.max(1, settings.lookback)) : null,
    lang,
  };
  const enough = positions.length >= 2;
  const { data, error, loading } = useCalc<LabResult | null>(
    () => (enough ? api.lab(request) : Promise.resolve(null)),
    [request],
    400,
  );

  return (
    <div className="mt-8 grid grid-cols-1 gap-4">
      <Products
        rows={rows}
        setRows={(r) => {
          setRows(r);
          setSource("own");
        }}
        source={source}
        pick={pick}
        hasPortfolio={portfolio.length >= 2}
        hasModel={!!model}
      />
      {!enough && <Notice>{tx("Añade al menos dos productos para compararlos.", "Add at least two products to compare them.")}</Notice>}
      {enough && error && <Notice tone="warn">{error}</Notice>}
      {enough && !data && !error && <div className="h-72 animate-pulse rounded-2xl bg-surface" />}
      {enough && data && (
        <div className={`grid grid-cols-1 gap-4 transition-opacity ${loading ? "opacity-60" : ""}`}>
          {[...data.warnings, ...data.notes].map((w) => (
            <Notice key={w} tone="warn">
              {w}
            </Notice>
          ))}
          <Alternatives r={data} />
          <RiskReturn r={data} />
          <History r={data} settings={settings} set={set} />
          <Advanced r={data} settings={settings} set={set} />
        </div>
      )}
      <p className="mt-6 max-w-3xl text-xs leading-relaxed text-muted">
        {tx(
          "Herramienta educativa, no es asesoramiento financiero. La rentabilidad esperada usa las hipótesis a largo plazo de J.P. Morgan 2027; el riesgo y la historia salen de precios semanales en euros con dividendos reinvertidos. Rentabilidades pasadas no garantizan las futuras.",
          "Educational tool, not financial advice. Expected returns use J.P. Morgan's 2027 long-term assumptions; risk and history come from weekly euro prices with dividends reinvested. Past returns do not guarantee future ones.",
        )}
      </p>
    </div>
  );
}

// --------------------------------------------------------------------------- products

function Products({
  rows,
  setRows,
  source,
  pick,
  hasPortfolio,
  hasModel,
}: {
  rows: Row[];
  setRows: (r: Row[]) => void;
  source: Source;
  pick: (s: Source) => void;
  hasPortfolio: boolean;
  hasModel: boolean;
}) {
  const { tx } = useLang();
  const [catalog, setCatalog] = useState<Catalog>([]);
  useEffect(() => {
    api.instruments("", 200).then(setCatalog).catch(() => setCatalog([]));
  }, []);
  const total = rows.reduce((s, r) => s + (r.weight > 0 ? r.weight : 0), 0);
  const options: { value: Source; label: string }[] = [
    ...(hasPortfolio ? [{ value: "portfolio" as const, label: tx("Mi cartera", "My portfolio") }] : []),
    ...(hasModel ? [{ value: "model" as const, label: tx("Mi cartera modelo", "My model portfolio") }] : []),
    { value: "own", label: tx("Elegir productos", "Pick products") },
  ];
  const update = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));

  return (
    <Card>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-semibold">{tx("Productos", "Products")}</h2>
          <p className="mt-1 max-w-xl text-sm text-muted">
            {tx(
              "El peso es cómo repartes hoy. Si lo dejas a cero, el producto entra en las alternativas pero no en tu reparto.",
              "The weight is how you split today. Leave it at zero to include the product in the alternatives but not in your mix.",
            )}
          </p>
        </div>
        {options.length > 1 && <Segmented value={source} options={options} onChange={pick} label={tx("Origen", "Source")} />}
      </div>
      {!hasPortfolio && !hasModel && (
        <p className="mt-3 text-sm text-muted">
          {tx("También puedes traer tu ", "You can also bring your ")}
          <Link href="/cartera" className="underline underline-offset-4 hover:text-text">
            {tx("cartera", "portfolio")}
          </Link>
          {tx(" o la del ", " or the one from the ")}
          <Link href="/disenar" className="underline underline-offset-4 hover:text-text">
            {tx("cuestionario", "questionnaire")}
          </Link>
          .
        </p>
      )}

      <datalist id="lab-catalog">
        {catalog.map((c) => (
          <option key={c.symbol} value={c.isin || c.symbol}>
            {c.short || c.name}
          </option>
        ))}
      </datalist>

      <div aria-hidden className="mt-5 hidden px-3 pb-2 text-xs text-muted sm:grid sm:grid-cols-[minmax(0,1fr)_8rem_2.5rem] sm:gap-3">
        <span>{tx("Producto", "Product")}</span>
        <span>{tx("Peso hoy", "Weight today")}</span>
        <span />
      </div>
      <div className="mt-3 grid gap-2 sm:mt-0">
        {rows.map((r, i) => {
          const isCash = r.kind === "Account" || r.kind === "Deposit";
          const match = r.identifier ? catalog.find((c) => c.isin === r.identifier || c.symbol === r.identifier) : undefined;
          return (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_7rem_2.5rem] items-start gap-2 rounded-xl border border-line bg-bg/40 p-2 sm:grid-cols-[minmax(0,1fr)_8rem_2.5rem] sm:gap-3">
              <label className="block min-w-0">
                <span className="sr-only">{tx("Producto", "Product")}</span>
                <input
                  list={isCash ? undefined : "lab-catalog"}
                  value={isCash ? r.name : r.identifier || r.name}
                  maxLength={120}
                  placeholder={tx("Ej.: MSCI World, IE00B4L5Y983", "e.g. MSCI World, IE00B4L5Y983")}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (isCash) return update(i, { name: v });
                    const hit = v ? catalog.find((c) => c.isin === v || c.symbol === v) : undefined;
                    if (hit || (/^[A-Za-z0-9.\-]{2,15}$/.test(v) && !/\s/.test(v))) update(i, { identifier: v.trim(), name: "" });
                    else update(i, { identifier: "", name: v });
                  }}
                  className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 outline-none placeholder:text-muted/60 focus:border-accent"
                />
                <span className="mt-1 block truncate px-1 text-xs text-muted">
                  {isCash
                    ? tx(`Cuenta remunerada al ${((r.rate ?? 0) * 100).toFixed(2)} % TAE`, `Savings account at ${((r.rate ?? 0) * 100).toFixed(2)}%`)
                    : match
                      ? `${match.short || match.name} · ${match.kind}`
                      : r.name
                        ? tx("Sin ISIN: se aproxima por el nombre", "No ISIN: approximated from its name")
                        : " "}
                </span>
              </label>
              <NumberField label={tx("Peso", "Weight")} labelClassName="sr-only" value={r.weight} suffix="%" step={5} max={100} onChange={(v) => update(i, { weight: Math.max(0, Math.min(100, v)) })} />
              <button
                type="button"
                aria-label={tx("Quitar", "Remove")}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
                className="mt-1 grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setRows([...rows, { identifier: "", name: "", kind: "", rate: null, weight: 0 }])} disabled={rows.length >= 20}>
            + {tx("Añadir producto", "Add product")}
          </Button>
          <Button
            variant="ghost"
            onClick={() => setRows([...rows, { identifier: "", name: tx("Cuenta remunerada", "Savings account"), kind: "Account", rate: 0.02, weight: 0 }])}
            disabled={rows.length >= 20}
          >
            + {tx("Cuenta remunerada", "Savings account")}
          </Button>
        </div>
        {total > 0 && Math.abs(total - 100) > 0.5 && (
          <span className="text-xs text-muted">
            {tx(`Los pesos suman ${total.toFixed(0)} %; se reparten en proporción.`, `Weights add up to ${total.toFixed(0)}%; they are scaled.`)}
          </span>
        )}
      </div>
    </Card>
  );
}

// --------------------------------------------------------------------------- alternatives

function Alternatives({ r }: { r: LabResult }) {
  const { tx, lang } = useLang();
  const best = r.portfolios.reduce((a, b) => (b.sharpe > a.sharpe ? b : a), r.portfolios[0]);
  return (
    <section aria-labelledby="alt">
      <h2 id="alt" className="mb-3 text-lg font-semibold">
        {tx("Formas de repartir", "Ways to split")}
      </h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {r.portfolios.map((p) => {
          const items = r.assets
            .map((a, i) => ({ label: a.short || a.name, value: p.weights[i] }))
            .filter((x) => x.value >= 0.005)
            .sort((a, b) => b.value - a.value);
          return (
            <Card key={p.id} className={p.id === "current" ? "border-muted/60" : ""}>
              <div className="flex items-start justify-between gap-3">
                <h3 className="flex items-center gap-2 font-semibold">
                  <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorOf(p.id) }} />
                  {p.name}
                </h3>
                {p.id === best.id && r.portfolios.length > 1 && (
                  <span className="shrink-0 rounded-full border border-pos/40 px-2 py-0.5 text-xs text-pos">
                    {tx("Mejor equilibrio", "Best balance")}
                  </span>
                )}
              </div>
              <p className="mt-1 min-h-[2.5rem] text-sm text-muted">
                {p.explain || tx("Los pesos que has puesto arriba.", "The weights you entered above.")}
              </p>
              <div className="mt-4">
                <AllocationBar items={items} format={(v) => pct(v, lang)} columns={1} />
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4 text-sm">
                <div>
                  <dt className="text-xs text-muted">
                    <Term tip={tx("Media anual a largo plazo según las hipótesis de J.P. Morgan, ya descontados los costes de cada producto.", "Long-term yearly average from J.P. Morgan's assumptions, after each product's fees.")}>
                      {tx("Esperada", "Expected")}
                    </Term>
                  </dt>
                  <dd className="mt-1 font-semibold tabular-nums">{pct(p.expected_return, lang)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">
                    <Term tip={tx("Cuánto suele oscilar en un año. Con un 15 %, un año normal puede quedar 15 puntos por encima o por debajo de lo esperado, y uno malo bastante más.", "How much it usually swings in a year. At 15%, a normal year can end 15 points above or below what is expected, and a bad one much more.")}>
                      {tx("Oscilación", "Volatility")}
                    </Term>
                  </dt>
                  <dd className="mt-1 font-semibold tabular-nums">{pct(p.volatility, lang)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">
                    <Term tip={tx(`Rentabilidad por encima del monetario (${pct(r.risk_free, lang)}) dividida por la oscilación. Más alto es mejor: más premio por cada punto de riesgo.`, `Return above money market (${pct(r.risk_free, lang)}) divided by volatility. Higher is better: more reward per unit of risk.`)}>
                      {tx("Por riesgo", "Per risk")}
                    </Term>
                  </dt>
                  <dd className="mt-1 font-semibold tabular-nums">{p.sharpe.toLocaleString(lang === "es" ? "es-ES" : "en-GB", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}</dd>
                </div>
              </dl>
            </Card>
          );
        })}
      </div>
    </section>
  );
}

// --------------------------------------------------------------------------- risk / return chart

function useWidth(fallback: number) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, w] as const;
}

function RiskReturn({ r }: { r: LabResult }) {
  const { tx, lang } = useLang();
  const [ref, W] = useWidth(640);
  const H = W < 480 ? 260 : 320;
  const pad = { l: 44, r: 12, t: 14, b: 34 };
  const pts = [
    ...r.frontier.map((f) => [f.volatility, f.expected_return]),
    ...r.assets.map((a) => [a.volatility, a.expected_return]),
    ...r.portfolios.map((p) => [p.volatility, p.expected_return]),
  ];
  const xMax = Math.max(...pts.map((p) => p[0])) * 1.08 || 0.2;
  const yMin = Math.min(0, ...pts.map((p) => p[1]));
  const yMax = Math.max(...pts.map((p) => p[1])) * 1.1 || 0.1;
  const x = (v: number) => pad.l + (v / xMax) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - yMin) / (yMax - yMin)) * (H - pad.t - pad.b);
  const xt = [0, 0.5, 1].map((f) => f * xMax);
  // name the products on wide screens, skipping a label that would sit on top of another
  const placed: { x: number; y: number }[] = [];
  const labelled = new Set<string>();
  if (W >= 640)
    for (const a of r.assets) {
      const px = x(a.volatility);
      const py = y(a.expected_return);
      if (placed.every((p) => Math.abs(p.y - py) > 14 || Math.abs(p.x - px) > 150)) {
        placed.push({ x: px, y: py });
        labelled.add(a.key + a.name);
      }
    }
  const yt = [0, 0.5, 1].map((f) => yMin + f * (yMax - yMin));
  return (
    <Card>
      <h2 className="font-semibold">{tx("Riesgo y rentabilidad", "Risk and return")}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        {tx(
          "Cada punto es una forma de repartir. Arriba es más rentabilidad esperada y a la derecha más oscilación. La línea marca los mejores repartos posibles con estos productos: por debajo de ella hay otro reparto que, con el mismo riesgo, espera más.",
          "Each dot is a way to split. Higher means more expected return, further right means more volatility. The line marks the best possible mixes with these products: below it, another mix expects more for the same risk.",
        )}
      </p>
      <figure ref={ref} className="mt-4">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={tx("Gráfico de riesgo y rentabilidad", "Risk and return chart")}>
          {yt.map((t) => (
            <g key={`y${t}`}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray="2 4" />
              <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--muted)">
                {pct(t, lang, 0)}
              </text>
            </g>
          ))}
          {xt.map((t, i) => (
            <text key={`x${t}`} x={x(t)} y={H - 12} textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"} fontSize={12} fill="var(--muted)">
              {pct(t, lang, 0)}
            </text>
          ))}
          <text x={W - pad.r} y={H - 26} textAnchor="end" fontSize={11} fill="var(--muted)">
            {tx("oscilación →", "volatility →")}
          </text>
          <polyline
            fill="none"
            stroke="var(--muted)"
            strokeWidth={1.5}
            points={r.frontier.map((f) => `${x(f.volatility)},${y(f.expected_return)}`).join(" ")}
          />
          {r.assets.map((a) => (
            <g key={a.key + a.name}>
              <circle cx={x(a.volatility)} cy={y(a.expected_return)} r={4} fill="none" stroke="var(--muted)" strokeWidth={1.5}>
                <title>{`${a.short || a.name}: ${pct(a.expected_return, lang)} / ${pct(a.volatility, lang)}`}</title>
              </circle>
              {labelled.has(a.key + a.name) && (
                <text
                  x={x(a.volatility) + (x(a.volatility) > W - 140 ? -8 : 8)}
                  y={y(a.expected_return) + 14}
                  textAnchor={x(a.volatility) > W - 140 ? "end" : "start"}
                  fontSize={11}
                  fill="var(--muted)"
                >
                  {(a.short || a.name).slice(0, 24)}
                </text>
              )}
            </g>
          ))}
          {r.portfolios.map((p) => (
            <circle key={p.id} cx={x(p.volatility)} cy={y(p.expected_return)} r={7} fill={colorOf(p.id)} stroke="var(--surface)" strokeWidth={2}>
              <title>{`${p.name}: ${pct(p.expected_return, lang)} / ${pct(p.volatility, lang)}`}</title>
            </circle>
          ))}
        </svg>
        <figcaption className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
          {r.portfolios.map((p) => (
            <span key={p.id} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf(p.id) }} />
              {p.name}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border-[1.5px] border-muted" />
            {tx("Cada producto por separado", "Each product alone")}
          </span>
        </figcaption>
      </figure>
    </Card>
  );
}

// --------------------------------------------------------------------------- history

function History({ r, settings, set }: { r: LabResult; settings: Settings; set: (p: Partial<Settings>) => void }) {
  const { tx, lang } = useLang();
  const fixed = r.history.filter((h) => !h.walk_forward);
  const wf = r.history.filter((h) => h.walk_forward);
  const [view, setView] = useState<"fixed" | "wf">("fixed");
  const shown = view === "wf" && wf.length ? wf : fixed;
  const firstYear = Number(r.window.start.slice(0, 4));
  const lastYear = Number(r.window.end.slice(0, 4));
  const years = useMemo(() => {
    const out: number[] = [];
    for (let y = Math.min(firstYear, settings.startYear ?? firstYear); y <= lastYear - 2; y++) out.push(y);
    return out;
  }, [firstYear, lastYear, settings.startYear]);
  const dates = shown[0]?.dates ?? [];
  return (
    <Card>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-semibold">{tx("Qué habría pasado", "What would have happened")}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            {tx(
              `Desde ${fmtDate(r.window.start, lang)} hasta ${fmtDate(r.window.end, lang)}, rebalanceando ${rebalanceWord(settings.rebalance, lang)}. La historia empieza cuando todos los productos tienen datos (aquí manda ${r.window.limiting}).`,
              `From ${fmtDate(r.window.start, lang)} to ${fmtDate(r.window.end, lang)}, rebalancing ${rebalanceWord(settings.rebalance, lang)}. History starts once every product has data (here it is ${r.window.limiting}).`,
            )}
          </p>
        </div>
        {wf.length > 0 && (
          <Tabs
            value={view}
            onChange={setView}
            label={tx("Tipo de prueba", "Test type")}
            options={[
              { value: "fixed", label: tx("Pesos de hoy", "Today's weights") },
              { value: "wf", label: tx("Sin mirar el futuro", "No look-ahead") },
            ]}
          />
        )}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-sm text-muted">{tx("Desde", "From")}</span>
          <select
            value={settings.startYear ?? ""}
            onChange={(e) => set({ startYear: e.target.value ? Number(e.target.value) : null })}
            className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 outline-none focus:border-accent"
          >
            <option value="">{tx("Lo más atrás posible", "As far back as possible")}</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <NumberField label={tx("Inversión inicial", "Initial investment")} value={settings.initial} step={1000} onChange={(v) => set({ initial: Math.max(0, v) })} />
        <NumberField label={tx("Aportación al mes", "Monthly contribution")} value={settings.monthly} step={50} onChange={(v) => set({ monthly: Math.max(0, v) })} />
      </div>

      {view === "fixed" && r.portfolios.length > 1 && (
        <div className="mt-4">
          <Notice>
            {tx(
              "Ojo: las alternativas se calculan con datos de este mismo periodo, así que el pasado les favorece. Para una prueba honesta activa ",
              "Careful: the alternatives are computed with data from this same period, so the past flatters them. For an honest test turn on ",
            )}
            <strong className="font-medium">{tx("“sin mirar el futuro”", "“no look-ahead”")}</strong>
            {tx(" en Opciones avanzadas.", " in Advanced options.")}
          </Notice>
        </div>
      )}
      {view === "wf" && (
        <div className="mt-4">
          <Notice tone="pos">
            {tx(
              `En cada rebalanceo los pesos se recalculan solo con los ${settings.lookback} años anteriores, como habría hecho alguien en ese momento. Por eso empieza más tarde.`,
              `At each rebalance the weights are recomputed using only the previous ${settings.lookback} years, as someone would have done at the time. That is why it starts later.`,
            )}
          </Notice>
        </div>
      )}

      <div className="mt-5">
        <LineChart
          series={shown.map((h) => ({ name: h.name, values: h.wealth, color: colorOf(h.id), dashed: h.walk_forward && h.id !== "wf_current" }))}
          xLabel={(i) => (dates[i] ?? "").slice(0, 4)}
          format={(v) => eur(v, lang)}
        />
      </div>
      <MetricsTable rows={shown} />
    </Card>
  );
}

function MetricsTable({ rows }: { rows: LabHistory[] }) {
  const { tx, lang } = useLang();
  const rec = (w: number | null) =>
    w == null
      ? tx("aún no", "not yet")
      : w < 9
        ? tx(`${w} semanas`, `${w} weeks`)
        : tx(`${Math.round(w / 4.35)} meses`, `${Math.round(w / 4.35)} months`);
  return (
    <>
    <ul className="mt-6 grid gap-3 sm:hidden">
      {rows.map((h) => (
        <li key={h.id} className="rounded-xl border border-line p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2 font-medium">
              <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorOf(h.id) }} />
              <span className="truncate">{h.name}</span>
            </span>
            <span className="shrink-0 tabular-nums">{eur(h.metrics.final_value, lang)}</span>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            <div>
              <dt className="text-muted">{tx("Al año", "Per year")}</dt>
              <dd className={`tabular-nums ${h.metrics.cagr >= 0 ? "text-pos" : "text-neg"}`}>{pct(h.metrics.cagr, lang)}</dd>
            </div>
            <div>
              <dt className="text-muted">{tx("Peor caída", "Worst fall")}</dt>
              <dd className="tabular-nums text-neg">
                {pct(h.metrics.max_drawdown, lang)} · {fmtDate(h.metrics.drawdown_bottom, lang)}
              </dd>
            </div>
            <div>
              <dt className="text-muted">{tx("Peor año", "Worst year")}</dt>
              <dd className="tabular-nums">
                {h.metrics.worst_year ? `${pct(h.metrics.worst_year.return, lang)} · ${h.metrics.worst_year.year}` : "-"}
              </dd>
            </div>
            <div>
              <dt className="text-muted">{tx("En recuperarse", "To recover")}</dt>
              <dd className="tabular-nums">{rec(h.metrics.recovery_weeks)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-muted">
            {tx("Puesto", "Put in")}: {eur(h.metrics.invested, lang)}
          </p>
        </li>
      ))}
    </ul>
    <div className="mt-6 hidden overflow-x-auto sm:block">
      <table className="w-full min-w-[40rem] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="py-2 pr-3 font-normal">{tx("Reparto", "Mix")}</th>
            <th className="py-2 pr-3 text-right font-normal">{tx("Valor final", "Final value")}</th>
            <th className="py-2 pr-3 text-right font-normal">
              <Term tip={tx("Rentabilidad media anual compuesta, sin contar las aportaciones.", "Compound yearly return, not counting contributions.")}>
                {tx("Al año", "Per year")}
              </Term>
            </th>
            <th className="py-2 pr-3 text-right font-normal">
              <Term tip={tx("La mayor bajada desde un máximo hasta el mínimo siguiente.", "The largest fall from a peak to the next low.")}>
                {tx("Peor caída", "Worst fall")}
              </Term>
            </th>
            <th className="py-2 pr-3 text-right font-normal">{tx("Peor año", "Worst year")}</th>
            <th className="py-2 text-right font-normal">
              <Term tip={tx("Lo que tardó en volver al máximo anterior tras la peor caída.", "How long it took to get back to the previous peak after the worst fall.")}>
                {tx("En recuperarse", "To recover")}
              </Term>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((h) => (
            <tr key={h.id} className="border-b border-line/60 last:border-0">
              <td className="py-3 pr-3">
                <span className="flex items-center gap-2">
                  <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorOf(h.id) }} />
                  {h.name}
                </span>
              </td>
              <td className="py-3 pr-3 text-right tabular-nums">
                {eur(h.metrics.final_value, lang)}
                <span className="block text-xs text-muted">
                  {tx("puesto", "put in")} {eur(h.metrics.invested, lang)}
                </span>
              </td>
              <td className={`py-3 pr-3 text-right tabular-nums ${h.metrics.cagr >= 0 ? "text-pos" : "text-neg"}`}>{pct(h.metrics.cagr, lang)}</td>
              <td className="py-3 pr-3 text-right tabular-nums text-neg">
                {pct(h.metrics.max_drawdown, lang)}
                <span className="block text-xs text-muted">{fmtDate(h.metrics.drawdown_bottom, lang)}</span>
              </td>
              <td className="py-3 pr-3 text-right tabular-nums">
                {h.metrics.worst_year ? (
                  <>
                    <span className={h.metrics.worst_year.return < 0 ? "text-neg" : ""}>{pct(h.metrics.worst_year.return, lang)}</span>
                    <span className="block text-xs text-muted">{h.metrics.worst_year.year}</span>
                  </>
                ) : (
                  "-"
                )}
              </td>
              <td className="py-3 text-right tabular-nums">{rec(h.metrics.recovery_weeks)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

// --------------------------------------------------------------------------- advanced

function Advanced({ r, settings, set }: { r: LabResult; settings: Settings; set: (p: Partial<Settings>) => void }) {
  const { tx, lang } = useLang();
  const names: Record<Strategy, string> = {
    min_variance: tx("Menos riesgo", "Lowest risk"),
    max_sharpe: tx("Mejor rentabilidad por riesgo", "Best return per unit of risk"),
    max_diversification: tx("Más diversificada", "Most diversified"),
    risk_parity: tx("Riesgo repartido", "Equal risk"),
    inverse_volatility: tx("Más peso a lo estable", "Weighted by stability"),
    equal_weight: tx("Mismo peso a todo", "Equal weights"),
  };
  const toggle = (s: Strategy) =>
    set({ strategies: settings.strategies.includes(s) ? settings.strategies.filter((x) => x !== s) : ALL.filter((x) => x === s || settings.strategies.includes(x)) });
  const sourceNote = (a: LabResult["assets"][number]) => {
    if (a.source === "account") return tx("tipos del BCE + diferencial", "ECB rates + spread");
    if (a.source === "real") return tx("precios reales", "real prices");
    if (a.own_since) return tx(`reales desde ${a.own_since.slice(0, 4)}; antes, su índice`, `real since ${a.own_since.slice(0, 4)}; before, its index`);
    return a.guessed ? tx("aproximado por el nombre", "approximated from its name") : tx("simulado con su índice", "simulated from its index");
  };
  return (
    <Card>
      <details>
        <summary className="cursor-pointer select-none font-semibold">{tx("Opciones avanzadas", "Advanced options")}</summary>
        <div className="mt-5 grid gap-6">
          <div>
            <p className="mb-2 text-sm text-muted">{tx("Alternativas que se calculan", "Alternatives to compute")}</p>
            <div className="flex flex-wrap gap-2">
              {ALL.map((s) => {
                const on = settings.strategies.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(s)}
                    className={`rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-text bg-text text-bg" : "border-line text-muted hover:text-text"}`}
                  >
                    {names[s]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <NumberField
              label={tx("Máximo por producto", "Cap per product")}
              value={settings.maxWeight}
              suffix="%"
              step={5}
              min={5}
              max={100}
              hint={tx("Solo afecta a las alternativas de optimización.", "Only applies to the optimised alternatives.")}
              onChange={(v) => set({ maxWeight: Math.max(5, Math.min(100, v)) })}
            />
            <NumberField
              label={tx("Coste por operación", "Cost per trade")}
              value={settings.costPct}
              suffix="%"
              step={0.05}
              hint={tx("Sobre lo que se compra o vende al rebalancear.", "On what is bought or sold when rebalancing.")}
              onChange={(v) => set({ costPct: Math.max(0, Math.min(2, v)) })}
            />
            <div>
              <span className="mb-1 block text-sm text-muted">{tx("Rebalancear", "Rebalance")}</span>
              <Segmented
                value={settings.rebalance}
                onChange={(v) => set({ rebalance: v })}
                label={tx("Rebalancear", "Rebalance")}
                options={[
                  { value: "monthly", label: tx("Mes", "Month") },
                  { value: "quarterly", label: tx("Trimestre", "Quarter") },
                  { value: "annual", label: tx("Año", "Year") },
                  { value: "never", label: tx("Nunca", "Never") },
                ]}
              />
            </div>
          </div>

          <div className="rounded-xl border border-line p-4">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={settings.walkForward}
                onChange={(e) => set({ walkForward: e.target.checked })}
                className="mt-1 h-4 w-4 accent-[var(--accent)]"
              />
              <span>
                <span className="font-medium">{tx("Prueba sin mirar el futuro", "No look-ahead test")}</span>
                <span className="mt-0.5 block text-sm text-muted">
                  {tx(
                    "Recalcula los pesos en cada rebalanceo usando solo los años anteriores. Es la forma honesta de saber si una estrategia funciona. Vale para las alternativas que no necesitan predecir rentabilidades (menos riesgo, más diversificada, riesgo repartido, más peso a lo estable y mismo peso).",
                    "Recomputes the weights at each rebalance using only the previous years. It is the honest way to tell whether a strategy works. It covers the alternatives that do not need return forecasts (lowest risk, most diversified, equal risk, weighted by stability and equal weights).",
                  )}
                </span>
              </span>
            </label>
            {settings.walkForward && (
              <div className="mt-3 max-w-[12rem]">
                <NumberField
                  label={tx("Años de datos que mira", "Years of data it uses")}
                  value={settings.lookback}
                  suffix={tx("años", "years")}
                  step={1}
                  min={1}
                  max={10}
                  onChange={(v) => set({ lookback: Math.max(1, Math.min(10, Math.round(v))) })}
                />
              </div>
            )}
          </div>

          <div>
            <p className="mb-2 text-sm text-muted">{tx("Datos de cada producto", "Data for each product")}</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="py-2 pr-3 font-normal">{tx("Producto", "Product")}</th>
                    <th className="py-2 pr-3 text-right font-normal">{tx("Esperada", "Expected")}</th>
                    <th className="py-2 pr-3 text-right font-normal">{tx("Oscilación", "Volatility")}</th>
                    <th className="py-2 pr-3 text-right font-normal">{tx("Histórica al año", "Past, per year")}</th>
                    <th className="py-2 font-normal">{tx("Precios", "Prices")}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.assets.map((a) => (
                    <tr key={a.key + a.name} className="border-b border-line/60 last:border-0">
                      <td className="py-2.5 pr-3">
                        {a.short || a.name}
                        <span className="block text-xs text-muted">
                          {a.kind_label} · {a.class_label}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{pct(a.expected_return, lang)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{pct(a.volatility, lang)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{pct(a.history_return, lang)}</td>
                      <td className="py-2.5 text-xs text-muted">{sourceNote(a)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted">
              {tx(
                `Precios semanales en euros con dividendos reinvertidos, actualizados cada sábado (último: ${fmtDate(r.updated, lang)}). Los fondos sin historia suficiente se simulan con el ETF de su índice menos la diferencia de comisiones.`,
                `Weekly euro prices with dividends reinvested, refreshed every Saturday (last: ${fmtDate(r.updated, lang)}). Funds without enough history are simulated with their index ETF minus the fee difference.`,
              )}
            </p>
          </div>
        </div>
      </details>
    </Card>
  );
}

// --------------------------------------------------------------------------- helpers

function fmtDate(iso: string, lang: string) {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString(lang === "es" ? "es-ES" : "en-GB", { month: "short", year: "numeric" });
}

function rebalanceWord(r: RebalanceRule, lang: string) {
  const es = { monthly: "cada mes", quarterly: "cada trimestre", annual: "cada año", never: "nunca" };
  const en = { monthly: "monthly", quarterly: "quarterly", annual: "yearly", never: "never" };
  return (lang === "es" ? es : en)[r];
}
