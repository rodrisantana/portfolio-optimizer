"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, type Analysis, type Holding, type HoldingRow, type Rebalance } from "@/lib/api";
import { eur, pct } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { ANALYSIS_URL } from "@/lib/links";
import { downloadText, EXAMPLE, KEYS, load, save, toCsv, type SavedModel } from "@/lib/storage";
import { useCalc } from "@/lib/useCalc";
import { AllocationBar, Button, Card, Notice, NumberField, Segmented, Stat, Tabs, Term } from "./ui";

type Dim = "asset_class" | "region" | "management" | "vehicle";
type Catalog = { symbol: string; name: string; short: string; kind: string; isin: string }[];

const CLASSES = ["Equity", "Fixed income", "Money market", "Commodities", "Crypto"] as const;

// Rendering only after mount keeps the server HTML (empty) and the first client render identical.
const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

const valid = (h: Holding) => h.value > 0 && (h.identifier.trim() !== "" || h.name.trim() !== "");
const sign = (x: number) => (x > 0 ? "+" : "");
const toneClass = (x: number | null) => (x == null ? "text-muted" : x >= 0 ? "text-pos" : "text-neg");

export function Portfolio() {
  const mounted = useMounted();
  const { tx } = useLang();
  return (
    <div className="py-10 sm:py-16">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{tx("Mi cartera", "My portfolio")}</h1>
      <p className="mt-3 max-w-2xl text-muted">
        {tx(
          "Apunta lo que tienes o importa el Excel de tu banco. Verás cómo está repartida, cuánto te cuesta, cuánto pagarías a Hacienda si vendieras y cómo acercarla a tu perfil. Todo se guarda solo en este navegador.",
          "Type what you own or import your bank's spreadsheet. See how it is spread, what it costs, the tax you would pay if you sold and how to move it towards your profile. Everything stays in this browser.",
        )}
      </p>
      {mounted ? <Page /> : <div className="mt-8 h-64 animate-pulse rounded-2xl bg-surface" />}
    </div>
  );
}

/** The figures go first, then the editor, then the details: someone coming back sees how they are doing straight away. */
function Page() {
  const { tx, lang } = useLang();
  const [rows, setRows] = useState<Holding[]>(() => load<Holding[]>(KEYS.portfolio, []));
  const [monthly, setMonthly] = useState(200);
  useEffect(() => save(KEYS.portfolio, rows), [rows]);

  const positions = useMemo(() => rows.filter(valid), [rows]);
  const has = positions.length > 0;
  const { data, error, loading } = useCalc<Analysis | null>(
    () => (positions.length ? api.analyse(positions, monthly, lang) : Promise.resolve(null)),
    [positions, monthly, lang],
    350,
  );

  return (
    <div className="mt-8 grid grid-cols-1 gap-4">
      {has && error && !data && (
        <Notice tone="warn">
          {tx("No se pudo analizar la cartera", "Could not analyse the portfolio")}: {error}
        </Notice>
      )}
      {has && !data && !error && <div className="h-40 animate-pulse rounded-2xl bg-surface" />}
      {has && data && <Summary a={data} loading={loading} />}

      <Editor rows={rows} setRows={setRows} />

      {has && data && (
        <div className={`grid grid-cols-1 gap-4 transition-opacity ${loading ? "opacity-70" : ""}`}>
          <Spread a={data} />
          <Detail a={data} />
          <Projection a={data} monthly={monthly} setMonthly={setMonthly} />
          <RebalanceCard positions={positions} analysis={data} />
        </div>
      )}

      <p className="mt-6 max-w-3xl text-xs leading-relaxed text-muted">
        {tx(
          "Análisis con fines educativos, no es asesoramiento financiero. Las rentabilidades esperadas usan las hipótesis a largo plazo de J.P. Morgan 2027 y no son una promesa. Los impuestos son una estimación con los tramos del ahorro del IRPF y el coste medio, sin compensar pérdidas de otros años. ¿Buscas el optimizador o el backtest? Siguen en la ",
          "Educational analysis, not financial advice. Expected returns use J.P. Morgan's 2027 long-term assumptions and are not a promise. Taxes are an estimate with the Spanish savings brackets and average cost, without losses from other years. Looking for the optimiser or the backtest? They are still in the ",
        )}
        <a href={`${ANALYSIS_URL}?lang=${lang}`} className="underline underline-offset-4 hover:text-text">
          {tx("versión avanzada", "advanced version")} ↗
        </a>
        .
      </p>
    </div>
  );
}

