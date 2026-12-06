"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, type Analysis, type Holding, type Rebalance } from "@/lib/api";
import { eur, pct } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { ANALYSIS_URL } from "@/lib/links";
import { downloadText, EXAMPLE, KEYS, load, save, toCsv, type SavedModel } from "@/lib/storage";
import { useCalc } from "@/lib/useCalc";
import { AllocationBar, Button, Card, Highlight, Notice, NumberField, Segmented, Stat, Tabs, Term } from "./ui";

type Dim = "asset_class" | "region" | "management" | "vehicle";
type Catalog = { symbol: string; name: string; short: string; kind: string; isin: string }[];

const CLASSES = ["Equity", "Fixed income", "Money market", "Commodities", "Crypto"] as const;

// Rendering only after mount keeps the server HTML (empty) and the first client render identical.
const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

const valid = (h: Holding) => h.value > 0 && (h.identifier.trim() !== "" || h.name.trim() !== "");

export function Portfolio() {
  const mounted = useMounted();
  const { tx } = useLang();
  return (
    <div className="py-10 sm:py-16">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{tx("Mi cartera", "My portfolio")}</h1>
      <p className="mt-3 max-w-2xl text-muted">
        {tx(
          "Apunta lo que tienes o importa el Excel de tu banco. Verás cómo está repartido, cuánto te cuesta, cuánto pagarías a Hacienda si vendieras y cómo acercarla a tu perfil. Todo se guarda solo en este navegador.",
          "Type what you own or import your bank's spreadsheet. See how it is spread, what it costs, the tax you would pay if you sold and how to move it towards your profile. Everything stays in this browser.",
        )}
      </p>
      {mounted ? <Editor /> : <div className="mt-8 h-64 animate-pulse rounded-2xl bg-surface" />}
    </div>
  );
}

