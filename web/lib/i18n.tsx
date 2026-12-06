"use client";

import { createContext, useCallback, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";

export type Lang = "es" | "en";

const DICT = {
  nav_design: ["Diseña tu cartera", "Design your portfolio"],
  nav_goals: ["Objetivos", "Goals"],
  nav_portfolio: ["Mi cartera", "My portfolio"],
  nav_design_short: ["Diseñar", "Design"],
  nav_portfolio_short: ["Cartera", "Portfolio"],
  nav_lab: ["Optimizar", "Optimise"],
  footer_short: [
    "Herramienta educativa. No es asesoramiento financiero ni una recomendación personalizada.",
    "Educational tool. Not financial advice or a personalised recommendation.",
  ],
  hero_kicker: ["Herramienta educativa y gratuita", "Free educational tool"],
  hero_title_a: ["Invierte con un plan,", "Invest with a plan,"],
  hero_title_b: ["no a ciegas.", "not blindly."],
  trust_free: ["Gratis", "Free"],
  trust_signup: ["Sin registro", "No sign-up"],
  trust_data: ["No guardamos tus datos", "We do not store your data"],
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
    "Importa tu cartera y mira el reparto, lo que te cuesta, los impuestos si vendieras y cómo rebalancearla hacia tu perfil.",
    "Import your portfolio and see its mix, what it costs, the tax if you sold and how to rebalance it towards your profile.",
  ],
  card_lab: ["Optimiza y prueba", "Optimise and test"],
  card_lab_txt: [
    "Compara tu reparto con el de menos riesgo o el de mejor rentabilidad por riesgo, y mira qué habría pasado con cada uno desde 2008.",
    "Compare your mix with the lowest-risk one or the best return per unit of risk, and see how each would have done since 2008.",
  ],
  open: ["Abrir", "Open"],
  quiz_step: ["Paso", "Step"],
  quiz_intro: [
    "Unos 2 minutos. No hay respuestas buenas ni malas, y puedes volver atrás cuando quieras.",
    "About 2 minutes. There are no right or wrong answers, and you can go back at any time.",
  ],
  help_horizon: [
    "Piensa en cuándo vas a sacar el dinero: la entrada de una casa dentro de unos años, la jubilación dentro de décadas...",
    "Think about when you will take the money out: a home deposit in a few years, retirement in decades...",
  ],
  help_objective: [
    "La inflación es lo que suben los precios cada año. Si tu dinero crece menos que eso, en realidad pierdes poder de compra.",
    "Inflation is how much prices rise each year. If your money grows less than that, you actually lose buying power.",
  ],
  help_reaction: [
    "Pasa más de lo que parece. En marzo de 2020 la bolsa mundial cayó más de un 30 % en pocas semanas.",
    "It happens more often than it seems. In March 2020 world stock markets fell more than 30% in a few weeks.",
  ],
  help_max_loss: [
    "Con 10.000 € invertidos, perder un 20 % son 2.000 € menos en un mal año. Con tiempo suele recuperarse, pero nadie lo garantiza.",
    "With €10,000 invested, a 20% loss means €2,000 less in a bad year. It usually recovers with time, but nobody can promise it.",
  ],
  help_experience: [
    "Si es tu primera vez no pasa nada. Lo tenemos en cuenta para no proponerte algo que te asuste.",
    "If this is your first time, that is fine. We take it into account so we do not suggest something that scares you.",
  ],
  help_income: [
    "Cuanto menos seguros sean tus ingresos, más colchón conviene tener antes de invertir.",
    "The less certain your income, the bigger the cushion you want before investing.",
  ],
  help_gold: [
    "El oro no paga intereses, pero a veces aguanta cuando la bolsa cae. Sería un 5 % de la cartera.",
    "Gold pays no interest, but it sometimes holds up when stocks fall. It would be 5% of the portfolio.",
  ],
  help_crypto: [
    "El bitcoin puede caer más de un 70 % en un año. Solo lo incluimos en perfiles dinámicos o agresivos, y como mucho un 5 %.",
    "Bitcoin can fall more than 70% in a year. We only include it for dynamic or aggressive profiles, and at most 5%.",
  ],
  help_numbers: [
    "Sirven para calcular tu colchón y lo que puedes invertir. Se usan solo para el cálculo y no se guardan en ningún sitio. Una cifra aproximada vale.",
    "They are used to work out your emergency fund and what you can invest. They are only used for the calculation and never stored. A rough figure is fine.",
  ],
  hint_monthly_expenses: ["Alquiler o hipoteca, comida, facturas, transporte...", "Rent or mortgage, food, bills, transport..."],
  hint_liquid_savings: [
    "Lo que tienes en cuentas y depósitos más lo que ya tengas invertido.",
    "What you have in accounts and deposits plus anything already invested.",
  ],
  hint_monthly_saving: ["Lo que te sobra a final de mes siendo realista.", "What is realistically left at the end of the month."],
  term_index_fund: [
    "Un fondo que copia un índice, por ejemplo el de las grandes empresas de todo el mundo, en vez de elegir acciones una a una. Por eso es barato.",
    "A fund that copies an index, for example one made of the largest companies worldwide, instead of picking shares one by one. That is why it is cheap.",
  ],
  term_etf: [
    "Un fondo indexado que se compra y se vende en bolsa como una acción, a través de un bróker.",
    "An index fund that is bought and sold on the stock exchange like a share, through a broker.",
  ],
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
  profile_1: [
    "Lo importante para ti es no perder. Casi todo va a bonos y monetario, y solo una parte pequeña a bolsa.",
    "Not losing money comes first. Almost everything goes to bonds and money market, with only a small part in shares.",
  ],
  profile_2: [
    "Buscas algo más que una cuenta de ahorro sin sustos grandes. Más bonos que acciones.",
    "You want more than a savings account without big scares. More bonds than shares.",
  ],
  profile_3: [
    "Un equilibrio entre crecer y dormir tranquilo. Algo más de la mitad en acciones y el resto en bonos.",
    "A balance between growth and peace of mind. A bit over half in shares and the rest in bonds.",
  ],
  profile_4: [
    "Tienes tiempo y aguantas caídas. La mayor parte va a acciones de todo el mundo.",
    "You have time and can sit through falls. Most of it goes to shares from all over the world.",
  ],
  profile_5: [
    "Plazo largo y estómago para caídas fuertes. Casi todo en acciones para crecer lo máximo posible.",
    "A long horizon and the stomach for deep falls. Almost all in shares to grow as much as possible.",
  ],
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
  disclaimer_goals: [
    "Cálculos orientativos con fines educativos. No son asesoramiento financiero ni una oferta de ningún banco. Los tipos de interés, impuestos y rentabilidades son supuestos y pueden cambiar.",
    "Rough estimates for educational purposes. Not financial advice or an offer from any bank. Interest rates, taxes and returns are assumptions and may change.",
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

export const isKey = (k: string): k is Key => Object.hasOwn(DICT, k);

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
