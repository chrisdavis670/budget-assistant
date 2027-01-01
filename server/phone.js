// ── Budget Assistant phone server ────────────────────────────────────────────
// Runs in your own Supabase project as an Edge Function named "budget".
//   POST /budget/mcp                 → Claude (iPhone, Apple Watch, web) asks questions
//   GET  /budget/calendar/<key>.ics  → your private calendar link for the iPhone
//   GET  /budget/health              → "is it running?" check from the desktop app
//   POST /budget/recover             → forgot password: email + recovery code → new password
// It only reads. It uses the same math as the desktop app (bundled in), and the
// keys you create in the app (Settings → Phone access) decide who can read.
//
// Built into supabase/functions/budget/index.ts by `npm run build:phone`.

import { TABLES } from "../src/lib/supabase.js";
import { setCustomCategoryKinds, categoryKind, categoryList, merchantKey } from "../src/lib/categorize.js";
import { resolvePeriod, rangeSummary, previousPeriods, budgetScale, daysIn, fmtDay, PRESETS } from "../src/lib/periods.js";
import { calendarEvents, untilNextPayday, findPaydays } from "../src/lib/calendar.js";
import { liveDebt, kindLabel, entered } from "../src/lib/debtinfo.js";
import { paymentHistory, STATUS_TEXT } from "../src/lib/payments.js";
import { simulatePayoff, addMonths } from "../src/lib/debt.js";
import { isPaid } from "../src/lib/eventtext.js";
import { toICS } from "../src/lib/ics.js";
import * as RD from "../src/lib/reading.js";
import { codeMatches } from "../src/lib/recovery.js";
import { weekAhead, weekText, weekEvent } from "../src/lib/week.js";
import { goalProgress, STATUS_WORDS } from "../src/lib/goals.js";
import { cancelledBills } from "../src/lib/bills.js";

export const VERSION = "1.3.0";
const env = name => (globalThis.Deno ? Deno.env.get(name) : globalThis.process?.env?.[name]) || "";