function Editor() {
  const { tx, lang } = useLang();
  const [rows, setRows] = useState<Holding[]>(() => load<Holding[]>(KEYS.portfolio, []));
  const [catalog, setCatalog] = useState<Catalog>([]);
  const [importMsg, setImportMsg] = useState<{ tone: "warn" | "pos"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => save(KEYS.portfolio, rows), [rows]);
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

  const positions = useMemo(() => rows.filter(valid), [rows]);

  return (
    <>
      <div className="mt-8 flex flex-wrap gap-2">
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
        <Button variant="ghost" onClick={() => downloadText("mi-cartera.csv", toCsv(rows))} disabled={!rows.length}>
          {tx("Exportar CSV", "Export CSV")}
        </Button>
        <Button variant="ghost" onClick={() => downloadText("plantilla-cartera.csv", toCsv(EXAMPLE))}>
          {tx("Descargar plantilla", "Download template")}
        </Button>
        {!rows.length && (
          <Button variant="ghost" onClick={() => setRows(EXAMPLE)}>
            {tx("Probar con un ejemplo", "Try an example")}
          </Button>
        )}
        {rows.length > 0 && (
          <Button variant="ghost" onClick={() => confirm(tx("¿Borrar todas las posiciones?", "Delete all positions?")) && setRows([])}>
            {tx("Vaciar", "Clear")}
          </Button>
        )}
      </div>
      {importMsg && (
        <div className="mt-3">
          <Notice tone={importMsg.tone}>{importMsg.text}</Notice>
        </div>
      )}

      <Card className="mt-4">
        <h2 className="font-semibold">{tx("Tus posiciones", "Your positions")}</h2>
        <p className="mt-1 text-sm text-muted">
          {tx(
            "Busca el producto por nombre, ISIN o ticker. El valor es lo que vale hoy; el coste, lo que pagaste en total (opcional, sirve para calcular ganancias e impuestos).",
            "Search by name, ISIN or ticker. Value is what it is worth today; cost is what you paid in total (optional, used for gains and tax).",
          )}
        </p>
        <datalist id="catalog">
          {catalog.map((c) => (
            <option key={c.symbol} value={c.isin || c.symbol}>
              {c.short || c.name}
            </option>
          ))}
        </datalist>
        <div className="mt-4 grid gap-3">
          {rows.map((r, i) => (
            <Row key={i} row={r} catalog={catalog} onChange={(p) => update(i, p)} onRemove={() => remove(i)} />
          ))}
          {!rows.length && (
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
              {tx("Todavía no hay nada. Añade un producto, importa un archivo o prueba el ejemplo.", "Nothing yet. Add a product, import a file or try the example.")}
            </p>
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          <button onClick={addProduct} className="text-muted hover:text-text">
            + {tx("Añadir producto", "Add product")}
          </button>
          <button onClick={addAccount} className="text-muted hover:text-text">
            + {tx("Añadir cuenta o depósito", "Add account or deposit")}
          </button>
        </div>
      </Card>

      {positions.length > 0 && <Results positions={positions} lang={lang} />}

      <p className="mt-10 max-w-3xl text-xs leading-relaxed text-muted">
        {tx(
          "Análisis con fines educativos. Las rentabilidades esperadas usan las hipótesis a largo plazo de J.P. Morgan 2027 y no son una promesa. Los impuestos son una estimación con los tramos del ahorro del IRPF y el coste medio, sin compensar pérdidas de otros años. ¿Buscas el optimizador o el backtest? Siguen en la ",
          "Educational analysis. Expected returns use J.P. Morgan's 2027 long-term assumptions and are not a promise. Taxes are an estimate with the Spanish savings brackets and average cost, without losses from other years. Looking for the optimiser or the backtest? They are still in the ",
        )}
        <a href={`${ANALYSIS_URL}?lang=${lang}`} className="underline underline-offset-4 hover:text-text">
          {tx("versión avanzada", "advanced version")} ↗
        </a>
        .
      </p>
    </>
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

  // One search box: a catalogue code fills the identifier, anything else is kept as a name or a code.
  const onText = (v: string) => {
    const hit = v ? catalog.find((c) => c.isin === v || c.symbol === v) : undefined;
    if (hit) return onChange({ identifier: v, name: hit.name });
    if (/^[A-Za-z0-9.\-]{2,15}$/.test(v.trim()) && !/\s/.test(v)) return onChange({ identifier: v.trim(), name: "" });
    onChange({ identifier: "", name: v });
  };

  return (
    <div className="grid grid-cols-2 items-end gap-3 rounded-xl border border-line bg-bg/40 p-3 sm:grid-cols-[minmax(0,2.2fr)_1fr_1fr_auto]">
      <label className="col-span-2 block min-w-0 sm:col-span-1">
        <span className="text-xs text-muted">
          {isCash ? (row.kind === "Deposit" ? tx("Depósito", "Deposit") : tx("Cuenta remunerada", "Savings account")) : tx("Producto", "Product")}
        </span>
        {isCash ? (
          <div className="mt-1 grid grid-cols-[1fr_7rem] gap-2">
            <input
              value={row.name}
              maxLength={120}
              onChange={(e) => onChange({ name: e.target.value })}
              className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 outline-none focus:border-accent"
            />
            <div className="flex items-center rounded-xl border border-line bg-surface-2 focus-within:border-accent">
              <input
                type="number"
                inputMode="decimal"
                step={0.05}
                aria-label="TAE"
                value={row.rate != null ? Math.round(row.rate * 10000) / 100 : ""}
                onChange={(e) => onChange({ rate: e.target.value === "" ? null : Number(e.target.value) / 100 })}
                className="w-full bg-transparent px-3 py-2.5 tabular-nums outline-none"
              />
              <span className="pr-3 text-xs text-muted">% TAE</span>
            </div>
          </div>
        ) : (
          <>
            <input
              list="catalog"
              value={text}
              maxLength={120}
              placeholder={tx("Ej.: MSCI World, IE00B4L5Y983, VWCE.DE", "e.g. MSCI World, IE00B4L5Y983, VWCE.DE")}
              onChange={(e) => onText(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 outline-none placeholder:text-muted/60 focus:border-accent"
            />
            <span className="mt-1 block truncate text-xs text-muted">
              {match ? `${match.short || match.name} · ${match.kind}` : row.name && row.identifier
                  ? row.name
                  : row.name
                    ? tx("Sin ISIN: lo clasificamos por el nombre", "No ISIN: classified by its name")
                    : " "}
            </span>
          </>
        )}
      </label>
      <NumberField label={tx("Valor hoy", "Value today")} value={row.value} onChange={(v) => onChange({ value: Math.max(0, v) })} step={100} />
      <NumberField
        label={isCash ? tx("Aportado", "Deposited") : tx("Coste total", "Total cost")}
        value={row.cost}
        onChange={(v) => onChange({ cost: Math.max(0, v) })}
        step={100}
      />
      <button
        onClick={onRemove}
        aria-label={tx("Quitar", "Remove")}
        className="col-span-2 mb-1 h-10 rounded-full border border-line px-3 text-muted hover:text-neg sm:col-span-1 sm:w-10 sm:px-0"
      >
        <span className="sm:hidden">{tx("Quitar", "Remove")}</span>
        <span className="hidden sm:inline">×</span>
      </button>
    </div>
  );
}

function Results({ positions, lang }: { positions: Holding[]; lang: "es" | "en" }) {
  const { tx } = useLang();
  const [dim, setDim] = useState<Dim>("asset_class");
  const [monthly, setMonthly] = useState(200);
  const { data, error, loading } = useCalc<Analysis>(() => api.analyse(positions, monthly, lang), [positions, monthly, lang], 350);

  if (error && !data) return <div className="mt-6"><Notice tone="warn">{tx("No se pudo analizar la cartera", "Could not analyse the portfolio")}: {error}</Notice></div>;
  if (!data) return <div className="mt-6 h-40 animate-pulse rounded-2xl bg-surface" />;

  const a = data;
  const gainTone = a.gain == null ? undefined : a.gain >= 0 ? "pos" : "neg";
  const sign = (x: number) => (x > 0 ? "+" : "");

  return (
    <div className={`mt-6 grid gap-4 transition-opacity ${loading ? "opacity-70" : ""}`}>
      <div className="grid gap-4 lg:grid-cols-3">
        <Highlight label={tx("Valor de tu cartera", "Portfolio value")} value={eur(a.total, lang)}>
          {a.gain != null && a.gain_pct != null && (
            <span className={gainTone === "pos" ? "text-pos" : "text-neg"}>
              {sign(a.gain)}
              {eur(a.gain, lang)} ({sign(a.gain_pct)}
              {pct(a.gain_pct, lang)}) {tx("desde que compraste", "since you bought")}
            </span>
          )}
        </Highlight>
        <Card className="grid grid-cols-2 gap-5 lg:col-span-2">
          <Stat
            label={tx("Coste al año", "Cost per year")}
            value={eur(a.annual_fees, lang)}
            sub={`${pct(a.weighted_ter, lang, 2)} ${tx("de media", "on average")}`}
            tone={a.weighted_ter > 0.008 ? "neg" : undefined}
          />
          <Stat
            label={tx("Rentabilidad esperada", "Expected return")}
            value={pct(a.expected_return, lang)}
            sub={tx("al año, a largo plazo", "a year, long term")}
          />
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-wide text-muted">
              <Term
                tip={tx(
                  "IRPF si vendieras todo hoy: 19 % hasta 6.000 € de ganancia, 21 % hasta 50.000 €, y más por encima. Con fondos puedes cambiar de uno a otro sin pagar (traspaso).",
                  "Tax if you sold everything today, with Spanish savings brackets (19% up to 6,000 € of gains, 21% up to 50,000 €...). Spanish funds can be switched without tax (traspaso).",
                )}
              >
                {tx("Impuestos si vendes hoy", "Tax if you sell today")}
              </Term>
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{eur(a.tax_if_sold, lang)}</div>
          </div>
          <Stat label={tx("Productos", "Products")} value={String(a.positions.length)} />
        </Card>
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
            <AllocationBar items={a.breakdown[dim].map((s) => ({ label: s.label, value: s.weight }))} />
          ) : (
            <p className="text-sm text-muted">{tx("No tienes renta variable, así que no hay reparto por región.", "No equities, so there is no regional split.")}</p>
          )}
          {dim === "region" && a.breakdown.region.length > 0 && (
            <p className="mt-3 text-xs text-muted">{tx("Solo la parte en acciones.", "Equity part only.")}</p>
          )}
        </div>
      </Card>

      <Card className="overflow-x-auto">
        <h2 className="font-semibold">{tx("Detalle", "Detail")}</h2>
        <table className="mt-4 w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="pb-2 font-normal">{tx("Producto", "Product")}</th>
              <th className="pb-2 text-right font-normal">{tx("Valor", "Value")}</th>
              <th className="pb-2 text-right font-normal">{tx("Peso", "Weight")}</th>
              <th className="pb-2 text-right font-normal">{tx("Ganancia", "Gain")}</th>
              <th className="pb-2 text-right font-normal">{tx("Coste", "Cost")}</th>
              <th className="pb-2 text-right font-normal">{tx("Esperada", "Expected")}</th>
            </tr>
          </thead>
          <tbody>
            {a.positions.map((p, i) => (
              <tr key={i} className="border-t border-line align-top">
                <td className="py-3 pr-3">
                  <div>{p.name || p.short}</div>
                  <div className="text-xs text-muted">
                    {p.kind_label} · {p.asset_class_label}
                    {p.rate != null && ` · ${pct(p.rate, lang, 2)} TAE`}
                    {!p.recognised && ` · ${tx("clasificado por el nombre", "classified by name")}`}
                  </div>
                </td>
                <td className="py-3 text-right tabular-nums">{eur(p.value, lang)}</td>
                <td className="py-3 text-right tabular-nums">{pct(p.weight, lang)}</td>
                <td className={`py-3 text-right tabular-nums ${p.gain == null ? "text-muted" : p.gain >= 0 ? "text-pos" : "text-neg"}`}>
                  {p.gain == null ? "-" : `${sign(p.gain)}${eur(p.gain, lang)}`}
                </td>
                <td className="py-3 text-right tabular-nums">{p.rate != null ? "-" : pct(p.ter, lang, 2)}</td>
                <td className="py-3 text-right tabular-nums">{pct(p.expected_return, lang)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-semibold">{tx("Si sigues así", "If you keep going")}</h2>
            <p className="mt-1 text-sm text-muted">
              {tx(
                `Con un ${pct(a.expected_return, lang)} al año, la rentabilidad media esperada de tu reparto actual. Es una estimación, no una promesa.`,
                `At ${pct(a.expected_return, lang)} a year, the expected average return of your current mix. An estimate, not a promise.`,
              )}
            </p>
          </div>
          <div className="w-48">
            <NumberField label={tx("Aportación al mes", "Monthly contribution")} value={monthly} onChange={(v) => setMonthly(Math.max(0, v))} step={50} />
          </div>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-4">
          {a.projection.map((p) => (
            <Stat
              key={p.years}
              label={tx(`En ${p.years} años`, `In ${p.years} years`)}
              value={eur(p.value, lang)}
              sub={tx(`aportando ${eur(p.contributed, lang)}`, `having put in ${eur(p.contributed, lang)}`)}
            />
          ))}
        </div>
      </Card>

      <RebalanceCard positions={positions} analysis={a} />
    </div>
  );
}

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
  const classLabel = (c: string) => analysis.breakdown.asset_class.find((s) => s.key === c)?.label ?? data?.classes.find((x) => x.asset_class === c)?.label ?? c;
  const CUSTOM_LABEL: Record<string, [string, string]> = {
    Equity: ["Renta variable", "Equity"],
    "Fixed income": ["Renta fija", "Fixed income"],
    "Money market": ["Monetario y cuentas", "Cash and money market"],
    Commodities: ["Oro y materias primas", "Gold and commodities"],
    Crypto: ["Cripto", "Crypto"],
  };

  return (
    <Card>
      <h2 className="font-semibold">{tx("Rebalancear", "Rebalance")}</h2>
      <p className="mt-1 text-sm text-muted">
        {tx(
          "Qué comprar (o vender) para acercar tu cartera al reparto objetivo. Se trabaja por tipo de activo, así que conservas los productos que ya tienes.",
          "What to buy (or sell) to move towards the target mix. It works by asset class, so you keep the products you already own.",
        )}
      </p>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="grid content-start gap-4">
          <div>
            <span className="text-sm text-muted">{tx("Objetivo", "Target")}</span>
            <div className="mt-1">
              <Segmented<"model" | "custom">
                value={source}
                onChange={setSource}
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
              />
            )
          )}
          <NumberField label={tx("Dinero nuevo que vas a invertir", "New money to invest")} value={cash} onChange={(v) => setCash(Math.max(0, v))} step={100} />
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={sells} onChange={(e) => setSells(e.target.checked)} className="mt-1 h-4 w-4 accent-[var(--c1)]" />
            <span>
              {tx("Permitir ventas para cuadrar del todo", "Allow sales to match exactly")}
              <span className="block text-xs text-muted">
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
          {data && (
            <>
              <div className="grid grid-cols-3 gap-4">
                <Stat label={tx("Desviación ahora", "Off target now")} value={pct(data.gap_before, lang, 0)} />
                <Stat label={tx("Después", "After")} value={pct(data.gap_after, lang, 0)} tone={data.gap_after < data.gap_before ? "pos" : undefined} />
                <Stat label={tx("Impuestos", "Tax")} value={eur(data.total_tax, lang)} tone={data.total_tax > 0 ? "neg" : undefined} />
              </div>
              <ul className="mt-5 grid gap-2">
                {data.orders.length === 0 && <li className="text-sm text-muted">{tx("No hace falta hacer nada.", "Nothing to do.")}</li>}
                {data.orders.map((o, i) => {
                  const cashLike = o.kind === "Account" || o.kind === "Deposit";
                  const verb =
                    o.action === "buy"
                      ? cashLike
                        ? tx("Ingresa", "Deposit")
                        : tx("Compra", "Buy")
                      : cashLike
                        ? tx("Saca", "Withdraw")
                        : tx("Vende", "Sell");
                  return (
                    <li key={i} className="flex items-start justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <div>
                          <span className={o.action === "buy" ? "text-pos" : "text-neg"}>{verb}</span> {o.name}
                          {o.new_product && <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-xs text-muted">{tx("nuevo", "new")}</span>}
                        </div>
                        <div className="text-xs text-muted">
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
                      <span className="shrink-0 tabular-nums font-medium">{eur(o.amount, lang)}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
