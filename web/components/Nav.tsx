"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLang } from "@/lib/i18n";
import { ANALYSIS_URL, REPO_URL } from "@/lib/links";

export function Nav() {
  const { t, lang, setLang } = useLang();
  const path = usePathname();
  const item = (href: string, label: string, short?: string) => (
    <Link
      href={href}
      className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition ${
        path.startsWith(href) ? "bg-surface-2 text-text" : "text-muted hover:text-text"
      }`}
    >
      {short ? (
        <>
          <span className="sm:hidden">{short}</span>
          <span className="hidden sm:inline">{label}</span>
        </>
      ) : (
        label
      )}
    </Link>
  );
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur">
      <nav className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex shrink-0 items-center gap-2 font-semibold">
          <Image src="/logo.svg" alt="" width={28} height={28} className="rounded-md" priority />
          <span className="hidden sm:inline">Portfolio Optimizer</span>
        </Link>
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {item("/disenar", t("nav_design"), t("nav_design_short"))}
          {item("/objetivos", t("nav_goals"))}
          <a href={`${ANALYSIS_URL}?lang=${lang}`} className="whitespace-nowrap rounded-full px-3 py-1.5 text-sm text-muted hover:text-text">
            <span className="sm:hidden">{t("nav_portfolio_short")}</span>
            <span className="hidden sm:inline">{t("nav_portfolio")}</span> ↗
          </a>
        </div>
        <div className="flex shrink-0 rounded-full border border-line p-0.5 text-xs">
          {(["es", "en"] as const).map((l) => (
            <button
              key={l}
              onClick={() => setLang(l)}
              aria-pressed={lang === l}
              className={`rounded-full px-2.5 py-1 uppercase ${lang === l ? "bg-text text-bg" : "text-muted"}`}
            >
              {l}
            </button>
          ))}
        </div>
      </nav>
    </header>
  );
}

export function Footer() {
  const { t } = useLang();
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-xs text-muted sm:flex-row sm:justify-between">
        <p className="max-w-2xl leading-relaxed">
          {t("footer_short")} {t("footer_data")}
        </p>
        <a href={REPO_URL} className="shrink-0 hover:text-text">
          {t("footer_code")} ↗
        </a>
      </div>
    </footer>
  );
}