// ── Database (your Supabase project, read-only use) ──────────────────────────
function dbKey() {
  try { const keys = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}"); if (keys.default) return keys.default; } catch {}
  return env("SUPABASE_SERVICE_ROLE_KEY");
}
async function db(path, { from, fetchImpl = fetch } = {}) {
  const key = dbKey();
  const headers = { apikey: key, Accept: "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`; // older service_role keys
  if (from != null) headers.Range = `${from}-${from + 999}`;
  const res = await fetchImpl(`${env("SUPABASE_URL").replace(/\/+$/, "")}/rest/v1/${path}`, { headers });
  if (!res.ok) throw new Error(`Database: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
// Writes (only reading progress: checked-off days, recaps, book summaries)
async function dbWrite(path, { method = "POST", body, fetchImpl = fetch, prefer = "resolution=merge-duplicates,return=minimal" } = {}) {
  const key = dbKey();
  const headers = { apikey: key, "Content-Type": "application/json", Prefer: prefer };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const res = await fetchImpl(`${env("SUPABASE_URL").replace(/\/+$/, "")}/rest/v1/${path}`, { method, headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Database: ${res.status} ${(await res.text()).slice(0, 200)}`);
}
async function allRows(table, userId, opts) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await db(`${table}?select=*&user_id=eq.${encodeURIComponent(userId)}&order=id`, { ...opts, from });
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
async function findOwner(column, key, opts) {
  if (!key || key.length < 20) return null;
  const rows = await db(`app_prefs?select=user_id,prefs&${column}=eq.${encodeURIComponent(key)}`, opts);
  return rows[0] || null;
}
export async function loadData(owner, opts) {
  const uid = owner.user_id;
  const optional = t => allRows(t, uid, opts).catch(() => []); // reading tables may not exist yet
  const [transactions, debts, budgets, categories, readingBooks, readingPlans, readingLog, savingsGoals, billNotes] = await Promise.all([
    allRows("transactions", uid, opts), allRows("debts", uid, opts), allRows("budgets", uid, opts), allRows("custom_categories", uid, opts),
    optional("reading_books"), optional("reading_plans"), optional("reading_log"), optional("savings_goals"), optional("bill_notes"),
  ]);
  return {
    transactions: transactions.map(TABLES.transactions.fromRow),
    debts: debts.map(TABLES.debts.fromRow),
    budgets: budgets.map(TABLES.budgets.fromRow),
    categories: categories.map(TABLES.categories.fromRow),
    readingBooks: readingBooks.map(TABLES.readingBooks.fromRow),
    readingPlans: readingPlans.map(TABLES.readingPlans.fromRow),
    readingLog: readingLog.map(TABLES.readingLog.fromRow),
    savingsGoals: savingsGoals.map(TABLES.savingsGoals.fromRow),
    billNotes: billNotes.map(TABLES.billNotes.fromRow),
    userId: uid,
    prefs: owner.prefs || {},
  };
}

// "Today" where you live, not where the server is
export function todayIn(tz) {
  try {
    const s = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d);
  } catch { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
}
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const $ = (n, cents = true) => `${n < 0 ? "-" : ""}$${Math.abs(Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`;
const r2 = n => Math.round(n * 100) / 100;

// ── Calendar ─────────────────────────────────────────────────────────────────
export function calendarFor(data, today) {
  const p = data.prefs, kinds = { due: true, closing: true, payday: true, bill: true, reading: true, week: true, ...(p.kinds || {}) };
  const debts = data.debts.map(d => liveDebt(d, data.transactions));
  const ignoreBills = [...(p.billIgnore || []), ...cancelledBills(data.transactions, data.billNotes || [])];
  const events = calendarEvents({ debts, transactions: data.transactions, start: iso(addDays(today, -62)), end: iso(addDays(today, 185)), today, ignorePayers: p.paydayIgnore || [], ignoreBills,
    reading: { plans: data.readingPlans || [], books: data.readingBooks || [], log: data.readingLog || [] } });
  // Monday 8 AM "Week ahead" (today if it's Monday, otherwise the coming Monday)
  if (kinds.week !== false) {
    const monday = addDays(today, (8 - today.getDay()) % 7);
    events.push(weekEvent(weekFor(data, monday), monday));
  }
  return events.filter(e => kinds[e.kind] !== false && !(e.kind === "payday" && !e.expected) && !(p.hidePaid && e.kind === "due" && isPaid(e)));
}
export function weekFor(data, today) {
  const p = data.prefs;
  return weekAhead({ debts: data.debts.map(d => liveDebt(d, data.transactions)), transactions: data.transactions, budgets: data.budgets, billNotes: data.billNotes || [],
    billIgnore: p.billIgnore || [], paydayIgnore: p.paydayIgnore || [], goals: data.savingsGoals || [],
    reading: { plans: data.readingPlans || [], books: data.readingBooks || [], log: data.readingLog || [] }, today });
}

// ── What Claude can ask ──────────────────────────────────────────────────────
const PERIOD_HELP = `"this-month" (default), "last-month", "last-7", "last-30", "last-90", "this-quarter", "last-quarter", "ytd", "last-year", "last-12m", "all", a month like "2026-11", or give start/end dates (YYYY-MM-DD)`;
export const TOOLS = [
  {
    name: "get_overview",
    description: "Money summary for a period: income, spending, saved/invested, what's left over, spending by category with budgets, and the change vs the previous period. Use for questions like 'how am I doing this month', 'how much did I spend last month', 'am I over budget'.",
    inputSchema: { type: "object", properties: {
      period: { type: "string", description: `Period: ${PERIOD_HELP}` },
      start: { type: "string", description: "Custom start date YYYY-MM-DD (with end)" }, end: { type: "string", description: "Custom end date YYYY-MM-DD" },
      account: { type: "string", description: "Only this account (name as in the app). Optional." },
    } },
  },
  {
    name: "get_upcoming",
    description: "What's coming up: debt due dates (with paid / not paid), card statement closing dates, expected paydays and recurring bills, plus how much is still due before the next payday. Use for 'what's due this week', 'when do I get paid', 'what bills are coming'.",
    inputSchema: { type: "object", properties: { days: { type: "number", description: "How many days ahead (default 14, max 90)" } } },
  },
  {
    name: "get_week_ahead",
    description: "The week ahead in one summary: bills and due dates for today + the next 6 days (paid or not), paydays, what's still owed before the next payday, budgets close to their limit, bill changes (price went up, new recurring charges, bills that didn't show up), this week's reading and savings goals. Use for 'what does my week look like', 'weekly briefing', 'anything I should know this week'.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_savings_goals",
    description: "Savings goals: each goal's target, amount saved so far, percent, target date, how much per month is needed to stay on track, and whether it's on track.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_debts",
    description: "All debts (credit cards, loans): current balance, APR, monthly payment, due day, whether this month's payment is made, credit used, and the payoff plan (which to pay first, when each is paid off, total interest).",
    inputSchema: { type: "object", properties: { strategy: { type: "string", enum: ["avalanche", "snowball"], description: "avalanche = highest interest first (default), snowball = smallest balance first" }, extra: { type: "number", description: "Extra $ per month on top of minimums (default: the amount set in the app)" } } },
  },
  {
    name: "get_budget_status",
    description: "Monthly budgets: limit, spent so far, what's left, and how much per day is left to stay on budget this month.",
    inputSchema: { type: "object", properties: { month: { type: "string", description: "YYYY-MM (default: this month)" } } },
  },
  {
    name: "search_transactions",
    description: "Find transactions by store/description text, category, account, type and date range. Returns matching rows (newest first) and totals. Use for 'how much did I spend at Target', 'show my Uber trips last month', 'did my paycheck come in'.",
    inputSchema: { type: "object", properties: {
      query: { type: "string", description: "Text to look for in the description (case-insensitive)" },
      category: { type: "string", description: "Category name, e.g. Dining" }, account: { type: "string", description: "Account name" },
      type: { type: "string", enum: ["all", "spending", "income", "money_in", "money_out"], description: "Default all" },
      period: { type: "string", description: `Period: ${PERIOD_HELP}. Default: all time` },
      start: { type: "string" }, end: { type: "string" },
      limit: { type: "number", description: "Max rows (default 25, max 100)" },
    } },
  },
  {
    name: "get_reading_today",
    description: "The user's reading plan for a day: which book and pages to read (and the page to reach), side reading, whether it's checked off, and whether they're behind or ahead. On Sundays it's the weekly review: it returns the week's 3-line recaps and asks which idea they'll apply this week. Use for 'what do I read today', 'am I behind on reading'.",
    inputSchema: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD (default today)" } } },
  },
  {
    name: "log_reading",
    description: "Check off a reading day and save the 3-line recap (the idea, why it matters, how they'll use it in trading or business). Use when the user says they finished/did their reading, including reading before the plan starts, reading ahead, or catching up on a Sunday. If they didn't say what page they reached, assume they read the full day's assignment. Ask for the recap if they haven't given one (it's how they remember what they read), but still log it if they'd rather not. On Sundays, pass `apply_idea` with the idea they'll use this week (and page_reached too if they also read). When they're ahead of plan, the rest of the plan is spread again automatically so it still ends on time with fewer pages a day. Changes only the reading log (and re-spreads the plan's remaining days).",
    inputSchema: { type: "object", properties: {
      date: { type: "string", description: "YYYY-MM-DD (default today)" },
      page_reached: { type: "number", description: "Printed page they reached in the main book (default: today's target page)" },
      book: { type: "string", description: "Main book title if not today's book" },
      side_reading_done: { type: "boolean", description: "Did they do today's side reading too (default true when there is some)" },
      side_book: { type: "string", description: "Side book title, when logging side reading on a day without a side assignment (e.g. before the plan starts)" },
      side_page_reached: { type: "number", description: "Printed page reached in the side book (with side_book)" },
      idea: { type: "string" }, why: { type: "string", description: "Why it matters" }, use: { type: "string", description: "How they'll use it in trading or business" },
      recap: { type: "string", description: "Free-text recap, if not split into idea/why/use (lines are split in order)" },
      apply_idea: { type: "string", description: "Sunday review: the idea they'll apply this week" },
      side_idea: { type: "string", description: "Optional one line for the side book: one idea worth keeping" },
      daily_done: { type: "boolean", description: "They read today's entry of their daily book (e.g. a 365-day devotional). Default true when they say they did it." },
      daily_note: { type: "string", description: "Optional one line for the daily book: what stuck with them today" },
      only_daily: { type: "boolean", description: "true when they ONLY did the daily book (don't check off the main reading)" },
      done: { type: "boolean", description: "Default true. false = un-check the day" },
    } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "get_reading_recaps",
    description: "The user's saved 3-line recaps, newest first: for the last N days (default 7, for the Sunday review) or for one book. Also returns their 1-page book summaries.",
    inputSchema: { type: "object", properties: { days: { type: "number" }, book: { type: "string", description: "Only this book (title or part of it)" } } },
  },
  {
    name: "get_reading_plan",
    description: "The reading plan for a year: books in order with page counts, dates and progress, the daily pace (pages per day, Mon–Sat), the reminder time, and books in the library not planned yet.",
    inputSchema: { type: "object", properties: { year: { type: "number" } } },
  },
  {
    name: "list_finished_books",
    description: "The books the user has finished, newest first: finish date, when they started, how many days it took, how many recaps they saved, and whether they wrote their 1-page summary. Use for 'what books have I finished', 'how many books did I read this year'.",
    inputSchema: { type: "object", properties: { year: { type: "number", description: "Only books finished in this year" } } },
  },
  {
    name: "save_book_summary",
    description: "Save the user's 1-page summary for a book they finished (their top 5 ideas in their own words). Changes only that book's summary.",
    inputSchema: { type: "object", properties: { book: { type: "string" }, summary: { type: "string" } }, required: ["book", "summary"] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "list_categories_and_accounts",
    description: "The category names and account names in the app, and the date range of the imported data. Use when unsure what names to pass to the other tools.",
    inputSchema: { type: "object", properties: {} },
  },
];

function periodFrom(args, data, today, fallback = "this-month") {
  if (args.start && args.end) return resolvePeriod({ key: "custom", start: args.start, end: args.end }, data.transactions, today);
  const p = String(args.period || fallback).trim().toLowerCase();
  if (/^\d{4}-\d{2}$/.test(p)) return resolvePeriod({ key: "month", ym: p }, data.transactions, today);
  const key = PRESETS.some(x => x.key === p) ? p : { "this month": "this-month", "last month": "last-month", "last 30 days": "last-30", "year to date": "ytd" }[p] || fallback;
  return resolvePeriod({ key }, data.transactions, today);
}
const forAccount = (txs, account) => !account ? txs : txs.filter(t => String(t.account).toLowerCase() === String(account).toLowerCase() || String(t.account).toLowerCase().includes(String(account).toLowerCase()));

export function runTool(name, args = {}, data, today) {
  setCustomCategoryKinds(data.categories);
  const tx = data.transactions;
  const dataThrough = tx.map(t => t.date).sort().at(-1) || null;
  const note = dataThrough ? `Imported data runs through ${fmtDay(dataThrough)}.` : "No transactions imported yet.";

  if (name === "get_overview") {
    const period = periodFrom(args, data, today);
    const txs = forAccount(tx, args.account);
    const s = rangeSummary(txs, period);
    const prev = rangeSummary(txs, previousPeriods(period, 1)[0]);
    const scale = budgetScale(period);
    const budgetOf = c => { const b = data.budgets.find(x => x.category === c); return b ? r2(b.monthlyLimit * scale) : null; };
    const cats = s.categories.slice(0, 12).map(c => ({ category: c.category, spent: c.spent, budget: budgetOf(c.category) }));
    const lines = [
      `${period.label} (${fmtDay(period.start)} – ${fmtDay(period.end)})${args.account ? ` · ${args.account}` : ""}`,
      `Income ${$(s.income)} · Spending ${$(s.spending)}${s.saved ? ` · Saved/invested ${$(s.saved)}` : ""} · Left over ${$(s.leftover)}${s.savingsRate != null ? ` · Savings rate ${s.savingsRate}%` : ""}`,
      `Previous period: income ${$(prev.income)}, spending ${$(prev.spending)}.`,
      "Spending by category:",
      ...cats.map(c => `- ${c.category}: ${$(c.spent)}${c.budget ? ` of ${$(c.budget, false)} budget${c.spent > c.budget ? " (OVER)" : ""}` : ""}`),
      ...(s.topMerchants.length ? ["Top places: " + s.topMerchants.slice(0, 5).map(m => `${m.merchant} ${$(m.spent)}`).join(", ")] : []),
      ...(s.uncategorized ? [`${s.uncategorized} transaction(s) still Uncategorized.`] : []),
      note,
    ];
    return { text: lines.join("\n"), data: { period, income: s.income, spending: s.spending, saved: s.saved, leftover: s.leftover, savingsRate: s.savingsRate, previous: { income: prev.income, spending: prev.spending }, categories: cats, topMerchants: s.topMerchants.slice(0, 8), dataThrough } };
  }

  if (name === "get_week_ahead") {
    const w = weekFor(data, today);
    return { text: weekText(w), data: { start: w.start, end: w.end, owedThisWeek: w.owedThisWeek, unpaid: w.unpaid.map(e => ({ date: e.date, title: e.title, amount: e.amount, status: e.status })), paydays: w.paydays.map(e => ({ date: e.date, amount: e.amount })), beforePayday: w.beforePayday.total, budgets: w.budgets, alerts: w.alerts.map(a => ({ kind: a.kind, merchant: a.merchant, amount: a.amount, usual: a.usual, text: a.text })), dataThrough: w.dataThrough } };
  }

  if (name === "get_savings_goals") {
    const goals = (data.savingsGoals || []).filter(g => !g.doneAt).sort((a, b) => a.position - b.position);
    if (!goals.length) return { text: "No savings goals set up yet. They're added on the Dashboard in the Budget Assistant app.", data: { goals: [] } };
    const rows = goals.map(g => ({ g, p: goalProgress(g, tx, today) }));
    const lines = rows.map(({ g, p }) => `- ${g.name}: ${$(p.saved)} of ${$(g.target)} (${p.pct}%)${g.targetDate ? ` · target ${fmtDay(g.targetDate)}` : ""}${p.perMonth ? ` · ${$(p.perMonth)}/month needed` : ""}${p.recentMonthly ? ` · lately about ${$(p.recentMonthly)}/month` : ""}${STATUS_WORDS[p.status] ? ` · ${STATUS_WORDS[p.status]}` : ""}`);
    return { text: ["Savings goals:", ...lines, note].join("\n"), data: { goals: rows.map(({ g, p }) => ({ name: g.name, target: g.target, targetDate: g.targetDate || null, ...p })) } };
  }

  if (name === "get_upcoming") {
    const days = Math.min(90, Math.max(1, Number(args.days) || 14));
    const debts = data.debts.map(d => liveDebt(d, tx));
    const p = data.prefs;
    const evs = calendarEvents({ debts, transactions: tx, start: iso(today), end: iso(addDays(today, Math.max(days, 45))), today, ignorePayers: p.paydayIgnore || [], ignoreBills: [...(p.billIgnore || []), ...cancelledBills(tx, data.billNotes || [])] })
      .filter(e => !(e.kind === "payday" && !e.expected));
    const soon = untilNextPayday(evs, today);
    const list = evs.filter(e => e.date <= iso(addDays(today, days)));
    const what = e => e.kind === "due" ? `${e.title}${e.amount ? ` ${$(e.amount)}` : ""} — ${STATUS_TEXT[e.status] || e.status}${e.paidOn ? ` (paid ${$(e.paid)} on ${fmtDay(e.paidOn, false)})` : ""}`
      : e.kind === "closing" ? e.title : e.kind === "payday" ? `${e.title} ~${$(e.amount, false)} (expected)` : `${e.title} ~${$(e.amount)} (recurring bill)`;
    const lines = [
      `Next ${days} days (from ${fmtDay(iso(today))}):`,
      ...(list.length ? list.map(e => `- ${fmtDay(e.date, false)}: ${what(e)}`) : ["- Nothing scheduled."]),
      soon.next ? `Next payday: ${fmtDay(soon.next.date, false)} (~${$(soon.next.amount, false)}). Still to pay before then: ${$(soon.total)}.` : `No regular paycheck detected. Still to pay in the next 2 weeks: ${$(soon.total)}.`,
      note,
    ];
    return { text: lines.join("\n"), data: { events: list.map(e => ({ date: e.date, kind: e.kind, title: e.title, amount: e.amount, status: e.status })), nextPayday: soon.next?.date || null, dueBeforeNextPayday: soon.total } };
  }

  if (name === "get_debts") {
    const debts = data.debts.map(d => liveDebt(d, tx));
    const strategy = args.strategy === "snowball" ? "snowball" : "avalanche";
    const extra = args.extra != null ? Number(args.extra) || 0 : Number(data.prefs.extraPayment ?? 100) || 0;
    const plan = simulatePayoff(debts.filter(d => !d.excludeFromPlan), extra, strategy);
    const now = today;
    const rows = debts.map(d => {
      const h = paymentHistory(d, tx, today, 6, debts);
      const p = plan.debts.find(x => x.id === d.id);
      const limit = Number(d.creditLimit) || 0;
      return { name: d.name, type: kindLabel(d.kind), balance: entered(d.balance) ? Number(d.balance) : null, estimated: !!d.estimated, apr: entered(d.apr) ? Number(d.apr) : null,
        payment: entered(d.minPayment) ? Number(d.minPayment) : null, dueDay: Number(d.dueDay) || null, thisMonth: h.current ? STATUS_TEXT[h.current.status] : "No due day",
        creditUsed: limit && entered(d.balance) ? Math.round((Number(d.balance) / limit) * 100) : null,
        paidOff: p?.paidOffMonth != null ? addMonths(now, p.paidOffMonth) : null, payThisMonth: p?.firstMonthPay ?? null };
    });
    const total = r2(rows.reduce((s, r) => s + (r.balance || 0), 0));
    const order = [...plan.debts].sort((a, b) => (a.focusFrom ?? 999) - (b.focusFrom ?? 999)).map(d => d.name);
    const lines = [
      `Total debt ${$(total)} across ${rows.length} account(s).`,
      ...rows.map(r => `- ${r.name} (${r.type}): ${r.balance == null ? "balance ?" : `${r.estimated ? "≈" : ""}${$(r.balance)}`}${r.apr != null ? ` at ${r.apr}%` : ""}${r.payment != null ? `, payment ${$(r.payment)}` : ""}${r.dueDay ? `, due day ${r.dueDay}` : ""} — this month: ${r.thisMonth}${r.creditUsed != null ? `, ${r.creditUsed}% of limit used` : ""}${r.paidOff ? `, paid off ~${r.paidOff}` : ""}`),
      plan.stuck ? "Payoff plan: minimums don't cover interest on at least one debt." : `Payoff plan (${strategy}, ${$(extra, false)}/mo extra): debt-free ~${addMonths(now, plan.months)}, ${$(plan.totalInterest)} total interest. Order: ${order.join(" → ")}.`,
      note,
    ];
    return { text: lines.join("\n"), data: { total, debts: rows, plan: { strategy, extra, months: plan.months, totalInterest: plan.totalInterest, order } } };
  }

  if (name === "get_budget_status") {
    const ym = /^\d{4}-\d{2}$/.test(args.month || "") ? args.month : iso(today).slice(0, 7);
    const period = resolvePeriod({ key: "month", ym }, tx, today);
    const s = rangeSummary(tx, period);
    const isNow = ym === iso(today).slice(0, 7);
    const daysLeft = isNow ? daysIn({ start: iso(today), end: period.end }) : 0;
    const rows = data.budgets.filter(b => Number(b.monthlyLimit) > 0).map(b => {
      const spent = s.categories.find(c => c.category === b.category)?.spent || 0;
      const left = r2(b.monthlyLimit - spent);
      return { category: b.category, limit: Number(b.monthlyLimit), spent, left, perDayLeft: isNow && daysLeft ? r2(Math.max(0, left) / daysLeft) : null };
    }).sort((a, b) => a.left - b.left);
    const lines = rows.length ? [
      `Budgets for ${period.label}${isNow ? ` (${daysLeft} day(s) left)` : ""}:`,
      ...rows.map(r => `- ${r.category}: ${$(r.spent)} of ${$(r.limit, false)} — ${r.left < 0 ? `OVER by ${$(-r.left)}` : `${$(r.left)} left${r.perDayLeft != null ? ` (~${$(r.perDayLeft)}/day)` : ""}`}`),
      note,
    ] : ["No budgets set in the app yet.", note];
    return { text: lines.join("\n"), data: { month: ym, daysLeft, budgets: rows } };
  }

  if (name === "search_transactions") {
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 25));
    const period = args.period || (args.start && args.end) ? periodFrom(args, data, today, "all") : null;
    const q = String(args.query || "").trim().toLowerCase();
    const cat = String(args.category || "").trim().toLowerCase();
    const type = args.type || "all";
    let rows = forAccount(tx, args.account).filter(t =>
      (!period || (t.date >= period.start && t.date <= period.end))
      && (!q || `${t.description} ${t.originalDescription || ""} ${t.merchant || merchantKey(t.description)}`.toLowerCase().includes(q))
      && (!cat || String(t.category).toLowerCase() === cat)
      && (type === "all" || (type === "money_in" && t.amount > 0) || (type === "money_out" && t.amount < 0)
        || (type === "income" && t.amount > 0 && categoryKind(t.category) === "income")
        || (type === "spending" && categoryKind(t.category) === "spending")));
    rows.sort((a, b) => b.date.localeCompare(a.date));
    const moneyIn = r2(rows.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0));
    const moneyOut = r2(rows.filter(t => t.amount < 0).reduce((s, t) => s + t.amount, 0));
    const shown = rows.slice(0, limit);
    const lines = [
      `${rows.length} matching transaction(s)${period ? ` in ${period.label}` : ""}. Money in ${$(moneyIn)}, money out ${$(-moneyOut)}.${rows.length > limit ? ` Showing the newest ${limit}.` : ""}`,
      ...shown.map(t => `- ${t.date} ${t.description} · ${$(t.amount)} · ${t.category} · ${t.account}`),
      note,
    ];
    return { text: lines.join("\n"), data: { count: rows.length, moneyIn, moneyOut: -moneyOut, transactions: shown.map(t => ({ date: t.date, description: t.description, amount: t.amount, category: t.category, account: t.account })) } };
  }

  if (name === "get_reading_today") return readingToday(args, data, today);
  if (name === "get_reading_recaps") return readingRecaps(args, data, today);
  if (name === "get_reading_plan") return readingPlan(args, data, today);
  if (name === "list_finished_books") {
    let list = RD.finishedBooks(data.readingBooks || [], data.readingLog || []);
    if (args.year) list = list.filter(f => f.finished.startsWith(String(args.year)));
    return {
      text: list.length ? [`${list.length} finished book(s)${args.year ? ` in ${args.year}` : ""}:`, ...list.map(f => `- ${f.book.title} (${f.book.author}): finished ${fmtDay(f.finished)}, ${f.days} days, ${f.recaps.length} recaps, summary ${f.hasSummary ? "written" : "not written yet"}`)].join("\n")
        : `No finished books${args.year ? ` in ${args.year}` : ""} yet.`,
      data: { books: list.map(f => ({ title: f.book.title, author: f.book.author, started: f.started, finished: f.finished, days: f.days, recaps: f.recaps.length, summary: f.hasSummary })) },
    };
  }

  if (name === "list_categories_and_accounts") {
    const accounts = [...new Set(tx.map(t => t.account).filter(Boolean))].sort();
    const dates = tx.map(t => t.date).sort();
    const cats = categoryList(data.categories);
    const pay = findPaydays(tx, data.prefs.paydayIgnore || []);
    return {
      text: [`Categories: ${cats.join(", ")}`, `Accounts: ${accounts.join(", ") || "none"}`, `Data: ${dates.length ? `${fmtDay(dates[0])} – ${fmtDay(dates.at(-1))}, ${dates.length} transactions` : "none"}`,
        ...(pay.length ? [`Paychecks: ${pay.map(p => `${p.payer} (${p.rhythm}, ~${$(p.amount, false)})`).join("; ")}`] : [])].join("\n"),
      data: { categories: cats, accounts, from: dates[0] || null, through: dates.at(-1) || null },
    };
  }
  throw new Error(`Unknown tool: ${name}`);
}

