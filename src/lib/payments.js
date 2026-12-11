// ── Was each debt paid this cycle? ───────────────────────────────────────────
// Payments come from the transactions you've imported (later: Plaid):
//   • the debt's own account: money arriving in the loan / card ("Payment Thank You")
//   • if that account has no data, Debt Payments / Transfers out of your bank
//     account whose description names the lender
// A payment counts for a due date if it lands after the previous due date and on
// or before this one. Up to 10 days after still counts, as "paid late".

const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const GRACE_LATE = 10; // a payment within 10 days after a due date counts as late for it; later ones count toward the next due date
const GENERIC = new Set(["CARD", "CREDIT", "LOAN", "AUTO", "BANK", "THE", "ACCOUNT", "CHECKING", "SAVINGS", "PERSONAL", "VISA", "MASTERCARD"]);

// Your renamed description plus the bank's original wording (if you renamed it)
const bankText = t => `${t.description || ""} ${t.originalDescription || ""}`;

// Due date for a given month; a due day of 31 in a 30-day month means the 30th

export function dueDateIn(year, month0, dueDay) {
  const last = new Date(year, month0 + 1, 0).getDate();
  return new Date(year, month0, Math.min(Number(dueDay) || last, last));
}

// allDebts: so one payment that covers several loans (e.g. two federal student loans
// billed together) is split between them by their monthly payment amounts.
export function paymentsFor(debt, transactions, allDebts = []) {
  if (debt.account) {
    const own = transactions.filter(t => t.account === debt.account);
    if (own.length) {
      const pays = own.filter(t => t.amount > 0 && (debt.kind === "loan" || t.category === "Transfer" || /PAYMENT|PYMT|PMT|AUTOPAY/i.test(bankText(t))));
      const dates = own.map(t => t.date).sort();
      return { payments: pays.map(t => ({ date: t.date, amount: t.amount })), source: "account", dataFrom: dates[0], dataThrough: dates.at(-1) };
    }
  }
  // You told us how it shows up in your bank (e.g. "HMG 9627" for "Online Payment … To HMG 9627")
  if (debt.payee && String(debt.payee).trim()) {
    const needle = String(debt.payee).toUpperCase().replace(/\s+/g, " ").trim();
    const out = transactions.filter(t => t.amount < 0 && t.account !== debt.account
      && bankText(t).toUpperCase().replace(/\s+/g, " ").includes(needle));
    const accts = new Set(out.map(t => t.account));
    const dates = transactions.filter(t => accts.has(t.account)).map(t => t.date).sort();
    const same = allDebts.filter(o => String(o.payee || "").toUpperCase().replace(/\s+/g, " ").trim() === needle);
    const total = same.reduce((s, o) => s + (Number(o.minPayment) || 0), 0);
    const share = same.length > 1 && total > 0 && Number(debt.minPayment) > 0 ? Number(debt.minPayment) / total : 1;
    return {
      payments: out.map(t => ({ date: t.date, amount: Math.round(-t.amount * share * 100) / 100 })),
      source: "bank", shared: share < 1 ? same.length : 0, dataFrom: dates[0] || null, dataThrough: dates.at(-1) || null,
    };
  }
  // Fallback: look for the payment leaving your bank account
  const words = String(debt.name).toUpperCase().split(/[^A-Z]+/).filter(w => w.length >= 4 && !GENERIC.has(w));
  if (!words.length) return { payments: [], source: "none", dataThrough: null };
  const out = transactions.filter(t => t.amount < 0 && ["Debt Payments", "Transfer"].includes(t.category) && t.account !== debt.account
    && words.some(w => bankText(t).toUpperCase().includes(w)));
  const bankDates = transactions.filter(t => t.account && t.account !== debt.account).map(t => t.date).sort();
  return { payments: out.map(t => ({ date: t.date, amount: -t.amount })), source: out.length ? "bank" : "none", dataFrom: bankDates[0] || null, dataThrough: bankDates.at(-1) || null };
}

// Statuses for the last `n` due dates up to (and including) the current one.
// status: paid | late | partial | upcoming | due-today | missed | no-data
export function paymentHistory(debt, transactions, today = new Date(), n = 6, allDebts = []) {
  const { payments, source, dataFrom, dataThrough, shared } = paymentsFor(debt, transactions, allDebts);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const todayIso = iso(t0);
  const cycles = [];
  for (let i = n - 1; i >= -1; i--) { // one extra cycle ahead so a payment made early for next month is found
    const d = dueDateIn(t0.getFullYear(), t0.getMonth() - i, debt.dueDay);
    cycles.push({ due: iso(d), prevDue: iso(dueDateIn(d.getFullYear(), d.getMonth() - 1, debt.dueDay)) });
  }
  const sorted = [...payments].sort((a, b) => a.date.localeCompare(b.date));
  const used = new Set();
  const min = Number(debt.minPayment) || 0;
  const results = cycles.map(c => {
    const inWindow = sorted.filter((p, k) => !used.has(k) && p.date > c.prevDue && p.date <= c.due);
    let late = false, picked = inWindow;
    if (!picked.length) {
      const lateEnd = iso(addDays(parse(c.due), GRACE_LATE));
      const k = sorted.findIndex((p, j) => !used.has(j) && p.date > c.due && p.date <= lateEnd);
      if (k >= 0 && c.due < todayIso) { picked = [sorted[k]]; late = true; }
    }
    for (const p of picked) used.add(sorted.indexOf(p));
    const paid = Math.round(picked.reduce((s, p) => s + p.amount, 0) * 100) / 100;
    const base = { due: c.due, paid, paidOn: picked.at(-1)?.date || null };
    if (picked.length) {
      if (min > 0 && paid < min * 0.98) return { ...base, status: "partial" };
      return { ...base, status: late ? "late" : "paid" };
    }
    if (c.due > todayIso) return { ...base, status: "upcoming" };
    if (c.due === todayIso) return { ...base, status: "due-today" };
    // Can't call it missed unless your imported data covers that whole stretch
    if (!dataThrough || dataThrough < c.due || !dataFrom || dataFrom > c.prevDue) return { ...base, status: "no-data" };
    return { ...base, status: "missed" };
  });
  // The "current" cycle: this month's due date (or next month's if it was already paid early)
  // A $0 balance means nothing is due right now (unless a payment came in anyway)
  const zero = debt.balance !== "" && debt.balance != null && Number(debt.balance) === 0;
  if (zero) for (const r of results.slice(n - 1)) if (!["paid", "late", "partial"].includes(r.status)) r.status = "nothing-due";
  const history = results.slice(0, n);
  const current = history.at(-1);
  const next = results.at(-1);
  return { history, current, next, dataThrough, source, shared, hasDueDay: !!Number(debt.dueDay) };
}

export const STATUS_TEXT = {
  paid: "Paid", late: "Paid late", partial: "Partly paid", upcoming: "Not paid yet",
  "due-today": "Due today", missed: "Not paid", "no-data": "No data yet", "nothing-due": "Nothing due ($0 balance)",
};

export function daysOld(dateStr, today = new Date()) {
  if (!dateStr) return null;
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((t0 - parse(dateStr)) / 86400000);
}

export const fmtShort = s => parse(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });
