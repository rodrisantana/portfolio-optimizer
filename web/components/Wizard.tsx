"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useCalc } from "@/lib/useCalc";
import { api, type Question, type Recommendation } from "@/lib/api";
import { isKey, useLang } from "@/lib/i18n";
import { Button, Notice, NumberField, Term } from "./ui";
import { Result } from "./Result";

export type Answers = Record<string, string | number>;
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
  const heading = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(step);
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

  // Move focus to the new question so keyboard and screen reader users land on it.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    heading.current?.focus();
  }, [step]);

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
  if (!qs) return <Skeleton label={t("loading")} />;
  if (result) return <Result r={result} answers={answers} onRestart={() => (setSubmitted(null), setStep(0))} />;
  const shownError = error ?? (submitted && rec.error ? t("api_down") : null);

  const current = steps[step];
  const isLast = step === steps.length - 1;
  const numbersFilled = (qList: Question[], a: Answers) =>
    qList.every((q) => q.type !== "number" || typeof a[q.id] === "number");
  const advance = (a: Answers) => (isLast ? submit(a) : setStep(step + 1));

  const help = (id: string) => {
    const k = `help_${id}`;
    return isKey(k) ? t(k) : null;
  };
  const hint = (id: string) => {
    const k = `hint_${id}`;
    return isKey(k) ? t(k) : undefined;
  };
  const q0 = current[0];

  return (
    <div className="mx-auto max-w-2xl py-10 sm:py-16">
      <div>
        <div className="flex items-center justify-between text-sm text-muted">
          <span>
            {t("quiz_step")} <span className="text-text tabular-nums">{step + 1}</span> {t("of")} {steps.length}
          </span>
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)} disabled={busy} className="rounded-full px-2 py-1 hover:text-text">
              ← {t("back")}
            </button>
          )}
        </div>
        <div
          className="mt-3 flex gap-1"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={step + 1}
          aria-label={`${t("quiz_step")} ${step + 1} ${t("of")} ${steps.length}`}
        >
          {steps.map((_, i) => (
            <span key={i} className={`h-1 flex-1 rounded-full transition-colors ${i <= step ? "bg-text" : "bg-surface-2"}`} />
          ))}
        </div>
        {step === 0 && <p className="mt-6 text-sm text-muted">{t("quiz_intro")}</p>}
      </div>

      {q0.type === "choice" ? (
        <fieldset className="mt-8">
          <legend className="contents">
            <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold leading-snug outline-none sm:text-3xl">
              {q0.label}
            </h1>
          </legend>
          <p className="mt-3 leading-relaxed text-muted">
            {q0.id === "vehicle" ? <VehicleHelp /> : help(q0.id)}
          </p>
          <div className="mt-6 grid gap-2">
            {q0.options.map((o) => {
              const selected = answers[q0.id] === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => advance(set(q0.id, o.value))}
                  disabled={busy}
                  className={`group flex items-center gap-4 rounded-xl border px-4 py-4 text-left transition ${
                    selected ? "border-text bg-surface-2" : "border-line bg-surface hover:border-muted hover:bg-surface-2"
                  }`}
                >
                  <span
                    aria-hidden
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border transition ${
                      selected ? "border-text bg-text" : "border-muted group-hover:border-text"
                    }`}
                  >
                    {selected && <span className="h-2 w-2 rounded-full bg-bg" />}
                  </span>
                  <span className="flex-1">{o.label}</span>
                  <span aria-hidden className="text-muted opacity-0 transition group-hover:opacity-100">
                    →
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <div className="mt-8">
          <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold outline-none sm:text-3xl">
            {tx("Tus números", "Your numbers")}
          </h1>
          <p className="mt-3 leading-relaxed text-muted">{t("help_numbers")}</p>
          <div className="mt-6 grid gap-5">
            {current.map(
              (q) =>
                q.type === "number" && (
                  <NumberField
                    key={q.id}
                    label={q.label}
                    hint={hint(q.id)}
                    value={typeof answers[q.id] === "number" ? (answers[q.id] as number) : q.default}
                    onChange={(v) => set(q.id, Math.max(0, v))}
                    step={50}
                  />
                ),
            )}
          </div>
        </div>
      )}

      {busy && (
        <p className="mt-4 text-sm text-muted" role="status">
          {t("loading")}
        </p>
      )}
      {shownError && (
        <div className="mt-4">
          <Notice tone="warn">{shownError}</Notice>
        </div>
      )}

      {(q0.type === "number" || answers[q0.id] !== undefined) && (
        <div className="mt-8 flex justify-end">
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={() => {
              // Number screens: store the defaults the user accepted without typing.
              const a = { ...answers };
              for (const q of current) if (q.type === "number" && typeof a[q.id] !== "number") a[q.id] = q.default;
              setAll(a);
              if (numbersFilled(current, a)) void advance(a);
            }}
            disabled={busy}
          >
            {isLast ? t("see_result") : t("next")} <span aria-hidden>→</span>
          </Button>
        </div>
      )}
    </div>
  );
}

function VehicleHelp() {
  const { t, tx } = useLang();
  return (
    <>
      {tx("Los ", "")}
      <Term tip={t("term_index_fund")}>{tx("fondos indexados", "Index funds")}</Term>
      {tx(" y los ", " and ")}
      <Term tip={t("term_etf")}>ETFs</Term>
      {tx(
        " siguen a un índice y cobran poco. En España puedes pasar dinero de un fondo a otro sin pagar impuestos hasta que lo sacas; con los ETFs no.",
        " both track an index and charge little. In Spain you can move money between funds without paying tax until you withdraw; with ETFs you cannot.",
      )}
    </>
  );
}

function Skeleton({ label }: { label: string }) {
  return (
    <div className="mx-auto max-w-2xl animate-pulse py-10 sm:py-16" role="status" aria-label={label}>
      <div className="h-4 w-24 rounded bg-surface-2" />
      <div className="mt-3 h-1 rounded-full bg-surface-2" />
      <div className="mt-8 h-8 w-3/4 rounded bg-surface-2" />
      <div className="mt-4 h-4 w-full rounded bg-surface-2" />
      <div className="mt-6 grid gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-14 rounded-xl bg-surface" />
        ))}
      </div>
    </div>
  );
}