// ── Reading plan ─────────────────────────────────────────────────────────────
const NO_PLAN = { text: "No reading plan is set up yet. It's in the Budget Assistant app → Reading tab.", data: { plan: null } };
const fmtD = s => fmtDay(s, false);
function planFor(data, dateIso) {
  const ps = (data.readingPlans || []).slice().sort((a, b) => a.year - b.year);
  return ps.find(p => p.start <= dateIso && dateIso <= p.end) || ps.find(p => p.start > dateIso) || ps.at(-1) || null;
}
const findBook = (books, q) => { const s = String(q || "").toLowerCase().trim(); return s ? books.find(b => b.title.toLowerCase() === s) || books.find(b => b.title.toLowerCase().includes(s)) : null; };
const recapText = r => [r.idea && `Idea: ${r.idea}`, r.why && `Why: ${r.why}`, r.use && `Use: ${r.use}`].filter(Boolean).join(" | ");

function readingToday(args, data, today) {
  const r = readingTodayCore(args, data, today);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(args.date || "") ? args.date : iso(today);
  const plan = planFor(data, date);
  const items = plan ? RD.dailyToday(plan, data.readingBooks || [], date) : [];
  if (!items.length || r === NO_PLAN) return r;
  const entry = (data.readingLog || []).filter(e => e.date === date).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))[0];
  const lines = items.map(d => { const x = entry?.recap?.daily?.[d.bookId]; return `Daily: ${d.title}, day ${d.day}${x?.done ? " — ✓ done" : ""}${x?.note ? ` ("${x.note}")` : ""}. (Every day; doesn't pile up if missed.)`; });
  return { ...r, text: `${r.text}\n${lines.join("\n")}`, data: { ...(r.data || {}), daily: items.map(d => ({ book: d.title, day: d.day, done: !!entry?.recap?.daily?.[d.bookId]?.done })) } };
}
function readingTodayCore(args, data, today) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(args.date || "") ? args.date : iso(today);
  const plan = planFor(data, date);
  if (!plan) return NO_PLAN;
  const books = data.readingBooks, log = data.readingLog || [];
  const st = RD.readingStatus(plan, books, log, date);
  const m = st.tracks.main;
  if (st.starts) {
    const first = st.firstDay;
    return { text: `The ${plan.year} reading plan starts ${fmtDay(st.starts)}.${first ? ` First day: ${RD.dayLabel(first, books)}.` : ""} Daily reminder at ${plan.reminderTime}.`, data: { starts: st.starts, firstDay: first && RD.dayLabel(first, books) } };
  }
  if (st.isSunday) {
    const from = RD.weekStart(iso(addDays(RD.parse(date), -1)));
    const recaps = RD.recapsBetween(log, from, date);
    return {
      text: [`${fmtDay(date)} is the Sunday review (10 minutes): re-read this week's recaps and pick one idea to apply this week.${st.done ? ` Done${st.entry?.note ? ` — this week's idea: ${st.entry.note}` : ""}.` : ""}`,
        ...(recaps.length ? recaps.map(r => `- ${fmtD(r.date)}: ${recapText(r.recap)}`) : ["- No recaps saved this week."]),
        m.behindDays ? `Behind by about ${m.behindPages} pages (${m.behindDays} reading days): Sunday is a good day to catch up.` : ""].filter(Boolean).join("\n"),
      data: { sunday: true, done: st.done, recaps: recaps.map(r => ({ date: r.date, ...r.recap })), behindPages: m.behindPages },
    };
  }
  if (!st.today) return { text: m.finished ? "Every book in this plan is finished. 🎉" : `Nothing scheduled on ${fmtDay(date)}.`, data: { scheduled: false } };
  const lines = [
    `${fmtDay(date)}${st.done ? " — ✓ checked off" : ""}: ${RD.dayLabel(st.today, books)}.`,
    m.goal ? `Be at page ${m.goal.page} of ${m.goal.title} by tonight (about ${RD.minutesFor([...st.today.main, ...st.today.side].reduce((s, x) => s + x.to - x.from + 1, 0), plan)} minutes).` : "",
    m.behindDays ? `They're at p. ${m.next?.page} of ${m.next?.title}: about ${m.behindPages} pages (${m.behindDays} reading days) behind. Encourage today's pages and catching up on Sunday, not cramming.${st.needsRespread ? " More than 2 weeks behind: the app's Reading tab can re-spread the rest to Dec 31 or move extra books to next year." : ""}` : m.aheadPages ? `${m.aheadPages} pages ahead.` : "On track.",
    st.entry?.recap?.idea ? `Recap saved: ${recapText(st.entry.recap)}` : "",
  ].filter(Boolean);
  return { text: lines.join("\n"), data: { date, assignment: RD.dayLabel(st.today, books), beAtPage: m.goal?.page ?? null, book: m.goal?.title ?? null, done: st.done, behindPages: m.behindPages, behindDays: m.behindDays, aheadPages: m.aheadPages } };
}

