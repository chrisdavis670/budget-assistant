// Dashboard cards: "This week" (bills, paydays, budgets, reading, bill changes) and "Savings goals"
import { useMemo, useState } from "react";
import { C, MONO, Card, Button, Field, inputStyle, money, ask } from "./ui.jsx";
import { weekAhead } from "../lib/week.js";
import { noteFor } from "../lib/bills.js";
import { goalProgress, STATUS_WORDS } from "../lib/goals.js";
import { liveDebt } from "../lib/debtinfo.js";
import { categoryList } from "../lib/categorize.js";
import { parse } from "../lib/calendar.js";

const day = s => parse(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const TONE = { get warn() { return C.yellow; }, get good() { return C.accent; }, get info() { return C.blue; } };
const row = { display: "flex", gap: 10, alignItems: "baseline", fontSize: 13, padding: "3px 0" };
const head = { fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 0.6, margin: "10px 0 4px" };

export function WeekCard({ data, actions, goToCalendar, goToReading, onImport }) {
  const today = new Date();
  const w = useMemo(() => weekAhead({
    debts: data.debts.map(d => liveDebt(d, data.transactions)), transactions: data.transactions, budgets: data.budgets,
    billNotes: data.billNotes || [], billIgnore: data.billIgnore || [], paydayIgnore: data.paydayIgnore || [], goals: [],
    reading: { plans: data.readingPlans || [], books: data.readingBooks || [], log: data.readingLog || [] }, today,
  }), [data.debts, data.transactions, data.budgets, data.billNotes, data.billIgnore, data.paydayIgnore, data.readingPlans, data.readingBooks, data.readingLog]); // eslint-disable-line react-hooks/exhaustive-deps
  const isMonday = today.getDay() === 1;
  const answer = (a, kind) => actions.saveBillNote(noteFor(a, kind));
  const paid = w.payments.filter(e => e.kind === "due" && ["paid", "late"].includes(e.status));
  const reads = w.readingDays.filter(e => !e.review);
  const nothing = !w.unpaid.length && !paid.length && !w.paydays.length && !w.budgets.length && !w.alerts.length && !reads.length;

  return (
    <Card collapse="week" defaultOpen title={isMonday ? "🗓️ Your week ahead" : "This week"}
      style={isMonday ? { borderColor: C.accent + "88" } : undefined}
      right={<span style={{ fontSize: 12, color: C.muted }}>{day(w.start)} – {day(w.end)}</span>}>
      {w.stale && (
        <div style={{ fontSize: 12, color: C.yellow, marginBottom: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 200 }}>Your bank data only runs through {day(w.dataThrough)}, so "paid / not paid" may be out of date.</span>
          {onImport && <Button small onClick={onImport}>Import statements</Button>}
        </div>
      )}
      {nothing && <div style={{ fontSize: 13, color: C.muted }}>Nothing due, no paydays and no reading this week.</div>}

      {(w.unpaid.length > 0 || paid.length > 0) && <div style={head}>To pay {w.unpaid.length ? `· ${money(w.owedThisWeek)}` : ""}</div>}
      {w.unpaid.map(e => (
        <div key={e.id} style={row}>
          <span style={{ width: 92, color: C.muted, fontFamily: MONO, fontSize: 12, flexShrink: 0 }}>{day(e.date)}</span>
          <span style={{ flex: 1, minWidth: 0 }}>{e.kind === "bill" ? "🔁 " : "💳 "}{e.title}{e.kind === "due" && e.status === "partial" ? " · partly paid" : ""}</span>
          <span style={{ fontFamily: MONO }}>{e.amount ? money(e.amount) : ""}</span>
        </div>
      ))}
      {paid.length > 0 && <div style={{ ...row, color: C.accent }}>✓ Already paid: {paid.map(e => e.title.replace(/ due$/, "")).join(", ")}</div>}

      {(w.paydays.length > 0 || w.beforePayday.next) && <div style={head}>Money in</div>}
      {w.paydays.map(e => (
        <div key={e.id} style={row}>
          <span style={{ width: 92, color: C.muted, fontFamily: MONO, fontSize: 12, flexShrink: 0 }}>{day(e.date)}</span>
          <span style={{ flex: 1 }}>💵 {e.title.replace(/^Payday: /, "")}</span>
          <span style={{ fontFamily: MONO, color: C.accent }}>~{money(Math.round(e.amount || 0), { cents: false })}</span>
        </div>
      ))}
      {w.beforePayday.next && <div style={{ ...row, color: C.muted }}>Still to pay before your next payday ({day(w.beforePayday.next.date)}): <b style={{ color: C.text, fontFamily: MONO }}>{money(w.beforePayday.total)}</b></div>}

      {w.budgets.length > 0 && <div style={head}>Budgets to watch</div>}
      {w.budgets.map(b => (
        <div key={b.category} style={row}>
          <span style={{ flex: 1 }}>{b.category}</span>
          <span style={{ fontFamily: MONO, color: b.pct > 100 ? C.loss : C.yellow }}>{money(b.spent, { cents: false })} of {money(b.limit, { cents: false })} · {b.pct}%</span>
        </div>
      ))}

      {w.alerts.length > 0 && <div style={head}>Bill changes</div>}
      {w.alerts.map(a => (
        <div key={a.id} style={{ borderLeft: `3px solid ${TONE[a.tone]}`, padding: "6px 10px", margin: "6px 0", background: "var(--panel2, transparent)", borderRadius: 4 }}>
          <div style={{ fontSize: 13, lineHeight: 1.5 }}>{a.text}</div>
          <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
            {a.kind === "missing" && <>
              <Button small onClick={() => answer(a, "cancelled")}>Yes, I cancelled it</Button>
              <Button small kind="ghost" onClick={() => answer(a, "active")}>Still active</Button>
            </>}
            {(a.kind === "up" || a.kind === "down") && <Button small onClick={() => answer(a, "price")}>{a.kind === "up" ? "That's the new price" : "Got it"}</Button>}
            {a.kind === "new" && <>
              <Button small onClick={() => answer(a, "active")}>Yes, that's mine</Button>
              <Button small kind="ghost" onClick={async () => { if (await ask(`Stop treating ${a.merchant} as a recurring bill?`, { ok: "Not a bill" })) actions.setBillIgnore([...(data.billIgnore || []), a.merchant]); }}>Not a recurring bill</Button>
            </>}
          </div>
        </div>
      ))}

      {reads.length > 0 && <div style={head}>Reading</div>}
      {reads.map(e => (
        <div key={e.id} style={{ ...row, cursor: goToReading ? "pointer" : undefined }} onClick={goToReading}>
          <span style={{ width: 92, color: C.muted, fontFamily: MONO, fontSize: 12, flexShrink: 0 }}>{day(e.date)}</span>
          <span style={{ flex: 1, minWidth: 0, color: e.done ? C.muted : C.text }}>{e.done ? "✓ " : "📖 "}{e.full || e.title}</span>
        </div>
      ))}
      {w.readingDays.some(e => e.review) && <div style={{ ...row, color: C.muted }}>🗒️ Sunday: 10-minute weekly review</div>}

      {goToCalendar && <div style={{ marginTop: 10 }}><Button small kind="ghost" style={{ color: C.accent, padding: 0 }} onClick={goToCalendar}>See the calendar →</Button></div>}
    </Card>
  );
}

// ── Savings goals ────────────────────────────────────────────────────────────
const blank = { name: "", target: "", targetDate: "", sourceType: "category", source: "", startDate: "", startingAmount: "" };

export function GoalsCard({ data, actions }) {
  const goals = (data.savingsGoals || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0));
  const [form, setForm] = useState(null);
  const today = new Date();
  const savingCats = useMemo(() => categoryList(data.categories).filter(c => /sav|invest|emergency|fund/i.test(c)), [data.categories]);
  const allCats = useMemo(() => categoryList(data.categories), [data.categories]);
  const accounts = useMemo(() => [...new Set(data.transactions.map(t => t.account).filter(Boolean))].sort(), [data.transactions]);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const save = () => {
    const g = { ...form, target: Number(form.target) || 0, startingAmount: Number(form.startingAmount) || 0, source: form.sourceType === "manual" ? "" : form.source };
    if (!g.name || !g.target) return;
    if (!g.id && !g.startDate && g.sourceType !== "manual") g.startDate = new Date().toISOString().slice(0, 10);
    actions.saveGoal(g); setForm(null);
  };

  return (
    <Card collapse="goals" defaultOpen title="Savings goals"
      right={!form && <Button small kind={goals.length ? "ghost" : "primary"} onClick={() => setForm({ ...blank, source: savingCats[0] || "" })}>+ New goal</Button>}>
      {!goals.length && !form && <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>Set a target (an emergency fund, a trip, a down payment) and watch it fill up. Link it to your savings category or account and it counts your transfers automatically.</div>}
      <div style={{ display: "grid", gap: 14 }}>
        {goals.map(g => {
          const p = goalProgress(g, data.transactions, today);
          return (
            <div key={g.id} style={{ display: "grid", gap: 6 }}>
              <div className="no-wrap" style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <b style={{ flex: 1, minWidth: 0, fontSize: 14 }}>{g.name}</b>
                <span style={{ fontFamily: MONO, fontSize: 13 }}>{money(p.saved, { cents: false })} <span style={{ color: C.muted }}>of {money(g.target, { cents: false })}</span></span>
              </div>
              <div style={{ height: 8, background: C.border, borderRadius: 4, overflow: "hidden" }}>
                <div style={{ width: `${p.pct}%`, height: "100%", background: p.status === "behind" ? C.yellow : C.accent, borderRadius: 4 }} />
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 12, color: C.muted, alignItems: "center" }}>
                <span>{p.pct}%</span>
                {g.targetDate && p.status !== "done" && <span>· by {parse(g.targetDate).toLocaleDateString("en-US", { month: "short", year: "numeric" })}: {money(p.perMonth)}/month needed</span>}
                {g.sourceType !== "manual" && p.recentMonthly > 0 && <span>· lately ~{money(p.recentMonthly, { cents: false })}/month</span>}
                {STATUS_WORDS[p.status] && <span style={{ color: p.status === "behind" ? C.yellow : C.accent }}>· {STATUS_WORDS[p.status]}</span>}
                <span style={{ flex: 1 }} />
                <Button small kind="ghost" onClick={() => setForm({ ...g })}>Edit</Button>
              </div>
            </div>
          );
        })}
      </div>
      {form && (
        <div style={{ marginTop: goals.length ? 14 : 0, display: "grid", gap: 10, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12 }}>
          <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10 }}>
            <Field label="Goal"><input style={inputStyle} placeholder="Emergency fund" value={form.name} onChange={e => set("name", e.target.value)} /></Field>
            <Field label="Target ($)"><input style={inputStyle} type="number" min="0" value={form.target} onChange={e => set("target", e.target.value)} /></Field>
            <Field label="By (optional)"><input style={inputStyle} type="month" value={(form.targetDate || "").slice(0, 7)} onChange={e => set("targetDate", e.target.value ? `${e.target.value}-28` : "")} /></Field>
          </div>
          <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 2fr 1fr", gap: 10 }}>
            <Field label="Count money from">
              <select style={inputStyle} value={form.sourceType} onChange={e => set("sourceType", e.target.value)}>
                <option value="category">A category</option>
                <option value="account">An account</option>
                <option value="manual">I'll update it myself</option>
              </select>
            </Field>
            {form.sourceType === "category" && <Field label="Category (transfers into it count)">
              <select style={inputStyle} value={form.source} onChange={e => set("source", e.target.value)}>
                <option value="">Choose…</option>
                {[...savingCats, ...allCats.filter(c => !savingCats.includes(c))].map(c => <option key={c}>{c}</option>)}
              </select></Field>}
            {form.sourceType === "account" && <Field label="Account (its deposits and withdrawals count)">
              <select style={inputStyle} value={form.source} onChange={e => set("source", e.target.value)}>
                <option value="">Choose…</option>
                {accounts.map(a => <option key={a}>{a}</option>)}
              </select></Field>}
            {form.sourceType === "manual" && <div />}
            <Field label={form.sourceType === "manual" ? "Saved so far ($)" : "Already saved ($)"}><input style={inputStyle} type="number" value={form.startingAmount} onChange={e => set("startingAmount", e.target.value)} /></Field>
          </div>
          {form.sourceType !== "manual" && <div style={{ fontSize: 12, color: C.muted }}>Counts money from {form.startDate ? form.startDate : "today"} on, plus what's already saved.</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button kind="primary" disabled={!form.name || !Number(form.target) || (form.sourceType !== "manual" && !form.source)} onClick={save}>{form.id ? "Save" : "Add goal"}</Button>
            <Button kind="ghost" onClick={() => setForm(null)}>Cancel</Button>
            {form.id && <Button kind="ghost" style={{ color: C.loss, marginLeft: "auto" }} onClick={async () => { if (await ask(`Delete the goal "${form.name}"?`, { ok: "Delete", danger: true })) { actions.deleteGoal(form.id); setForm(null); } }}>Delete</Button>}
          </div>
        </div>
      )}
    </Card>
  );
}
