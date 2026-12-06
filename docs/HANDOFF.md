# Handoff

Shared notes between the cloud session (engine and API) and the local desktop session (web design with Juice).
Read this first, then update the "Status" table when you finish something.

## Goal

Turn Portfolio Optimizer into a tool that a beginner can use without knowing finance:

1. **Diseñar**: a short questionnaire builds an educational model portfolio (allocation plus example products).
2. **Mi cartera**: import or type your holdings, see the breakdown, rebalancing and tax impact.
3. **Objetivos y plan**: emergency fund, home and mortgage, car, retirement, and one monthly plan for all of them.
4. **Optimizar**: alternatives to your mix (lowest risk, best return per risk...), efficient frontier and backtest, with a
   no-look-ahead (walk-forward) test in the advanced options.
5. **Chat**: "Copiar para tu IA" button, plus Gemini and Claude chats with usage limits (phase 3).

Everything is educational. In Spain a personalised recommendation is investment advice (MiFID II, CNMV), so the
UI must call the result a "cartera modelo educativa" and show the disclaimer on every result.

## Stack

| Part | Choice | Where |
|------|--------|-------|
| Engine | Python package `portfolio_optimizer` | `portfolio_optimizer/` |
| API | FastAPI, Vercel Python function | `api/index.py`, deps in `api/requirements.txt` |
| Web | Next.js 16 (App Router) + TypeScript + Tailwind 4 | `web/` |
| Hosting | Vercel free tier, one project with two Services (`vercel.json`) | `api/` and `web/` |
| Prices | Weekly euro prices for the catalogue, refreshed every Saturday by a GitHub Action | `portfolio_optimizer/market_data.json`, `scripts/build_market_data.py`, `.github/workflows/market-data.yml` |
| Current app | Streamlit, stays online until the new web replaces it | `app.py` |

The API only imports light modules (`profile`, `goals`, `catalog`, `tax`, `tabular`, `labels`, `myportfolio`, `lab`): no pandas, SciPy
or yfinance, so cold starts stay short. Keep it that way.

Market data: the API never downloads prices. `scripts/build_market_data.py` (pandas + yfinance, run by the
`Market data` workflow every Saturday, or by hand from the Actions tab) writes one weekly series per catalogue
product into `portfolio_optimizer/market_data.json` (~400 KB) and commits it to `main`. Funds without enough
history are simulated from their index ETF minus the fee difference, as in the Streamlit app. If Yahoo fails
for more than 10 % of the products the workflow keeps last week's file. The source is swappable: only that
script talks to the provider. `--offline` rebuilds from `data/cache`.

Run the API locally:

```bash
pip install -r requirements-dev.txt
uvicorn api.index:app --reload        # docs at http://localhost:8000/api/docs
pytest -q && ruff check .
```

`ALLOWED_ORIGINS` (comma separated) controls CORS; it defaults to `http://localhost:3000` for `next dev`.

Run the web (second terminal, with the API running):

```bash
cd web && npm install && npm run dev    # http://localhost:3000, /api/* is proxied to :8000
npm run lint && npm run build           # what CI runs
```

`next.config.ts` rewrites `/api/*` to `API_URL` (or to `127.0.0.1:8000` in dev). Rewrites are fixed at build
time, so `API_URL` must be set when building, not only when serving. Read `web/AGENTS.md`: this Next.js version
has breaking changes and ships its docs in `web/node_modules/next/dist/docs/`.

### Deploy (Vercel Services)

`vercel.json` declares two services in one project: `api` (root `api/`, FastAPI, `index:app`, deps from
`api/requirements.txt`, Python from `api/.python-version`) and `web` (root `web/`, Next.js). `/api/*` goes to the
API and everything else to the web, on the same domain, so the web needs no `API_URL` in production.
A service root must be self-contained, so the API's build step copies `portfolio_optimizer/` into `api/`.
If that copy ever fails on Vercel, the fallback is to deploy the API elsewhere (Hugging Face Spaces) and set
`API_URL` on the web at build time.

Production: https://portfolio-optimizer-eta.vercel.app (Vercel project `portfolio-optimizer`, Hobby plan, preset
Services, root `./`, no environment variables). Every push to `main` deploys to production. The Vercel GitHub App
is installed on the personal account with access to this repository only.

### Chat (Gemini)