function readingRecaps(args, data, today) {
  const books = data.readingBooks || [], log = data.readingLog || [];
  const b = findBook(books, args.book);
  let list = log.filter(e => e.recap && (e.recap.idea || e.recap.use));
  if (b) list = list.filter(e => e.main?.bookId === b.id);
  else { const days = Math.min(366, Math.max(1, Number(args.days) || 7)); const from = iso(addDays(today, -days + 1)); list = list.filter(e => e.date >= from); }
  list.sort((x, y) => y.date.localeCompare(x.date));
  const summaries = books.filter(x => x.summary && (!b || x.id === b.id));
  const title = id => books.find(x => x.id === id)?.title || "";
  return {
    text: [list.length ? `${list.length} recap(s)${b ? ` for ${b.title}` : ""}:` : `No recaps${b ? ` for ${b.title}` : " in that time"}.`,
      ...list.slice(0, 60).map(e => `- ${fmtD(e.date)}${e.main?.bookId ? ` (${title(e.main.bookId)}, p. ${e.main.page})` : ""}: ${recapText(e.recap)}`),
      ...(summaries.length ? ["1-page summaries:", ...summaries.map(x => `${x.title}: ${x.summary}`)] : [])].join("\n"),
    data: { recaps: list.map(e => ({ date: e.date, book: title(e.main?.bookId), page: e.main?.page, ...e.recap })), summaries: summaries.map(x => ({ book: x.title, summary: x.summary })) },
  };
}

