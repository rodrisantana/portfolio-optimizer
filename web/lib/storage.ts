// Per-browser storage for the user's own data. Nothing is sent to a server except for the calculation itself.
import type { Holding } from "./api";

export const KEYS = { portfolio: "po.portfolio", model: "po.model" } as const;

export interface SavedModel {
  profile: number;
  profile_name: string;
  allocation: Record<string, number>;
  suggestions: Record<string, string>;
  saved_at: string;
}

export function load<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked or full: the page still works, it just will not remember */
  }
}

export function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export const EXAMPLE: Holding[] = [
  { identifier: "IE00B4L5Y983", name: "iShares Core MSCI World", value: 12000, cost: 9500, kind: "", rate: null },
  { identifier: "IE00B03HD191", name: "Vanguard Global Stock Index Fund", value: 5000, cost: 4200, kind: "", rate: null },
  { identifier: "ES0119199000", name: "Cobas Internacional FI", value: 2000, cost: 1800, kind: "", rate: null },
  { identifier: "", name: "Cuenta remunerada", value: 6000, cost: 6000, kind: "Account", rate: 0.0225 },
];

/** CSV that opens well in Spanish Excel (semicolon, BOM) and can be imported again. */
export function toCsv(rows: Holding[]): string {
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const num = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
  const kind = (k: Holding["kind"]) => (k === "Account" ? "Cuenta remunerada" : k === "Deposit" ? "Depósito" : "");
  const lines = ["ISIN o ticker;Nombre;Tipo;Valor;Coste;TAE %"];
  for (const r of rows) {
    lines.push(
      [esc(r.identifier), esc(r.name), kind(r.kind), num(r.value), r.cost ? num(r.cost) : "", r.rate != null ? num(r.rate * 100) : ""].join(";"),
    );
  }
  return "﻿" + lines.join("\n") + "\n";
}

export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
