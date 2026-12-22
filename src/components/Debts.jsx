import { useEffect, useMemo, useState } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";
import { C, MONO, Card, Button, Field, Empty, inputStyle, money, th, td, ask, SortTh, useIsPhone } from "./ui.jsx";
import { simulatePayoff, underwaterDebts, addMonths } from "../lib/debt.js";
import { monthSummary, prevMonths } from "../lib/report.js";
import { entered, DEBT_KINDS, kindLabel, missingInfo, loanEndDate, utilization, estimateTermMonths, DAY_FIELDS, validDay, liveDebt, cardMinimum, CARD_MIN_DEFAULTS } from "../lib/debtinfo.js";
import { paymentHistory, fmtShort } from "../lib/payments.js";
import { PaymentDots, CurrentStatus, Freshness } from "./PaymentStatus.jsx";

const blank = { kind: "credit_card", payee: "", name: "", balance: "", apr: "", minPayment: "", dueDay: "", closingDay: "", creditLimit: "", originalAmount: "", startDate: "", termMonths: "" };
const NUMS = ["balance", "apr", "minPayment", "dueDay", "closingDay", "creditLimit", "originalAmount", "termMonths", "minPct", "minFloor"];
// Show missing numbers as empty boxes (not "0") so they're obvious to fill in
// Missing numbers show as empty boxes; a real 0 (paid-off balance, 0% APR) stays 0
const ZERO_OK = ["balance", "apr", "minPayment"];
const toForm = d => {
  const f = { ...blank, ...d };
  for (const k of NUMS) {
    const v = f[k];
    if (v === "" || v == null || Number.isNaN(Number(v))) f[k] = "";
    else if (!ZERO_OK.includes(k) && !(Number(v) > 0)) f[k] = "";
  }
  return f;
};

