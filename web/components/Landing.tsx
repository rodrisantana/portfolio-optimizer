"use client";

import Link from "next/link";
import { useLang } from "@/lib/i18n";
import { ANALYSIS_URL } from "@/lib/links";

export function Landing() {
  const { t, lang } = useLang();
  const cards = [
    { href: "/disenar", title: t("card_design"), txt: t("card_design_txt"), n: "01" },
    { href: "/objetivos", title: t("card_goals"), txt: t("card_goals_txt"), n: "02" },
    { href: `${ANALYSIS_URL}?lang=${lang}`, title: t("card_portfolio"), txt: t("card_portfolio_txt"), n: "03", ext: true },
  ];
  return (
    <>
      <section className="py-16 sm:py-24">
        <p className="text-sm text-muted">{t("hero_kicker")}</p>
        <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">{t("hero_title")}</h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted">{t("hero_sub")}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/disenar" className="rounded-full bg-text px-6 py-3 text-sm font-medium text-bg hover:bg-white">
            {t("hero_cta")}
          </Link>
          <Link href="/objetivos" className="rounded-full border border-line px-6 py-3 text-sm font-medium hover:bg-surface">
            {t("hero_cta2")}
          </Link>
        </div>
      </section>
      <section className="grid gap-4 md:grid-cols-3">
        {cards.map((c) => {
          const inner = (
            <>
              <span className="font-mono text-xs text-muted">{c.n}</span>
              <h2 className="mt-6 text-lg font-semibold">
                {c.title} {c.ext && <span className="text-muted">↗</span>}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">{c.txt}</p>
            </>
          );
          const cls = "block rounded-2xl border border-line bg-surface p-6 transition hover:border-muted";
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
      </section>
    </>
  );
}
