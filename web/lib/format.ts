import type { Lang } from "./i18n";

export function eur(x: number, lang: Lang = "es", digits = 0): string {
  return new Intl.NumberFormat(lang === "es" ? "es-ES" : "en-GB", {
    style: "currency",
    currency: "EUR",
    // es-ES skips the separator below 10.000 by default ("7200 €"); force it for readability.
    useGrouping: "always" as unknown as boolean,
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(x);
}

export function pct(x: number, lang: Lang = "es", digits = 1): string {
  return new Intl.NumberFormat(lang === "es" ? "es-ES" : "en-GB", {
    style: "percent",
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(x);
}

export function months(n: number | null, lang: Lang = "es"): string {
  if (n === null) return lang === "es" ? "nunca con ese ahorro" : "never at that saving rate";
  const y = Math.floor(n / 12);
  const m = n % 12;
  const parts: string[] = [];
  if (y) parts.push(lang === "es" ? `${y} ${y === 1 ? "año" : "años"}` : `${y} ${y === 1 ? "year" : "years"}`);
  if (m || !y) parts.push(lang === "es" ? `${m} ${m === 1 ? "mes" : "meses"}` : `${m} ${m === 1 ? "month" : "months"}`);
  return parts.join(lang === "es" ? " y " : " and ");
}
