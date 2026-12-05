"use client";

import { useEffect, useMemo, useState } from "react";
import { useCalc } from "@/lib/useCalc";
import { api, type Question, type Recommendation } from "@/lib/api";
import { eur, pct } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { AllocationBar, Button, Card, Notice, NumberField, Stat } from "./ui";

type Answers = Record<string, string | number>;
const STORE = "po.answers";

function loadAnswers(): Answers {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}") as Answers;
  } catch {
    return {};
  }
}

export function Wizard() {
  const { t, tx, lang } = useLang();
  const [qs, setQs] = useState<Question[] | null>(null);
  // Answers are only rendered after the questions load on the client, so reading storage here is hydration safe.
  const [answers, setAnswers] = useState<Answers>(() => (typeof window === "undefined" ? {} : loadAnswers()));
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<Answers | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Re-runs by itself when the language changes on the result screen.
  const rec = useCalc<Recommendation | null>(
    () => (submitted ? api.recommend(submitted, lang) : Promise.resolve(null)),
    [submitted, lang, attempt],
    0,
  );
  const result = submitted ? rec.data : null;
  const busy = submitted !== null && rec.loading;

  useEffect(() => {
    let alive = true;
    api
      .questions(lang)
      .then((q) => alive && (setQs(q), setError(null)))
      .catch(() => alive && setError(t("api_down")));
    return () => {
      alive = false;
    };
  }, [lang, t]);

  // Consecutive number questions share one screen.
  const steps = useMemo(() => {
    const out: Question[][] = [];
    for (const q of qs ?? []) {
      const last = out[out.length - 1];
      if (q.type === "number" && last && last[0].type === "number") last.push(q);
      else out.push([q]);
    }
    return out;
  }, [qs]);

  const setAll = (next: Answers) => {
    setAnswers(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    return next;
  };
  const set = (id: string, v: string | number) => setAll({ ...answers, [id]: v });

  const submit = (a: Answers) => {
    setSubmitted(a);
    setAttempt((n) => n + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (error && !qs) return <div className="py-16"><Notice tone="warn">{error}</Notice></div>;
  if (!qs) return <p className="py-16 text-muted">{t("loading")}</p>;
  if (result) return <Result r={result} answers={answers} onRestart={() => (setSubmitted(null), setStep(0))} />;
  const shownError = error ?? (submitted && rec.error ? t("api_down") : null);

  const current = steps[step];
  const isLast = step === steps.length - 1;
  const numbersFilled = (qList: Question[], a: Answers) =>
    qList.every((q) => q.type !== "number" || typeof a[q.id] === "number");
  const advance = (a: Answers) => (isLast ? submit(a) : setStep(step + 1));

  return (
    <div className="mx-auto max-w-2xl py-12 sm:py-16">
      <div className="mb-8">
        <div className="flex justify-between text-xs text-muted">
          <span>
            {t("quiz_step")} {step + 1} {t("of")} {steps.length}
          </span>
          <span>{Math.round(((step + 1) / steps.length) * 100)} %</span>
        </div>
        <div className="mt-2 h-1 rounded-full bg-surface-2">
          <div className="h-1 rounded-full bg-text transition-all" style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
        </div>
      </div>

      {current[0].type === "choice" ? (
        <fieldset>
          <legend className="text-2xl font-semibold leading-snug sm:text-3xl">{current[0].label}</legend>
          <div className="mt-6 grid gap-2">
            {current[0].type === "choice" &&
              current[0].options.map((o) => {
                const selected = answers[current[0].id] === o.value;
                return (
                  <button
                    key={o.value}
                    onClick={() => advance(set(current[0].id, o.value))}
                    disabled={busy}
                    className={`rounded-xl border px-4 py-3.5 text-left transition ${
                      selected ? "border-text bg-surface-2" : "border-line bg-surface hover:border-muted"
                    }`}
                  >
                    {o.label}
                  </button>
                );
              })}
          </div>
        </fieldset>
      ) : (
        <div>
          <h2 className="text-2xl font-semibold sm:text-3xl">{tx("Tus números", "Your numbers")}</h2>
          <p className="mt-2 text-sm text-muted">
            {tx(
              "Sirven para calcular tu colchón y lo que puedes invertir. Se usan solo para el cálculo y no se guardan en ningún sitio.",
              "They are used to work out your emergency fund and what you can invest. They are only used for the calculation and never stored.",
            )}
          </p>
          <div className="mt-6 grid gap-4">
            {current.map(
              (q) =>
                q.type === "number" && (
                  <NumberField
                    key={q.id}
                    label={q.label}
                    value={typeof answers[q.id] === "number" ? (answers[q.id] as number) : q.default}
                    onChange={(v) => set(q.id, Math.max(0, v))}
                    step={50}
                  />
                ),
            )}
          </div>
        </div>
      )}

      {busy && <p className="mt-4 text-sm text-muted">{t("loading")}</p>}
      {shownError && <div className="mt-4"><Notice tone="warn">{shownError}</Notice></div>}

      <div className="mt-8 flex justify-between">
        <Button variant="ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0 || busy}>
          {t("back")}
        </Button>
        {(current[0].type === "number" || answers[current[0].id] !== undefined) && (
          <Button
            onClick={() => {
              // Number screens: store the defaults the user accepted without typing.
              const a = { ...answers };
              for (const q of current) if (q.type === "number" && typeof a[q.id] !== "number") a[q.id] = q.default;
              setAll(a);
              if (numbersFilled(current, a)) void advance(a);
            }}
            disabled={busy}
          >
            {isLast ? t("see_result") : t("next")}
          </Button>
        )}
      </div>
    </div>
  );
}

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

function Result({ r, answers, onRestart }: { r: Recommendation; answers: Answers; onRestart: () => void }) {
  const { t, tx, lang } = useLang();
  const [copied, setCopied] = useState(false);
  const monthly = Number(answers.monthly_saving ?? 0);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(aiSummary(r, answers, lang));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  };

  const download = () => {
    const blob = new Blob([JSON.stringify({ answers, result: r }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "mi-cartera-modelo.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="py-12 sm:py-16">
      <p className="text-sm text-muted">{t("your_profile")}</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">
        {r.profile_name} <span className="text-muted">· {r.profile}/5</span>
      </h1>

      <div className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-4">
        <Stat label={t("score")} value={`${Math.round(r.score)}/100`} />
        <Stat label={t("emergency")} value={eur(r.emergency_target, lang)} />
        <Stat label={t("investable")} value={eur(r.investable_now, lang)} tone={r.investable_now > 0 ? "pos" : undefined} />
        <Stat label={t("avg_cost")} value={pct(r.weighted_ter, lang, 2)} sub={tx("al año", "per year")} />
      </div>

      {r.warnings.length > 0 && (
        <div className="mt-8 grid gap-2">
          {r.warnings.map((w) => (
            <Notice key={w} tone="warn">
              <strong className="font-medium">{t("careful")}: </strong>
              {w}
            </Notice>
          ))}
        </div>
      )}

      <div className="mt-8 grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <h2 className="font-semibold">{t("allocation")}</h2>
          <div className="mt-5">
            <AllocationBar items={r.positions.map((p) => ({ label: p.label, value: p.weight }))} />
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="font-semibold">{t("why")}</h2>
          <ul className="mt-4 grid gap-3 text-sm leading-relaxed text-muted">
            {[...r.reasons, ...r.notes].map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="mt-4 overflow-x-auto">
        <h2 className="font-semibold">{t("products")}</h2>
        <table className="mt-4 w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="pb-2 font-normal">{tx("Parte", "Part")}</th>
              <th className="pb-2 font-normal">{tx("Producto", "Product")}</th>
              <th className="pb-2 text-right font-normal">{t("weight")}</th>
              <th className="pb-2 text-right font-normal">{t("cost")}</th>
              {monthly > 0 && <th className="pb-2 text-right font-normal">{t("monthly")}</th>}
            </tr>
          </thead>
          <tbody>
            {r.positions.map((p) => (
              <tr key={p.sleeve} className="border-t border-line">
                <td className="py-3 pr-3">{p.label}</td>
                <td className="py-3 pr-3">
                  <div>{p.name}</div>
                  <div className="text-xs text-muted">
                    {p.kind} · {p.symbol}
                  </div>
                </td>
                <td className="py-3 text-right tabular-nums">{pct(p.weight, lang)}</td>
                <td className="py-3 text-right tabular-nums">{pct(p.ter, lang, 2)}</td>
                {monthly > 0 && <td className="py-3 text-right tabular-nums">{eur(p.weight * monthly, lang)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button onClick={copy}>{copied ? `${t("copied")} ✓` : t("copy_ai")}</Button>
        <Button variant="ghost" onClick={download}>
          {t("download")}
        </Button>
        <Button variant="ghost" onClick={onRestart}>
          {t("restart")}
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted">{t("copy_ai_hint")}</p>

      <p className="mt-10 max-w-3xl text-xs leading-relaxed text-muted">{t("disclaimer")}</p>
    </div>
  );
}
