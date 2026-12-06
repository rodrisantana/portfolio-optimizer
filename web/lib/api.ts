// Thin typed client for the FastAPI backend (see ../api/index.py and docs/HANDOFF.md).

export type Question =
  | { id: string; type: "choice"; label: string; options: { value: string; label: string }[] }
  | { id: string; type: "number"; label: string; default: number };

export interface Position {
  sleeve: string;
  label: string;
  weight: number;
  symbol: string;
  name: string;
  kind: string;
  ter: number;
  reason: string;
  kind_label: string;
}

export interface Recommendation {
  score: number;
  profile: number;
  profile_name: string;
  allocation: Record<string, number>;
  sleeves: Record<string, number>;
  positions: Position[];
  reasons: string[];
  warnings: string[];
  notes: string[];
  emergency_target: number;
  investable_now: number;
  weighted_ter: number;
  equity_bounds: [number, number];
  allocation_labels: Record<string, string>;
  suggestions: Record<string, string>;
}

export interface ScheduleRow {
  year: number;
  rate: number;
  monthly_payment: number;
  interest: number;
  principal: number;
  balance: number;
}

export interface Mortgage {
  kind: string;
  principal: number;
  years: number;
  first_payment: number;
  max_payment: number;
  total_interest: number;
  total_paid: number;
  schedule: ScheduleRow[];
}

export interface Affordability {
  max_payment: number;
  max_loan: number;
  price_by_income: number;
  price_by_savings: number;
  max_price: number;
  limited_by: "income" | "savings";
  cash_needed_share: number;
}

export interface DownPayment {
  deposit: number;
  taxes_and_fees: number;
  cash_needed: number;
  loan: number;
  months_to_save: number | null;
  monthly_needed?: number;
}

export interface PrepayVsInvest {
  monthly_payment: number;
  months_saved: number;
  interest_saved: number;
  prepay_wealth: number;
  invest_wealth: number;
  better: "prepay" | "invest";
  difference: number;
}

export interface Car {
  monthly_payment: number;
  total_interest: number;
  apr: number;
  cash_wealth: number;
  finance_wealth: number;
  better: "cash" | "finance";
  difference: number;
}

export interface Retirement {
  monthly_gap: number;
  capital_needed: number;
  projected_capital: number;
  shortfall: number;
  monthly_saving_needed: number;
  sustainable_income: number;
  on_track: boolean;
  years_to_retirement: number;
  years_in_retirement: number;
}

export interface Survival {
  success_probability: number;
  median_final: number;
  p10_final: number;
  median_years_if_depleted: number | null;
  median_path_yearly: number[];
  withdrawal_rate: number | null;
}

export interface Emergency {
  months: number;
  target: number;
  gap: number;
  complete: boolean;
  months_to_complete: number | null;
}

export interface PlanRow {
  name: string;
  amount: number;
  years: number;
  saved: number;
  expected_return: number;
  monthly_needed: number;
}

export interface Plan {
  goals: PlanRow[];
  monthly_needed: number;
  monthly_available: number;
  surplus: number;
  feasible: boolean;
}

// --------------------------------------------------------------------------- my portfolio
export interface Holding {
  identifier: string;
  name: string;
  value: number;
  cost: number;
  kind: "" | "Account" | "Deposit";
  rate: number | null;
}

export interface HoldingRow {
  identifier: string;
  symbol: string;
  name: string;
  short: string;
  kind: string;
  kind_label: string;
  asset_class: string;
  asset_class_label: string;
  region: string;
  region_label: string;
  management: string;
  ter: number;
  rate: number | null;
  value: number;
  cost: number | null;
  gain: number | null;
  gain_pct: number | null;
  weight: number;
  expected_return: number;
  tax_free_switch: boolean;
  recognised: boolean;
}

export interface Slice {
  key: string;
  label: string;
  weight: number;
}

export interface Analysis {
  total: number;
  cost: number | null;
  gain: number | null;
  gain_pct: number | null;
  tax_if_sold: number;
  weighted_ter: number;
  annual_fees: number;
  expected_return: number;
  projection: { years: number; value: number; contributed: number }[];
  positions: HoldingRow[];
  breakdown: Record<"asset_class" | "region" | "management" | "vehicle", Slice[]>;
  insights: { tone: "good" | "info" | "warn"; text: string }[];
}

export interface Order {
  asset_class: string;
  action: "buy" | "sell";
  amount: number;
  symbol: string | null;
  name: string;
  kind: string;
  kind_label: string;
  new_product: boolean;
  realised_gain: number;
  tax: number;
  tax_free_switch: boolean;
}

