"use client";

import { createContext, useCallback, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";

export type Lang = "es" | "en";

const DICT = {
  nav_design: ["Diseña tu cartera", "Design your portfolio"],
  nav_goals: ["Objetivos", "Goals"],
  nav_portfolio: ["Mi cartera", "My portfolio"],
  nav_design_short: ["Diseñar", "Design"],
  nav_portfolio_short: ["Cartera", "Portfolio"],
  footer_short: [
    "Herramienta educativa. No es asesoramiento financiero ni una recomendación personalizada.",
    "Educational tool. Not financial advice or a personalised recommendation.",
  ],
  hero_kicker: ["Herramienta educativa y gratuita", "Free educational tool"],
  hero_title: ["Invierte con un plan, no a ciegas", "Invest with a plan, not blindly"],
  hero_sub: [
    "Responde unas preguntas y te proponemos una cartera de fondos indexados y ETFs baratos. Después calcula qué necesitas para tu casa, tu coche o tu jubilación.",
    "Answer a few questions and get a portfolio of cheap index funds and ETFs. Then work out what you need for a home, a car or retirement.",
  ],
  hero_cta: ["Empezar el test", "Start the quiz"],
  hero_cta2: ["Calcular objetivos", "Plan your goals"],
  card_design: ["Cartera a tu medida", "A portfolio that fits you"],
  card_design_txt: [
    "12 preguntas sobre plazo, objetivos y cómo llevas las caídas. Sale tu perfil y una cartera modelo con productos concretos.",
    "12 questions about horizon, goals and how you handle falls. You get a profile and a model portfolio with real products.",
  ],
  card_goals: ["Objetivos de vida", "Life goals"],
  card_goals_txt: [
    "Colchón de emergencia, entrada de la casa e hipoteca, coche, jubilación y un plan mensual para todo a la vez.",
    "Emergency fund, home deposit and mortgage, car, retirement and one monthly plan for all of them.",
  ],
  card_portfolio: ["Analiza lo que ya tienes", "Analyse what you own"],
  card_portfolio_txt: [
    "Importa tu cartera y mira el reparto, el rebalanceo, los impuestos, el optimizador y el backtest.",
    "Import your portfolio and see the breakdown, rebalancing, taxes, the optimiser and the backtest.",
  ],
  open: ["Abrir", "Open"],
  quiz_step: ["Pregunta", "Question"],
  of: ["de", "of"],
  back: ["Atrás", "Back"],
  next: ["Siguiente", "Next"],
  see_result: ["Ver mi cartera", "See my portfolio"],
  restart: ["Repetir el test", "Retake the quiz"],
  loading: ["Cargando…", "Loading…"],
  api_down: [
    "No se pudo conectar con el motor de cálculo. Vuelve a intentarlo en unos segundos.",
    "Could not reach the calculation engine. Try again in a few seconds.",
  ],
  your_profile: ["Tu perfil", "Your profile"],
  score: ["Puntuación de riesgo", "Risk score"],
  allocation: ["Reparto", "Allocation"],
  products: ["Productos de ejemplo", "Example products"],
  weight: ["Peso", "Weight"],
  cost: ["Coste anual", "Annual cost"],
  avg_cost: ["Coste medio ponderado", "Weighted average cost"],
  why: ["Por qué", "Why"],
  careful: ["Ojo", "Watch out"],
  emergency: ["Colchón", "Emergency fund"],
  investable: ["Puedes invertir hoy", "You can invest today"],
  monthly: ["Aportación mensual", "Monthly contribution"],
  copy_ai: ["Copiar para tu IA", "Copy for your AI"],
  copied: ["Copiado", "Copied"],
  copy_ai_hint: [
    "Copia un resumen de tu resultado para pegarlo en Gemini, ChatGPT o Claude y preguntarle lo que quieras.",
    "Copies a summary of your result to paste into Gemini, ChatGPT or Claude and ask anything.",
  ],
  download: ["Descargar resultado", "Download result"],
  disclaimer: [
    "Cartera modelo con fines educativos. No es asesoramiento financiero ni una recomendación personalizada. Rentabilidades pasadas no garantizan las futuras. Antes de invertir, revisa el folleto de cada producto o consulta con un asesor registrado en la CNMV.",
    "Educational model portfolio. Not financial advice or a personalised recommendation. Past returns do not guarantee future ones. Before investing, read each product's prospectus or talk to a registered adviser.",
  ],
  goals_title: ["Objetivos de vida", "Life goals"],
  goals_sub: [
    "Calculadoras rápidas con supuestos del mercado español. Cambia los números y el resultado se actualiza solo.",
    "Quick calculators with Spanish market assumptions. Change the numbers and the result updates.",
  ],
  tab_emergency: ["Colchón", "Emergency fund"],
  tab_home: ["Vivienda", "Home"],
  tab_car: ["Coche", "Car"],
  tab_retire: ["Jubilación", "Retirement"],
  tab_plan: ["Plan conjunto", "Combined plan"],
  footer_data: [
    "Hipótesis de rentabilidad: JP Morgan Long-Term Capital Market Assumptions 2027. Precios: Yahoo Finance.",
    "Return assumptions: JP Morgan Long-Term Capital Market Assumptions 2027. Prices: Yahoo Finance.",
  ],
  footer_code: ["Código abierto en GitHub", "Open source on GitHub"],
} as const;

export type Key = keyof typeof DICT;

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: Key) => string;
  tx: (es: string, en: string) => string;
}

const LangContext = createContext<Ctx | null>(null);

// The language lives in localStorage; useSyncExternalStore keeps server render (Spanish) and client in sync.
const listeners = new Set<() => void>();

function readLang(): Lang {
  try {
    return localStorage.getItem("lang") === "en" ? "en" : "es";
  } catch {
    return "es";
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function LangProvider({ children }: { children: ReactNode }) {
  const lang = useSyncExternalStore<Lang>(subscribe, readLang, () => "es");

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    try {
      localStorage.setItem("lang", l);
    } catch {
      /* storage blocked: the change will not stick */
    }
    listeners.forEach((cb) => cb());
  }, []);

  const t = useCallback((k: Key) => DICT[k][lang === "es" ? 0 : 1], [lang]);
  const tx = useCallback((es: string, en: string) => (lang === "es" ? es : en), [lang]);

  return <LangContext.Provider value={{ lang, setLang, t, tx }}>{children}</LangContext.Provider>;
}

export function useLang(): Ctx {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error("useLang must be used inside LangProvider");
  return ctx;
}
