// ── Savings goals ────────────────────────────────────────────────────────────
// A goal has a target (and optional date) and counts money from one place:
//   category – money you move into a category (e.g. "Savings & Investing"): transfers
//              out of checking are negative there, so they count as positive
//   account  – the balance change of an account (e.g. a savings account): deposits
//              add, withdrawals subtract
//   manual   – you type the amount yourself
// startingAmount is what was already saved when you set it up (or your manual total).
const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const r2 = n => Math.round(n * 100) / 100;

export function contributions(goal, transactions) {
  const from = goal.startDate || "0000-00-00";
  if (goal.sourceType === "category") return transactions.filter(t => t.category === goal.source && t.date >= from).map(t => ({ date: t.date, amount: -t.amount }));
  if (goal.sourceType === "account") return transactions.filter(t => (t.account || "") === goal.source && t.date >= from).map(t => ({ date: t.date, amount: t.amount }));
  return [];
}

export function goalProgress(goal, transactions = [], today = new Date()) {
  const target = Number(goal.target) || 0;
  const list = contributions(goal, transactions);
  const saved = r2((Number(goal.startingAmount) || 0) + list.reduce((s, c) => s + c.amount, 0));
  const pct = target > 0 ? Math.max(0, Math.min(100, Math.round((saved / target) * 100))) : 0;
  const remaining = r2(Math.max(0, target - saved));
  // Average added per month over the last 3 full months (for "on track?")
  const t = new Date(today.getFullYear(), today.getMonth(), 1);
  const from3 = iso(new Date(t.getFullYear(), t.getMonth() - 3, 1)), to3 = iso(new Date(t.getFullYear(), t.getMonth(), 0));
  const recentMonthly = r2(list.filter(c => c.date >= from3 && c.date <= to3).reduce((s, c) => s + c.amount, 0) / 3);
  let monthsLeft = null, perMonth = null;
  if (goal.targetDate) {
    const [y, m] = goal.targetDate.split("-").map(Number);
    monthsLeft = Math.max(0, (y - today.getFullYear()) * 12 + (m - 1 - today.getMonth()));
    perMonth = remaining > 0 ? r2(remaining / Math.max(1, monthsLeft)) : 0;
  }
  const status = remaining <= 0 ? "done"
    : goal.sourceType === "manual" ? (perMonth != null ? "set" : "no-date")
    : perMonth == null ? "no-date"
    : recentMonthly >= perMonth * 0.95 ? "on-track" : "behind";
  return { saved, pct, remaining, recentMonthly, monthsLeft, perMonth, status };
}

export const STATUS_WORDS = { done: "Reached 🎉", "on-track": "On track", behind: "Behind", "no-date": "No target date", set: "" };
