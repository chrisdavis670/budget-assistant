// ── Debt payoff planner ──────────────────────────────────────────────────────
// Month-by-month simulation. Every debt gets its minimum; whatever is left of the
// monthly budget (extra + minimums freed up by debts already paid off) goes to the
// target debt:
//   avalanche = highest APR first (least interest)
//   snowball  = smallest balance first (quickest wins)

const MAX_MONTHS = 600;
const r2 = n => Math.round(n * 100) / 100;

export function orderDebts(debts, strategy) {
  const list = [...debts];
  if (strategy === "snowball") list.sort((a, b) => a.balance - b.balance || b.apr - a.apr);
  else list.sort((a, b) => b.apr - a.apr || a.balance - b.balance);
  return list;
}

export function simulatePayoff(debtsIn, extraMonthly = 0, strategy = "avalanche") {
  const debts = debtsIn
    .filter(d => Number(d.balance) > 0)
    .map(d => ({
      id: d.id, name: d.name,
      balance: Number(d.balance) || 0,
      apr: Number(d.apr) || 0,
      minPayment: Math.max(0, Number(d.minPayment) || 0),
      interestPaid: 0, paidOffMonth: null, focusFrom: null, paidThisMonth: 0, firstMonthPay: 0, firstMonthExtra: 0,
    }));
  const budget = debts.reduce((s, d) => s + d.minPayment, 0) + Math.max(0, Number(extraMonthly) || 0);
  const timeline = [{ month: 0, total: r2(debts.reduce((s, d) => s + d.balance, 0)) }];

  if (debts.length === 0) return { months: 0, totalInterest: 0, debts: [], timeline, stuck: false, monthlyBudget: 0 };

  let month = 0;
  while (debts.some(d => d.balance > 0.005) && month < MAX_MONTHS) {
    month++;
    // 1. Interest accrues
    for (const d of debts) {
      if (d.balance <= 0) continue;
      const interest = d.balance * (d.apr / 100) / 12;
      d.balance += interest;
      d.interestPaid += interest;
    }
    // 2. Minimum payments
    let available = budget;
    for (const d of debts) {
      d.paidThisMonth = 0;
      if (d.balance <= 0) continue;
      const pay = Math.min(d.minPayment, d.balance, available);
      d.balance -= pay; available -= pay; d.paidThisMonth += pay;
    }
    // 3. Everything left goes to the targets, in strategy order
    for (const d of orderDebts(debts.filter(x => x.balance > 0.005), strategy)) {
      if (available <= 0.005) break;
      const pay = Math.min(d.balance, available);
      d.balance -= pay; available -= pay; d.paidThisMonth += pay;
      if (pay > 0.005 && d.focusFrom == null) d.focusFrom = month; // first month this debt gets extra money
      if (month === 1) d.firstMonthExtra += pay;
    }
    if (month === 1) for (const d of debts) d.firstMonthPay = d.paidThisMonth;
    for (const d of debts) {
      if (d.balance <= 0.005 && d.paidOffMonth == null) { d.balance = 0; d.paidOffMonth = month; }
    }
    timeline.push({ month, total: r2(debts.reduce((s, d) => s + Math.max(0, d.balance), 0)) });
  }

  const stuck = debts.some(d => d.balance > 0.005);
  return {
    months: stuck ? null : month,
    totalInterest: r2(debts.reduce((s, d) => s + d.interestPaid, 0)),
    monthlyBudget: r2(budget),
    stuck,
    timeline,
    debts: debts.map(d => ({
      id: d.id, name: d.name, paidOffMonth: d.paidOffMonth, interestPaid: r2(d.interestPaid),
      firstMonthPay: r2(d.firstMonthPay), firstMonthExtra: r2(d.firstMonthExtra), focusFrom: d.focusFrom,
    })),
  };
}

// Debts whose minimum payment doesn't even cover the monthly interest
export function underwaterDebts(debts) {
  return debts.filter(d => Number(d.balance) > 0 && Number(d.minPayment) <= Number(d.balance) * (Number(d.apr) / 100) / 12);
}

export function addMonths(fromDate, n) {
  const d = new Date(fromDate.getFullYear(), fromDate.getMonth() + n, 1);
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}
