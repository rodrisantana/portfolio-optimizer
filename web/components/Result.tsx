"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Recommendation } from "@/lib/api";
import { eur, pct } from "@/lib/format";
import { isKey, useLang } from "@/lib/i18n";
import { KEYS, save } from "@/lib/storage";
import type { Answers } from "./Wizard";
import { AllocationBar, Button, Card, Notice, PALETTE, RiskMeter, Stat, Term } from "./ui";

// The API returns asset classes and product kinds in English whatever the language.
const CLASS_ES: Record<string, string> = {
  Equity: "Acciones",
  "Fixed income": "Bonos",
  "Money market": "Monetario",
  Commodities: "Oro",
  Crypto: "Bitcoin",
};
const CLASS_EN: Record<string, string> = { Equity: "Shares", "Fixed income": "Bonds", Commodities: "Gold", Crypto: "Bitcoin" };
const KIND_ES: Record<string, string> = { "Index fund": "Fondo indexado", "Active fund": "Fondo activo" };

function aiSummary(r: Recommendation, answers: Answers, lang: string): string {
  const es = lang === "es";
  const lines = [
    es
      ? "He hecho un test de perfil inversor en Portfolio Optimizer (herramienta educativa) y este es el resultado. Explícamelo como a alguien que empieza, dime qué riesgos tiene y qué preguntas debería hacerme antes de invertir. No me recomiendes productos concretos fuera de esta lista sin explicar por qué."
      : "I took an investor profile quiz in Portfolio Optimizer (an educational tool) and this is the result. Explain it to me as a beginner, tell me its risks and which questions I should ask myself before investing. Do not suggest other products without explaining why.",
    "",
    `${es ? "Perfil" : "Profile"}: ${r.profile}/5 (${r.profile_name}), ${es ? "puntuación" : "score"} ${r.score}/100`,
    `${es ? "Gastos mensuales" : "Monthly expenses"}: ${answers.monthly_expenses} €; ${es ? "ahorros" : "savings"}: ${answers.liquid_savings} €; ${es ? "aportación mensual" : "monthly contribution"}: ${answers.monthly_saving} €`,
    `${es ? "Colchón recomendado" : "Recommended emergency fund"}: ${r.emergency_target} €; ${es ? "invertible hoy" : "investable today"}: ${r.investable_now} €`,
    "",
    es ? "Cartera modelo:" : "Model portfolio:",
    ...r.positions.map((p) => `- ${p.label}: ${(p.weight * 100).toFixed(1)} % ${es ? "en" : "in"} ${p.name} (${p.symbol}, TER ${(p.ter * 100).toFixed(2)} %)`),
    "",
    ...r.warnings.map((w) => `! ${w}`),
  ];
  return lines.join("\n");
}