function readingPlan(args, data, today) {
  const books = data.readingBooks || [], log = data.readingLog || [];
  const plan = args.year ? (data.readingPlans || []).find(p => p.year === Number(args.year)) : planFor(data, iso(today));
  if (!plan) return NO_PLAN;
  const pos = RD.positions(books, log);
  const from = iso(today) > plan.start ? iso(today) : plan.start;
  const pace = RD.pace(plan, books, { from, pos });
  const span = id => { const ds = plan.schedule.filter(d => [...d.main, ...d.side].some(s => s.bookId === id)).map(d => d.date); return ds.length ? `${fmtD(ds[0])} – ${fmtD(ds.at(-1))}` : ""; };
  const row = b => ({ title: b.title, author: b.author, track: b.track, length: b.unitLabel ? `${b.unitCount} ${b.unitLabel}s` : `${b.pages} pages`, dates: span(b.id), percentDone: Math.round(100 * Math.min(RD.bookLength(b), pos[b.id] || 0) / RD.bookLength(b)), summary: !!b.summary });
  const main = RD.planBooks(books, plan.year, "main").map(row), side = RD.planBooks(books, plan.year, "side").map(row);
  const total = Math.round((pace.main + pace.side) * 10) / 10, limit = RD.limitOf(plan);
  const hold = RD.holdOffSuggestion(plan, books, { from, pos });
  const holdTitles = hold.move.map(id => books.find(b => b.id === id)?.title);
  const library = books.filter(b => b.planYear == null).map(b => b.title);
  return {
    text: [`${plan.year} plan: ${fmtDay(plan.start)} – ${fmtDay(plan.end)}, Mon–Sat, about ${pace.main} pages a day${pace.side ? ` + ${pace.side} side` : ""} = ${total} pages (≈${RD.minutesFor(total, plan)} min); their limit is ${limit} pages. Reminder at ${plan.reminderTime}.`,
      hold.over ? `Over their daily limit. Suggest holding off on ${holdTitles.join(", ")} until ${plan.year + 1} (brings it to about ${hold.after} pages a day); they can do that in the app's Reading tab.` : "",
      "Main books:", ...main.map((b, i) => `${i + 1}. ${b.title} (${b.length}) ${b.dates} — ${b.percentDone}%`),
      ...(side.length ? ["Side reading:", ...side.map(b => `- ${b.title} (${b.length}) ${b.dates} — ${b.percentDone}%`)] : []),
      ...(library.length ? [`In the library, not planned: ${library.join(", ")}`] : [])].filter(Boolean).join("\n"),
    data: { year: plan.year, start: plan.start, end: plan.end, pace, pagesPerDay: total, minutesPerDay: RD.minutesFor(total, plan), dailyLimit: limit, overLimit: hold.over, suggestHoldOff: holdTitles, main, side, library },
  };
}

