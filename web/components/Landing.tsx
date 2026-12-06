"use client";

import Link from "next/link";
import { useLang } from "@/lib/i18n";
import { ANALYSIS_URL } from "@/lib/links";
import { eur, pct } from "@/lib/format";
import { PALETTE } from "./ui";

export function Landing() {
  const { t, tx, lang } = useLang();
  const cards = [
    { href: "/disenar", title: t("card_design"), txt: t("card_design_txt"), n: "01" },
    { href: "/objetivos", title: t("card_goals"), txt: t("card_goals_txt"), n: "02" },
    { href: `${ANALYSIS_URL}?lang=${lang}`, title: t("card_portfolio"), txt: t("card_portfolio_txt"), n: "03", ext: true },
  ];
  const trust = [t("trust_free"), t("trust_signup"), t("trust_data")];

  const copy = (
    <div>
      <p className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-xs text-muted">
        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-pos" />
        {t("hero_kicker")}
      </p>
      <h1 className="mt-6 max-w-3xl text-[2.6rem] font-semibold leading-[1.05] tracking-tight sm:text-7xl">
        {t("hero_title_a")} <span className="text-muted">{t("hero_title_b")}</span>
      </h1>
      <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">{t("hero_sub")}</p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link
          href="/disenar"
          className="inline-flex items-center justify-center gap-2 rounded-full bg-text px-7 py-3.5 font-medium text-bg transition hover:bg-white"
        >
          {t("hero_cta")} <span aria-hidden>→</span>
        </Link>
        <Link
          href="/objetivos"
          className="inline-flex items-center justify-center rounded-full border border-line px-7 py-3.5 font-medium transition hover:border-muted hover:bg-surface"
        >
          {t("hero_cta2")}
        </Link>
      </div>
      <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
        {trust.map((x) => (
          <li key={x} className="flex items-center gap-2">
            <span aria-hidden className="text-pos">✓</span>
            {x}
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <>
      <section className="py-14 sm:py-24">
        <div className="grid items-center gap-12 lg:grid-cols-[1.15fr_1fr]">
          {copy}
          <Preview />
        </div>
      </section>

      <section aria-labelledby="what" className="border-t border-line pt-12">
        <h2 id="what" className="text-sm text-muted">
          {tx("Qué puedes hacer", "What you can do")}
        </h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {cards.map((c) => {
            const inner = (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-muted">{c.n}</span>
                  <span aria-hidden className="text-muted transition group-hover:translate-x-0.5 group-hover:text-text">
                    {c.ext ? "↗" : "→"}
                  </span>
                </div>
                <h3 className="mt-8 text-lg font-semibold">{c.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{c.txt}</p>
              </>
            );
            const cls = "group block rounded-2xl border border-line bg-surface p-6 transition hover:border-muted";
            return c.ext ? (
              <a key={c.n} href={c.href} className={cls}>
                {inner}
              </a>
            ) : (
              <Link key={c.n} href={c.href} className={cls}>
                {inner}
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}

/** Static sample of what the questionnaire returns, so first-time visitors see the outcome before starting. */
function Preview() {
  const { tx, lang } = useLang();
  const rows = [
    { label: tx("Acciones de todo el mundo", "Global shares"), w: 0.55 },
    { label: tx("Bonos", "Bonds"), w: 0.35 },
    { label: tx("Monetario", "Money market"), w: 0.1 },
  ];
  return (
    <div aria-hidden className="rounded-2xl border border-line bg-surface p-6 shadow-2xl shadow-black/40">
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{tx("Ejemplo de resultado", "Sample result")}</span>
        <span className="rounded-full border border-line px-2 py-0.5">{tx("Cartera modelo", "Model portfolio")}</span>
      </div>
      <p className="mt-6 text-sm text-muted">{tx("Tu perfil", "Your profile")}</p>
      <p className="mt-1 text-3xl font-semibold tracking-tight">
        {tx("Moderado", "Moderate")} <span className="text-muted">3/5</span>
      </p>
      <div className="mt-6 flex h-2.5 overflow-hidden rounded-full">
        {rows.map((r, i) => (
          <span key={r.label} style={{ width: `${r.w * 100}%`, background: PALETTE[i] }} className="border-r-2 border-surface last:border-r-0" />
        ))}
      </div>
      <ul className="mt-5 grid gap-3 text-sm">
        {rows.map((r, i) => (
          <li key={r.label} className="flex items-center justify-between">
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: PALETTE[i] }} />
              {r.label}
            </span>
            <span className="tabular-nums text-muted">{pct(r.w, lang, 0)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-5 text-sm">
        <div>
          <p className="text-xs text-muted">{tx("Coste medio", "Average cost")}</p>
          <p className="mt-1 font-semibold tabular-nums">{pct(0.0012, lang, 2)}</p>
        </div>
        <div>
          <p className="text-xs text-muted">{tx("Colchón", "Emergency fund")}</p>
          <p className="mt-1 font-semibold tabular-nums">{eur(3600, lang)}</p>
        </div>
      </div>
    </div>
  );
}
