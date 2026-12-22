// ── Week ahead ───────────────────────────────────────────────────────────────
// Today + the next 6 days in one summary: bills and due dates (paid or not),
// paydays, what's still owed before the next payday, budgets close to their limit,
// this week's reading, bill-change alerts and how current your bank data is.
// Used by the Dashboard, the Monday calendar event and Claude (get_week_ahead).
import { calendarEvents, untilNextPayday, iso, parse } from "./calendar.js";
import { monthSummary } from "./report.js";
import { billAlerts, cancelledBills, dataThrough } from "./bills.js";
import { goalProgress } from "./goals.js";

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const money = n => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = s => parse(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

// debts should already be "live" (see liveDebt) so balances and payments are current
export function weekAhead({ debts = [], transactions = [], budgets = [], billNotes = [], billIgnore = [], paydayIgnore = [], reading = null, goals = [], today = new Date() } = {}) {
  const start = iso(today), end = iso(addDays(today, 6));
  const ignoreBills = [...billIgnore, ...cancelledBills(transactions, billNotes)];
  const base = { debts, transactions, today, ignorePayers: paydayIgnore, ignoreBills };
  const events = calendarEvents({ ...base, start, end, reading });
  const ahead = calendarEvents({ ...base, start, end: iso(addDays(today, 45)) });
  const beforePayday = untilNextPayday(ahead, today);

  const payments = events.filter(e => e.kind === "due" || e.kind === "bill");
  const paydays = events.filter(e => e.kind === "payday" && e.expected);
  const readingDays = events.filter(e => e.kind === "reading");
  const unpaid = payments.filter(e => e.kind === "bill" || ["upcoming", "due-today", "partial", "no-data", "missed"].includes(e.status));

  const ym = start.slice(0, 7);
  const spent = monthSummary(transactions, ym).categories;
  const budgetFlags = budgets.map(b => {
    const limit = Number(b.monthlyLimit) || 0;
    const s = spent.find(c => c.category === b.category)?.spent || 0;
    return { category: b.category, spent: s, limit, pct: limit ? Math.round((s / limit) * 100) : 0 };
  }).filter(b => b.limit > 0 && b.pct >= 85).sort((a, b) => b.pct - a.pct);

  const through = dataThrough(transactions);
  const staleDays = through ? Math.round((parse(start) - parse(through)) / 86400000) : null;
  const goalList = goals.filter(g => !g.doneAt).map(g => ({ goal: g, ...goalProgress(g, transactions, today) }));

  return {
    start, end, payments, unpaid, paydays, readingDays,
    owedThisWeek: Math.round(unpaid.reduce((s, e) => s + (e.kind === "due" && e.status === "partial" ? Math.max(0, (e.amount || 0) - (e.paid || 0)) : e.amount || 0), 0) * 100) / 100,
    beforePayday: { next: beforePayday.next, total: beforePayday.total, until: beforePayday.until },
    budgets: budgetFlags,
    alerts: billAlerts({ transactions, ignoreBills: billIgnore, notes: billNotes }),
    goals: goalList,
    dataThrough: through || null,
    stale: staleDays != null && staleDays > 7, staleDays,
  };
}

// Plain-text version (Monday calendar event, Claude)
export function weekText(w) {
  const L = [];
  L.push(`Week of ${day(w.start)} – ${day(w.end)}`);
  L.push("");
  if (w.unpaid.length) {
    L.push(`TO PAY (${money(w.owedThisWeek)}):`);
    for (const e of w.unpaid) L.push(`• ${day(e.date)}: ${e.title}${e.amount ? ` ${money(e.amount)}` : ""}${e.kind === "due" && e.status === "partial" ? " (partly paid)" : ""}`);
  } else L.push("TO PAY: nothing due this week.");
  const paid = w.payments.filter(e => e.kind === "due" && ["paid", "late"].includes(e.status));
  if (paid.length) L.push(`Already paid: ${paid.map(e => e.title.replace(/ due$/, "")).join(", ")}.`);
  L.push("");
  if (w.paydays.length) L.push(`PAYDAY: ${w.paydays.map(e => `${day(e.date)} ~${money(Math.round(e.amount || 0))}`).join(", ")}`);
  if (w.beforePayday.next) L.push(`Still to pay before your next payday (${day(w.beforePayday.next.date)}): ${money(w.beforePayday.total)}`);
  if (w.budgets.length) { L.push(""); L.push("BUDGETS TO WATCH:"); for (const b of w.budgets) L.push(`• ${b.category}: ${money(b.spent)} of ${money(b.limit)} (${b.pct}%)`); }
  const alerts = w.alerts.filter(a => a.kind !== "down");
  if (alerts.length) { L.push(""); L.push("BILL CHANGES:"); for (const a of alerts) L.push(`• ${a.text}`); }
  const read = w.readingDays.filter(e => !e.review);
  if (read.length) {
    L.push(""); L.push(`READING (${read.length} day${read.length === 1 ? "" : "s"}${w.readingDays.some(e => e.review) ? " + Sunday review" : ""}):`);
    for (const e of read) L.push(`• ${day(e.date)}: ${e.full || e.title}${e.done ? " ✓" : ""}`);
  }
  if (w.goals.length) { L.push(""); L.push("SAVINGS GOALS:"); for (const g of w.goals) L.push(`• ${g.goal.name}: ${money(g.saved)} of ${money(g.goal.target)} (${g.pct}%)${g.perMonth ? `, ${money(g.perMonth)}/month to stay on track` : ""}`); }
  if (w.stale) { L.push(""); L.push(`Note: your bank data only runs through ${day(w.dataThrough)}. Import new statements so paid/not paid is accurate.`); }
  return L.join("\n");
}

// The calendar event: Monday 8:00 AM (today if it's Monday, otherwise next Monday)
export function weekEvent(w, today = new Date(), text = weekText(w)) {
  const d = parse(iso(today));
  const monday = addDays(d, (8 - d.getDay()) % 7);
  return { id: `week-${iso(monday)}`, date: iso(monday), kind: "week", time: "08:00", minutes: 15,
    title: `Week ahead: ${w.unpaid.length ? `${money(w.owedThisWeek)} to pay` : "nothing due"}`, full: text };
}