export const WRITE_TOOLS = new Set(["log_reading", "save_book_summary"]);
const rid = () => `mcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export async function runWriteTool(name, args = {}, data, today, opts = {}) {
  const books = data.readingBooks || [], log = data.readingLog || [];
  if (name === "save_book_summary") {
    const b = findBook(books, args.book);
    if (!b) return { text: `No book matching "${args.book}" in the reading list.`, data: { saved: false }, isError: true };
    const row = { ...TABLES.readingBooks.toRow({ ...b, summary: String(args.summary || "").trim(), finishedOn: b.finishedOn || iso(today), updatedAt: new Date().toISOString() }), user_id: data.userId };
    await dbWrite("reading_books?on_conflict=id", { body: [row], ...opts });
    return { text: `Saved the 1-page summary for ${b.title}.`, data: { saved: true, book: b.title } };
  }
  // log_reading
  const date = /^\d{4}-\d{2}-\d{2}$/.test(args.date || "") ? args.date : iso(today);
  const plan = planFor(data, date);
  if (!plan) return NO_PLAN;
  const st = RD.readingStatus(plan, books, log, date);
  const existing = st.entry;
  // Start from what's already logged that day, so a Sunday review and pages read that day live together
  const { user_id: _u, ...prev } = existing || {};
  const entry = { ...prev, id: existing?.id || rid(), date, done: args.only_daily ? !!existing?.done : args.done !== false, updatedAt: new Date().toISOString() };
  if (st.isSunday && args.apply_idea) entry.note = String(args.apply_idea).trim();
  if (!args.only_daily && (!st.isSunday || args.page_reached != null || args.book)) {
    let named = findBook(RD.planBooks(books, plan.year, "main"), args.book);
    const goal = st.tracks.main.goal;
    // A page number on a day that finishes one book and starts the next: credit the book it belongs to
    if (!named && args.page_reached != null && st.today) {
      const seg = st.today.main.find(sg => { const b = books.find(x => x.id === sg.bookId); return b && Number(args.page_reached) >= RD.printed(b, sg.from) && Number(args.page_reached) <= RD.printed(b, sg.to); });
      if (seg) named = books.find(x => x.id === seg.bookId);
    }
    const bookId = named?.id || goal?.bookId || st.tracks.main.next?.bookId;
    const page = args.page_reached != null ? Number(args.page_reached) : named && named.id !== goal?.bookId ? null : goal?.page;
    if (bookId && page != null) entry.main = { bookId, page };
    const sg = st.tracks.side.goal;
    const sideNamed = findBook(RD.planBooks(books, plan.year, "side"), args.side_book);
    if (sideNamed && args.side_page_reached != null) entry.side = { bookId: sideNamed.id, page: Number(args.side_page_reached) };
    else if (sg && args.side_reading_done !== false) entry.side = { bookId: sg.bookId, page: sg.page };
    let { idea, why, use } = args;
    if (!idea && args.recap) [idea, why, use] = String(args.recap).split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9])/).map(x => x.trim()).filter(Boolean);
    const recap = { ...(existing?.recap || {}), idea: (idea || existing?.recap?.idea || "").trim(), why: (why || existing?.recap?.why || "").trim(), use: (use || existing?.recap?.use || "").trim() };
    if (recap.idea || recap.why || recap.use || existing?.recap) entry.recap = recap;
  }
  // Side book one-liner and the daily book (one entry a day; stored in the day's recap)
  if (args.side_idea) entry.recap = { ...(entry.recap || existing?.recap || {}), sideIdea: String(args.side_idea).trim() };
  const dailies = RD.dailyToday(plan, books, date);
  if (dailies.length && (args.daily_done != null || args.daily_note || args.only_daily)) {
    const cur = { ...((entry.recap || existing?.recap || {}).daily || {}) };
    for (const d of dailies) cur[d.bookId] = { ...(cur[d.bookId] || {}), day: d.day, done: args.daily_done !== false, ...(args.daily_note ? { note: String(args.daily_note).trim() } : {}) };
    entry.recap = { ...(entry.recap || existing?.recap || {}), daily: cur };
  }
  await dbWrite("reading_log?on_conflict=id", { body: [{ ...TABLES.readingLog.toRow(entry), user_id: data.userId }], ...opts });
  // What's next
  const after = [...log.filter(e => e.id !== entry.id), entry];
  const st2 = RD.readingStatus(plan, books, after, date);
  const finished = entry.main ? RD.finishedBy(entry, books) : [];
  const newlyDone = finished.filter(b => !b.finishedOn);
  if (newlyDone.length) await dbWrite("reading_books?on_conflict=id", { body: newlyDone.map(b => ({ ...TABLES.readingBooks.toRow({ ...b, finishedOn: date, updatedAt: new Date().toISOString() }), user_id: data.userId })), ...opts });
  // Read ahead (or before the plan starts)? Spread the rest again so it still ends on time
  const todayIso = iso(today);
  const booksNow = books.map(b => (newlyDone.some(n => n.id === b.id) ? { ...b, finishedOn: date } : b));
  const respread = RD.autoRespread(plan, booksNow, after, todayIso);
  if (respread) {
    await dbWrite("reading_plans?on_conflict=id", { body: [{ ...TABLES.readingPlans.toRow({ ...respread, updatedAt: new Date().toISOString() }), user_id: data.userId }], ...opts });
    plan.schedule = respread.schedule;
  }
  const next = (plan.schedule || []).find(d => d.date > date);
  const lines = [
    entry.done ? `✓ Checked off ${fmtDay(date)}${entry.main ? ` — ${books.find(b => b.id === entry.main.bookId)?.title}, p. ${entry.main.page}` : ""}.` : `Un-checked ${fmtDay(date)}.`,
    ...dailies.map(d => entry.recap?.daily?.[d.bookId]?.done ? `✓ ${d.title}: day ${d.day} done${entry.recap.daily[d.bookId].note ? ` — "${entry.recap.daily[d.bookId].note}"` : ""}.` : `Daily reading not checked yet: ${d.title}, day ${d.day}.`),
    entry.recap?.sideIdea ? `Side idea saved: ${entry.recap.sideIdea}` : "",
    args.only_daily ? "" : entry.recap?.idea || entry.recap?.use ? `Recap saved: ${recapText(entry.recap)}` : !st.isSunday && entry.done ? "No recap saved yet — a 3-line recap (idea, why it matters, how to use it) helps it stick." : "",
    st.isSunday && entry.note ? `This week's idea to apply: ${entry.note}` : "",
    st2.starts ? `The plan starts ${fmtDay(st2.starts)}.` : st2.tracks.main.behindDays ? `Still about ${st2.tracks.main.behindPages} pages behind.` : st2.tracks.main.aheadPages ? `${st2.tracks.main.aheadPages} pages ahead.` : "On track.",
    respread ? "They're ahead, so the rest of the plan was spread again: same end date, a little less each day, and the next books start sooner." : "",
    ...finished.map(b => `They just finished ${b.title}! Ask for their 1-page summary (top 5 ideas in their own words) and save it with save_book_summary.`),
    next ? `Next: ${fmtDay(next.date)} — ${RD.dayLabel(next, books)}.` : "",
  ].filter(Boolean);
  return { text: lines.join("\n"), data: { logged: entry, finished: finished.map(b => b.title) } };
}

