"use client";

import { useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { eur, months, pct } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { useCalc } from "@/lib/useCalc";
import { Card, Highlight, LineChart, Notice, NumberField, Progress, Segmented, Stat, Tabs } from "./ui";

type Tab = "emergency" | "home" | "car" | "retire" | "plan";
type Income = "unstable" | "stable" | "very_stable";

export function Goals() {
  const { t, tx } = useLang();
  const [tab, setTab] = useState<Tab>("emergency");
  return (
    <div className="py-10 sm:py-16">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{t("goals_title")}</h1>
      <p className="mt-3 max-w-2xl text-muted">{t("goals_sub")}</p>
      <div className="mt-8">
        <Tabs<Tab>
          label={tx("Calculadoras", "Calculators")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "emergency", label: t("tab_emergency") },
            { value: "home", label: t("tab_home") },
            { value: "car", label: t("tab_car") },
            { value: "retire", label: t("tab_retire") },
            { value: "plan", label: t("tab_plan") },
          ]}
        />
      </div>
      <div className="mt-6" role="tabpanel">
        {tab === "emergency" && <EmergencyCalc />}
        {tab === "home" && <HomeCalc />}
        {tab === "car" && <CarCalc />}
        {tab === "retire" && <RetireCalc />}
        {tab === "plan" && <PlanCalc />}
      </div>
      <p className="mt-10 max-w-3xl text-xs leading-relaxed text-muted">{t("disclaimer_goals")}</p>
    </div>
  );
}

function Layout({ inputs, children }: { inputs: ReactNode; children: ReactNode }) {
  const { tx } = useLang();
  return (
    <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
      <section aria-label={tx("Tus datos", "Your details")} className="rounded-2xl border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-20">
        <h2 className="text-xs uppercase tracking-wide text-muted">{tx("Tus datos", "Your details")}</h2>
        <div className="mt-4 grid gap-4">{inputs}</div>
      </section>
      <section aria-label={tx("Resultado", "Result")} className="grid min-w-0 content-start gap-4 lg:col-span-2">
        {children}
      </section>
    </div>
  );
}

function Failed({ error }: { error: string | null }) {
  const { t } = useLang();
  return error ? <Notice tone="warn">{t("api_down")}</Notice> : null;
}

