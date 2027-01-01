// ── Money calendar ───────────────────────────────────────────────────────────
// Everything with a date that matters for your money, worked out from what's
// already in the app:
//   • due dates of your debts, with paid / not paid from your imported payments
//   • credit card statement closing dates
//   • paydays, predicted from past income deposits
//   • recurring bills, predicted from past charges
// Each event has a stable id so Google Calendar can be updated instead of duplicated.

import { paymentHistory, dueDateIn } from "./payments.js";
import { findRecurring, isIncome } from "./report.js";
import { merchantKey } from "./categorize.js";
import { dayLabel, dailyLabel } from "./reading.js";

const pad = n => String(n).padStart(2, "0");
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const median = xs => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return !n ? 0 : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const r2 = n => Math.round(n * 100) / 100;

// Each calendar month that overlaps [start, end], as {year, month0}
function monthsIn(start, end) {
  const out = [];
  const s = parse(start), e = parse(end);
  for (let y = s.getFullYear(), m = s.getMonth(); y < e.getFullYear() || (y === e.getFullYear() && m <= e.getMonth()); m === 11 ? (y++, m = 0) : m++) out.push({ year: y, month0: m });
  return out;
}

// ── Paydays ──────────────────────────────────────────────────────────────────
// Looks at deposits marked Income from the same payer. Needs 3+ of them, usually
// $100 or more. Interest, dividends, cash back and refunds aren't paychecks.
// ignore: payer keys you said aren't paychecks.
// Returns [{ key, payer, amount, rhythm, every?, days?, last, account }]
export const MIN_PAYCHECK = 100;
const NOT_PAY = /INTEREST|DIVIDEND|\bAPY\b|INVESTMENT INCOME|CASH ?BACK|REWARD|REDEMPTION|REFUND|RETURN|ADJUSTMENT|REVERSAL/i;
export const payerKey = t => t.merchant || merchantKey(t.originalDescription || t.description) || t.description;
const looksLikePay = t => t.amount >= MIN_PAYCHECK && !NOT_PAY.test(`${t.description} ${t.originalDescription || ""}`);

export function findPaydays(transactions, ignore = []) {
  const skip = new Set(ignore);
  const groups = {};
  for (const t of transactions.filter(isIncome)) {
    if (NOT_PAY.test(`${t.description} ${t.originalDescription || ""}`)) continue;
    const k = payerKey(t);
    if (skip.has(k)) continue;
    (groups[k] ||= []).push(t);
  }
  const out = [];
  for (const [payer, txs] of Object.entries(groups)) {
    const dates = [...new Set(txs.map(t => t.date))].sort();
    if (dates.length < 3) continue;
    const recent = dates.slice(-8);
    const gaps = recent.slice(1).map((d, i) => daysBetween(recent[i], d));
    const gap = median(gaps);
    const amount = r2(median(txs.filter(t => recent.includes(t.date)).map(t => t.amount)));
    if (amount < MIN_PAYCHECK) continue;
    const last = dates.at(-1);
    const account = txs.at(-1).account;
    const name = cleanPayer(txs.at(-1).description, payer);
    // Steady enough to predict? Most gaps within a few days of the typical one
    const slack = gap >= 25 ? 5 : 3; // monthly deposits drift more (weekends, holidays)
    const steady = gaps.filter(g => Math.abs(g - gap) <= slack).length >= Math.ceil(gaps.length * 0.6);
    if (!steady) continue;
    if (gap >= 6 && gap <= 8) out.push({ key: payer, payer: name, amount, rhythm: "weekly", every: 7, last, account });
    else if (gap >= 13 && gap <= 16) {
      // Every other week (always 14 days) vs twice a month (e.g. 1st & 15th)
      const days = [...new Set(recent.map(d => parse(d).getDate()))];
      const twiceMonthly = gaps.some(g => g !== 14) && days.length <= 4;
      if (twiceMonthly) out.push({ key: payer, payer: name, amount, rhythm: "twice a month", days: commonDays(recent), last, account });
      else out.push({ key: payer, payer: name, amount, rhythm: "every 2 weeks", every: 14, last, account });
    } else if (gap >= 27 && gap <= 33) out.push({ key: payer, payer: name, amount, rhythm: "monthly", days: commonDays(recent).slice(0, 1), last, account });
  }
  return out.sort((a, b) => b.amount - a.amount);
}
function commonDays(dates) {
  const count = {};
  for (const d of dates) { const day = Math.min(parse(d).getDate(), 28) <= 3 ? 1 : parse(d).getDate() >= 28 ? 31 : parse(d).getDate(); count[day] = (count[day] || 0) + 1; }
  return Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([d]) => Number(d)).sort((a, b) => a - b);
}
function cleanPayer(description, key) {
  const m = String(description).match(/ORIG CO NAME:\s*(.+?)\s+CO ENTRY/i);
  const raw = m ? m[1] : key;
  return raw.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).replace(/\s+/g, " ").trim().slice(0, 40);
}
function paydayDates(p, start, end) {
  const out = [];
  if (p.every) {
    let d = parse(p.last);
    while (iso(d) < start) d = addDays(d, p.every);
    for (; iso(d) <= end; d = addDays(d, p.every)) if (iso(d) > p.last) out.push(iso(d));
  } else {
    for (const { year, month0 } of monthsIn(start, end)) for (const day of p.days) {
      const d = dueDateIn(year, month0, day);
      const s = iso(d);
      if (s >= start && s <= end && s > p.last) out.push(s);
    }
  }
  return out;
}