// ── MCP (JSON-RPC over HTTP) ─────────────────────────────────────────────────
const INSTRUCTIONS = "Access to the user's personal budget app (Budget Assistant): transactions imported from their bank CSVs, budgets, debts and payoff plan, upcoming due dates, paydays and bills (all read-only), and their yearly reading plan, where you can also check off reading days, save their 3-line recaps and save book summaries. Amounts are USD. Money data is only as current as the last import; mention the 'data runs through' date when it matters. Never give personalized investment advice. For reading: be encouraging and brief; small daily wins matter more than long sessions; never push cramming when they're behind. They aim for about 10–12 pages (25–30 minutes) a day: if a plan goes over their limit, suggest holding a book for next year rather than reading more.";
export async function handleMcp(body, load) {
  const one = async msg => {
    const { id, method, params = {} } = msg || {};
    if (id === undefined || id === null) return null; // notification
    const ok = result => ({ jsonrpc: "2.0", id, result });
    const err = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
    if (method === "initialize") return ok({ protocolVersion: params.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "budget-assistant", title: "Budget Assistant", version: VERSION }, instructions: INSTRUCTIONS });
    if (method === "ping") return ok({});
    if (method === "tools/list") return ok({ tools: TOOLS.map(t => ({ ...t, annotations: { readOnlyHint: true, openWorldHint: false, ...(t.annotations || {}) } })) });
    if (method === "tools/call") {
      const tool = TOOLS.find(t => t.name === params.name);
      if (!tool) return err(-32602, `Unknown tool: ${params.name}`);
      try {
        const { data, today, opts } = await load();
        const r = WRITE_TOOLS.has(params.name) ? await runWriteTool(params.name, params.arguments || {}, data, today, opts) : runTool(params.name, params.arguments || {}, data, today);
        return ok({ content: [{ type: "text", text: r.text }], structuredContent: r.data, isError: !!r.isError });
      } catch (e) {
        return ok({ content: [{ type: "text", text: `Couldn't read your budget data: ${e.message}` }], isError: true });
      }
    }
    if (method === "resources/list") return ok({ resources: [] });
    if (method === "prompts/list") return ok({ prompts: [] });
    return err(-32601, `Method not found: ${method}`);
  };
  if (Array.isArray(body)) { const out = (await Promise.all(body.map(one))).filter(Boolean); return out.length ? out : null; }
  return one(body);
}

