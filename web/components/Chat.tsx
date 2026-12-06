"use client";

import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type ChatMessage, type Holding } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { KEYS, load, save, type SavedModel } from "@/lib/storage";

const VISIT_LIMIT = 15;
const SEEN = "po.chat.notice";
const HISTORY = "po.chat";

function session<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function keep(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode: the chat still works, it just forgets on reload */
  }
}

/** Weights and product names only, never amounts: what the visitor may choose to share with the model. */
function anonymousSummary(lang: string): string {
  const es = lang === "es";
  const parts: string[] = [];
  const rows = load<Holding[]>(KEYS.portfolio, []).filter((h) => h.value > 0);
  const total = rows.reduce((s, h) => s + h.value, 0);
  if (total > 0) {
    const items = rows
      .map((h) => ({ name: (h.name || h.identifier).slice(0, 60), w: h.value / total, rate: h.rate }))
      .sort((a, b) => b.w - a.w)
      .map((x) => `${Math.round(x.w * 100)} % ${x.name}${x.rate != null ? ` (${(x.rate * 100).toFixed(2)} % TAE)` : ""}`);
    parts.push(`${es ? "Cartera guardada" : "Saved portfolio"}: ${items.join("; ")}`);
  }
  const model = load<SavedModel | null>(KEYS.model, null);
  if (model) {
    const alloc = Object.entries(model.allocation)
      .filter(([, w]) => w > 0)
      .map(([c, w]) => `${Math.round(w * 100)} % ${c}`)
      .join(", ");
    parts.push(`${es ? "Perfil del cuestionario" : "Questionnaire profile"}: ${model.profile}/5 (${model.profile_name}); ${es ? "cartera modelo" : "model portfolio"}: ${alloc}`);
  }
  return parts.join("\n").slice(0, 1400);
}

/** Tiny renderer for the answers: paragraphs, bullet lists and **bold**. Text stays escaped by React. */
function Rich({ text }: { text: string }) {
  const bold = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
      p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>,
    );
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split("\n").filter((l) => l.trim());
        if (lines.length && lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
          return (
            <ul key={i} className="my-2 list-disc space-y-1 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{bold(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""))}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="my-2 first:mt-0 last:mb-0">
            {lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {bold(l)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </>
  );
}

export function ChatWidget() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    api
      .chatStatus()
      .then((s) => setEnabled(s.enabled))
      .catch(() => setEnabled(false));
  }, []);
  return enabled ? <Chat /> : null;
}