// ── Recurring bills ──────────────────────────────────────────────────────────
// Monthly charges seen in 2+ months, still active (seen in the last 45 days).
// Debt payments are left out: those are shown as due dates instead.
export function upcomingBills(transactions, today = new Date(), ignore = []) {
  const cutoff = iso(addDays(today, -45));
  return findRecurring(transactions, ignore).filter(r => r.lastDate >= cutoff && r.category !== "Debt Payments");
}
function billDates(b, start, end) {
  const day = parse(b.lastDate).getDate();
  const out = [];
  for (const { year, month0 } of monthsIn(start, end)) {
    const s = iso(dueDateIn(year, month0, day));
    if (s >= start && s <= end && daysBetween(b.lastDate, s) >= 20) out.push(s);
  }
  return out;
}

// ── All events in a date range ───────────────────────────────────────────────
// kinds: due | closing | payday | bill. Paid status only for due dates.
export function calendarEvents({ debts = [], transactions = [], start, end, today = new Date(), ignorePayers = [], ignoreBills = [], reading = null }) {
  const events = [];
  const todayIso = iso(today);
  for (const d of debts) {
    if (!Number(d.dueDay)) continue;
    const hist = paymentHistory(d, transactions, today, 36, debts);
    const known = new Map([...hist.history, hist.next].filter(Boolean).map(h => [h.due, h]));
    for (const { year, month0 } of monthsIn(start, end)) {
      const due = iso(dueDateIn(year, month0, d.dueDay));
      if (due < start || due > end) continue;
      const h = known.get(due);
      const zero = d.balance !== "" && d.balance != null && Number(d.balance) === 0;
      const status = h?.status || (due > todayIso ? (zero ? "nothing-due" : "upcoming") : "no-data");
      events.push({
        id: `due-${d.id}-${due}`, date: due, kind: "due", debtId: d.id,
        title: `${d.name} due`, amount: Number(d.minPayment) || null,
        status, paid: h?.paid || 0, paidOn: h?.paidOn || null,
      });
    }
    if (d.kind === "credit_card" && Number(d.closingDay)) {
      for (const { year, month0 } of monthsIn(start, end)) {
        const close = iso(dueDateIn(year, month0, d.closingDay));
        if (close < start || close > end) continue;
        events.push({ id: `close-${d.id}-${close}`, date: close, kind: "closing", debtId: d.id, title: `${d.name} statement closes`, amount: null });
      }
    }
  }
  for (const p of findPaydays(transactions, ignorePayers)) {
    for (const date of paydayDates(p, start, end)) {
      events.push({ id: `pay-${slug(p.payer)}-${date}`, date, kind: "payday", title: `Payday: ${p.payer}`, amount: p.amount, rhythm: p.rhythm, account: p.account, expected: true });
    }
    // Past paydays in range are real deposits, shown as such
  }
  const skip = new Set(ignorePayers);
  for (const t of transactions.filter(isIncome)) {
    if (t.date >= start && t.date <= end && looksLikePay(t) && !skip.has(payerKey(t))) events.push({ id: `inc-${t.id}`, date: t.date, kind: "payday", title: `Paid: ${cleanPayer(t.description, t.merchant || merchantKey(t.description))}`, amount: t.amount, account: t.account, expected: false });
  }
  for (const b of upcomingBills(transactions, today, ignoreBills)) {
    for (const date of billDates(b, start, end)) {
      if (date < todayIso) continue; // past bills are already in Transactions
      events.push({ id: `bill-${slug(b.merchant)}-${date}`, date, kind: "bill", title: b.merchant, merchant: b.merchant, amount: b.amount, previous: b.previous, category: b.category, expected: true });
    }
  }
  if (reading) events.push(...readingEvents(reading, start, end));
  const order = { reading: -1, due: 0, closing: 1, bill: 2, payday: 3 };
  return events.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
}
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