// ── Forgot password: recovery codes ──────────────────────────────────────────
// Email + one unused recovery code + new password. The code is checked against the
// scrambled copies saved in recovery_codes, used up, and the password is set with
// Supabase's admin API. 5 wrong tries in an hour lock it for that account.
const MAX_FAILS = 5, WINDOW_MS = 60 * 60 * 1000;
function adminHeaders() {
  const key = dbKey();
  const h = { apikey: key, "Content-Type": "application/json" };
  if (key.startsWith("eyJ")) h.Authorization = `Bearer ${key}`;
  return h;
}
async function findUserByEmail(email, fetchImpl = fetch) {
  const want = email.trim().toLowerCase();
  for (let page = 1; page <= 20; page++) {
    const res = await fetchImpl(`${env("SUPABASE_URL").replace(/\/+$/, "")}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: adminHeaders() });
    if (!res.ok) throw new Error(`Sign-in service: ${res.status} ${(await res.text()).slice(0, 200)}`);
    const j = await res.json();
    const users = j.users || [];
    const hit = users.find(u => (u.email || "").toLowerCase() === want);
    if (hit) return hit;
    if (users.length < 200) return null;
  }
  return null;
}
export async function recover({ email, code, password }, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const wait = opts.wait ?? (ms => new Promise(r => setTimeout(r, ms)));
  const no = { status: 400, body: { ok: false, error: "That email and code don't match an unused recovery code. Check both and try again." } };
  if (!email || !code) return { status: 400, body: { ok: false, error: "Enter your email and one recovery code." } };
  if (!password || password.length < 6) return { status: 400, body: { ok: false, error: "The new password needs at least 6 characters." } };
  const user = await findUserByEmail(email, fetchImpl);
  if (!user) { await wait(800); return no; }
  const uid = encodeURIComponent(user.id);
  const [att] = await db(`recovery_attempts?select=fails,window_start&user_id=eq.${uid}`, { fetchImpl });
  const fresh = !att || Date.now() - Date.parse(att.window_start) > WINDOW_MS;
  if (!fresh && att.fails >= MAX_FAILS) return { status: 429, body: { ok: false, error: "Too many wrong tries. For safety it's locked for an hour; try again after that." } };
  const rows = await db(`recovery_codes?select=id,salt,hash&user_id=eq.${uid}&used_at=is.null`, { fetchImpl });
  let match = null;
  for (const r of rows) if (await codeMatches(code, r)) { match = r; break; }
  if (!match) {
    await dbWrite("recovery_attempts?on_conflict=user_id", { fetchImpl, body: [{ user_id: user.id, fails: fresh ? 1 : att.fails + 1, window_start: fresh ? new Date().toISOString() : att.window_start }] });
    await wait(800);
    return rows.length ? no : { status: 400, body: { ok: false, error: "There are no unused recovery codes for this account. Make new ones in Settings on a device where you're signed in." } };
  }
  // Use the code up first, so it can never work twice even if the next step fails
  await dbWrite(`recovery_codes?id=eq.${encodeURIComponent(match.id)}`, { method: "PATCH", fetchImpl, prefer: "return=minimal", body: { used_at: new Date().toISOString() } });
  const res = await fetchImpl(`${env("SUPABASE_URL").replace(/\/+$/, "")}/auth/v1/admin/users/${uid}`, { method: "PUT", headers: adminHeaders(), body: JSON.stringify({ password }) });
  if (!res.ok) throw new Error(`Couldn't set the new password: ${res.status} ${(await res.text()).slice(0, 200)}`);
  if (att) await dbWrite(`recovery_attempts?user_id=eq.${uid}`, { method: "DELETE", fetchImpl, prefer: "return=minimal" });
  return { status: 200, body: { ok: true, left: rows.length - 1 } };
}

// ── HTTP entry ───────────────────────────────────────────────────────────────
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...extra } });
export async function handle(req, opts = {}) {
  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const at = parts.lastIndexOf("budget");
  const route = parts.slice(at >= 0 ? at + 1 : 0);
  try {
    // The desktop app's "Check server" button calls this
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (route[0] === "health" || route.length === 0) return json({ ok: true, app: "Budget Assistant phone server", version: VERSION, database: !!(env("SUPABASE_URL") && dbKey()) }, 200, cors);

    if (route[0] === "recover") {
      if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST", ...cors } });
      let body; try { body = await req.json(); } catch { return json({ ok: false, error: "Bad request" }, 400, cors); }
      const r = await recover(body || {}, opts);
      return json(r.body, r.status, cors);
    }

    if (route[0] === "calendar" && req.method === "GET") {
      const key = (route[1] || "").replace(/\.ics$/i, "");
      const owner = await findOwner("calendar_key", key, opts);
      if (!owner) return new Response("Not found", { status: 404 });
      const data = await loadData(owner, opts);
      setCustomCategoryKinds(data.categories);
      const ics = toICS(calendarFor(data, todayIn(data.prefs.timeZone)), { timeZone: data.prefs.timeZone || "America/New_York" });
      return new Response(ics, { status: 200, headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-cache" } });
    }

    if (route[0] === "mcp") {
      if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
      const auth = req.headers.get("authorization") || "";
      const key = auth.replace(/^Bearer\s+/i, "").trim();
      const owner = await findOwner("access_key", key, opts);
      if (!owner) return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Wrong or missing key. Copy the key from Budget Assistant → Settings → Phone access into the connector's API key." } }, 401);
      let cache = null;
      const load = async () => (cache ||= loadData(owner, opts).then(data => ({ data, today: todayIn(data.prefs.timeZone), opts })));
      let body;
      try { body = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
      const out = await handleMcp(body, load);
      return out ? json(out) : new Response(null, { status: 202 });
    }
    return new Response("Not found", { status: 404 });
  } catch (e) {
    return json({ error: e.message }, 500, { "Access-Control-Allow-Origin": "*" });
  }
}

if (globalThis.Deno?.serve) Deno.serve(req => handle(req));