`portfolio_optimizer/chat.py` calls the Gemini REST API with the standard library. Vercel environment variables:
`GEMINI_API_KEY` (required, never in the repo), `GEMINI_MODEL` (default `gemini-flash-latest`), `CHAT_DAILY_PER_IP`
(30) and `CHAT_DAILY_GLOBAL` (400). The daily counters are in memory, so per serverless instance: the hard cap is the
free-tier quota of the Gemini API, and the page allows 15 questions per visit. Visitors are counted by a salted hash
of the IP. The key's project has no billing linked: it never costs anything, but on the free tier Google may use the
prompts to improve its models, and the chat says so before the first question. Linking billing later would switch to
the paid tier (prompts not used for training); then add a budget alert and a daily quota in Google Cloud.
Nothing saved on the page is sent unless the visitor ticks "Adjuntar el reparto" (weights only, no amounts).

### Web structure

| Path | What |
|------|------|
| `web/app/page.tsx` + `components/Landing.tsx` | home |
| `web/app/disenar` + `components/Wizard.tsx` | questionnaire, one question per screen, helper text per question id (`help_<id>`, `hint_<id>` in `i18n.tsx`) |
| `web/components/Result.tsx` | result page: sticky summary (profile, figures, "Copiar para tu IA", short disclaimer) beside allocation, products and reasons |
| `web/app/objetivos` + `components/Goals.tsx` | calculators: emergency fund, home, car, retirement, combined plan |
| `web/components/ui.tsx` | Card, Stat, Highlight, Progress, Button, NumberField, Segmented, Tabs, Notice, Term (tooltip), RiskMeter, AllocationBar, LineChart (SVG, no chart lib, measured so labels stay 12 px on phones) |
| `web/lib/api.ts` | typed API client |
| `web/lib/i18n.tsx` | ES/EN dictionary and `useLang()` (`t(key)` or `tx(es, en)`) |
| `web/lib/useCalc.ts` | debounced API call hook |
| `web/app/cartera` + `components/Portfolio.tsx` | Mi cartera: summary first (value, gain, cost, expected return, tax), then the editor (import CSV/Excel, export CSV, template), spread, product by product (cards on phones, table from `md`), projection and rebalance ("Qué hacer ahora" first, deviation figures after) |
| `web/app/optimizar` + `components/Lab.tsx` | Optimizar: products (from Mi cartera, the model or picked), alternatives, risk/return chart, history, advanced options; saved in `po.lab` |
| `web/components/Chat.tsx` | floating "Pregunta" chat on every page (mounted in `app/layout.tsx`, hidden while `/api/chat/status` says disabled) |
| `web/lib/storage.ts` | localStorage keys (`po.answers`, `po.portfolio`, `po.model`), example portfolio, CSV export |

The result page saves the model portfolio in `po.model`, so "Mi cartera" can rebalance towards it.
Nothing leaves the browser except the API calls, and the API stores nothing.

## API

| Method | Path | What it does |
|--------|------|--------------|
| GET | `/api/health` | version check |
| GET | `/api/questions?lang=es` | questionnaire, ready to render (choice or number) |
| POST | `/api/recommend` | `{answers, lang}` gives profile, allocation, positions, reasons, warnings |
| GET | `/api/instruments?q=` | catalogue search (offline) |
| GET | `/api/instruments/{symbol or ISIN}` | one instrument |
| POST | `/api/goals/emergency` | emergency fund target and gap |
| POST | `/api/goals/mortgage` | fixed, variable or mixed mortgage with yearly schedule |
| POST | `/api/goals/affordability` | most expensive home by income and by savings |
| POST | `/api/goals/down-payment` | deposit plus taxes and fees, months to save |
| POST | `/api/goals/prepay-vs-invest` | pay off the mortgage early or invest |
| POST | `/api/goals/car` | cash or finance, with TAE |
| POST | `/api/goals/retirement` | capital needed, projection, monthly saving needed |
| POST | `/api/goals/retirement/survival` | Monte Carlo probability the money lasts |
| POST | `/api/goals/plan` | splits the monthly saving between goals |
| POST | `/api/portfolio/analyse` | `{holdings, lang, monthly}` gives totals, gain, tax if sold, costs, expected return, projection, breakdowns, insights |
| POST | `/api/portfolio/rebalance` | `{holdings, target, suggestions, new_cash, allow_sells}` gives orders by asset class with tax per sale |
| POST | `/api/portfolio/import` | `{filename, content_base64}` (CSV or .xlsx, max 2 MB) gives holdings |
| GET | `/api/portfolio/template` | CSV template |
| POST | `/api/lab` | `{positions, strategies, max_weight, start_year, rebalance, initial, monthly, cost_bps, walk_forward_years}` gives alternatives with weights and stats, frontier, correlation and history with metrics |
| GET | `/api/chat/status` | whether the chat is on (`GEMINI_API_KEY` set) and the daily limit per visitor |
| POST | `/api/chat` | `{messages, page, context, lang}` gives `{answer, remaining_today}`; 429 when a limit is hit, 503 without a key |
| GET | `/api/lab/info` | date of the price file and available strategies |