// What's due between today and your next payday (to know if the paycheck covers it)
export function untilNextPayday(events, today = new Date()) {
  const t = iso(today);
  const next = events.find(e => e.kind === "payday" && e.expected && e.date > t);
  const until = next ? next.date : iso(addDays(today, 14));
  const owed = events.filter(e => e.date >= t && e.date <= until && ((e.kind === "due" && ["upcoming", "due-today", "partial"].includes(e.status)) || e.kind === "bill"));
  return { next, until, owed, total: r2(owed.reduce((s, e) => s + (e.kind === "due" && e.status === "partial" ? Math.max(0, (e.amount || 0) - e.paid) : e.amount || 0), 0)) };
}

// ── Reading plan days (timed, at the plan's reminder time, 30 minutes) ───────
// reading = { plans, books, log }. Mon–Sat: the day's pages; Sunday: the 10-minute review.
export function readingEvents({ plans = [], books = [], log = [] }, start, end) {
  const out = [];
  const done = new Map(log.filter(e => e.done).map(e => [e.date, e]));
  for (const plan of plans) {
    const time = plan.reminderTime || "09:00";
    const covered = new Set();
    const withDaily = (text, date) => { const d = dailyLabel(plan, books, date); return d ? (text ? `${text} · ${d}` : d) : text; };
    for (const d of plan.schedule || []) {
      if (d.date < start || d.date > end) continue;
      const st = done.get(d.date);
      covered.add(d.date);
      out.push({ id: `read-${d.date}`, date: d.date, kind: "reading", time, minutes: 30, title: withDaily(dayLabel(d, books, { short: true }), d.date),
        full: withDaily(dayLabel(d, books), d.date), done: !!st, recap: st?.recap || null });
    }
    // Sunday reviews inside the plan (with the daily book's entry), and daily-only days
    for (let x = parse(start > plan.start ? start : plan.start); iso(x) <= (end < plan.end ? end : plan.end); x = addDays(x, 1)) {
      const day = iso(x), st = done.get(day);
      if (x.getDay() === 0) {
        out.push({ id: `review-${day}`, date: day, kind: "reading", review: true, time, minutes: 15, title: withDaily("Weekly reading review", day), done: !!st, note: st?.note || "" });
      } else if (!covered.has(day)) {
        const d = dailyLabel(plan, books, day);
        if (d) out.push({ id: `daily-${day}`, date: day, kind: "reading", time, minutes: 10, title: d, full: d, done: false });
      }
    }
  }
  return out;
}
