// ── Loan account files (auto loans, personal loans, mortgages) ───────────────
// A loan's CSV is the mirror image of a bank account: a +$709.76 "transfer" is a
// payment the loan received, which is the same money that left your checking.
// So loan rows are never income or spending. What matters is the Balance column:
// current payoff balance, payment amount, due day, and the interest rate, which
// we can work out from how much the balance grows between payments.

const DAY = 86400000;
const toDay = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY;
const median = xs => { const a = [...xs].sort((x, y) => x - y); const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

// Oldest first. Rows on the same date keep the order the bank listed them in.
function chronological(txs) {
  const list = txs.map((t, i) => ({ ...t, _i: i }));
  const newestFirst = list.length > 1 && list[0].date > list.at(-1).date;
  if (newestFirst) list.reverse();
  return list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function looksLikeLoan(txs, fileName = "") {
  const withBal = txs.filter(t => t.balance != null);
  if (withBal.length < 2) return false;
  const text = `${fileName} ${txs.map(t => t.description).join(" ")}`.toUpperCase();
  if (/DISBURS|LOAN|PRINCIPAL|PAYOFF|AUTO ?FIN|ESCROW|MORTGAGE/.test(text)) return true;
  // Every amount positive, and the balance mostly goes DOWN when money comes in
  if (!txs.every(t => t.amount >= 0)) return false;
  const rows = chronological(withBal);
  let downs = 0;
  for (let i = 1; i < rows.length; i++) if (rows[i].balance < rows[i - 1].balance) downs++;
  return downs >= (rows.length - 1) * 0.6;
}

// Returns { rows (with loan sign + kind), balance, payment, dueDay, apr, payments }
export function analyzeLoan(txs) {
  const rows = chronological(txs);
  let prevBal = null;
  const out = rows.map(t => {
    let kind;
    if (prevBal == null) kind = /DISBURS|ADVANCE|ORIGINAT/i.test(t.description) || Math.abs(t.amount - t.balance) < 0.01 ? "advance" : "payment";
    else kind = t.balance < prevBal - 0.004 ? "payment" : "advance";
    if (t.balance != null) prevBal = t.balance;
    // Payments: money into the loan (+). Advances/fees: added to what you owe (−).
    const amount = kind === "payment" ? Math.abs(t.amount) : -Math.abs(t.amount);
    const { _i, ...rest } = t;
    return { ...rest, amount, loanKind: kind };
  });

  const payments = out.filter(r => r.loanKind === "payment");
  const counts = {};
  for (const p of payments) counts[p.amount.toFixed(2)] = (counts[p.amount.toFixed(2)] || 0) + 1;
  const payment = payments.length ? Number(Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]) : 0;
  // Only trust a due day if payments land within a few days of each other every month
  const days = payments.map(p => +p.date.slice(8, 10));
  const dueDay = days.length >= 2 && Math.max(...days) - Math.min(...days) <= 4 ? Math.round(median(days)) : "";

  // Daily simple interest: interest = balance after − balance before + payment
  const rates = [];
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1], b = out[i];
    if (b.loanKind !== "payment" || a.balance == null || b.balance == null || a.balance <= 0) continue;
    const days = toDay(b.date) - toDay(a.date);
    if (days < 15 || days > 62) continue;
    const interest = b.balance - a.balance + b.amount;
    if (interest < 0) continue;
    rates.push((interest / a.balance / days) * 365 * 100);
  }
  const aprRaw = rates.length >= 2 ? median(rates) : null;
  const apr = aprRaw != null && aprRaw >= 0 && aprRaw <= 40 ? Math.round(aprRaw * 100) / 100 : null;
  const latest = out.at(-1);
  // The loan's starting amount: everything added before the first payment
  // (e.g. amount financed + GAP insurance + fees). Only knowable if the file goes back that far.
  const firstPay = out.findIndex(r => r.loanKind === "payment");
  const opening = firstPay > 0 ? out.slice(0, firstPay) : [];
  const originalAmount = opening.length && /DISBURS|ADVANCE|ORIGINAT/i.test(opening.map(r => r.description).join(" "))
    ? Math.round(opening.reduce((s, r) => s - r.amount, 0) * 100) / 100 : null;
  const startDate = originalAmount ? opening[0].date : null;
  return { rows: out, asOf: latest?.date || null, originalAmount, startDate, balance: latest?.balance ?? null, payment, dueDay, apr, payments: payments.length, lastPayment: payments.at(-1)?.date || null };
}