export default function Debts({ data, month, actions }) {
  const { transactions } = data;
  const phone = useIsPhone();
  const [openAdd, setOpenAdd] = useState(false); // phone: the add form stays folded until asked for
  useEffect(() => setOpenAdd(false), [data.debts.length]);
  // Cards: balance kept current from their CSVs, minimum calculated from it
  const debts = useMemo(() => data.debts.map(d => liveDebt(d, transactions)), [data.debts, transactions]);
  const [extra, setExtra] = useState(data.extraPayment ?? 100);
  const [strategy, setStrategy] = useState("avalanche");
  const [sort, setSort] = useState({ key: "payoff", dir: 1 }); // your debts table
  const [form, setForm] = useState(blank);

  // Debts you've left out of the plan (e.g. a mortgage) are just paid as normal
  const planDebts = useMemo(() => debts.filter(d => !d.excludeFromPlan), [debts]);
  const avalanche = useMemo(() => simulatePayoff(planDebts, extra, "avalanche"), [planDebts, extra]);
  const snowball = useMemo(() => simulatePayoff(planDebts, extra, "snowball"), [planDebts, extra]);
  const minOnly = useMemo(() => simulatePayoff(planDebts, 0, "avalanche"), [planDebts]);
  const plan = strategy === "avalanche" ? avalanche : snowball;
  const underwater = underwaterDebts(debts);
  const today = new Date();

  const hist = prevMonths(month, 3).map(m => monthSummary(transactions, m)).filter(s => s.count > 0 && s.income > 0);
  const avgLeftover = hist.length ? hist.reduce((s, h) => s + h.net, 0) / hist.length : null;

  const chart = useMemo(() => {
    const len = Math.max(avalanche.timeline.length, snowball.timeline.length, minOnly.stuck ? 0 : minOnly.timeline.length);
    const step = Math.max(1, Math.ceil(len / 60));
    const out = [];
    for (let i = 0; i < len; i += step) {
      out.push({
        label: addMonths(today, i),
        Avalanche: avalanche.timeline[i]?.total ?? 0,
        Snowball: snowball.timeline[i]?.total ?? 0,
        "Minimums only": minOnly.stuck ? undefined : minOnly.timeline[i]?.total ?? 0,
      });
    }
    return out;
  }, [avalanche, snowball, minOnly]);

  const save = () => {
    const d = { ...form, name: form.name.trim() };
    for (const k of NUMS) d[k] = d[k] === "" || d[k] == null ? "" : Number(d[k]);
    const before = debts.find(x => x.id === d.id);
    if (!before || Number(before.balance) !== d.balance) d.balanceAsOf = new Date().toISOString().slice(0, 10);
    if (!d.name || !(d.balance >= 0) || form.balance === "") return;
    if (DAY_FIELDS.some(k => d[k] !== "" && !validDay(d[k]))) return;
    actions.saveDebt(d);
    setForm(blank);
  };
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const payoffDate = m => (m == null ? "Never at this rate" : addMonths(today, m));
  const formMissing = new Set(form.id ? missingInfo(form).filter(m => m.required).map(m => m.field) : []);
  const badDay = k => DAY_FIELDS.includes(k) && form[k] !== "" && form[k] != null && !validDay(form[k]);
  const fld = (k, label, opts = {}) => (
    <Field label={label} hint={badDay(k) ? <span style={{ color: C.loss }}>Must be 1–31</span> : opts.hint}>
      <input style={{ ...inputStyle, borderColor: badDay(k) ? C.loss : formMissing.has(k) ? C.yellow + "cc" : C.border }} type={opts.type || "number"} step={opts.step || "any"}
        min={opts.min} max={opts.max} placeholder={opts.placeholder} value={form[k] ?? ""} onChange={e => set(k, e.target.value)} />
    </Field>
  );
  // The form edits what you saved; this is the same card as it stands today
  const liveForm = form.id && form.kind === "credit_card"
    ? liveDebt({ ...form, balance: Number(form.balance) || 0, apr: Number(form.apr) || 0 }, transactions) : null;
  const needs = debts.map(d => ({ d, miss: missingInfo(d) })).filter(x => x.miss.some(m => m.required));
  const termGuess = form.kind === "loan" && !form.termMonths ? estimateTermMonths(form.originalAmount, form.apr, form.minPayment) : null;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {needs.length > 0 && !form.id && (
        <div style={{ background: "#f5c51811", border: `1px solid ${C.yellow}55`, borderRadius: 10, padding: "12px 14px", fontSize: 13 }}>
          <b>{needs.length} debt{needs.length === 1 ? " is" : "s are"} missing details</b> the payoff plan and upcoming calendar rely on:
          <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
            {needs.map(({ d, miss }) => (
              <div key={d.id} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ flex: 1 }}>{d.name}: <span style={{ color: C.yellow }}>{miss.filter(m => m.required).map(m => m.label).join(", ")}</span></span>
                <Button small onClick={() => { setForm(toForm(data.debts.find(x => x.id === d.id) || d)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Fill in</Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {phone && !form.id && !openAdd && data.debts.length > 0 ? (
        <Button kind="primary" onClick={() => setOpenAdd(true)} style={{ width: "100%" }}>+ Add a debt</Button>
      ) : (
      <Card title={form.id ? `Edit ${form.name || "debt"}` : "Add a debt"}>
        <div style={{ display: "grid", gap: 10 }}>
          <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 2fr 1fr 1fr 1fr 0.8fr", gap: 10, alignItems: "end" }}>
            <Field label="Type">
              <select style={inputStyle} value={form.kind || "other"} onChange={e => set("kind", e.target.value)}>
                {DEBT_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Name"><input style={inputStyle} value={form.name} onChange={e => set("name", e.target.value)} placeholder="e.g. Chase Freedom" /></Field>
            {fld("balance", "Balance ($)", { hint: liveForm?.estimated ? `On ${fmtShort(form.balanceAsOf)}. Now ≈ ${money(liveForm.balance)} from card transactions since. Type today's balance to reset` : null })}
            {fld("apr", "APR (%)", { step: "0.01" })}
            {form.kind === "credit_card" ? (
              <Field label="Minimum payment" hint={(form.minMode || "calc") === "calc" ? `Calculated: ${money(liveForm ? liveForm.minPayment : cardMinimum(form.balance, form.apr, form.minPct, form.minFloor))} right now` : null}>
                <select style={inputStyle} value={form.minMode || "calc"} onChange={e => set("minMode", e.target.value)}>
                  <option value="calc">Calculate it</option>
                  <option value="fixed">Fixed amount</option>
                </select>
              </Field>
            ) : fld("minPayment", form.kind === "loan" ? "Monthly payment ($)" : "Min payment ($)")}
            {fld("dueDay", "Due day", { min: 1, max: 31 })}
          </div>
          <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "2fr 3.6fr", gap: 10, alignItems: "end" }}>
            <Field label="Payments show up in my bank as (optional)"
              hint={'Part of the description on your bank statement, e.g. "HMG 9627" or "DEPT EDUCATION". Lets the app spot payments, including split ones.'}>
              <input style={inputStyle} value={form.payee || ""} onChange={e => set("payee", e.target.value)} placeholder="e.g. HMG 9627" />
            </Field>
            {form.payee && form.payee.trim().length >= 3 && <PayeePreview payee={form.payee} transactions={transactions} />}
          </div>
          {form.kind === "credit_card" && (
            <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1.8fr", gap: 10, alignItems: "end" }}>
              {fld("closingDay", "Statement closing day", { min: 1, max: 31 })}
              {fld("creditLimit", "Credit limit ($)")}
              {(form.minMode || "calc") === "calc" ? (
                <>
                  {fld("minPct", "Min: % of balance", { step: "0.5", placeholder: String(CARD_MIN_DEFAULTS.minPct), hint: "plus that month's interest" })}
                  {fld("minFloor", "Min: at least ($)", { placeholder: String(CARD_MIN_DEFAULTS.minFloor) })}
                  <div style={{ fontSize: 11, color: C.muted, paddingBottom: 8, lineHeight: 1.5 }}>Typical card formula. If your statement's minimum differs, adjust these two once and it stays accurate.</div>
                </>
              ) : (
                <>{fld("minPayment", "Fixed minimum ($)")}<div /><div /></>
              )}
            </div>
          )}
          {form.kind === "loan" && (
            <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 2.8fr", gap: 10, alignItems: "end" }}>
              {fld("originalAmount", "Original amount ($)")}
              {fld("startDate", "Start date", { type: "date" })}
              {fld("termMonths", "Term (months)", { min: 1, placeholder: termGuess ? `about ${termGuess}?` : "", hint: termGuess ? "Your amount, APR and payment suggest this; check your contract" : null })}
              <div />
            </div>
          )}
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <div style={{ fontSize: 12, color: C.muted, flex: 1 }}>{formMissing.size ? "Outlined fields are still empty." : "Tip: importing a card or loan file (CSV or PDF) fills most of these in."}</div>
            {form.id && <Button onClick={() => setForm(blank)}>Cancel</Button>}
            <Button kind="primary" onClick={save} disabled={!form.name.trim() || form.balance === ""}>{form.id ? "Save" : "Add"}</Button>
          </div>
        </div>
      </Card>
      )}

      {debts.length === 0 ? <Card><Empty title="No debts added">Add your credit cards and loans above to see a payoff plan.</Empty></Card> : (
        <>
          <Card title="Your debts" pad={0}>
            <div className="table-wrap"><table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                <SortTh label="Name" k="name" sort={sort} setSort={setSort} />
                <SortTh label="Balance" k="balance" sort={sort} setSort={setSort} align="right" />
                <SortTh label="APR" k="apr" sort={sort} setSort={setSort} align="right" />
                <SortTh label="Payment" k="payment" sort={sort} setSort={setSort} align="right" />
                <SortTh label="Due" k="due" sort={sort} setSort={setSort} />
                <SortTh label="Details" k="type" sort={sort} setSort={setSort} />
                <SortTh label="This month's payment" k="status" sort={sort} setSort={setSort} />
                <SortTh label={`Paid off (${strategy})`} k="payoff" sort={sort} setSort={setSort} />
                <th style={th}></th>
              </tr></thead>
              <tbody>
                {sortDebts(debts, sort, d => plan.debts.find(x => x.id === d.id), d => paymentHistory(d, transactions, undefined, 6, debts)).map(d => {
                  const p = plan.debts.find(x => x.id === d.id);
                  const sinking = underwater.some(u => u.id === d.id);
                  const miss = missingInfo(d).filter(m => m.required);
                  const util = utilization(d);
                  const end = d.kind === "loan" ? loanEndDate(d.startDate, d.termMonths) : null;
                  const pay = paymentHistory(d, transactions, undefined, 6, debts);
                  const raw = data.debts.find(x => x.id === d.id) || d;
                  return (
                    <tr key={d.id}>
                      <td style={td}>
                        {d.name} <span style={{ color: C.muted, fontSize: 11 }}>{kindLabel(d.kind)}</span>
                        {sinking && <div style={{ color: C.loss, fontSize: 11 }}>minimum doesn't cover interest</div>}
                        {miss.length > 0 && <div style={{ color: C.yellow, fontSize: 11 }}>needs {miss.map(m => m.label).join(", ")}</div>}
                      </td>
                      <td style={{ ...td, textAlign: "right", fontFamily: MONO }}>{d.estimated ? "≈ " : ""}{money(d.balance)}
                        {d.estimated
                          ? <div style={{ fontFamily: "inherit", fontSize: 11, color: C.muted }} title={`${money(raw.balance)} on ${fmtShort(raw.balanceAsOf)} + ${d.estimated.count} card transactions since`}>updated through {fmtShort(d.estimated.through)}</div>
                          : d.balanceAsOf && <div style={{ fontFamily: "inherit", fontSize: 11, color: C.muted }}>as of {fmtShort(d.balanceAsOf)}</div>}</td>
                      <td style={{ ...td, textAlign: "right", fontFamily: MONO }}>{entered(d.apr) ? `${Number(d.apr).toFixed(2)}%` : "–"}</td>
                      <td style={{ ...td, textAlign: "right", fontFamily: MONO }}>{entered(d.minPayment) ? money(d.minPayment) : "–"}
                        {d.minCalculated && Number(d.minPayment) > 0 && <div style={{ fontFamily: "inherit", fontSize: 11, color: C.muted }}>calculated</div>}</td>
                      <td style={{ ...td, color: C.muted }}>{d.dueDay ? `Day ${d.dueDay}` : "–"}</td>
                      <td style={{ ...td, color: C.muted, fontSize: 12 }}>
                        {d.kind === "credit_card" && <>{d.closingDay ? `Closes day ${d.closingDay}` : "Closing day ?"}{util != null && <> · <span style={{ color: util > 30 ? C.yellow : C.accent }}>{util}% used</span></>}</>}
                        {d.kind === "loan" && (end ? <>Scheduled to end {end.toLocaleDateString("en-US", { month: "short", year: "numeric" })}</> : d.termMonths ? `${d.termMonths}-month term` : "Term ?")}
                      </td>
                      <td style={{ ...td, fontSize: 12 }}>
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}><PaymentDots history={pay.history} /> <CurrentStatus info={pay} compact /></div>
                        <div style={{ fontSize: 11, marginTop: 3 }}><Freshness info={pay} /></div>
                      </td>
                      <td style={td}>{p ? payoffDate(p.paidOffMonth) : "–"}</td>
                      <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                        <Button small kind="ghost" onClick={() => { setForm(toForm(data.debts.find(x => x.id === d.id) || d)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{miss.length ? "Fill in" : "Edit"}</Button>
                        <Button small kind="ghost" onClick={async () => (await ask(`Remove ${d.name} from your debts?`, { ok: "Remove", danger: true })) && actions.deleteDebt(d.id)}>Remove</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          </Card>

          <Card title="Payoff plan">
            <div style={{ display: "flex", gap: 24, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 18 }}>
              <Field label="Extra I can pay each month, on top of minimums ($)" style={{ width: 300 }}
                hint={avgLeftover != null ? `Over your last ${hist.length} month(s) you had about ${money(avgLeftover, { cents: false })}/month left over.` : null}>
                <input style={inputStyle} type="number" min="0" step="25" value={extra}
                  onChange={e => { const v = Math.max(0, +e.target.value || 0); setExtra(v); actions.setExtraPayment(v); }} />
              </Field>
              <div style={{ display: "flex", gap: 8 }}>
                <Button kind={strategy === "avalanche" ? "primary" : "default"} onClick={() => setStrategy("avalanche")}>Avalanche</Button>
                <Button kind={strategy === "snowball" ? "primary" : "default"} onClick={() => setStrategy("snowball")}>Snowball</Button>
              </div>
            </div>

            <ThisMonth debts={debts} rawDebts={data.debts} plan={plan} strategy={strategy} extra={extra} today={today} actions={actions} />

            <div className="stat-grid" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 16 }}>
              <PlanBox title="Avalanche: highest APR first" plan={avalanche} today={today} active={strategy === "avalanche"} />
              <PlanBox title="Snowball: smallest balance first" plan={snowball} today={today} active={strategy === "snowball"} />
              <PlanBox title="Minimum payments only" plan={minOnly} today={today} />
            </div>

            <div style={{ fontSize: 13, lineHeight: 1.6, marginBottom: 14, color: C.text }}>
              {!avalanche.stuck && !snowball.stuck && (
                avalanche.totalInterest < snowball.totalInterest - 1
                  ? <>Avalanche saves you <b style={{ color: C.accent }}>{money(snowball.totalInterest - avalanche.totalInterest)}</b> in interest. Snowball clears your first debt sooner, which some people find more motivating.</>
                  : <>Both strategies cost about the same here, so snowball's quicker early wins may be worth it.</>
              )}
              {!minOnly.stuck && !avalanche.stuck && minOnly.totalInterest > avalanche.totalInterest && (
                <> Paying {money(extra, { cents: false })} extra saves <b style={{ color: C.accent }}>{money(minOnly.totalInterest - avalanche.totalInterest)}</b> vs. minimums only, and you're debt-free <b>{minOnly.months - avalanche.months} months</b> sooner.</>
              )}
              {avalanche.stuck && <span style={{ color: C.loss }}>At this payment level the balances never reach zero. Increase the extra payment.</span>}
            </div>

            <div style={{ height: 260 }}>
              <ResponsiveContainer>
                <LineChart data={chart} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={C.border} vertical={false} />
                  <XAxis dataKey="label" stroke={C.muted} fontSize={11} tickLine={false} minTickGap={30} />
                  <YAxis stroke={C.muted} fontSize={11} tickLine={false} axisLine={false} tickFormatter={v => `$${v >= 1000 ? `${Math.round(v / 100) / 10}k` : v}`} />
                  <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8 }} formatter={v => money(v)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line isAnimationActive={false} type="monotone" dataKey="Avalanche" stroke={C.accent} dot={false} strokeWidth={2} />
                  <Line isAnimationActive={false} type="monotone" dataKey="Snowball" stroke={C.blue} dot={false} strokeWidth={2} />
                  {!minOnly.stuck && <Line isAnimationActive={false} type="monotone" dataKey="Minimums only" stroke={C.muted} dot={false} strokeDasharray="4 4" />}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div style={{ fontSize: 11, color: C.muted, marginTop: 10 }}>
              Estimates assume your APRs stay the same and no new charges. Not financial advice.
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function PlanBox({ title, plan, today, active }) {
  return (
    <div style={{ background: C.bg, border: `1px solid ${active ? C.accent : C.border}`, borderRadius: 10, padding: 14 }}>
      <div style={{ fontSize: 12, color: C.muted, fontWeight: 600, marginBottom: 8 }}>{title}</div>
      {plan.stuck ? <div style={{ color: C.loss, fontSize: 13 }}>Never pays off at this rate</div> : (
        <>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{addMonths(today, plan.months)}</div>
          <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>
            {plan.months} months · <span style={{ fontFamily: MONO, color: C.text }}>{money(plan.totalInterest, { cents: false })}</span> interest · {money(plan.monthlyBudget, { cents: false })}/mo
          </div>
        </>
      )}
    </div>
  );
}

// Shows which bank transactions the "shows up as" text matches, so you know it's right
function PayeePreview({ payee, transactions }) {
  const needle = payee.toUpperCase().replace(/\s+/g, " ").trim();
  const hits = transactions.filter(t => t.amount < 0 && t.description.toUpperCase().replace(/\s+/g, " ").includes(needle))
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div style={{ fontSize: 12, color: hits.length ? C.muted : C.yellow, paddingBottom: 8 }}>
      {hits.length ? <>Matches {hits.length} payment{hits.length === 1 ? "" : "s"}, latest: {hits.slice(0, 3).map(t => `${t.date} ${money(-t.amount)}`).join(" · ")}</> : "No transactions match this yet."}
    </div>
  );
}

// "What to pay this month" + the order debts get knocked out
function ThisMonth({ debts, rawDebts, plan, strategy, extra, today, actions }) {
  if (!plan.debts.length && !debts.some(d => d.excludeFromPlan)) return null;
  const byId = Object.fromEntries(plan.debts.map(p => [p.id, p]));
  // Plan order: whichever debt gets the extra first, then next, …; left-out debts last
  const rows = [...debts].sort((a, b) => {
    const pa = byId[a.id], pb = byId[b.id];
    if (!pa || !pb) return pa ? -1 : pb ? 1 : 0;
    return (pa.focusFrom ?? 9e9) - (pb.focusFrom ?? 9e9) || (pa.paidOffMonth ?? 9e9) - (pb.paidOffMonth ?? 9e9);
  });
  const ordered = rows.filter(d => byId[d.id]);
  const total = rows.reduce((s, d) => s + (byId[d.id] ? byId[d.id].firstMonthPay : d.excludeFromPlan ? Number(d.minPayment) || 0 : 0), 0);
  const why = strategy === "avalanche" ? "highest interest rate" : "smallest balance";
  return (
    <div className="two-col" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.25fr) minmax(0, 1fr)", gap: 16, marginBottom: 18 }}>
      <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>What to pay this month <span style={{ color: C.muted, fontWeight: 400 }}>· {money(total)} total</span></div>
        <div className="table-wrap"><table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={{ ...th, background: C.bg }}>In plan</th><th style={{ ...th, background: C.bg }}>Debt</th><th style={{ ...th, background: C.bg, textAlign: "right" }}>Pay</th><th style={{ ...th, background: C.bg }}></th></tr></thead>
          <tbody>
            {rows.map(d => {
              const p = byId[d.id];
              const focus = p && p.firstMonthExtra > 0.005;
              const zero = !p && !d.excludeFromPlan && Number(d.balance) === 0;
              const pay = p ? p.firstMonthPay : zero ? 0 : Number(d.minPayment) || 0;
              return (
                <tr key={d.id} style={{ opacity: d.excludeFromPlan ? 0.6 : 1 }}>
                  <td style={td}><input type="checkbox" checked={!d.excludeFromPlan} title="Include in the payoff plan"
                    onChange={e => actions.saveDebt({ ...(rawDebts.find(x => x.id === d.id) || d), excludeFromPlan: !e.target.checked })} /></td>
                  <td style={td}>{d.name}<div style={{ fontSize: 11, color: C.muted }}>{Number(d.apr) > 0 ? `${Number(d.apr).toFixed(2)}%` : ""} · {money(d.balance, { cents: false })}</div></td>
                  <td style={{ ...td, textAlign: "right", fontFamily: MONO, fontWeight: focus ? 700 : 400, color: focus ? C.accent : C.text }}>{money(pay)}</td>
                  <td style={{ ...td, fontSize: 12, color: focus ? C.accent : C.muted }}>
                    {focus ? <>Focus: minimum + {money(p.firstMonthExtra)} extra ({why})</> : zero ? "Paid off, nothing due" : d.excludeFromPlan ? "Not in plan, paid as normal" : p && pay < (Number(d.minPayment) || 0) - 0.01 ? "Pays it off" : "Minimum"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>
      <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>The order</div>
        {plan.stuck && <div style={{ fontSize: 13, color: C.loss }}>At this payment level some debts never reach zero.</div>}
        <ol style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 8, fontSize: 13, lineHeight: 1.5 }}>
          {ordered.map((d, i) => {
            const p = byId[d.id], next = ordered[i + 1];
            return (
              <li key={d.id}>
                <b>{d.name}</b>{" "}
                {p.paidOffMonth ? <>paid off <b>{addMonths(today, p.paidOffMonth)}</b></> : <span style={{ color: C.loss }}>not paid off at this rate</span>}
                {p.paidOffMonth && next && <span style={{ color: C.muted }}>, then its payment moves to {next.name}</span>}
                {p.paidOffMonth && !next && <span style={{ color: C.accent }}>. Debt-free 🎉</span>}
              </li>
            );
          })}
        </ol>
        {extra <= 0 && <div style={{ fontSize: 12, color: C.muted, marginTop: 10 }}>Add an extra monthly amount above to see a focus debt.</div>}
      </div>
    </div>
  );
}

// Sorting for "Your debts". Blank values always go last, whichever direction.
const STATUS_ORDER = ["missed", "due-today", "partial", "late", "upcoming", "paid", "nothing-due", "no-data"];
function sortDebts(debts, sort, planOf, payOf) {
  const num = v => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
  const val = {
    name: d => d.name.toLowerCase(),
    balance: d => num(d.balance),
    apr: d => num(d.apr),
    payment: d => num(d.minPayment),
    due: d => num(d.dueDay),
    type: d => `${d.kind}|${d.name.toLowerCase()}`,
    status: d => { const i = STATUS_ORDER.indexOf(payOf(d).current?.status); return i < 0 ? null : i; },
    payoff: d => planOf(d)?.paidOffMonth ?? null,
  }[sort.key] || (() => null);
  return debts.map(d => ({ d, v: val(d) })).sort((a, b) => {
    if (a.v == null || b.v == null) return a.v == null ? (b.v == null ? 0 : 1) : -1;
    return (a.v < b.v ? -1 : a.v > b.v ? 1 : 0) * sort.dir;
  }).map(x => x.d);
}
