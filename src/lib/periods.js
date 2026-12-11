// ── Date ranges for the Dashboard (this month, last 30 days, last quarter, …) ─
// A period is { start: "YYYY-MM-DD", end: "YYYY-MM-DD", label, ym? }.
// `ym` is set when the period is exactly one calendar month, which is when
// monthly budgets line up 1:1 with the numbers.
import { summarize, monthLabel } from "./report.js";

const pad = n => String(n).padStart(2, "0");
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monthStart = (y, m) => new Date(y, m, 1);
const monthEnd = (y, m) => new Date(y, m + 1, 0);
export const daysIn = p => Math.round((parse(p.end) - parse(p.start)) / 86400000) + 1;

export const PRESETS = [
  { key: "this-month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "this-week", label: "This week" },
  { key: "last-week", label: "Last week" },
  { key: "last-7", label: "Last 7 days" },
  { key: "last-30", label: "Last 30 days" },
  { key: "last-90", label: "Last 90 days" },
  { key: "this-quarter", label: "This quarter" },
  { key: "last-quarter", label: "Last quarter" },
  { key: "ytd", label: "Year to date" },
  { key: "last-year", label: "Last year" },
  { key: "last-12m", label: "Last 12 months" },
  { key: "all", label: "All time" },
];

export function monthPeriod(ym) {
  const [y, m] = ym.split("-").map(Number);
  return { start: iso(monthStart(y, m - 1)), end: iso(monthEnd(y, m - 1)), label: monthLabel(ym), ym };
}

// sel: { key, ym?, start?, end? }
export function resolvePeriod(sel, transactions = [], today = new Date()) {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const y = t.getFullYear(), m = t.getMonth();
  const q = Math.floor(m / 3);
  const weekday = (t.getDay() + 6) % 7; // Monday = 0
  const r = (s, e, label) => ({ start: iso(s), end: iso(e), label });
  switch (sel.key) {
    case "month": return monthPeriod(sel.ym);
    case "this-month": return { ...monthPeriod(`${y}-${pad(m + 1)}`), label: "This month" };
    case "last-month": { const d = monthStart(y, m - 1); return { ...monthPeriod(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`), label: "Last month" }; }
    case "this-week": return r(addDays(t, -weekday), t, "This week");
    case "last-week": return r(addDays(t, -weekday - 7), addDays(t, -weekday - 1), "Last week");
    case "last-7": return r(addDays(t, -6), t, "Last 7 days");
    case "last-30": return r(addDays(t, -29), t, "Last 30 days");
    case "last-90": return r(addDays(t, -89), t, "Last 90 days");
    case "this-quarter": return r(monthStart(y, q * 3), t, `Q${q + 1} ${y} so far`);
    case "last-quarter": { const s = monthStart(y, q * 3 - 3); return r(s, monthEnd(y, q * 3 - 1), `Q${Math.floor(s.getMonth() / 3) + 1} ${s.getFullYear()}`); }
    case "ytd": return r(new Date(y, 0, 1), t, `${y} so far`);
    case "last-year": return r(new Date(y - 1, 0, 1), new Date(y - 1, 11, 31), `${y - 1}`);
    case "last-12m": return r(new Date(y - 1, m + 1, 1), monthEnd(y, m), "Last 12 months");
    case "custom": {
      const [s, e] = [sel.start, sel.end].sort();
      return { start: s, end: e, label: `${fmtDay(s)} – ${fmtDay(e)}` };
    }
    case "all":
    default: {
      const dates = transactions.map(x => x.date).sort();
      return { start: dates[0] || iso(t), end: dates.at(-1) || iso(t), label: "All time" };
    }
  }
}

export function fmtDay(s, withYear = true) {
  return parse(s).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });
}

export const inPeriod = (t, p) => t.date >= p.start && t.date <= p.end;

export function rangeSummary(transactions, p) {
  return { ...summarize(transactions.filter(t => inPeriod(t, p))), month: p.ym || null, period: p };
}

// The period(s) right before this one, same length, for "vs. usual" comparisons
export function previousPeriods(p, n = 3) {
  const out = [];
  if (p.ym) {
    let [y, m] = p.ym.split("-").map(Number);
    for (let i = 0; i < n; i++) {
      m--; if (m === 0) { m = 12; y--; }
      out.push(monthPeriod(`${y}-${pad(m)}`));
    }
    return out;
  }
  const len = daysIn(p);
  let end = addDays(parse(p.start), -1);
  for (let i = 0; i < n; i++) {
    const start = addDays(end, -(len - 1));
    out.push({ start: iso(start), end: iso(end), label: `${fmtDay(iso(start))} – ${fmtDay(iso(end))}` });
    end = addDays(start, -1);
  }
  return out;
}

// Chart buckets: days for short ranges, weeks for ~1–3 months, months beyond that.
// For a single calendar month we show the 6 months leading up to it (as before).
export function trendBuckets(transactions, p) {
  const len = daysIn(p);
  let buckets = [];
  if (p.ym) {
    buckets = [...previousPeriods(p, 5).reverse(), p].map(b => ({ ...b, label: monthLabel(b.ym, "short").replace(/ \d{4}$/, "") }));
  } else if (len <= 31) {
    for (let d = parse(p.start); iso(d) <= p.end; d = addDays(d, 1)) buckets.push({ start: iso(d), end: iso(d), label: fmtDay(iso(d), false) });
  } else if (len <= 120) {
    for (let d = parse(p.start); iso(d) <= p.end; d = addDays(d, 7)) {
      const e = addDays(d, 6);
      buckets.push({ start: iso(d), end: iso(e) > p.end ? p.end : iso(e), label: fmtDay(iso(d), false) });
    }
  } else {
    const s = parse(p.start), e = parse(p.end);
    for (let d = monthStart(s.getFullYear(), s.getMonth()); d <= e; d = monthStart(d.getFullYear(), d.getMonth() + 1)) {
      const bs = iso(d) < p.start ? p.start : iso(d);
      const be = iso(monthEnd(d.getFullYear(), d.getMonth()));
      buckets.push({ start: bs, end: be > p.end ? p.end : be, label: d.toLocaleDateString("en-US", { month: "short", ...(len > 370 ? { year: "2-digit" } : {}) }) });
    }
  }
  return buckets.map(b => {
    const s = rangeSummary(transactions, b);
    return { label: b.label, income: s.income, spending: s.spending, start: b.start, end: b.end };
  });
}

// Monthly budgets scaled to the length of the period (≈ months in range)
export function budgetScale(p) {
  return p.ym ? 1 : daysIn(p) / 30.44;
}