function Chat() {
  const { tx, lang } = useLang();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => session<ChatMessage[]>(HISTORY, []));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(() => load<boolean>(SEEN, false));
  const [attach, setAttach] = useState(false);
  const [summary, setSummary] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const used = messages.filter((m) => m.role === "user").length;
  const left = Math.max(0, VISIT_LIMIT - used);

  useEffect(() => keep(HISTORY, messages), [messages]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const toggle = () => {
    if (!open) setSummary(anonymousSummary(lang));
    setOpen(!open);
  };

  const send = async (text: string) => {
    const q = text.trim().slice(0, 2000);
    if (!q || busy || left === 0) return;
    const next: ChatMessage[] = [...messages, { role: "user", content: q }];
    setMessages(next);
    setInput("");
    setError(null);
    setBusy(true);
    try {
      const r = await api.chat({ messages: next.slice(-12), page: path, context: attach ? summary : "", lang });
      setMessages([...next, { role: "assistant", content: r.answer }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const ideas: Record<string, [string, string][]> = {
    "/disenar": [
      ["¿Qué diferencia hay entre un ETF y un fondo indexado?", "What is the difference between an ETF and an index fund?"],
      ["¿Qué perfil de riesgo me conviene si empiezo?", "Which risk profile suits a beginner?"],
    ],
    "/objetivos": [
      ["¿Cuánto debería tener de colchón de emergencia?", "How big should my emergency fund be?"],
      ["¿Hipoteca fija o variable?", "Fixed or variable mortgage?"],
    ],
    "/cartera": [
      ["¿Qué es un traspaso entre fondos?", "What is a tax-free fund switch?"],
      ["¿Cada cuánto conviene rebalancear?", "How often should I rebalance?"],
    ],
    "/optimizar": [
      ["¿Qué significa la oscilación o volatilidad?", "What does volatility mean?"],
      ["¿Por qué el pasado favorece a las alternativas?", "Why does the past flatter the alternatives?"],
    ],
  };
  const suggestions = (ideas[path] ?? [
    ["¿Por dónde empiezo a invertir?", "Where do I start investing?"],
    ["¿Qué es un fondo indexado?", "What is an index fund?"],
  ]).map(([es, en]) => tx(es, en));

  let body: ReactNode;
  if (!accepted) {
    body = (
      <div className="flex flex-1 flex-col justify-center gap-4 p-5 text-sm leading-relaxed">
        <p className="text-base font-semibold">{tx("Antes de empezar", "Before you start")}</p>
        <ul className="list-disc space-y-2 pl-5 text-muted">
          <li>{tx("Las respuestas las escribe una IA (Gemini, de Google). Puede equivocarse.", "Answers are written by an AI (Google's Gemini). It can be wrong.")}</li>
          <li>{tx("Es para aprender, no es asesoramiento financiero ni te dirá qué comprar.", "It is for learning, not financial advice, and it will not tell you what to buy.")}</li>
          <li>{tx("Usa la versión gratuita de Gemini, así que Google puede guardar y revisar los mensajes para mejorar sus modelos. No escribas datos personales: nombre, DNI, cuentas o importes exactos.", "It uses the free version of Gemini, so Google may keep and review the messages to improve its models. Do not type personal data: name, ID, accounts or exact amounts.")}</li>
          <li>{tx(`Puedes hacer ${VISIT_LIMIT} preguntas por visita.`, `You can ask ${VISIT_LIMIT} questions per visit.`)}</li>
        </ul>
        <button
          type="button"
          onClick={() => {
            save(SEEN, true);
            setAccepted(true);
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
          className="self-start rounded-full bg-text px-5 py-2.5 text-sm font-medium text-bg hover:bg-white"
        >
          {tx("Entendido", "Got it")}
        </button>
      </div>
    );
  } else {
    body = (
      <>
        <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm leading-relaxed" aria-live="polite">
          {messages.length === 0 && (
            <div className="space-y-3">
              <p className="text-muted">
                {tx("Pregunta lo que quieras sobre ahorro e inversión. Algunas ideas:", "Ask anything about saving and investing. Some ideas:")}
              </p>
              <div className="flex flex-col items-start gap-2">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-2xl border border-line px-3 py-2 text-left text-sm hover:border-muted hover:bg-surface-2"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="ml-8 rounded-2xl rounded-br-md bg-surface-2 px-3.5 py-2.5 whitespace-pre-wrap">
                {m.content}
              </div>
            ) : (
              <div key={i} className="mr-4">
                <Rich text={m.content} />
              </div>
            ),
          )}
          {busy && (
            <p className="flex items-center gap-2 text-muted">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted" />
              {tx("Pensando…", "Thinking…")}
            </p>
          )}
          {error && <p className="rounded-xl border border-warn/50 bg-surface-2 px-3 py-2 text-sm">{error}</p>}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="border-t border-line p-3"
        >
          {summary && (
            <label className="mb-2 flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--c1)]" />
              {tx("Adjuntar el reparto que guardé aquí (sin importes)", "Attach the mix I saved here (no amounts)")}
            </label>
          )}
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={input}
              rows={1}
              maxLength={2000}
              disabled={left === 0}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={left === 0 ? tx("Has usado las preguntas de esta visita", "You have used this visit's questions") : tx("Escribe tu pregunta", "Type your question")}
              aria-label={tx("Tu pregunta", "Your question")}
              className="max-h-32 min-h-[2.75rem] flex-1 resize-none rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-sm outline-none placeholder:text-muted/70 focus:border-accent disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={busy || !input.trim() || left === 0}
              aria-label={tx("Enviar", "Send")}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-text text-bg transition hover:bg-white disabled:opacity-30"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          </div>
          <p className="mt-2 flex justify-between gap-3 text-[11px] text-muted">
            <span>{tx("IA educativa, no asesoramiento.", "Educational AI, not advice.")}</span>
            <span className="tabular-nums">
              {left} {tx(left === 1 ? "pregunta" : "preguntas", left === 1 ? "question" : "questions")}
            </span>
          </p>
        </form>
      </>
    );
  }

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={tx("Asistente", "Assistant")}
          className="fixed inset-x-0 bottom-0 z-40 flex h-[85dvh] flex-col rounded-t-2xl border border-line bg-surface shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-20 sm:h-[min(38rem,calc(100dvh-7rem))] sm:w-[25rem] sm:rounded-2xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0">
              <p className="font-semibold">{tx("Pregunta", "Ask")}</p>
              <p className="truncate text-xs text-muted">{tx("Dudas de ahorro e inversión, explicadas fácil", "Saving and investing questions, made simple")}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {messages.length > 0 && accepted && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setError(null);
                  }}
                  className="rounded-full px-3 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-text"
                >
                  {tx("Borrar", "Clear")}
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={tx("Cerrar", "Close")}
                className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
              >
                ×
              </button>
            </div>
          </div>
          {body}
        </div>
      )}
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className={`fixed right-4 bottom-4 z-40 items-center gap-2 rounded-full border border-line bg-text px-4 py-3 text-sm font-medium text-bg shadow-lg transition hover:bg-white ${
          open ? "hidden sm:inline-flex" : "inline-flex"
        }`}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
        </svg>
        {open ? tx("Cerrar", "Close") : tx("Pregunta", "Ask")}
      </button>
    </>
  );
}
