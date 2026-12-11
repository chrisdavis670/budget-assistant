// ── Debt details: what each kind of debt needs, and what's missing ───────────

export const DEBT_KINDS = [["credit_card", "Credit card"], ["loan", "Loan"], ["other", "Other"]];
export const kindLabel = k => (DEBT_KINDS.find(([v]) => v === k) || [, "Other"])[1];

const has = v => v !== "" && v != null && !Number.isNaN(Number(v)) && Number(v) > 0;

// required = needed for the payoff plan or the calendar; the rest are nice to have
// Balance, APR and minimum can legitimately be 0 (paid-off card, 0% promo): "entered" is enough
export const entered = v => v !== "" && v != null && !Number.isNaN(Number(v));
export function missingInfo(d) {
  const out = [];
  const paidOff = entered(d.balance) && Number(d.balance) === 0;
  if (!entered(d.balance)) out.push({ field: "balance", label: "balance", required: true });
  if (!entered(d.apr)) out.push({ field: "apr", label: "APR", required: !paidOff });
  const calcMin = d.kind === "credit_card" && (d.minMode || "calc") === "calc";
  if (!calcMin && !paidOff && !entered(d.minPayment)) out.push({ field: "minPayment", label: d.kind === "loan" ? "monthly payment" : "minimum payment", required: true });
  // Nothing owed → nothing due, so dates are nice-to-have until you use the card again
  if (!has(d.dueDay)) out.push({ field: "dueDay", label: "due day", required: !paidOff });
  if (d.kind === "credit_card") {
    if (!has(d.closingDay)) out.push({ field: "closingDay", label: "statement closing day", required: !paidOff });
    if (!has(d.creditLimit)) out.push({ field: "creditLimit", label: "credit limit", required: false });
  }
  if (d.kind === "loan") {
    if (!has(d.termMonths)) out.push({ field: "termMonths", label: "loan term", required: false });
    if (!has(d.originalAmount)) out.push({ field: "originalAmount", label: "original amount", required: false });
  }
  return out;
}

export const DAY_FIELDS = ["dueDay", "closingDay"];
export const validDay = v => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 31;

// Blank fields from an import must never wipe out values you already saved
export function cleanDebtFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === "" || v == null || (typeof v === "number" && Number.isNaN(v))) continue;
    if (DAY_FIELDS.includes(k) && !validDay(v)) continue; // e.g. a due day of 800
    out[k] = v;
  }
  return out;
}

// Standard loan math: how many monthly payments of `payment` pay off `principal` at `apr`
export function estimateTermMonths(principal, apr, payment) {
  const L = Number(principal), P = Number(payment), r = Number(apr) / 1200;
  if (!(L > 0 && P > 0)) return null;
  let n;
  if (r === 0) n = L / P;
  else {
    if (r * L >= P) return null; // payment doesn't cover interest
    n = -Math.log(1 - (r * L) / P) / Math.log(1 + r);
  }
  // Loans are written in whole years/half-years; snap if it's close
  for (const step of [12, 6]) {
    const snapped = Math.round(n / step) * step;
    if (snapped > 0 && Math.abs(snapped - n) <= 1.5) return snapped;
  }
  return Math.round(n);
}

// "YYYY-MM-DD" + months → Date of the scheduled last payment month
export function loanEndDate(startDate, termMonths) {
  if (!startDate || !has(termMonths)) return null;
  const [y, m] = startDate.split("-").map(Number);
  return new Date(y, m - 1 + Number(termMonths), 1);
}

export const utilization = d => (has(d.creditLimit) && Number(d.balance) >= 0 ? Math.round((Number(d.balance) / Number(d.creditLimit)) * 100) : null);

// ── Credit cards: live balance + calculated minimum ──────────────────────────
// Most cards set the minimum as "a % of the balance plus that month's interest,
// but at least $X". Defaults below are typical (1% + interest, at least $35);
// you can adjust them per card to match your statement.
export const CARD_MIN_DEFAULTS = { minPct: 1, minFloor: 35 };

const orDefault = (v, d) => (v === "" || v == null || Number.isNaN(Number(v)) ? d : Number(v));
export function cardMinimum(balance, apr, minPct, minFloor) {
  minPct = orDefault(minPct, CARD_MIN_DEFAULTS.minPct);
  minFloor = orDefault(minFloor, CARD_MIN_DEFAULTS.minFloor);
  const b = Math.max(0, Number(balance) || 0);
  if (b === 0) return 0;
  const interest = b * (Number(apr) || 0) / 1200;
  const m = Math.max(Number(minFloor) || 0, b * (Number(minPct) || 0) / 100 + interest);
  return Math.round(Math.min(b, m) * 100) / 100;
}

// The card's balance moves with every purchase and payment in its CSV. Starting from the
// balance you entered (and the date you entered it), add what happened since.
export function estimatedBalance(debt, transactions) {
  if (debt.kind !== "credit_card" || !debt.account || !debt.balanceAsOf) return null;
  const since = transactions.filter(t => t.account === debt.account && t.date > debt.balanceAsOf);
  if (!since.length) return null;
  const est = Number(debt.balance) - since.reduce((s, t) => s + t.amount, 0);
  return { balance: Math.round(Math.max(0, est) * 100) / 100, through: since.map(t => t.date).sort().at(-1), count: since.length };
}

// The debt as the plan / tracking should see it today
export function liveDebt(debt, transactions = []) {
  const est = estimatedBalance(debt, transactions);
  const balance = est ? est.balance : Number(debt.balance) || 0;
  const calc = debt.kind === "credit_card" && (debt.minMode || "calc") === "calc";
  const minPayment = calc
    ? cardMinimum(balance, debt.apr, debt.minPct, debt.minFloor)
    : Number(debt.minPayment) || 0;
  return { ...debt, balance, minPayment, estimated: est, minCalculated: calc };
}