export function Result({
  r,
  answers,
  onRestart,
}: {
  r: Recommendation;
  answers: Answers;
  onRestart: () => void;
}) {
  const { t, tx, lang } = useLang();
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const monthly = Number(answers.monthly_saving ?? 0);
  const className = (k: string) => (lang === "es" ? CLASS_ES : CLASS_EN)[k] ?? k;
  const kind = (k: string) => (lang === "es" ? (KIND_ES[k] ?? k) : k);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(aiSummary(r, answers, lang));
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    setTimeout(() => setCopied(null), 2500);
  };

  const download = () => {
    const blob = new Blob([JSON.stringify({ answers, result: r }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "mi-cartera-modelo.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // Remember the model allocation so "Mi cartera" can rebalance towards it.
  useEffect(() => {
    save(KEYS.model, {
      profile: r.profile,
      profile_name: r.profile_name,
      allocation: r.allocation,
      suggestions: r.suggestions,
      saved_at: new Date().toISOString(),
    });
  }, [r]);

  const classes = Object.entries(r.allocation).filter(([, v]) => v > 0);

  const header = (
    <div>
      <p className="text-sm text-muted">{t("your_profile")}</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">
        {r.profile_name} <span className="text-muted">{r.profile}/5</span>
      </h1>
      {isKey(`profile_${r.profile}`) && (
        <p className="mt-3 max-w-xl leading-relaxed text-muted">{t(`profile_${r.profile}` as `profile_${1 | 2 | 3 | 4 | 5}`)}</p>
      )}
      <div className="mt-5 max-w-sm">
        <RiskMeter level={r.profile} labels={[tx("Prudente", "Cautious"), tx("Arriesgado", "Bold")]} />
      </div>
    </div>
  );

  const stats = (cols: string) => (
    <div className={`grid gap-x-6 gap-y-5 ${cols}`}>
      <Stat
        label={tx("Colchón", "Emergency fund")}
        value={eur(r.emergency_target, lang)}
        sub={tx("guárdalo aparte, sin invertir", "keep it aside, not invested")}
      />
      <Stat
        label={t("investable")}
        value={eur(r.investable_now, lang)}
        tone={r.investable_now > 0 ? "pos" : undefined}
        sub={monthly > 0 ? tx(`y ${eur(monthly, lang)} cada mes`, `plus ${eur(monthly, lang)} a month`) : undefined}
      />
      <Stat label={t("avg_cost")} value={pct(r.weighted_ter, lang, 2)} sub={tx("al año, de media", "a year, on average")} />
      <Stat label={t("score")} value={`${Math.round(r.score)}/100`} sub={tx("según tus respuestas", "from your answers")} />
    </div>
  );

  const shortDisclaimer = (
    <Notice title={tx("Cartera modelo educativa", "Educational model portfolio")}>
      {tx(
        "Es un ejemplo para aprender, no una recomendación personalizada ni asesoramiento financiero.",
        "It is an example to learn from, not a personalised recommendation or financial advice.",
      )}
    </Notice>
  );

  const warnings =
    r.warnings.length > 0 ? (
      <div className="grid gap-2">
        {r.warnings.map((w) => (
          <Notice key={w} tone="warn" title={t("careful")}>
            {w}
          </Notice>
        ))}
      </div>
    ) : null;

  const allocation = (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{t("allocation")}</h2>
        <p className="text-sm text-muted">
          {classes.map(([k, v], i) => (
            <span key={k}>
              {i > 0 && " · "}
              <span className="text-text tabular-nums">{pct(v, lang, 0)}</span> {className(k).toLowerCase()}
            </span>
          ))}
        </p>
      </div>
      <div className="mt-5">
        <AllocationBar items={r.positions.map((p) => ({ label: p.label, value: p.weight }))} format={(v) => pct(v, lang)} />
      </div>
    </Card>
  );

  const why = (
    <Card>
      <h2 className="font-semibold">{t("why")}</h2>
      <ul className="mt-4 grid gap-3 text-sm leading-relaxed text-muted">
        {[...r.reasons, ...r.notes].map((x) => (
          <li key={x} className="flex gap-3">
            <span aria-hidden className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-muted" />
            <span>{x}</span>
          </li>
        ))}
      </ul>
    </Card>
  );

  const products = (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{t("products")}</h2>
        <p className="text-xs text-muted">
          <Term
            tip={tx(
              "Lo que cobra el fondo cada año, ya descontado de su valor. Un 0,20 % son 2 € al año por cada 1.000 € invertidos.",
              "What the fund charges each year, already taken from its value. 0.20% is €2 a year for every €1,000 invested.",
            )}
          >
            {tx("¿Qué es el coste anual?", "What is the annual cost?")}
          </Term>
        </p>
      </div>
      <p className="mt-1 text-sm text-muted">
        {tx(
          "Un producto barato y conocido para cada parte. Hay otros equivalentes; búscalos por su código ISIN o ticker.",
          "One cheap, well known product for each part. There are equivalents; look them up by ISIN or ticker.",
        )}
      </p>

      {/* Phones: one card per product. */}
      <ul className="mt-5 grid gap-3 md:hidden">
        {r.positions.map((p, i) => (
          <li key={p.sleeve} className="rounded-xl border border-line bg-surface-2 p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-sm text-muted">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                <span className="truncate">{p.label}</span>
              </span>
              <span className="text-lg font-semibold tabular-nums">{pct(p.weight, lang)}</span>
            </div>
            <p className="mt-2 font-medium leading-snug">{p.name}</p>
            <p className="mt-1 font-mono text-xs text-muted">
              {kind(p.kind)} · {p.symbol}
            </p>
            <div className="mt-3 flex justify-between border-t border-line pt-3 text-sm">
              <span className="text-muted">
                {t("cost")} <span className="text-text tabular-nums">{pct(p.ter, lang, 2)}</span>
              </span>
              {monthly > 0 && (
                <span className="text-muted">
                  {tx("Al mes", "Monthly")} <span className="text-text tabular-nums">{eur(p.weight * monthly, lang)}</span>
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>

      {/* Wider screens: a table. */}
      <table className="mt-5 hidden w-full text-sm md:table">
        <thead className="text-left text-xs text-muted">
          <tr>
            <th scope="col" className="pb-3 font-normal">{tx("Parte", "Part")}</th>
            <th scope="col" className="pb-3 font-normal">{tx("Producto", "Product")}</th>
            <th scope="col" className="whitespace-nowrap pb-3 pl-4 text-right font-normal">{t("weight")}</th>
            <th scope="col" className="whitespace-nowrap pb-3 pl-4 text-right font-normal">{t("cost")}</th>
            {monthly > 0 && <th scope="col" className="whitespace-nowrap pb-3 pl-4 text-right font-normal">{tx("Al mes", "Monthly")}</th>}
          </tr>
        </thead>
        <tbody>
          {r.positions.map((p, i) => (
            <tr key={p.sleeve} className="border-t border-line">
              <td className="py-3.5 pr-4 align-top">
                <span className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                  {p.label}
                </span>
              </td>
              <td className="py-3.5 pr-4 align-top">
                <div className="font-medium">{p.name}</div>
                <div className="mt-0.5 font-mono text-xs text-muted">
                  {kind(p.kind)} · {p.symbol}
                </div>
              </td>
              <td className="py-3.5 pl-4 text-right align-top font-medium tabular-nums">{pct(p.weight, lang)}</td>
              <td className="py-3.5 pl-4 text-right align-top tabular-nums text-muted">{pct(p.ter, lang, 2)}</td>
              {monthly > 0 && <td className="py-3.5 pl-4 text-right align-top tabular-nums">{eur(p.weight * monthly, lang)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );

  const copyLabel = copied === "ok" ? `${t("copied")} ✓` : copied === "fail" ? tx("No se pudo copiar", "Could not copy") : t("copy_ai");
  const aiButton = (
    <Button size="lg" onClick={copy} className="w-full">
      <span aria-live="polite">{copyLabel}</span>
    </Button>
  );
  const secondary = (
    <div className="flex flex-wrap gap-2">
      <Link
        href="/cartera"
        className="inline-flex items-center justify-center gap-2 rounded-full border border-line px-5 py-2.5 text-sm font-medium hover:border-muted hover:bg-surface-2"
      >
        {tx("Compararla con mi cartera", "Compare with my portfolio")} →
      </Link>
      <Button variant="ghost" onClick={download}>
        {t("download")}
      </Button>
      <Button variant="ghost" onClick={onRestart}>
        {t("restart")}
      </Button>
    </div>
  );

  const fullDisclaimer = <p className="max-w-3xl text-xs leading-relaxed text-muted">{t("disclaimer")}</p>;

  // Summary, AI button and disclaimer stay in view on wide screens while the details scroll.
  return (
    <div className="grid gap-8 py-10 sm:py-14 lg:grid-cols-[360px_1fr] lg:items-start">
      <aside className="sticky-tall grid gap-6">
        {header}
        {stats("grid-cols-2")}
        <div className="grid gap-3">
          {aiButton}
          <p className="text-xs leading-relaxed text-muted">{t("copy_ai_hint")}</p>
        </div>
        {secondary}
        {shortDisclaimer}
      </aside>
      <div className="grid min-w-0 gap-4">
        {warnings}
        {allocation}
        {products}
        {why}
        {fullDisclaimer}
      </div>
    </div>
  );
}