function IncomePicker({ value, onChange }: { value: Income; onChange: (v: Income) => void }) {
  const { tx } = useLang();
  return (
    <div>
      <span className="text-sm text-muted">{tx("Estabilidad de ingresos", "Income stability")}</span>
      <div className="mt-1">
        <Segmented<Income>
          label={tx("Estabilidad de ingresos", "Income stability")}
          value={value}
          onChange={onChange}
          options={[
            { value: "unstable", label: tx("Variable", "Variable") },
            { value: "stable", label: tx("Estable", "Stable") },
            { value: "very_stable", label: tx("Muy estable", "Very stable") },
          ]}
        />
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- emergency fund
function EmergencyCalc() {
  const { tx, lang } = useLang();
  const [expenses, setExpenses] = useState(1200);
  const [income, setIncome] = useState<Income>("stable");
  const [current, setCurrent] = useState(3000);
  const [saving, setSaving] = useState(300);
  const { data, error } = useCalc(
    () => api.emergency({ monthly_expenses: expenses, income, current, monthly_saving: saving }),
    [expenses, income, current, saving],
  );
  return (
    <Layout
      inputs={
        <>
          <NumberField label={tx("Gastos mensuales", "Monthly expenses")} value={expenses} onChange={setExpenses} step={50} />
          <IncomePicker value={income} onChange={setIncome} />
          <NumberField label={tx("Ahorro disponible", "Cash available")} value={current} onChange={setCurrent} step={100} />
          <NumberField label={tx("Ahorro mensual", "Monthly saving")} value={saving} onChange={setSaving} step={50} />
        </>
      }
    >
      <Failed error={error} />
      {data && (
        <Highlight label={tx("Tu colchón debería ser de", "Your emergency fund should be")} value={eur(data.target, lang)}>
          <p>{tx(`${data.months} meses de tus gastos.`, `${data.months} months of your expenses.`)}</p>
          <div className="mt-4">
            <Progress
              value={current}
              max={data.target}
              label={
                data.complete
                  ? tx("Ya lo tienes completo.", "It is already complete.")
                  : tx(`Llevas ${eur(Math.min(current, data.target), lang)} de ${eur(data.target, lang)}.`, `You have ${eur(Math.min(current, data.target), lang)} of ${eur(data.target, lang)}.`)
              }
            />
          </div>
        </Highlight>
      )}
      {data && (
        <Card>
          <div className="grid grid-cols-2 gap-6">
            <Stat label={tx("Te falta", "Still missing")} value={eur(data.gap, lang)} tone={data.gap ? "neg" : "pos"} />
            <Stat
              label={tx("Lo tendrás en", "Done in")}
              value={data.complete ? tx("Ya lo tienes", "Done") : months(data.months_to_complete, lang)}
            />
          </div>
          <p className="mt-6 text-sm leading-relaxed text-muted">
            {tx(
              "El colchón es dinero para imprevistos: una avería, un despido, una baja. Va en una cuenta remunerada o en un fondo monetario, nunca en bolsa, porque lo necesitas justo cuando las cosas van mal. Con ingresos variables conviene más margen.",
              "The emergency fund is money for the unexpected: a repair, a layoff, sick leave. Keep it in a savings account or a money market fund, never in stocks, because you need it precisely when things go wrong. Variable income calls for a bigger cushion.",
            )}
          </p>
        </Card>
      )}
    </Layout>
  );
}

// --------------------------------------------------------------------------- home
type Kind = "fixed" | "variable" | "mixed";

function HomeCalc() {
  const { tx, lang } = useLang();
  const [income, setIncome] = useState(2400);
  const [debts, setDebts] = useState(0);
  const [savings, setSavings] = useState(25000);
  const [saving, setSaving] = useState(600);
  const [price, setPrice] = useState(220000);
  const [years, setYears] = useState(30);
  const [kind, setKind] = useState<Kind>("fixed");
  const [fixed, setFixed] = useState(2.7);
  const [euribor, setEuribor] = useState(2.2);
  const [spread, setSpread] = useState(0.6);

  const rate = kind === "variable" ? euribor + spread : fixed;
  const afford = useCalc(
    () => api.affordability({ net_monthly_income: income, other_debts: debts, savings, annual_rate: rate / 100, years }),
    [income, debts, savings, rate, years],
  );
  const dp = useCalc(
    () => api.downPayment({ price, current_savings: savings, monthly_saving: saving, annual_return: 0.02 }),
    [price, savings, saving],
  );
  const loan = price * 0.8;
  const mort = useCalc(
    () =>
      api.mortgage({
        principal: loan,
        years,
        kind,
        fixed_rate: fixed / 100,
        euribor: euribor / 100,
        spread: spread / 100,
        fixed_years: Math.min(10, years),
      }),
    [loan, years, kind, fixed, euribor, spread],
  );
  const ratio = mort.data ? mort.data.first_payment / Math.max(1, income) : 0;

  return (
    <Layout
      inputs={
        <>
          <NumberField label={tx("Ingresos netos al mes (hogar)", "Net monthly income (household)")} value={income} onChange={setIncome} step={100} />
          <NumberField label={tx("Otras deudas al mes", "Other monthly debts")} value={debts} onChange={setDebts} step={50} />
          <NumberField label={tx("Ahorros para la compra", "Savings for the purchase")} value={savings} onChange={setSavings} step={1000} />
          <NumberField label={tx("Ahorro mensual", "Monthly saving")} value={saving} onChange={setSaving} step={50} />
          <h3 className="mt-2 border-t border-line pt-5 text-xs uppercase tracking-wide text-muted">{tx("La casa que miras", "The home you are looking at")}</h3>
          <NumberField label={tx("Precio de la vivienda", "Home price")} value={price} onChange={setPrice} step={5000} />
          <NumberField label={tx("Plazo", "Term")} value={years} onChange={(v) => setYears(Math.min(40, Math.max(5, v)))} suffix={tx("años", "years")} />
          <Segmented<Kind>
            label={tx("Tipo de hipoteca", "Mortgage type")}
            value={kind}
            onChange={setKind}
            options={[
              { value: "fixed", label: tx("Fija", "Fixed") },
              { value: "variable", label: tx("Variable", "Variable") },
              { value: "mixed", label: tx("Mixta", "Mixed") },
            ]}
          />
          {kind !== "variable" && <NumberField label={tx("Tipo fijo", "Fixed rate")} value={fixed} onChange={setFixed} suffix="%" step={0.05} />}
          {kind !== "fixed" && (
            <>
              <NumberField label="Euríbor" value={euribor} onChange={setEuribor} suffix="%" step={0.05} hint={tx("Se mantiene constante; cámbialo para simular subidas.", "Held constant; change it to simulate rises.")} />
              <NumberField label={tx("Diferencial", "Spread")} value={spread} onChange={setSpread} suffix="%" step={0.05} hint={tx("Lo que el banco suma al Euríbor.", "What the bank adds on top of Euribor.")} />
            </>
          )}
        </>
      }
    >
      <Failed error={afford.error ?? dp.error ?? mort.error} />
      {afford.data && (
        <Highlight label={tx("Podrías permitirte una vivienda de hasta", "You could afford a home of up to")} value={eur(afford.data.max_price, lang)}>
          {afford.data.limited_by === "savings"
            ? tx("Lo que te limita son tus ahorros: no llegan para la entrada y los gastos de una casa más cara.", "Your savings are the limit: they do not cover the deposit and costs of a pricier home.")
            : tx("Lo que te limita son tus ingresos: una casa más cara tendría una cuota demasiado alta.", "Your income is the limit: a pricier home would mean a payment that is too high.")}
        </Highlight>
      )}
      {afford.data && (
        <Card>
          <h2 className="font-semibold">{tx("¿Cuánto puedo permitirme?", "How much can I afford?")}</h2>
          <div className="mt-5 grid grid-cols-2 gap-6">
            <Stat label={tx("Cuota máxima", "Max payment")} value={eur(afford.data.max_payment, lang)} sub={tx("35 % de tus ingresos", "35% of your income")} />
            <Stat label={tx("Préstamo máximo", "Max loan")} value={eur(afford.data.max_loan, lang)} />
          </div>
          <p className="mt-5 text-sm leading-relaxed text-muted">
            {tx(
              "Los bancos suelen financiar el 80 % del precio y pedir que la cuota no pase del 35 % de los ingresos. El otro 20 % y entre un 10 y un 12 % de impuestos y gastos los pones tú.",
              "Banks usually lend 80% of the price and want the payment below 35% of income. You pay the other 20% plus 10 to 12% in taxes and fees.",
            )}
          </p>
        </Card>
      )}
      {dp.data && (
        <Card>
          <h2 className="font-semibold">{tx("La entrada", "The deposit")}</h2>
          <div className="mt-5 grid grid-cols-2 gap-6 sm:grid-cols-4">
            <Stat label={tx("Entrada (20 %)", "Deposit (20%)")} value={eur(dp.data.deposit, lang)} />
            <Stat label={tx("Impuestos y gastos", "Taxes and fees")} value={eur(dp.data.taxes_and_fees, lang)} />
            <Stat label={tx("Total en efectivo", "Total cash")} value={eur(dp.data.cash_needed, lang)} />
            <Stat label={tx("Lo tendrás en", "Ready in")} value={months(dp.data.months_to_save, lang)} tone={dp.data.months_to_save === 0 ? "pos" : undefined} />
          </div>
        </Card>
      )}
      {mort.data && (
        <Card>
          <h2 className="font-semibold">{tx("Tu hipoteca", "Your mortgage")}</h2>
          <div className="mt-5 grid grid-cols-2 gap-6 sm:grid-cols-4">
            <Stat label={tx("Cuota inicial", "First payment")} value={eur(mort.data.first_payment, lang)} tone={ratio > 0.35 ? "neg" : undefined} sub={tx(`${pct(ratio, lang, 0)} de tus ingresos`, `${pct(ratio, lang, 0)} of your income`)} />
            <Stat label={tx("Cuota máxima", "Highest payment")} value={eur(mort.data.max_payment, lang)} />
            <Stat label={tx("Intereses totales", "Total interest")} value={eur(mort.data.total_interest, lang)} />
            <Stat label={tx("Préstamo", "Loan")} value={eur(mort.data.principal, lang)} />
          </div>
          <div className="mt-6">
            <LineChart
              series={[{ name: tx("Deuda pendiente", "Outstanding balance"), values: [mort.data.principal, ...mort.data.schedule.map((r) => r.balance)] }]}
              format={(v) => eur(v, lang)}
              xLabel={(i) => (lang === "es" ? `Año ${i}` : `Year ${i}`)}
            />
          </div>
          {ratio > 0.35 && (
            <div className="mt-4">
              <Notice tone="warn">
                {tx(
                  "La cuota pasa del 35 % de tus ingresos: es probable que el banco no la apruebe o que vayas muy justo.",
                  "The payment is above 35% of your income: the bank may not approve it, or it will leave you very tight.",
                )}
              </Notice>
            </div>
          )}
        </Card>
      )}
      <PrepayCalc />
    </Layout>
  );
}

function PrepayCalc() {
  const { tx, lang } = useLang();
  const [balance, setBalance] = useState(150000);
  const [rate, setRate] = useState(2.5);
  const [yearsLeft, setYearsLeft] = useState(22);
  const [extra, setExtra] = useState(10000);
  const [ret, setRet] = useState(6);
  const { data, error } = useCalc(
    () => api.prepay({ balance, annual_rate: rate / 100, years_left: yearsLeft, extra, invest_return: ret / 100 }),
    [balance, rate, yearsLeft, extra, ret],
  );
  return (
    <Card>
      <h2 className="font-semibold">{tx("¿Amortizar o invertir?", "Prepay or invest?")}</h2>
      <p className="mt-1 text-sm text-muted">
        {tx("Si ya tienes hipoteca y te sobra dinero.", "If you already have a mortgage and some spare money.")}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <NumberField label={tx("Deuda", "Balance")} value={balance} onChange={setBalance} step={1000} />
        <NumberField label={tx("Tipo", "Rate")} value={rate} onChange={setRate} suffix="%" step={0.05} />
        <NumberField label={tx("Años", "Years")} value={yearsLeft} onChange={(v) => setYearsLeft(Math.min(40, Math.max(1, v)))} suffix="" />
        <NumberField label={tx("Dinero extra", "Extra cash")} value={extra} onChange={setExtra} step={500} />
        <NumberField label={tx("Rentab. inversión", "Investment return")} value={ret} onChange={setRet} suffix="%" step={0.5} />
      </div>
      <Failed error={error} />
      {data && (
        <div className="mt-5 grid grid-cols-2 gap-6 sm:grid-cols-4">
          <Stat label={tx("Mejor opción", "Better option")} value={data.better === "invest" ? tx("Invertir", "Invest") : tx("Amortizar", "Prepay")} tone="pos" sub={`+${eur(data.difference, lang)}`} />
          <Stat label={tx("Intereses ahorrados", "Interest saved")} value={eur(data.interest_saved, lang)} />
          <Stat label={tx("Acabas antes", "Finish earlier by")} value={months(data.months_saved, lang)} />
          <Stat label={tx("Patrimonio si inviertes", "Wealth if you invest")} value={eur(data.invest_wealth, lang)} sub={tx("después de impuestos", "after tax")} />
        </div>
      )}
      <p className="mt-4 text-xs leading-relaxed text-muted">
        {tx(
          "Amortizar es una rentabilidad segura igual a tu tipo de interés; invertir puede dar más, pero con riesgo. La comparación usa el mismo dinero en los dos casos y descuenta el IRPF del ahorro.",
          "Prepaying is a safe return equal to your interest rate; investing may earn more, with risk. Both paths use the same money and the Spanish savings tax is deducted.",
        )}
      </p>
    </Card>
  );
}

// --------------------------------------------------------------------------- car
function CarCalc() {
  const { tx, lang } = useLang();
  const [price, setPrice] = useState(22000);
  const [rate, setRate] = useState(7.9);
  const [years, setYears] = useState(5);
  const [fee, setFee] = useState(400);
  const [ret, setRet] = useState(4);
  const { data, error } = useCalc(
    () => api.car({ price, loan_rate: rate / 100, years, opening_fee: fee, invest_return: ret / 100 }),
    [price, rate, years, fee, ret],
  );
  return (
    <Layout
      inputs={
        <>
          <NumberField label={tx("Precio del coche", "Car price")} value={price} onChange={setPrice} step={500} />
          <NumberField label={tx("Tipo del préstamo (TIN)", "Loan rate (nominal)")} value={rate} onChange={setRate} suffix="%" step={0.1} hint={tx("El interés sin comisiones. Viene en la oferta del banco o del concesionario.", "The interest rate before fees. It is in the bank's or dealer's offer.")} />
          <NumberField label={tx("Plazo", "Term")} value={years} onChange={(v) => setYears(Math.min(10, Math.max(1, v)))} suffix={tx("años", "years")} />
          <NumberField label={tx("Comisión de apertura", "Opening fee")} value={fee} onChange={setFee} step={50} />
          <NumberField label={tx("Rentabilidad si lo inviertes", "Return if invested")} value={ret} onChange={setRet} suffix="%" step={0.5} />
        </>
      }
    >
      <Failed error={error} />
      {data && (
        <Highlight
          label={tx("Te sale mejor", "Better option")}
          value={data.better === "cash" ? tx("Pagar al contado", "Pay cash") : tx("Financiar", "Finance it")}
          tone="pos"
        >
          {tx(`Con esa opción acabas con ${eur(data.difference, lang)} más.`, `That option leaves you ${eur(data.difference, lang)} better off.`)}
        </Highlight>
      )}
      {data && (
        <Card>
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
            <Stat label={tx("Cuota mensual", "Monthly payment")} value={eur(data.monthly_payment, lang)} />
            <Stat label={tx("Intereses", "Interest")} value={eur(data.total_interest, lang)} tone="neg" />
            <Stat label="TAE" value={pct(data.apr, lang, 2)} sub={tx("coste real con comisiones", "real cost with fees")} />
          </div>
          <p className="mt-6 text-sm leading-relaxed text-muted">
            {tx(
              "Financiar solo compensa si tu dinero invertido rinde más, después de impuestos, que la TAE del préstamo. Con préstamos al consumo casi nunca pasa. Ojo con las ofertas que solo bajan el precio si financias: compara siempre la TAE y el total que pagas.",
              "Financing only pays off if your invested money earns more, after tax, than the loan's APR. With consumer loans that is rare. Watch out for deals that only lower the price if you finance: always compare the APR and the total you pay.",
            )}
          </p>
        </Card>
      )}
    </Layout>
  );
}

// --------------------------------------------------------------------------- retirement
function RetireCalc() {
  const { tx, lang } = useLang();
  const [age, setAge] = useState(25);
  const [retireAge, setRetireAge] = useState(67);
  const [life, setLife] = useState(90);
  const [desired, setDesired] = useState(2000);
  const [pension, setPension] = useState(1200);
  const [current, setCurrent] = useState(5000);
  const [saving, setSaving] = useState(200);
  const [ret, setRet] = useState(4);
  const valid = age < retireAge && retireAge < life;
  const plan = useCalc(
    () =>
      valid
        ? api.retirement({
            age,
            retire_age: retireAge,
            life_expectancy: life,
            desired_income: desired,
            public_pension: pension,
            current_savings: current,
            monthly_saving: saving,
            real_return: ret / 100,
            real_return_retired: 0.02,
          })
        : Promise.reject(new Error("ages")),
    [age, retireAge, life, desired, pension, current, saving, ret],
  );
  const gap = Math.max(0, desired - pension);
  const capital = plan.data?.projected_capital ?? 0;
  const surv = useCalc(
    () =>
      capital > 0 && gap > 0
        ? api.survival({ capital, monthly_withdrawal: gap, years: life - retireAge, mean: 0.035, vol: 0.09, n_paths: 3000 })
        : Promise.resolve(null),
    [capital, gap, life, retireAge],
    400,
  );

  return (
    <Layout
      inputs={
        <>
          <div className="grid grid-cols-3 gap-3">
            <NumberField label={tx("Edad", "Age")} value={age} onChange={setAge} suffix="" />
            <NumberField label={tx("Jubilación", "Retire at")} value={retireAge} onChange={setRetireAge} suffix="" />
            <NumberField label={tx("Hasta", "Until")} value={life} onChange={setLife} suffix="" />
          </div>
          <NumberField label={tx("Ingreso deseado al mes (de hoy)", "Desired monthly income (today's €)")} value={desired} onChange={setDesired} step={50} />
          <NumberField label={tx("Pensión pública estimada", "Expected public pension")} value={pension} onChange={setPension} step={50} hint={tx("Puedes consultarla en la web de la Seguridad Social.", "Check the Social Security website for an estimate.")} />
          <NumberField label={tx("Ahorrado para la jubilación", "Saved for retirement")} value={current} onChange={setCurrent} step={500} />
          <NumberField label={tx("Aportación mensual", "Monthly contribution")} value={saving} onChange={setSaving} step={25} />
          <NumberField label={tx("Rentabilidad real esperada", "Expected real return")} value={ret} onChange={setRet} suffix="%" step={0.25} hint={tx("Después de inflación. Una cartera global de acciones ronda el 4-5 %.", "After inflation. A global equity portfolio is around 4-5%.")} />
        </>
      }
    >
      {!valid && <Notice tone="warn">{tx("Revisa las edades: edad < jubilación < hasta.", "Check the ages: age < retirement < until.")}</Notice>}
      {valid && <Failed error={plan.error} />}
      {valid && plan.data && (
        <Highlight
          label={plan.data.on_track ? tx("Vas bien: llegarías con", "On track: you would reach") : tx("Al ritmo actual llegarías con", "At this pace you would reach")}
          value={eur(plan.data.projected_capital, lang)}
          tone={plan.data.on_track ? "pos" : undefined}
        >
          <Progress
            value={plan.data.projected_capital}
            max={plan.data.capital_needed}
            label={tx(`Necesitas ${eur(plan.data.capital_needed, lang)} a los ${retireAge} años.`, `You need ${eur(plan.data.capital_needed, lang)} by age ${retireAge}.`)}
          />
        </Highlight>
      )}
      {valid && plan.data && (
        <Card>
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
            <Stat label={tx("Capital necesario", "Capital needed")} value={eur(plan.data.capital_needed, lang)} sub={tx(`para cubrir ${eur(plan.data.monthly_gap, lang)} al mes`, `to cover ${eur(plan.data.monthly_gap, lang)} a month`)} />
            <Stat label={tx("Capital previsto", "Projected capital")} value={eur(plan.data.projected_capital, lang)} tone={plan.data.on_track ? "pos" : "neg"} />
            <Stat label={tx("Aportación necesaria", "Contribution needed")} value={eur(plan.data.monthly_saving_needed, lang)} sub={tx("al mes", "a month")} />
            <Stat label={tx("Ingreso total posible", "Possible total income")} value={eur(plan.data.sustainable_income, lang)} sub={tx("pensión + ahorro, al mes", "pension + savings, a month")} />
          </div>
          <p className="mt-6 text-sm leading-relaxed text-muted">
            {tx(
              "Todo está en euros de hoy, así que no hace falta pensar en la inflación. Empezar pronto pesa más que aportar mucho: el interés compuesto necesita tiempo.",
              "Everything is in today's euros, so inflation is already accounted for. Starting early matters more than contributing a lot: compounding needs time.",
            )}
          </p>
        </Card>
      )}
      {valid && surv.data && (
        <Card>
          <h2 className="font-semibold">{tx("¿Te durará el dinero?", "Will the money last?")}</h2>
          <p className="mt-1 text-sm text-muted">
            {tx(
              `3.000 simulaciones retirando ${eur(gap, lang)} al mes desde los ${retireAge} años con una cartera prudente.`,
              `3,000 simulations withdrawing ${eur(gap, lang)} a month from age ${retireAge} with a cautious portfolio.`,
            )}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-6 sm:grid-cols-3">
            <Stat label={tx("Probabilidad de éxito", "Success probability")} value={pct(surv.data.success_probability, lang, 0)} tone={surv.data.success_probability >= 0.85 ? "pos" : "neg"} />
            <Stat label={tx("Tasa de retirada", "Withdrawal rate")} value={surv.data.withdrawal_rate ? pct(surv.data.withdrawal_rate, lang) : "-"} sub={tx("la regla clásica es un 4 %", "the classic rule is 4%")} />
            <Stat label={tx("Capital final típico", "Typical final capital")} value={eur(surv.data.median_final, lang)} />
          </div>
          <div className="mt-6">
            <LineChart
              series={[{ name: tx("Capital (mediana)", "Capital (median)"), values: [capital, ...surv.data.median_path_yearly] }]}
              format={(v) => eur(v, lang)}
              xLabel={(i) => `${retireAge + i}`}
            />
          </div>
        </Card>
      )}
    </Layout>
  );
}

// --------------------------------------------------------------------------- combined plan
interface GoalRow {
  name: string;
  amount: number;
  years: number;
}

function PlanCalc() {
  const { tx, lang } = useLang();
  const [saving, setSaving] = useState(800);
  const [current, setCurrent] = useState(12000);
  const [expenses, setExpenses] = useState(1300);
  const [income, setIncome] = useState<Income>("stable");
  const [goals, setGoals] = useState<GoalRow[]>([
    { name: lang === "es" ? "Coche" : "Car", amount: 15000, years: 3 },
    { name: lang === "es" ? "Entrada de la casa" : "Home deposit", amount: 60000, years: 6 },
    { name: lang === "es" ? "Jubilación" : "Retirement", amount: 300000, years: 35 },
  ]);
  const { data, error } = useCalc(
    () =>
      api.plan({
        goals: goals.filter((g) => g.name.trim() && g.amount > 0 && g.years > 0),
        monthly_saving: saving,
        current_savings: current,
        monthly_expenses: expenses,
        income,
      }),
    [goals, saving, current, expenses, income],
  );
  const update = (i: number, patch: Partial<GoalRow>) => setGoals(goals.map((g, j) => (j === i ? { ...g, ...patch } : g)));

  return (
    <Layout
      inputs={
        <>
          <NumberField label={tx("Puedes ahorrar al mes", "You can save each month")} value={saving} onChange={setSaving} step={50} />
          <NumberField label={tx("Ahorros actuales", "Current savings")} value={current} onChange={setCurrent} step={500} />
          <NumberField label={tx("Gastos mensuales", "Monthly expenses")} value={expenses} onChange={setExpenses} step={50} />
          <IncomePicker value={income} onChange={setIncome} />
        </>
      }
    >
      <Card>
        <h2 className="font-semibold">{tx("Tus objetivos", "Your goals")}</h2>
        <div className="mt-4 grid gap-3">
          {goals.map((g, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] items-end gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
              <label className="col-span-2 block sm:col-span-1">
                <span className="text-sm text-muted">{tx("Objetivo", "Goal")}</span>
                <input
                  value={g.name}
                  maxLength={60}
                  onChange={(e) => update(i, { name: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 outline-none focus:border-accent"
                />
              </label>
              <NumberField label={tx("Importe", "Amount")} value={g.amount} onChange={(v) => update(i, { amount: v })} step={1000} />
              <NumberField label={tx("Plazo", "In")} value={g.years} onChange={(v) => update(i, { years: Math.min(60, v) })} suffix={tx("años", "yrs")} />
              <button
                onClick={() => setGoals(goals.filter((_, j) => j !== i))}
                aria-label={tx("Quitar", "Remove")}
                className="mb-1 h-10 w-10 rounded-full border border-line text-muted hover:text-neg"
              >
                ×
              </button>
            </div>
          ))}
          {goals.length < 10 && (
            <button
              onClick={() => setGoals([...goals, { name: tx("Nuevo objetivo", "New goal"), amount: 5000, years: 2 }])}
              className="justify-self-start text-sm text-muted hover:text-text"
            >
              + {tx("Añadir objetivo", "Add goal")}
            </button>
          )}
        </div>
      </Card>
      <Failed error={error} />
      {data && (
        <Highlight
          label={data.feasible ? tx("Llegas a todo y te sobran al mes", "You cover everything with a monthly surplus of") : tx("Te faltan al mes", "Monthly shortfall")}
          value={eur(Math.abs(data.surplus), lang)}
          tone={data.feasible ? "pos" : "neg"}
        >
          {tx(
            `Necesitas ${eur(data.monthly_needed, lang)} al mes para todos tus objetivos y puedes ahorrar ${eur(data.monthly_available, lang)}.`,
            `You need ${eur(data.monthly_needed, lang)} a month for all your goals and can save ${eur(data.monthly_available, lang)}.`,
          )}
        </Highlight>
      )}
      {data && (
        <Card>
          <h2 className="font-semibold">{tx("Cuánto apartar para cada objetivo", "How much to set aside for each goal")}</h2>
          <ul className="mt-4 grid gap-2 sm:hidden">
            {data.goals.map((g, i) => (
              <li key={i} className="rounded-xl border border-line bg-surface-2 p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{g.name === "emergency_fund" ? tx("Colchón de emergencia", "Emergency fund") : g.name}</span>
                  <span className="font-semibold tabular-nums">
                    {eur(g.monthly_needed, lang)}
                    <span className="text-xs font-normal text-muted">{tx("/mes", "/mo")}</span>
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {tx(
                    `${eur(g.amount, lang)} · ya tienes ${eur(g.saved, lang)} · rentab. ${pct(g.expected_return, lang)}`,
                    `${eur(g.amount, lang)} · saved ${eur(g.saved, lang)} · return ${pct(g.expected_return, lang)}`,
                  )}
                </p>
              </li>
            ))}
          </ul>
          <table className="mt-4 hidden w-full text-sm sm:table">
            <thead className="text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="pb-2 font-normal">{tx("Objetivo", "Goal")}</th>
                <th className="pb-2 text-right font-normal">{tx("Importe", "Amount")}</th>
                <th className="pb-2 text-right font-normal">{tx("Ya tienes", "Saved")}</th>
                <th className="pb-2 text-right font-normal">{tx("Rentab.", "Return")}</th>
                <th className="pb-2 text-right font-normal">{tx("Al mes", "Monthly")}</th>
              </tr>
            </thead>
            <tbody>
              {data.goals.map((g, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="py-2.5">{g.name === "emergency_fund" ? tx("Colchón de emergencia", "Emergency fund") : g.name}</td>
                  <td className="py-2.5 text-right tabular-nums">{eur(g.amount, lang)}</td>
                  <td className="py-2.5 text-right tabular-nums">{eur(g.saved, lang)}</td>
                  <td className="py-2.5 text-right tabular-nums">{pct(g.expected_return, lang)}</td>
                  <td className="py-2.5 text-right tabular-nums">{eur(g.monthly_needed, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-5 text-xs leading-relaxed text-muted">
            {tx(
              "Primero se completa el colchón y lo que sobra de tus ahorros va al primer objetivo. Cada objetivo usa una rentabilidad según su plazo: el dinero que necesitas en menos de 3 años no debería estar en bolsa.",
              "The emergency fund is filled first and the rest of your savings goes to the first goal. Each goal uses a return that matches its horizon: money you need within 3 years should not be in stocks.",
            )}
          </p>
        </Card>
      )}
    </Layout>
  );
}
