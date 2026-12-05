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
};
