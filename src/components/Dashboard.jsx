import { useMemo, useState } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";
import { C, MONO, Card, Stat, Button, Empty, money, inputStyle, MultiSelect } from "./ui.jsx";
import { monthsWithData, monthLabel, buildInsightsFrom, findRecurring } from "../lib/report.js";
import { PRESETS, resolvePeriod, rangeSummary, previousPeriods, trendBuckets, budgetScale, daysIn, fmtDay } from "../lib/periods.js";
import { categoryColor } from "../lib/categorize.js";
import { habitAdvice, hashString } from "../lib/ai.js";
import { paymentHistory } from "../lib/payments.js";
import { liveDebt } from "../lib/debtinfo.js";
import { PaymentDots, CurrentStatus, Freshness } from "./PaymentStatus.jsx";
import { logError, resolveErrors } from "../lib/errors.js";
import { WeekCard, GoalsCard } from "./WeekAhead.jsx";

const TONE = { get bad() { return C.loss; }, get warn() { return C.yellow; }, get good() { return C.accent; }, get info() { return C.blue; } };

export default function Dashboard({ data, settings, actions, sel, setSel, setMonth, onImport, goToDebts, goToCalendar, goToReading, onDrill }) {
  const { budgets, debts } = data;
  // Click a number to see the transactions behind it
  const drill = (show, extra = {}) => onDrill?.({ start: period.start, end: period.end, accounts: accts, show, periodLabel: `${fmtDay(period.start)} – ${fmtDay(period.end)}`, ...extra });
  const link = { cursor: "pointer" };
  const allTx = data.transactions;
  const billIgnore = data.billIgnore || []; // stores you marked "Not a recurring bill"
  const [accts, setAccts] = useState([]); // [] = all accounts
  const accountList = useMemo(() => [...new Set(allTx.map(t => t.account).filter(Boolean))].sort(), [allTx]);
  const transactions = useMemo(() => (accts.length ? allTx.filter(t => accts.includes(t.account)) : allTx), [allTx, accts]);
  const months = monthsWithData(allTx);
  const period = useMemo(() => resolvePeriod(sel, transactions), [sel, transactions]);
  const summary = useMemo(() => rangeSummary(transactions, period), [transactions, period]);
  const history = useMemo(() => {
    const n = period.ym || daysIn(period) <= 31 ? 3 : 1; // short periods: compare to the last 3; long ones: the one before
    return previousPeriods(period, n).map(p => rangeSummary(transactions, p)).filter(s => s.count > 0);
  }, [transactions, period]);
  const prev = useMemo(() => rangeSummary(transactions, previousPeriods(period, 1)[0]), [transactions, period]);
  const scale = budgetScale(period);
  const periodWord = period.ym ? `in ${monthLabel(period.ym)}` : "in this period";
  const compareLabel = period.ym ? `your ${history.length}-month average`
    : history.length === 1 ? `the ${daysIn(period)} days before` : `the previous ${history.length} periods`;
  const trendData = useMemo(() => trendBuckets(transactions, period), [transactions, period]);
  const insights = useMemo(() => buildInsightsFrom({ now: summary, history, budgets, budgetScale: scale, transactions, compareLabel, periodWord, ignoreBills: billIgnore }),
    [summary, history, budgets, scale, transactions, compareLabel, periodWord, billIgnore]);
  const recurring = useMemo(() => findRecurring(transactions, billIgnore), [transactions, billIgnore]);
  const [customOpen, setCustomOpen] = useState(sel.key === "custom");
  const [advice, setAdvice] = useState(""); // only used for error messages
  const [adviceState, setAdviceState] = useState("idle");

  // Everything the coach sees. If none of it has changed since last time, we show the
  // saved answer instead of paying for a new one.
  const coachContext = useMemo(() => {
    const avg = {};
    for (const h of history) for (const c of h.categories) avg[c.category] = (avg[c.category] || 0) + c.spent / history.length;
    return {
      period: `${period.label} (${period.start} to ${period.end}, ${daysIn(period)} days)`,
      income: summary.income, spending: summary.spending, net: summary.net, savingsRatePercent: summary.savingsRate,
      spendingByCategory: summary.categories,
      comparison: compareLabel,
      comparisonAverageByCategory: Object.fromEntries(Object.entries(avg).map(([k, v]) => [k, Math.round(v)])),
      budgets: budgets.map(b => ({ category: b.category, monthlyLimit: b.monthlyLimit, limitForThisPeriod: Math.round(b.monthlyLimit * scale) })),
      topMerchants: summary.topMerchants,
      recurringCharges: recurring.slice(0, 15).map(r => ({ merchant: r.merchant, monthly: r.amount })),
      debts: debts.map(d => ({ name: d.name, balance: d.balance, aprPercent: d.apr, minPayment: d.minPayment })),
    };
  }, [history, period, summary, compareLabel, budgets, scale, recurring, debts]);
  const coachKey = useMemo(() => hashString(JSON.stringify(coachContext)), [coachContext]);
  const saved = data.aiCache?.coach?.[coachKey];

  if (allTx.length === 0) {
    return (
      <Card>
        <Empty title="Import your first statement">
          Export a CSV from your bank or card's website, or use the PDF statement itself.<br />
          PDFs and receipt photos are read by Claude, so they need your API key in Settings.
          <div style={{ marginTop: 18 }}><Button kind="primary" onClick={onImport}>Import statements</Button></div>
        </Empty>
      </Card>
    );
  }

  const budgetFor = cat => { const v = budgets.find(b => b.category === cat)?.monthlyLimit; return v ? v * scale : v; };
  const maxSpent = Math.max(1, ...summary.categories.map(c => Math.max(c.spent, budgetFor(c.category) || 0)));

  const getAdvice = async () => {
    setAdviceState("loading");
    try {
      const text = await habitAdvice(settings, coachContext);
      actions.saveAiCache(c => ({ ...c, coach: { ...c.coach, [coachKey]: { text, at: new Date().toISOString() } } }));
      setAdvice(""); setAdviceState("idle"); resolveErrors("Claude AI (coach)");
    } catch (e) {
      logError("Claude AI (coach)", e);
      setAdvice(e.message); setAdviceState("error");
    }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {allTx.length > 0 && <WeekCard data={data} actions={actions} goToCalendar={goToCalendar} goToReading={goToReading} onImport={onImport} />}
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <select value={customOpen ? "custom" : sel.key === "month" ? `m:${sel.ym}` : sel.key}
          onChange={e => {
            const v = e.target.value;
            if (v === "custom") { setCustomOpen(true); setSel({ key: "custom", start: period.start, end: period.end }); return; }
            setCustomOpen(false);
            if (v.startsWith("m:")) { setSel({ key: "month", ym: v.slice(2) }); setMonth(v.slice(2)); }
            else setSel({ key: v });
          }} style={{ ...inputStyle, width: 210 }}>
          <optgroup label="Quick ranges">
            {PRESETS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </optgroup>
          <optgroup label="Months">
            {[...months].reverse().map(m => <option key={m} value={`m:${m}`}>{monthLabel(m)}</option>)}
          </optgroup>
          <option value="custom">Custom range…</option>
        </select>
        {customOpen && (
          <>
            <input type="date" value={sel.start || period.start} max={sel.end} onChange={e => e.target.value && setSel({ ...sel, key: "custom", start: e.target.value })} style={{ ...inputStyle, width: 160 }} />
            <span style={{ color: C.muted }}>to</span>
            <input type="date" value={sel.end || period.end} min={sel.start} onChange={e => e.target.value && setSel({ ...sel, key: "custom", end: e.target.value })} style={{ ...inputStyle, width: 160 }} />
          </>
        )}
        {accountList.length > 1 && (
          <MultiSelect width={200} allLabel="All accounts" noun="accounts" value={accts} onChange={setAccts} options={accountList} />
        )}
        {(sel.key !== "month" || sel.ym !== months.at(-1) || accts.length > 0) && months.length > 0 && (
          <Button small kind="ghost" style={{ color: C.accent }} title="Back to your latest month and all accounts"
            onClick={() => { setCustomOpen(false); setSel(null); setMonth(months.at(-1)); setAccts([]); }}>✕ Reset</Button>
        )}
        <div style={{ fontSize: 13, color: C.muted }}>
          {fmtDay(period.start)} – {fmtDay(period.end)} · {summary.count} transaction{summary.count === 1 ? "" : "s"}
        </div>
      </div>

      <div className="stat-grid" style={{ display: "grid", gridTemplateColumns: `repeat(${summary.saved ? 5 : 4}, 1fr)`, gap: 12 }}>
        <Stat label="Income" value={money(summary.income, { cents: false })} color={C.accent} sub={change(summary.income, prev.income, false)}
          onClick={() => drill("income", { label: "Income" })} title="See these transactions" />
        <Stat label="Spending" value={money(summary.spending, { cents: false })} sub={change(summary.spending, prev.spending, true)}
          onClick={() => drill("spending", { label: "Spending" })} title="See these transactions" />
        {summary.saved !== 0 && (
          <Stat label="Saved & invested" value={money(summary.saved, { cents: false })} color="#34d399"
            onClick={() => drill("saving", { label: "Saved & invested" })} title="See these transactions"
            sub={summary.saving.map(s => `${s.category} ${money(s.saved, { cents: false })}`).join(" · ")} />
        )}
        <Stat label={summary.saved ? "Left over after saving" : "Left over"} value={money(summary.leftover, { cents: false })} color={summary.leftover >= 0 ? C.accent : C.loss}
          onClick={() => drill("flow", { label: "Money in and out (no transfers)" })} title="See everything except transfers" />
        <Stat label="Savings rate" value={summary.savingsRate == null ? "–" : `${summary.savingsRate}%`} color={summary.savingsRate >= 0 ? C.text : C.loss}
          sub={summary.income === 0 ? "No income recorded in this period" : null} />
      </div>

      {debts.length > 0 && <DebtPayments debts={debts} transactions={allTx} goToDebts={goToDebts} />}
      {allTx.length > 0 && <GoalsCard data={data} actions={actions} />}

      <div className="two-col" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.3fr) minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <Card title="Spending by category" right={<span style={{ fontSize: 12, color: C.muted }}>bar = spent · line = budget{scale !== 1 ? ` (monthly × ${scale.toFixed(1)})` : ""}</span>}>
          {summary.categories.length === 0 && <div style={{ color: C.muted, fontSize: 13 }}>No spending in this period.</div>}
          <div style={{ display: "grid", gap: 10 }}>
            {summary.categories.map(c => {
              const limit = budgetFor(c.category);
              const over = limit && c.spent > limit;
              return (
                <div key={c.category} style={link} title={`See ${c.category} transactions`} onClick={() => drill("spending", { label: c.category, categories: [c.category] })} className="drill-row">
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                    <span><span style={{ color: categoryColor(c.category) }}>●</span> {c.category}</span>
                    <span style={{ fontFamily: MONO, color: over ? C.loss : C.text }}>
                      {money(c.spent)}{limit ? <span style={{ color: C.muted }}> / {money(limit, { cents: false })}</span> : null}
                    </span>
                  </div>
                  <div style={{ position: "relative", height: 8, background: C.bg, borderRadius: 4 }}>
                    <div style={{ width: `${(c.spent / maxSpent) * 100}%`, height: "100%", borderRadius: 4, background: over ? C.loss : categoryColor(c.category) }} />
                    {limit ? <div style={{ position: "absolute", top: -3, bottom: -3, width: 2, background: C.text, left: `calc(${Math.min(100, (limit / maxSpent) * 100)}% - 1px)` }} /> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <div style={{ display: "grid", gap: 16 }}>
          <Card title="What stands out">
            {insights.length === 0 && <div style={{ color: C.muted, fontSize: 13 }}>Nothing unusual in this period.</div>}
            <div style={{ display: "grid", gap: 8 }}>
              {insights.map((ins, i) => (
                <div key={i} style={{ fontSize: 13, lineHeight: 1.5, paddingLeft: 10, borderLeft: `3px solid ${TONE[ins.tone]}` }}>{ins.text}</div>
              ))}
            </div>
          </Card>
          <Card title="AI coach" right={saved
            ? <span style={{ fontSize: 11, color: C.muted, display: "flex", gap: 8, alignItems: "center" }}>
                Saved {new Date(saved.at).toLocaleDateString()} · numbers unchanged, no charge
                <Button small kind="ghost" onClick={getAdvice} disabled={adviceState === "loading"} title="Uses 1 AI request">{adviceState === "loading" ? "Thinking…" : "Ask again"}</Button>
              </span>
            : <Button small kind="primary" onClick={getAdvice} disabled={adviceState === "loading"}>{adviceState === "loading" ? "Thinking…" : "Get suggestions (1 AI request)"}</Button>}>
            {saved && <div style={{ fontSize: 13, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{saved.text}</div>}
            {!saved && adviceState !== "error" && <div style={{ color: C.muted, fontSize: 13 }}>Claude reviews this period's totals (not your individual transactions) and suggests habit changes. The answer is saved, so you only pay again once your numbers change.</div>}
            {adviceState === "error" && <div style={{ fontSize: 13, color: C.loss }}>{advice}</div>}
          </Card>
        </div>
      </div>

      <div className="two-col" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.3fr) minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <Card title={period.ym ? "Last 6 months" : daysIn(period) <= 31 ? "By day" : daysIn(period) <= 120 ? "By week" : "By month"}>
          <div style={{ height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={trendData} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={C.border} vertical={false} />
                <XAxis dataKey="label" stroke={C.muted} fontSize={12} tickLine={false} />
                <YAxis stroke={C.muted} fontSize={12} tickLine={false} axisLine={false} tickFormatter={v => `$${v >= 1000 ? `${Math.round(v / 100) / 10}k` : v}`} />
                <Tooltip contentStyle={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8 }} formatter={v => money(v)} cursor={{ fill: "#ffffff08" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="income" name="Income" fill={C.accent} radius={[4, 4, 0, 0]} style={link}
                  onClick={b => { b = b.payload || b; onDrill?.({ start: b.start, end: b.end, accounts: accts, show: "income", label: "Income", periodLabel: `${fmtDay(b.start)} – ${fmtDay(b.end)}` }); }} />
                <Bar isAnimationActive={false} dataKey="spending" name="Spending" fill={C.blue} radius={[4, 4, 0, 0]} style={link}
                  onClick={b => { b = b.payload || b; onDrill?.({ start: b.start, end: b.end, accounts: accts, show: "spending", label: "Spending", periodLabel: `${fmtDay(b.start)} – ${fmtDay(b.end)}` }); }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Top places you spent" right={<span style={{ fontSize: 11, color: C.muted }}>click any row to see the transactions</span>}>
          <div style={{ display: "grid", gap: 8 }}>
            {summary.topMerchants.map(m => (
              <div key={m.merchant} className="drill-row" title={`See ${m.merchant} transactions`} onClick={() => drill("spending", { label: m.merchant, merchant: m.merchant })}
                style={{ display: "flex", justifyContent: "space-between", fontSize: 13, cursor: "pointer" }}>
                <span>{m.merchant} <span style={{ color: C.muted }}>×{m.count}</span></span>
                <span style={{ fontFamily: MONO }}>{money(m.spent)}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {recurring.length > 0 && (
        <Card title="Recurring charges" right={<span style={{ fontSize: 12, color: C.muted }}>~{money(recurring.reduce((s, r) => s + r.amount, 0))}/month</span>}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 10 }}>
            {recurring.map(r => (
              <div key={r.merchant} className="drill-row" title={`See every ${r.merchant} charge`} onClick={() => onDrill?.({ show: "spending", merchant: r.merchant, accounts: accts, label: r.merchant, periodLabel: "all dates" })}
                style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 12px", cursor: "pointer" }}>
                <div style={{ fontSize: 13, fontWeight: 600, display: "flex", justifyContent: "space-between", gap: 6 }}>{r.merchant}
                  <button title="Not a recurring bill: stop showing it here and on the calendar" onClick={ev => { ev.stopPropagation(); actions.setBillIgnore([...billIgnore, r.merchant]); }}
                    style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 12, padding: 0 }}>✕</button></div>
                <div style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>
                  <span style={{ fontFamily: MONO, color: C.text }}>{money(r.amount)}</span>{r.previous != null && <span title="Price changed since the charge before"> (was {money(r.previous)})</span>} · seen {r.months} months · last {r.lastDate}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}


// "▲ 12% vs previous period" — for spending, up is bad (red); for income, up is good
function change(now, before, upIsBad) {
  if (!before || before < 1) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return "Same as previous period";
  const bad = upIsBad ? pct > 0 : pct < 0;
  return <span style={{ color: bad ? C.loss : C.accent }}>{pct > 0 ? "▲" : "▼"} {Math.abs(pct)}% <span style={{ color: C.muted }}>vs previous period</span></span>;
}

// "Debt payments this month": one line per card / loan, soonest due first
function DebtPayments({ debts: saved, transactions, goToDebts }) {
  const debts = saved.map(d => liveDebt(d, transactions));
  const rows = debts.map(d => ({ d, info: paymentHistory(d, transactions, undefined, 6, debts) }))
    .sort((a, b) => a.info.current.due.localeCompare(b.info.current.due));
  const open = rows.filter(r => ["upcoming", "due-today", "missed", "partial"].includes(r.info.current.status) && r.info.hasDueDay).length;
  return (
    <Card title="Debt payments this month" right={
      <span style={{ fontSize: 12, color: C.muted, display: "flex", gap: 10, alignItems: "center" }}>
        {open ? `${open} still to pay` : "All caught up"}
        <Button small kind="ghost" onClick={goToDebts}>Debts tab →</Button>
      </span>}>
      <div style={{ display: "grid", gap: 8 }}>
        {rows.map(({ d, info }) => (
          <div key={d.id} className="row-grid" style={{ display: "grid", gridTemplateColumns: "1.3fr 90px 1.6fr 1.4fr", gap: 12, alignItems: "center", fontSize: 13 }}>
            <span>{d.name}</span>
            <PaymentDots history={info.history} />
            <CurrentStatus info={info} />
            <span style={{ fontSize: 11, textAlign: "right" }}><Freshness info={info} /></span>
          </div>
        ))}
      </div>
    </Card>
  );
}