// --------------------------------------------------------------------------- summary

function Summary({ a, loading }: { a: Analysis; loading: boolean }) {
  const { tx, lang } = useLang();
  return (
    <section aria-label={tx("Resumen", "Summary")} className={`grid gap-3 transition-opacity ${loading ? "opacity-70" : ""}`}>
      <div className="grid gap-6 rounded-2xl border border-line bg-gradient-to-b from-surface-2 to-surface p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:items-end">
        <div aria-live="polite">
          <p className="text-sm text-muted">{tx("Valor de tu cartera", "Portfolio value")}</p>
          <p className="mt-1 text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">{eur(a.total, lang)}</p>
          {a.gain != null && a.gain_pct != null ? (
            <p className="mt-3 text-sm text-muted">
              <span className={`font-medium tabular-nums ${toneClass(a.gain)}`}>
                {sign(a.gain)}
                {eur(a.gain, lang)} ({sign(a.gain_pct)}
                {pct(a.gain_pct, lang)})
              </span>{" "}
              {tx("desde que compraste", "since you bought")}
            </p>
          ) : (
            <p className="mt-3 text-sm text-muted">{tx("Pon lo que pagaste para ver cuánto ganas.", "Add what you paid to see your gain.")}</p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-5 sm:grid-cols-3 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <Stat
            label={tx("Coste al año", "Cost per year")}
            value={eur(a.annual_fees, lang)}
            sub={`${pct(a.weighted_ter, lang, 2)} ${tx("de media", "on average")}`}
            tone={a.weighted_ter > 0.008 ? "neg" : undefined}
          />
          <Stat
            label={
              <Term
                tip={tx(
                  "Lo que podría ganar al año de media tu reparto actual a largo plazo, según hipótesis de J.P. Morgan. Algunos años se gana más y otros se pierde.",
                  "What your current mix could earn a year on average over the long run, from J.P. Morgan's assumptions. Some years are better, some lose money.",
                )}
              >
                {tx("Rentabilidad esperada", "Expected return")}
              </Term>
            }
            value={pct(a.expected_return, lang)}
            sub={tx("al año, a largo plazo", "a year, long term")}
          />
          <Stat
            label={
              <Term
                tip={tx(
                  "IRPF si vendieras todo hoy: 19 % hasta 6.000 € de ganancia, 21 % hasta 50.000 €, y más por encima. Con fondos puedes cambiar de uno a otro sin pagar (traspaso).",
                  "Tax if you sold everything today, with Spanish savings brackets (19% up to 6,000 € of gains, 21% up to 50,000 €...). Spanish funds can be switched without tax (traspaso).",
                )}
              >
                {tx("Impuestos si vendes hoy", "Tax if you sell today")}
              </Term>
            }
            value={eur(a.tax_if_sold, lang)}
            sub={tx("estimación, solo al vender", "estimate, only when selling")}
          />
        </div>
      </div>
      {a.insights.length > 0 && (
        <div className="grid gap-2">
          {a.insights.map((i) => (
            <Notice key={i.text} tone={i.tone === "warn" ? "warn" : i.tone === "good" ? "pos" : "info"}>
              {i.text}
            </Notice>
          ))}
        </div>
      )}
    </section>
  );
}

// --------------------------------------------------------------------------- editor

function Editor({ rows, setRows }: { rows: Holding[]; setRows: (r: Holding[]) => void }) {
  const { tx } = useLang();
  const [catalog, setCatalog] = useState<Catalog>([]);
  const [importMsg, setImportMsg] = useState<{ tone: "warn" | "pos"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    api
      .instruments()
      .then((c) => alive && setCatalog(c))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const update = (i: number, patch: Partial<Holding>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const remove = (i: number) => setRows(rows.filter((_, j) => j !== i));
  const addProduct = () => setRows([...rows, { identifier: "", name: "", value: 0, cost: 0, kind: "", rate: null }]);
  const addAccount = () =>
    setRows([...rows, { identifier: "", name: tx("Cuenta remunerada", "Savings account"), value: 0, cost: 0, kind: "Account", rate: 0.02 }]);

  const onFile = async (file: File) => {
    setImportMsg(null);
    if (file.size > 2_000_000) {
      setImportMsg({ tone: "warn", text: tx("El archivo pasa de 2 MB.", "The file is larger than 2 MB.") });
      return;
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    try {
      const res = await api.importFile(file.name, btoa(bin));
      setRows(res.positions.map((p) => ({ ...p, cost: p.cost || 0, kind: p.kind || "" })));
      setImportMsg({
        tone: "pos",
        text: tx(`Importadas ${res.positions.length} posiciones.`, `Imported ${res.positions.length} positions.`),
      });
    } catch (e) {
      setImportMsg({
        tone: "warn",
        text: `${tx("No se pudo importar", "Could not import")}: ${e instanceof Error ? e.message : String(e)}`,
      });
    }
  };

  const count = rows.filter(valid).length;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h2 className="font-semibold">
            {tx("Tus posiciones", "Your positions")}
            {count > 0 && (
              <span className="ml-2 font-normal text-muted">
                · {count} {count === 1 ? tx("producto", "product") : tx("productos", "products")}
              </span>
            )}
          </h2>
          <p className="mt-1 max-w-xl text-sm text-muted">
            {tx(
              "Busca cada producto por nombre, ISIN o ticker. El coste es lo que pagaste en total; si lo pones, calculamos ganancias e impuestos.",
              "Search each product by name, ISIN or ticker. Cost is what you paid in total; add it to see gains and tax.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => fileRef.current?.click()}>{tx("Importar CSV o Excel", "Import CSV or Excel")}</Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,.xlsx,.xlsm"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
              e.target.value = "";
            }}
          />
          {rows.length > 0 ? (
            <>
              <Button variant="ghost" onClick={() => downloadText("mi-cartera.csv", toCsv(rows))}>
                {tx("Exportar CSV", "Export CSV")}
              </Button>
              <Button variant="ghost" onClick={() => confirm(tx("¿Borrar todas las posiciones?", "Delete all positions?")) && setRows([])}>
                {tx("Vaciar", "Clear")}
              </Button>
            </>
          ) : (
            <Button variant="ghost" onClick={() => downloadText("plantilla-cartera.csv", toCsv(EXAMPLE))}>
              {tx("Descargar plantilla", "Download template")}
            </Button>
          )}
        </div>
      </div>

      {importMsg && (
        <div className="mt-4">
          <Notice tone={importMsg.tone}>{importMsg.text}</Notice>
        </div>
      )}

      <datalist id="catalog">
        {catalog.map((c) => (
          <option key={c.symbol} value={c.isin || c.symbol}>
            {c.short || c.name}
          </option>
        ))}
      </datalist>

      {rows.length > 0 ? (
        <div className="mt-5">
          {/* Column names once on wide screens; on phones each field keeps its own label. */}
          <div aria-hidden className="hidden px-3 pb-2 text-xs text-muted sm:grid sm:grid-cols-[minmax(0,1fr)_9rem_9rem_2.5rem] sm:gap-3">
            <span>{tx("Producto", "Product")}</span>
            <span>{tx("Valor hoy", "Value today")}</span>
            <span>{tx("Coste total", "Total cost")}</span>
            <span />
          </div>
          <div className="grid gap-2">
            {rows.map((r, i) => (
              <Row key={i} row={r} catalog={catalog} onChange={(p) => update(i, p)} onRemove={() => remove(i)} />
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-5 rounded-xl border border-dashed border-line px-4 py-8 text-center">
          <p className="text-sm text-muted">
            {tx("Todavía no hay nada. Añade tus productos o importa el archivo de tu banco.", "Nothing yet. Add your products or import your bank's file.")}
          </p>
          <div className="mt-4">
            <Button variant="ghost" onClick={() => setRows(EXAMPLE)}>
              {tx("Probar con un ejemplo", "Try an example")}
            </Button>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={addProduct} className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:border-muted hover:text-text">
          + {tx("Añadir producto", "Add product")}
        </button>
        <button onClick={addAccount} className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:border-muted hover:text-text">
          + {tx("Añadir cuenta o depósito", "Add account or deposit")}
        </button>
      </div>
    </Card>
  );
}

function Row({
  row,
  catalog,
  onChange,
  onRemove,
}: {
  row: Holding;
  catalog: Catalog;
  onChange: (p: Partial<Holding>) => void;
  onRemove: () => void;
}) {
  const { tx } = useLang();
  const isCash = row.kind === "Account" || row.kind === "Deposit";
  const match = row.identifier ? catalog.find((c) => c.isin === row.identifier || c.symbol === row.identifier) : undefined;
  const text = row.identifier || row.name;
  const kindName = isCash ? (row.kind === "Deposit" ? tx("Depósito", "Deposit") : tx("Cuenta remunerada", "Savings account")) : tx("Producto", "Product");

  // One search box: a catalogue code fills the identifier, anything else is kept as a name or a code.
  const onText = (v: string) => {
    const hit = v ? catalog.find((c) => c.isin === v || c.symbol === v) : undefined;
    if (hit) return onChange({ identifier: v, name: hit.name });
    if (/^[A-Za-z0-9.\-]{2,15}$/.test(v.trim()) && !/\s/.test(v)) return onChange({ identifier: v.trim(), name: "" });
    onChange({ identifier: "", name: v });
  };

  const input = "w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 outline-none placeholder:text-muted/60 focus:border-accent";
  const removeBtn = (
    <button
      type="button"
      onClick={onRemove}
      aria-label={tx("Quitar", "Remove")}
      title={tx("Quitar", "Remove")}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg text-muted transition hover:bg-surface-2 hover:text-neg"
    >
      ×
    </button>
  );

  return (
    <div className="rounded-xl border border-line bg-bg/40 p-3 sm:grid sm:grid-cols-[minmax(0,1fr)_9rem_9rem_2.5rem] sm:items-start sm:gap-3">
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2 sm:hidden">
          <span className="text-sm text-muted">{kindName}</span>
          <span className="-my-2 -mr-1">{removeBtn}</span>
        </div>
        {isCash ? (
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_7rem] gap-2 sm:mt-0">
            <input
              value={row.name}
              maxLength={120}
              aria-label={kindName}
              onChange={(e) => onChange({ name: e.target.value })}
              className={input}
            />
            <div className="flex items-center rounded-xl border border-line bg-surface-2 focus-within:border-accent">
              <input
                type="number"
                inputMode="decimal"
                step={0.05}
                aria-label={tx("TAE, interés al año", "Interest a year (APY)")}
                value={row.rate != null ? Math.round(row.rate * 10000) / 100 : ""}
                onChange={(e) => onChange({ rate: e.target.value === "" ? null : Number(e.target.value) / 100 })}
                className="w-full min-w-0 bg-transparent px-3 py-2.5 tabular-nums outline-none"
              />
              <span className="whitespace-nowrap pr-3 text-xs text-muted">% TAE</span>
            </div>
          </div>
        ) : (
          <input
            list="catalog"
            value={text}
            maxLength={120}
            aria-label={kindName}
            placeholder={tx("Ej.: MSCI World, IE00B4L5Y983, VWCE.DE", "e.g. MSCI World, IE00B4L5Y983, VWCE.DE")}
            onChange={(e) => onText(e.target.value)}
            className={`mt-1 sm:mt-0 ${input}`}
          />
        )}
        <span className="mt-1 block truncate text-xs text-muted">
          {isCash
            ? tx("Cuenta o depósito: el valor es el saldo de hoy", "Account or deposit: value is today's balance")
            : match
              ? match.short || match.name
              : row.name && row.identifier
                ? row.name
                : row.name
                  ? tx("Sin ISIN: lo clasificamos por el nombre", "No ISIN: classified by its name")
                  : " "}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:contents">
        <NumberField
          label={tx("Valor hoy", "Value today")}
          labelClassName="sm:sr-only"
          value={row.value}
          onChange={(v) => onChange({ value: Math.max(0, v) })}
          step={100}
        />
        <NumberField
          label={isCash ? tx("Aportado", "Deposited") : tx("Coste total", "Total cost")}
          labelClassName="sm:sr-only"
          value={row.cost}
          onChange={(v) => onChange({ cost: Math.max(0, v) })}
          step={100}
        />
      </div>
      <div className="hidden sm:block">{removeBtn}</div>
    </div>
  );
}

// --------------------------------------------------------------------------- analysis

function Spread({ a }: { a: Analysis }) {
  const { tx, lang } = useLang();
  const [dim, setDim] = useState<Dim>("asset_class");
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">{tx("Cómo está repartida", "How it is spread")}</h2>
        <Tabs<Dim>
          label={tx("Ver por", "View by")}
          value={dim}
          onChange={setDim}
          options={[
            { value: "asset_class", label: tx("Tipo de activo", "Asset class") },
            { value: "region", label: tx("Región", "Region") },
            { value: "management", label: tx("Gestión", "Management") },
            { value: "vehicle", label: tx("Producto", "Vehicle") },
          ]}
        />
      </div>
      <div className="mt-5">
        {a.breakdown[dim].length ? (
          <AllocationBar items={a.breakdown[dim].map((s) => ({ label: s.label, value: s.weight }))} format={(v) => pct(v, lang)} />
        ) : (
          <p className="text-sm text-muted">{tx("No tienes renta variable, así que no hay reparto por región.", "No equities, so there is no regional split.")}</p>
        )}
        {dim === "region" && a.breakdown.region.length > 0 && (
          <p className="mt-3 text-xs text-muted">{tx("Solo la parte en acciones.", "Equity part only.")}</p>
        )}
      </div>
    </Card>
  );
}

function Detail({ a }: { a: Analysis }) {
  const { tx, lang } = useLang();
  const costTip = tx(
    "Lo que cobra el producto cada año, ya descontado de su valor. Entre paréntesis, en porcentaje (TER).",
    "What the product charges each year, already taken from its value. In brackets, as a percentage (TER).",
  );
  const expTip = tx(
    "Lo que podría dar al año de media a largo plazo según su tipo de activo. No es una promesa.",
    "What it could return a year on average over the long run, from its asset class. Not a promise.",
  );
  const cost = (p: HoldingRow) => (p.rate != null ? "-" : `${eur(p.value * p.ter, lang)} (${pct(p.ter, lang, 2)})`);
  const gain = (p: HoldingRow) => (p.gain == null ? "-" : `${sign(p.gain)}${eur(p.gain, lang)}`);
  const meta = (p: HoldingRow) => (
    <>
      {p.kind_label} · {p.asset_class_label}
      {p.rate != null && ` · ${pct(p.rate, lang, 2)} TAE`}
      {!p.recognised && ` · ${tx("clasificado por el nombre", "classified by name")}`}
    </>
  );

  return (
    <Card>
      <h2 className="font-semibold">{tx("Producto a producto", "Product by product")}</h2>

      {/* Phones: one block per product, no sideways scroll. */}
      <ul className="mt-4 grid gap-3 md:hidden">
        {a.positions.map((p, i) => (
          <li key={i} className="rounded-xl border border-line bg-surface-2 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium leading-snug">{p.name || p.short}</p>
                <p className="mt-0.5 text-xs text-muted">{meta(p)}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-semibold tabular-nums">{eur(p.value, lang)}</p>
                <p className="text-xs tabular-nums text-muted">{pct(p.weight, lang)}</p>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-sm">
              <div className="min-w-0">
                <dt className="text-xs text-muted">{tx("Ganancia", "Gain")}</dt>
                <dd className={`tabular-nums ${toneClass(p.gain)}`}>{gain(p)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-muted">{tx("Coste al año", "Cost a year")}</dt>
                <dd className="tabular-nums">{p.rate != null ? "-" : eur(p.value * p.ter, lang)}</dd>
              </div>
              <div className="min-w-0 text-right">
                <dt className="text-xs text-muted">{tx("Esperada", "Expected")}</dt>
                <dd className="tabular-nums">{pct(p.expected_return, lang)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted md:hidden">
        <Term tip={`${costTip} ${expTip}`}>{tx("¿Qué son el coste y la esperada?", "What are cost and expected?")}</Term>
      </p>

      {/* Wider screens: a table. */}
      <table className="mt-4 hidden w-full text-sm md:table">
        <thead className="text-left text-xs text-muted">
          <tr>
            <th scope="col" className="pb-3 font-normal">{tx("Producto", "Product")}</th>
            <th scope="col" className="pb-3 pl-4 text-right font-normal">{tx("Valor", "Value")}</th>
            <th scope="col" className="pb-3 pl-4 text-right font-normal">{tx("Peso", "Weight")}</th>
            <th scope="col" className="pb-3 pl-4 text-right font-normal">{tx("Ganancia", "Gain")}</th>
            <th scope="col" className="pb-3 pl-4 text-right font-normal">
              <Term tip={costTip}>{tx("Coste al año", "Cost a year")}</Term>
            </th>
            <th scope="col" className="pb-3 pl-4 text-right font-normal">
              <Term tip={expTip}>{tx("Esperada", "Expected")}</Term>
            </th>
          </tr>
        </thead>
        <tbody>
          {a.positions.map((p, i) => (
            <tr key={i} className="border-t border-line align-top">
              <td className="py-3.5 pr-3">
                <div className="font-medium">{p.name || p.short}</div>
                <div className="mt-0.5 text-xs text-muted">{meta(p)}</div>
              </td>
              <td className="py-3.5 pl-4 text-right font-medium tabular-nums">{eur(p.value, lang)}</td>
              <td className="py-3.5 pl-4 text-right tabular-nums text-muted">{pct(p.weight, lang)}</td>
              <td className={`whitespace-nowrap py-3.5 pl-4 text-right tabular-nums ${toneClass(p.gain)}`}>
                {gain(p)}
                {p.gain_pct != null && <span className="block text-xs">{`${sign(p.gain_pct)}${pct(p.gain_pct, lang)}`}</span>}
              </td>
              <td className="whitespace-nowrap py-3.5 pl-4 text-right tabular-nums">{cost(p)}</td>
              <td className="py-3.5 pl-4 text-right tabular-nums">{pct(p.expected_return, lang)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Projection({ a, monthly, setMonthly }: { a: Analysis; monthly: number; setMonthly: (v: number) => void }) {
  const { tx, lang } = useLang();
  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 max-w-xl">
          <h2 className="font-semibold">{tx("Si sigues así", "If you keep going")}</h2>
          <p className="mt-1 text-sm text-muted">
            {tx(
              `Con un ${pct(a.expected_return, lang)} al año, lo que se espera de media con tu reparto actual. Es una estimación, no una promesa.`,
              `At ${pct(a.expected_return, lang)} a year, the expected average for your current mix. An estimate, not a promise.`,
            )}
          </p>
        </div>
        <div className="w-full sm:w-48">
          <NumberField label={tx("Aportación al mes", "Monthly contribution")} value={monthly} onChange={(v) => setMonthly(Math.max(0, v))} step={50} />
        </div>
      </div>
      <ul className="mt-5 grid gap-2 sm:grid-cols-3 sm:gap-4">
        {a.projection.map((p) => (
          <li
            key={p.years}
            className="flex items-baseline justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3 sm:block sm:p-4"
          >
            <span className="text-sm text-muted">{tx(`En ${p.years} años`, `In ${p.years} years`)}</span>
            <span className="text-right sm:mt-1 sm:block sm:text-left">
              <span className="block text-xl font-semibold tabular-nums sm:text-2xl">{eur(p.value, lang)}</span>
              <span className="block text-xs text-muted">
                {tx(`habiendo puesto ${eur(p.contributed, lang)}`, `having put in ${eur(p.contributed, lang)}`)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// --------------------------------------------------------------------------- rebalance

const CUSTOM_LABEL: Record<string, [string, string]> = {
  Equity: ["Renta variable", "Equity"],
  "Fixed income": ["Renta fija", "Fixed income"],
  "Money market": ["Monetario y cuentas", "Cash and money market"],
  Commodities: ["Oro y materias primas", "Gold and commodities"],
  Crypto: ["Cripto", "Crypto"],
};

function RebalanceCard({ positions, analysis }: { positions: Holding[]; analysis: Analysis }) {
  const { tx, lang } = useLang();
  const [model] = useState<SavedModel | null>(() => load<SavedModel | null>(KEYS.model, null));
  const current = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of analysis.breakdown.asset_class) m[s.key] = Math.round(s.weight * 100);
    return m;
  }, [analysis]);
  const [source, setSource] = useState<"model" | "custom">(model ? "model" : "custom");
  const [custom, setCustom] = useState<Record<string, number>>(() =>
    Object.fromEntries(CLASSES.map((c) => [c, current[c] ?? 0])),
  );
  const [cash, setCash] = useState(1000);
  const [sells, setSells] = useState(false);

  const target =
    source === "model" && model
      ? model.allocation
      : Object.fromEntries(Object.entries(custom).map(([k, v]) => [k, Math.max(0, v) / 100]));
  const sum = Object.values(target).reduce((s, v) => s + v, 0);
  const customOk = source === "model" || Math.abs(sum - 1) < 0.005;

  const { data, error } = useCalc<Rebalance | null>(
    () =>
      customOk && sum > 0
        ? api.rebalance({ positions, target, suggestions: model?.suggestions ?? {}, new_cash: cash, allow_sells: sells, lang })
        : Promise.resolve(null),
    [positions, target, cash, sells, lang, customOk],
    350,
  );
  const classLabel = (c: string) =>
    analysis.breakdown.asset_class.find((s) => s.key === c)?.label ?? data?.classes.find((x) => x.asset_class === c)?.label ?? c;

  return (
    <Card>
      <h2 className="font-semibold">{tx("Rebalancear", "Rebalance")}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        {tx(
          "Qué comprar (o vender) para acercar tu cartera al reparto que quieres. Va por tipo de activo, así que conservas los productos que ya tienes.",
          "What to buy (or sell) to move towards the mix you want. It works by asset class, so you keep the products you already own.",
        )}
      </p>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="grid content-start gap-5">
          <div>
            <span className="text-sm text-muted">{tx("Reparto objetivo", "Target mix")}</span>
            <div className="mt-1">
              <Segmented<"model" | "custom">
                value={source}
                onChange={setSource}
                label={tx("Reparto objetivo", "Target mix")}
                options={[
                  ...(model ? [{ value: "model" as const, label: tx(`Mi perfil (${model.profile_name})`, `My profile (${model.profile_name})`) }] : []),
                  { value: "custom", label: tx("Personalizado", "Custom") },
                ]}
              />
            </div>
            {!model && (
              <p className="mt-2 text-xs text-muted">
                <Link href="/disenar" className="underline underline-offset-4 hover:text-text">
                  {tx("Haz el test", "Take the quiz")}
                </Link>{" "}
                {tx("y podrás usar tu cartera modelo como objetivo.", "to use your model portfolio as the target.")}
              </p>
            )}
          </div>
          {source === "custom" ? (
            <div className="grid grid-cols-2 gap-3">
              {CLASSES.map((c) => (
                <NumberField
                  key={c}
                  label={CUSTOM_LABEL[c][lang === "es" ? 0 : 1]}
                  value={custom[c] ?? 0}
                  onChange={(v) => setCustom({ ...custom, [c]: Math.min(100, Math.max(0, v)) })}
                  suffix="%"
                  step={5}
                />
              ))}
              <p className={`col-span-2 text-xs ${customOk ? "text-muted" : "text-neg"}`}>
                {tx(`Suma: ${Math.round(sum * 100)} % (tiene que ser 100 %)`, `Total: ${Math.round(sum * 100)}% (must be 100%)`)}
              </p>
            </div>
          ) : (
            model && (
              <AllocationBar
                items={Object.entries(model.allocation)
                  .filter(([, v]) => v > 0)
                  .map(([k, v]) => ({ label: classLabel(k), value: v }))}
                format={(v) => pct(v, lang, 0)}
              />
            )
          )}
          <NumberField label={tx("Dinero nuevo que vas a invertir", "New money to invest")} value={cash} onChange={(v) => setCash(Math.max(0, v))} step={100} />
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={sells} onChange={(e) => setSells(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--c1)]" />
            <span>
              {tx("Permitir ventas para cuadrar del todo", "Allow sales to match exactly")}
              <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                {tx(
                  "Sin ventas solo se reparte el dinero nuevo y no pagas impuestos. Con ventas, los fondos se pueden mover por traspaso sin tributar; los ETFs sí tributan.",
                  "Without sales only the new money is used and no tax is due. With sales, Spanish funds can move by traspaso tax-free; ETFs are taxed.",
                )}
              </span>
            </span>
          </label>
        </div>

        <div className="min-w-0">
          {error && <Notice tone="warn">{error}</Notice>}
          {!customOk && (
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
              {tx("Ajusta el reparto hasta que sume 100 %.", "Adjust the mix until it adds up to 100%.")}
            </p>
          )}
          {data && customOk && (
            <div className="rounded-2xl border border-line bg-bg/40 p-4 sm:p-5">
              <h3 className="text-xs uppercase tracking-wide text-muted">{tx("Qué hacer ahora", "What to do now")}</h3>
              <ul className="mt-3 grid gap-2">
                {data.orders.length === 0 && (
                  <li className="text-sm text-muted">{tx("Nada: ya estás en el objetivo.", "Nothing: you are already on target.")}</li>
                )}
                {data.orders.map((o, i) => {
                  const cashLike = o.kind === "Account" || o.kind === "Deposit";
                  const buy = o.action === "buy";
                  const verb = buy
                    ? cashLike
                      ? tx("Ingresa", "Deposit")
                      : tx("Compra", "Buy")
                    : cashLike
                      ? tx("Saca", "Withdraw")
                      : tx("Vende", "Sell");
                  return (
                    <li
                      key={i}
                      className={`flex items-start justify-between gap-3 rounded-xl border border-l-2 border-line bg-surface-2 px-4 py-3 text-sm ${buy ? "border-l-pos" : "border-l-neg"}`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium">
                          <span className={buy ? "text-pos" : "text-neg"}>{verb}</span> {o.name}
                          {o.new_product && (
                            <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-xs font-normal text-muted">{tx("nuevo", "new")}</span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-muted">
                          {classLabel(o.asset_class)}
                          {o.kind_label && ` · ${o.kind_label}`}
                          {o.action === "sell" &&
                            !cashLike &&
                            (o.tax_free_switch
                              ? ` · ${tx("sin impuestos si lo traspasas a otro fondo", "tax-free if switched to another fund")}`
                              : o.tax > 0
                                ? ` · IRPF ≈ ${eur(o.tax, lang)}`
                                : "")}
                        </div>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">{eur(o.amount, lang)}</span>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-5 grid grid-cols-3 gap-4 border-t border-line pt-4">
                <Stat
                  label={
                    <Term
                      tip={tx(
                        "Qué parte de tu cartera está fuera de sitio respecto al objetivo. 0 % es que ya coincide.",
                        "How much of your portfolio sits away from the target. 0% means it already matches.",
                      )}
                    >
                      {tx("Desviación", "Off target")}
                    </Term>
                  }
                  value={pct(data.gap_before, lang, 0)}
                  sub={tx("ahora", "now")}
                />
                <Stat
                  label={tx("Después", "After")}
                  value={pct(data.gap_after, lang, 0)}
                  tone={data.gap_after < data.gap_before ? "pos" : undefined}
                  sub={tx("con estas órdenes", "with these orders")}
                />
                <Stat label={tx("Impuestos", "Tax")} value={eur(data.total_tax, lang)} tone={data.total_tax > 0 ? "neg" : undefined} />
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
