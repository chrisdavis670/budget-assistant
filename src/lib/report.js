// ── Spending reports & habit insights (all plain math — no AI) ───────────────
import { categoryKind, merchantKey } from "./categorize.js";

const r2 = n => Math.round(n * 100) / 100;
export const monthOf = date => String(date).slice(0, 7); // "YYYY-MM"

export function monthLabel(ym, style = "long") {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: style, year: "numeric" });
}

export function prevMonths(ym, n) {
  const [y, m] = ym.split("-").map(Number);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const d = new Date(y, m - 1 - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export function isSpending(t) { return t.amount < 0 && categoryKind(t.category) === "spending"; }
export function isIncome(t) { return t.amount > 0 && categoryKind(t.category) === "income"; }

export function monthSummary(transactions, ym) {
  return { ...summarize(transactions.filter(t => monthOf(t.date) === ym)), month: ym };
}

// Totals for any set of transactions (a month, a week, a custom range…)
export function summarize(txs) {
  const income = r2(txs.filter(isIncome).reduce((s, t) => s + t.amount, 0));
  // Refunds (positive amounts in a spending category) reduce that category's spending
  const byCategory = {};
  const savedBy = {};
  for (const t of txs) {
    const kind = categoryKind(t.category);
    if (kind === "saving") savedBy[t.category] = (savedBy[t.category] || 0) - t.amount;
    if (kind !== "spending") continue;
    byCategory[t.category] = (byCategory[t.category] || 0) - t.amount;
  }
  // Money moved into savings / investments (net of anything taken back out)
  const saving = Object.entries(savedBy).map(([category, saved]) => ({ category, saved: r2(saved) })).filter(c => Math.abs(c.saved) > 0.005);
  const saved = r2(saving.reduce((s, c) => s + c.saved, 0));
  const categories = Object.entries(byCategory)
    .map(([category, spent]) => ({ category, spent: r2(spent) }))
    .filter(c => c.spent > 0.005)
    .sort((a, b) => b.spent - a.spent);
  const spending = r2(categories.reduce((s, c) => s + c.spent, 0));
  const merchants = {};
  for (const t of txs.filter(isSpending)) {
    const k = merchantKey(t.description) || t.description;
    merchants[k] = merchants[k] || { merchant: k, spent: 0, count: 0 };
    merchants[k].spent -= t.amount; merchants[k].count++;
  }
  const topMerchants = Object.values(merchants).map(m => ({ ...m, spent: r2(m.spent) }))
    .sort((a, b) => b.spent - a.spent).slice(0, 8);
  return {
    income, spending, net: r2(income - spending), saved, saving, leftover: r2(income - spending - saved),
    savingsRate: income > 0 ? Math.round(((income - spending) / income) * 100) : null,
    categories, topMerchants, count: txs.length,
    uncategorized: txs.filter(t => t.category === "Uncategorized").length,
  };
}

export function monthsWithData(transactions) {
  return [...new Set(transactions.map(t => monthOf(t.date)))].sort();
}

export function trend(transactions, ym, n = 6) {
  const months = [ym, ...prevMonths(ym, n - 1)].reverse();
  return months.map(m => {
    const s = monthSummary(transactions, m);
    return { month: m, label: monthLabel(m, "short").replace(/ \d{4}$/, ""), income: s.income, spending: s.spending };
  });
}

// Charges from the same merchant, similar amount, in 2+ different months
// ignore: store names you marked "Not a recurring bill"
export function findRecurring(transactions, ignore = []) {
  const skip = new Set(ignore);
  const groups = {};
  for (const t of transactions.filter(isSpending)) {
    const k = merchantKey(t.description);
    if (!k || skip.has(k)) continue;
    (groups[k] = groups[k] || []).push(t);
  }
  const out = [];
  for (const [merchant, txs] of Object.entries(groups)) {
    const months = new Set(txs.map(t => monthOf(t.date)));
    if (months.size < 2) continue;
    // Prices change (increases, promos ending), so the latest charge is the one to expect
    // next time. "Recurring" = the last 3 charges are close to each other.
    const byDate = [...txs].sort((x, y) => x.date.localeCompare(y.date));
    const latest = -byDate.at(-1).amount;
    const recent = byDate.slice(-3).map(t => -t.amount);
    const close = (a, b) => Math.abs(a - b) <= Math.max(2, b * 0.15);
    // …or the charges before it were steady and the price just changed (e.g. a phone bill going up)
    const steady = recent.length >= 2 && (recent.every(a => close(a, latest)) || close(recent.at(-2), latest) || (recent.length >= 3 && close(recent[0], recent[1])));
    if (!steady) continue;
    const earlier = byDate.length > 1 ? -byDate.at(-2).amount : latest;
    out.push({
      merchant, amount: r2(latest), months: months.size, lastDate: byDate.at(-1).date, category: byDate.at(-1).category,
      ...(Math.abs(earlier - latest) >= 0.01 ? { previous: r2(earlier) } : {}), // price changed since last time
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

// Plain-English observations comparing this month to your recent average
export function buildInsights(transactions, ym, budgets = []) {
  return buildInsightsFrom({
    now: monthSummary(transactions, ym),
    history: prevMonths(ym, 3).map(m => monthSummary(transactions, m)).filter(s => s.count > 0),
    budgets, budgetScale: 1, transactions,
  });
}

// now / history are summaries; budgetScale turns monthly budgets into this period's length
// compareLabel describes history, e.g. "your 3-month average" or "the previous 30 days"
export function buildInsightsFrom({ now, history, budgets = [], budgetScale = 1, transactions = [], compareLabel, periodWord = "this month", ignoreBills = [] }) {
  const insights = [];
  const approx = budgetScale !== 1;

  for (const b of budgets) {
    const spent = now.categories.find(c => c.category === b.category)?.spent || 0;
    const limit = (Number(b.monthlyLimit) || 0) * budgetScale;
    if (limit <= 0) continue;
    const of = `${fmt(spent)} of ${approx ? "~" : ""}${fmt(limit)}`;
    if (spent > limit) insights.push({ tone: "bad", text: `Over your ${b.category} budget by ${approx ? "about " : ""}$${fmt(spent - limit)} (${of}).` });
    else if (spent > limit * 0.85) insights.push({ tone: "warn", text: `${b.category} is at ${Math.round((spent / limit) * 100)}% of its budget${approx ? " for this period" : ""}.` });
  }

  if (history.length > 0) {
    const vs = compareLabel || `your ${history.length}-month average`;
    for (const c of now.categories) {
      const avg = history.reduce((s, h) => s + (h.categories.find(x => x.category === c.category)?.spent || 0), 0) / history.length;
      if (avg >= 25 && c.spent > avg * 1.25 && c.spent - avg >= 40) {
        insights.push({ tone: "warn", text: `${c.category} is up ${Math.round(((c.spent - avg) / avg) * 100)}% vs ${vs} ($${fmt(c.spent)} vs ~$${fmt(avg)}).` });
      } else if (avg >= 50 && c.spent < avg * 0.7) {
        insights.push({ tone: "good", text: `${c.category} is down ${Math.round(((avg - c.spent) / avg) * 100)}% vs ${vs}. Nice.` });
      }
    }
  }

  if (now.income > 0 && now.spending > now.income) {
    insights.push({ tone: "bad", text: `You spent $${fmt(now.spending - now.income)} more than you earned ${periodWord}.` });
  } else if (now.savingsRate != null && now.savingsRate >= 20) {
    insights.push({ tone: "good", text: `You kept ${now.savingsRate}% of your income ${periodWord}.` });
  }

  const recurring = findRecurring(transactions, ignoreBills);
  const subTotal = recurring.reduce((s, r) => s + r.amount, 0);
  if (recurring.length >= 3) {
    insights.push({ tone: "info", text: `${recurring.length} recurring bills and subscriptions add up to about $${fmt(subTotal)}/month (listed under Recurring charges below).` });
  }

  if (now.uncategorized > 0) {
    insights.push({ tone: "info", text: `${now.uncategorized} transaction${now.uncategorized === 1 ? "" : "s"} ${periodWord} still ${now.uncategorized === 1 ? "needs" : "need"} a category.` });
  }
  return insights;
}

export function fmt(n) {
  return Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