export interface Rebalance {
  classes: {
    asset_class: string;
    label: string;
    current: number;
    current_weight: number;
    target_weight: number;
    trade: number;
    after_weight: number;
  }[];
  orders: Order[];
  total_tax: number;
  gap_before: number;
  gap_after: number;
  buys: number;
  sells: number;
}

export type Strategy =
  | "min_variance"
  | "max_sharpe"
  | "max_diversification"
  | "risk_parity"
  | "inverse_volatility"
  | "equal_weight";
export type RebalanceRule = "monthly" | "quarterly" | "annual" | "never";

export interface LabAsset {
  key: string;
  name: string;
  short: string;
  kind: string;
  kind_label: string;
  asset_class: string;
  class_label: string;
  expected_return: number;
  volatility: number;
  history_return: number;
  source: "real" | "proxy" | "account";
  proxy?: string;
  own_since?: string | null;
  guessed?: boolean;
}

export interface LabPortfolio {
  id: "current" | Strategy;
  name: string;
  explain: string;
  weights: number[];
  expected_return: number;
  volatility: number;
  sharpe: number;
  median_growth: number;
  risk_contributions: number[];
}

export interface LabMetrics {
  cagr: number;
  volatility: number;
  max_drawdown: number;
  drawdown_start: string;
  drawdown_bottom: string;
  recovery_weeks: number | null;
  worst_year: { year: number; return: number } | null;
  best_year: { year: number; return: number } | null;
  final_value: number;
  invested: number;
  years: number;
}

export interface LabHistory {
  id: string;
  name: string;
  walk_forward: boolean;
  dates: string[];
  wealth: number[];
  invested: number[];
  metrics: LabMetrics;
}

export interface LabResult {
  updated: string;
  window: { start: string; end: string; weeks: number; limiting: string };
  risk_free: number;
  max_weight: number;
  assets: LabAsset[];
  portfolios: LabPortfolio[];
  frontier: { expected_return: number; volatility: number }[];
  correlation: number[][];
  history: LabHistory[];
  notes: string[];
  warnings: string[];
}

export interface LabRequest {
  positions: Holding[];
  strategies: Strategy[];
  max_weight: number;
  start_year: number | null;
  rebalance: RebalanceRule;
  initial: number;
  monthly: number;
  cost_bps: number;
  walk_forward_years: number | null;
  lang: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export class ApiError extends Error {}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      detail = typeof j.detail === "string" ? j.detail : detail;
    } catch {
      /* keep the status text */
    }
    throw new ApiError(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  questions: (lang: string) => call<Question[]>(`/questions?lang=${lang}`),
  recommend: (answers: Record<string, string | number>, lang: string) =>
    call<Recommendation>("/recommend", { answers, lang }),
  emergency: (b: object) => call<Emergency>("/goals/emergency", b),
  mortgage: (b: object) => call<Mortgage>("/goals/mortgage", b),
  affordability: (b: object) => call<Affordability>("/goals/affordability", b),
  downPayment: (b: object) => call<DownPayment>("/goals/down-payment", b),
  prepay: (b: object) => call<PrepayVsInvest>("/goals/prepay-vs-invest", b),
  car: (b: object) => call<Car>("/goals/car", b),
  retirement: (b: object) => call<Retirement>("/goals/retirement", b),
  survival: (b: object) => call<Survival>("/goals/retirement/survival", b),
  plan: (b: object) => call<Plan>("/goals/plan", b),
  analyse: (positions: Holding[], monthly: number, lang: string) =>
    call<Analysis>("/portfolio/analyse", { positions, monthly, lang }),
  rebalance: (b: {
    positions: Holding[];
    target: Record<string, number>;
    suggestions: Record<string, string>;
    new_cash: number;
    allow_sells: boolean;
    lang: string;
  }) => call<Rebalance>("/portfolio/rebalance", b),
  importFile: (filename: string, content_base64: string) =>
    call<{ positions: Holding[]; truncated: boolean }>("/portfolio/import", { filename, content_base64 }),
  lab: (b: LabRequest) => call<LabResult>("/lab", b),
  chatStatus: () => call<{ enabled: boolean; per_day: number }>("/chat/status"),
  chat: (b: { messages: ChatMessage[]; page: string; context: string; lang: string }) =>
    call<{ answer: string; remaining_today: number }>("/chat", b),
  labInfo: () => call<{ updated: string; start: string; products: number }>("/lab/info"),
  instruments: (q = "", limit = 200) =>
    call<{ symbol: string; name: string; short: string; kind: string; isin: string }[]>(
      `/instruments?q=${encodeURIComponent(q)}&limit=${limit}`,
    ),
};