The schemas and limits are in `/api/docs`. Amounts in euros, rates as decimals (0.03 = 3 %).

## Design brief for the web

- Black, serious, minimal, in the style of financial-hub.es. Dark background `#141519`, surfaces `#1A1B20`,
  text `#E7E7EB`, Geist font, pill buttons.
- Chart palette (validated for dark mode): `#3987e5 #d95926 #199e70 #c98500 #d55181 #008300 #9085e9 #e66767`.
  Gains `#3CCB9E`, losses `#F0606F`.
- Logo: `assets/logo-mark.svg` (copy in `web/public/logo.svg`): a line that rises, dips once in red and ends in a white dot. PNGs in `assets/` and `web/public/apple-touch-icon.png` are rendered from it.
- Spanish by default with an EN toggle. No jargon without a tooltip. One question per screen in the questionnaire.
- Mobile first, fast: static pages where possible, API calls only for results.
- Never show the user's data to third parties. Nothing is stored server side for now; saving is a JSON/CSV file the
  user downloads (later: optional account with a database).

## Conventions

- Branches: the cloud session works on `claude/adoring-lamport-17ieai`; the local session should use
  `claude/web-<topic>` branches. Merge to `main` through PRs only.
- Before pushing: `ruff check .` and `pytest -q` (CI runs both on Python 3.11 to 3.13).
- Do not change the API contract without updating this file and `tests/test_api.py`.
- No em dashes or AI-sounding copy in user-facing text. Spanish copy should sound like a person wrote it.
- Never commit keys. AI keys (Gemini, Anthropic) will live in Vercel environment variables.

## Requests for the cloud session

From the design pass. None of these block the web; the client works around them today.

- Done: `/api/recommend` now returns `positions[].kind_label`, `allocation_labels` and `suggestions` (one product per
  asset class). `Result.tsx` now uses them and has no mapping tables left.
- `/api/instruments`: a `lang` parameter and a `kind_label` per instrument. The "Mi cartera" editor shows the
  recognised product under each search box; it used to show the raw kind ("Index fund", "Active fund") in English,
  so for now it shows only the short name. Not blocking.
- `/api/questions`: an optional `help` string per question (and per number field) would keep the helper text next to
  the questions. Today it lives in `web/lib/i18n.tsx` keyed by question id (`help_horizon`, `hint_monthly_saving`...),
  so a renamed or new question id needs a matching key there. A missing key just shows no helper text.
- `help_crypto` says bitcoin is only included for profiles 4 and 5 and at most 5 %, and `help_gold` says gold is 5 %.
  If `profile.py` changes those rules, update the copy.

## Status

| Phase | Item | State |
|-------|------|-------|
| 1 | Questionnaire and model portfolio (`profile.py`) | done, tested |
| 2 | Life goals (`goals.py`) | done, tested |
| 2 | FastAPI (`api/index.py`) | done, tested |
| 3 | "Copiar para tu IA" button | done |
| 3 | Gemini chat with per-visit and daily limits (`chat.py`, `Chat.tsx`) | done, tested with a mocked model; key in Vercel, free tier (no billing) |
| 4 | Next.js web base in `web/` (landing, questionnaire, goals) | done, cloud |
| 4 | Design polish (landing, questionnaire, result, goals) | done, PR from `claude/web-design-polish`; done without Juice, which was not available in that session |
| 4 | "Mi cartera" in the web (`myportfolio.py`, `/cartera`) | done, tested |
| 4 | Design pass on "Mi cartera" with Juice (hierarchy, phones at 390 px, `Result.tsx` uses API labels) | done (PR #11); screenshots in `docs/img/cartera-design/` |
| 4 | Optimiser and backtest in the web (`lab.py`, `/optimizar`, weekly price file) | done, tested |
| 4 | Vercel deploy | done, https://portfolio-optimizer-eta.vercel.app (`/api/health`, `/api/lab/info` and all pages checked) |
