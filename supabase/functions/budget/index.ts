// @ts-nocheck
// Budget Assistant phone server. Paste this whole file into Supabase → Edge Functions → budget. Built from server/phone.js; don't edit here.

// src/lib/supabase.js
var num = (v) => v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v);
var int = (v) => num(v) == null ? null : Math.round(num(v));
var TABLES = {
  transactions: {
    table: "transactions",
    toRow: (t) => ({ id: t.id, date: t.date, description: t.description, original_description: t.originalDescription || null, bank_category: t.bankCategory || null, category_source: t.categorySource || null, merchant: t.merchant || null, amount: num(t.amount) ?? 0, category: t.category, account: t.account || null, source: t.source || null, notes: t.notes || null, updated_at: t.updatedAt }),
    fromRow: (r) => ({ id: r.id, date: r.date, description: r.description, ...r.original_description ? { originalDescription: r.original_description } : {}, ...r.bank_category ? { bankCategory: r.bank_category } : {}, ...r.category_source ? { categorySource: r.category_source } : {}, merchant: r.merchant || "", amount: Number(r.amount), category: r.category, account: r.account || "", source: r.source || "", notes: r.notes || "", updatedAt: r.updated_at })
  },
  budgets: {
    table: "budgets",
    toRow: (b) => ({ id: b.id, category: b.category, monthly_limit: num(b.monthlyLimit) ?? 0, updated_at: b.updatedAt }),
    fromRow: (r) => ({ id: r.id, category: r.category, monthlyLimit: Number(r.monthly_limit), updatedAt: r.updated_at })
  },
  debts: {
    table: "debts",
    toRow: (d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind || null,
      account: d.account || null,
      balance: num(d.balance),
      apr: num(d.apr),
      min_payment: num(d.minPayment),
      due_day: int(d.dueDay),
      closing_day: int(d.closingDay),
      credit_limit: num(d.creditLimit),
      original_amount: num(d.originalAmount),
      start_date: d.startDate || null,
      term_months: int(d.termMonths),
      balance_as_of: d.balanceAsOf || null,
      payee: d.payee || null,
      exclude_from_plan: !!d.excludeFromPlan,
      min_mode: d.minMode || null,
      min_pct: num(d.minPct),
      min_floor: num(d.minFloor),
      updated_at: d.updatedAt
    }),
    fromRow: (r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind || "",
      account: r.account || "",
      balance: r.balance == null ? "" : Number(r.balance),
      apr: r.apr == null ? "" : Number(r.apr),
      minPayment: r.min_payment == null ? "" : Number(r.min_payment),
      dueDay: r.due_day || "",
      closingDay: r.closing_day || "",
      creditLimit: r.credit_limit != null ? Number(r.credit_limit) : "",
      originalAmount: r.original_amount != null ? Number(r.original_amount) : "",
      startDate: r.start_date || "",
      termMonths: r.term_months || "",
      balanceAsOf: r.balance_as_of || "",
      payee: r.payee || "",
      excludeFromPlan: !!r.exclude_from_plan,
      minMode: r.min_mode || "",
      minPct: r.min_pct != null ? Number(r.min_pct) : "",
      minFloor: r.min_floor != null ? Number(r.min_floor) : "",
      updatedAt: r.updated_at
    })
  },
  categories: {
    table: "custom_categories",
    toRow: (c) => ({ id: c.id, name: c.name, kind: c.kind || "spending", updated_at: c.updatedAt }),
    fromRow: (r) => ({ id: r.id, name: r.name, kind: r.kind || "spending", updatedAt: r.updated_at })
  },
  // Reading plan (see src/lib/reading.js)
  readingBooks: {
    table: "reading_books",
    toRow: (b) => ({
      id: b.id,
      title: b.title,
      author: b.author || null,
      pages: Math.round(Number(b.pages) || 1),
      first_page: int(b.firstPage) || 1,
      track: b.track || "main",
      unit_label: b.unitLabel || null,
      unit_count: int(b.unitCount),
      note: b.note || null,
      plan_year: int(b.planYear),
      position: int(b.position) ?? 0,
      summary: b.summary || null,
      finished_on: b.finishedOn || null,
      cover_url: b.cover || null,
      updated_at: b.updatedAt
    }),
    fromRow: (r) => ({
      id: r.id,
      title: r.title,
      author: r.author || "",
      pages: Number(r.pages),
      firstPage: Number(r.first_page) || 1,
      track: r.track || "main",
      ...r.unit_label ? { unitLabel: r.unit_label, unitCount: Number(r.unit_count) } : {},
      note: r.note || "",
      planYear: r.plan_year ?? null,
      position: Number(r.position) || 0,
      summary: r.summary || "",
      finishedOn: r.finished_on || null,
      cover: r.cover_url || "",
      updatedAt: r.updated_at
    })
  },
  readingPlans: {
    table: "reading_plans",
    toRow: (p) => ({
      id: p.id,
      year: int(p.year),
      start_date: p.start,
      end_date: p.end,
      reminder_time: p.reminderTime || "09:00",
      catch_up_weeks: int(p.catchUpWeeks) || 0,
      daily_limit: Number(p.dailyLimit) || 12,
      minutes_per_page: Number(p.minutesPerPage) || 2.5,
      schedule: p.schedule || [],
      built_on: p.builtOn || null,
      updated_at: p.updatedAt
    }),
    fromRow: (r) => ({
      id: r.id,
      year: Number(r.year),
      start: r.start_date,
      end: r.end_date,
      reminderTime: r.reminder_time || "09:00",
      catchUpWeeks: Number(r.catch_up_weeks) || 0,
      dailyLimit: Number(r.daily_limit) || 12,
      minutesPerPage: Number(r.minutes_per_page) || 2.5,
      schedule: r.schedule || [],
      builtOn: r.built_on || null,
      updatedAt: r.updated_at
    })
  },
  readingLog: {
    table: "reading_log",
    toRow: (e) => ({ id: e.id, date: e.date, done: !!e.done, main: e.main || null, side: e.side || null, recap: e.recap || null, note: e.note || null, updated_at: e.updatedAt }),
    fromRow: (r) => ({ id: r.id, date: r.date, done: !!r.done, ...r.main ? { main: r.main } : {}, ...r.side ? { side: r.side } : {}, ...r.recap ? { recap: r.recap } : {}, note: r.note || "", updatedAt: r.updated_at })
  },
  savingsGoals: {
    table: "savings_goals",
    toRow: (g) => ({
      id: g.id,
      name: g.name,
      target: num(g.target) ?? 0,
      target_date: g.targetDate || null,
      source_type: g.sourceType || "manual",
      source: g.source || null,
      start_date: g.startDate || null,
      starting_amount: num(g.startingAmount) ?? 0,
      position: int(g.position) ?? 0,
      done_at: g.doneAt || null,
      updated_at: g.updatedAt
    }),
    fromRow: (r) => ({
      id: r.id,
      name: r.name,
      target: Number(r.target),
      targetDate: r.target_date || "",
      sourceType: r.source_type || "manual",
      source: r.source || "",
      startDate: r.start_date || "",
      startingAmount: Number(r.starting_amount) || 0,
      position: Number(r.position) || 0,
      doneAt: r.done_at || null,
      updatedAt: r.updated_at
    })
  },
  billNotes: {
    table: "bill_notes",
    toRow: (n) => ({ id: n.id, merchant: n.merchant, status: n.status, amount: num(n.amount), checked_on: n.checkedOn || null, updated_at: n.updatedAt }),
    fromRow: (r) => ({ id: r.id, merchant: r.merchant, status: r.status, amount: r.amount == null ? null : Number(r.amount), checkedOn: r.checked_on || "", updatedAt: r.updated_at })
  },
  rules: {
    table: "category_rules",
    toRow: (r) => ({ id: r.id, match_type: r.match, pattern: r.pattern, category: r.category, updated_at: r.updatedAt }),
    fromRow: (r) => ({ id: r.id, match: r.match_type, pattern: r.pattern, category: r.category, updatedAt: r.updated_at })
  }
};
var SYNCED_KINDS = Object.keys(TABLES);

// src/lib/categorize.js
var CATEGORIES = [
  "Income",
  "Housing",
  "Utilities",
  "Groceries",
  "Dining",
  "Transportation",
  "Gas",
  "Shopping",
  "Subscriptions",
  "Entertainment",
  "Health",
  "Insurance",
  "Personal Care",
  "Travel",
  "Education",
  "Kids & Family",
  "Gifts & Donations",
  "Debt Payments",
  "Fees & Interest",
  "Savings & Investing",
  "Transfer",
  "Uncategorized"
];
var BUILTIN_KINDS = { Income: "income", Transfer: "transfer", "Savings & Investing": "saving" };
var customKinds = {};
function setCustomCategoryKinds(categories = []) {
  customKinds = Object.fromEntries(categories.filter((c) => c.kind && c.kind !== "spending").map((c) => [c.name, c.kind]));
}
var categoryKind = (name) => BUILTIN_KINDS[name] || customKinds[name] || "spending";
function categoryList(custom = []) {
  const builtIn = CATEGORIES.filter((c) => c !== "Uncategorized");
  const extra = custom.map((c) => c.name).filter((n) => n && !CATEGORIES.includes(n));
  return [.../* @__PURE__ */ new Set([...builtIn, ...extra])].sort((a, b) => a.localeCompare(b, void 0, { sensitivity: "base" })).concat("Uncategorized");
}
var MEMBERSHIP = /\b(DASHPASS|DASH PASS|PRIME|MEMBERSHIP|SUBSCRIPTION|SUBSCRIP)\b/;
function serviceKey(d) {
  const first = d.replace(/^[^A-Z]+/, "").split(/[\s*#.]+/)[0];
  if (!first || first.length < 3) return null;
  if (first === "UBER" || first === "UBERTRIP" || first === "UBEREATS") {
    if (/\bONE\b/.test(d) || /UBER ?ONE/.test(d)) return "UBER ONE";
    if (/EATS/.test(d)) return "UBER EATS";
    return "UBER TRIP";
  }
  if (first === "LYFT" && /\bPINK\b/.test(d)) return "LYFT PINK";
  if (first === "GRUBHUB" && /\bPLUS\b/.test(d)) return "GRUBHUB PLUS";
  const m = d.match(MEMBERSHIP);
  if (m) return `${first.replace(/[^A-Z&+]/g, "")} ${m[1] === "DASH PASS" ? "DASHPASS" : m[1] === "SUBSCRIP" ? "SUBSCRIPTION" : m[1]}`;
  return null;
}
function merchantKey(description) {
  let d = String(description || "").toUpperCase();
  const ach = d.match(/ORIG CO NAME:\s*(.+?)\s+CO ENTRY DESCR:\s*(.*?)(?:\s+SEC:|$)(?:.*?IND ID:\s*([A-Z][A-Z .&'-]*))?/);
  if (ach) {
    const clean = (s) => (s || "").replace(/[^A-Z&' ]/g, " ").replace(/\s+/g, " ").trim().split(" ").filter((w) => w.length > 1 || w === "&").slice(0, 3).join(" ");
    const co = clean(ach[1]);
    if (/^(PAYPAL|SQUARE|STRIPE|VENMO|CASH APP|APPLE CASH|GOOGLE)/.test(co) && ach[3]) return `${co.split(" ")[0]} ${clean(ach[3]).split(" ").filter((w) => !["STANDARD", "INST", "XFER"].includes(w)).slice(0, 2).join(" ")}`.trim();
    return co || clean(ach[2]);
  }
  const p2p = d.match(/^(ZELLE|VENMO|CASH ?APP|APPLE CASH|PAYPAL)\b(?:\s+(?:PAYMENT|TRANSFER|SENT|RECEIVED|INST XFER|DEBIT|CREDIT))*\s+(TO|FROM)\s+([A-Z][A-Z'.-]*(?:\s+[A-Z][A-Z'.-]*)?)/);
  if (p2p) {
    const app = p2p[1].replace(/\s+/g, " ");
    const name = p2p[3].split(" ").filter((w) => !/\d/.test(w)).join(" ");
    return `${app} ${p2p[2]} ${name}`.replace(/'/g, "").trim();
  }
  const bill = d.match(/^(?:ONLINE |MOBILE |BILL |RECURRING )?(PAYMENT|TRANSFER|PMT)\b[^A-Z]*(?:[A-Z]*\d[A-Z\d]*\s+)*(TO|FROM)\s+(.+)$/);
  if (bill) {
    const name = bill[3].replace(/\d+\/\d+/g, " ").split(/\s+/).filter((w) => /^[A-Z][A-Z&.'-]*$/.test(w)).slice(0, 3).join(" ");
    if (name) return `${bill[1] === "PMT" ? "PAYMENT" : bill[1]} ${bill[2]} ${name}`.replace(/'/g, "");
  }
  d = d.replace(/^(POS |DEBIT CARD PURCHASE |DEBIT PURCHASE |PURCHASE AUTHORIZED ON \d\d\/\d\d |CHECKCARD \d+ |RECURRING PAYMENT |ACH DEBIT |ACH CREDIT )/, "");
  d = d.replace(/^(SQ ?\*|TST ?\*|SP ?\*|PP ?\*|PAYPAL ?\*|IN ?\*|DD ?\*|PY ?\*)/, "");
  const service = serviceKey(d);
  if (service) return service;
  d = d.replace(/[#*]\s*\S*/g, " ");
  d = d.replace(/\d+/g, " ");
  d = d.replace(/[^A-Z&+.' ]/g, " ").replace(/'/g, "");
  d = d.replace(/\.(COM|NET|ORG)\b/g, "");
  d = d.replace(/\b[A-Z]{2}\s*$/, "");
  d = d.replace(/\s+/g, " ").trim();
  const words = d.split(" ").filter(Boolean);
  while (words.length > 1 && words.at(-1).length === 1) words.pop();
  return words.slice(0, 3).join(" ");
}

// src/lib/report.js
var r2 = (n) => Math.round(n * 100) / 100;
var monthOf = (date) => String(date).slice(0, 7);
function monthLabel(ym, style = "long") {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: style, year: "numeric" });
}
function isSpending(t) {
  return t.amount < 0 && categoryKind(t.category) === "spending";
}
function isIncome(t) {
  return t.amount > 0 && categoryKind(t.category) === "income";
}
function monthSummary(transactions, ym) {
  return { ...summarize(transactions.filter((t) => monthOf(t.date) === ym)), month: ym };
}
function summarize(txs) {
  const income = r2(txs.filter(isIncome).reduce((s, t) => s + t.amount, 0));
  const byCategory = {};
  const savedBy = {};
  for (const t of txs) {
    const kind = categoryKind(t.category);
    if (kind === "saving") savedBy[t.category] = (savedBy[t.category] || 0) - t.amount;
    if (kind !== "spending") continue;
    byCategory[t.category] = (byCategory[t.category] || 0) - t.amount;
  }
  const saving = Object.entries(savedBy).map(([category, saved2]) => ({ category, saved: r2(saved2) })).filter((c) => Math.abs(c.saved) > 5e-3);
  const saved = r2(saving.reduce((s, c) => s + c.saved, 0));
  const categories = Object.entries(byCategory).map(([category, spent]) => ({ category, spent: r2(spent) })).filter((c) => c.spent > 5e-3).sort((a, b) => b.spent - a.spent);
  const spending = r2(categories.reduce((s, c) => s + c.spent, 0));
  const merchants = {};
  for (const t of txs.filter(isSpending)) {
    const k = merchantKey(t.description) || t.description;
    merchants[k] = merchants[k] || { merchant: k, spent: 0, count: 0 };
    merchants[k].spent -= t.amount;
    merchants[k].count++;
  }
  const topMerchants = Object.values(merchants).map((m) => ({ ...m, spent: r2(m.spent) })).sort((a, b) => b.spent - a.spent).slice(0, 8);
  return {
    income,
    spending,
    net: r2(income - spending),
    saved,
    saving,
    leftover: r2(income - spending - saved),
    savingsRate: income > 0 ? Math.round((income - spending) / income * 100) : null,
    categories,
    topMerchants,
    count: txs.length,
    uncategorized: txs.filter((t) => t.category === "Uncategorized").length
  };
}
function findRecurring(transactions, ignore = []) {
  const skip = new Set(ignore);
  const groups = {};
  for (const t of transactions.filter(isSpending)) {
    const k = merchantKey(t.description);
    if (!k || skip.has(k)) continue;
    (groups[k] = groups[k] || []).push(t);
  }
  const out = [];
  for (const [merchant, txs] of Object.entries(groups)) {
    const months = new Set(txs.map((t) => monthOf(t.date)));
    if (months.size < 2) continue;
    const byDate = [...txs].sort((x, y) => x.date.localeCompare(y.date));
    const latest = -byDate.at(-1).amount;
    const recent = byDate.slice(-3).map((t) => -t.amount);
    const close = (a, b) => Math.abs(a - b) <= Math.max(2, b * 0.15);
    const steady = recent.length >= 2 && (recent.every((a) => close(a, latest)) || close(recent.at(-2), latest) || recent.length >= 3 && close(recent[0], recent[1]));
    if (!steady) continue;
    const earlier = byDate.length > 1 ? -byDate.at(-2).amount : latest;
    out.push({
      merchant,
      amount: r2(latest),
      months: months.size,
      lastDate: byDate.at(-1).date,
      category: byDate.at(-1).category,
      ...Math.abs(earlier - latest) >= 0.01 ? { previous: r2(earlier) } : {}
      // price changed since last time
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

// src/lib/periods.js
var pad = (n) => String(n).padStart(2, "0");
var iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
var parse = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
var addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
var monthStart = (y, m) => new Date(y, m, 1);
var monthEnd = (y, m) => new Date(y, m + 1, 0);
var daysIn = (p) => Math.round((parse(p.end) - parse(p.start)) / 864e5) + 1;
var PRESETS = [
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
  { key: "all", label: "All time" }
];
function monthPeriod(ym) {
  const [y, m] = ym.split("-").map(Number);
  return { start: iso(monthStart(y, m - 1)), end: iso(monthEnd(y, m - 1)), label: monthLabel(ym), ym };
}
function resolvePeriod(sel, transactions = [], today = /* @__PURE__ */ new Date()) {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const y = t.getFullYear(), m = t.getMonth();
  const q = Math.floor(m / 3);
  const weekday2 = (t.getDay() + 6) % 7;
  const r = (s, e, label) => ({ start: iso(s), end: iso(e), label });
  switch (sel.key) {
    case "month":
      return monthPeriod(sel.ym);
    case "this-month":
      return { ...monthPeriod(`${y}-${pad(m + 1)}`), label: "This month" };
    case "last-month": {
      const d = monthStart(y, m - 1);
      return { ...monthPeriod(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`), label: "Last month" };
    }
    case "this-week":
      return r(addDays(t, -weekday2), t, "This week");
    case "last-week":
      return r(addDays(t, -weekday2 - 7), addDays(t, -weekday2 - 1), "Last week");
    case "last-7":
      return r(addDays(t, -6), t, "Last 7 days");
    case "last-30":
      return r(addDays(t, -29), t, "Last 30 days");
    case "last-90":
      return r(addDays(t, -89), t, "Last 90 days");
    case "this-quarter":
      return r(monthStart(y, q * 3), t, `Q${q + 1} ${y} so far`);
    case "last-quarter": {
      const s = monthStart(y, q * 3 - 3);
      return r(s, monthEnd(y, q * 3 - 1), `Q${Math.floor(s.getMonth() / 3) + 1} ${s.getFullYear()}`);
    }
    case "ytd":
      return r(new Date(y, 0, 1), t, `${y} so far`);
    case "last-year":
      return r(new Date(y - 1, 0, 1), new Date(y - 1, 11, 31), `${y - 1}`);
    case "last-12m":
      return r(new Date(y - 1, m + 1, 1), monthEnd(y, m), "Last 12 months");
    case "custom": {
      const [s, e] = [sel.start, sel.end].sort();
      return { start: s, end: e, label: `${fmtDay(s)} \u2013 ${fmtDay(e)}` };
    }
    case "all":
    default: {
      const dates = transactions.map((x) => x.date).sort();
      return { start: dates[0] || iso(t), end: dates.at(-1) || iso(t), label: "All time" };
    }
  }
}
function fmtDay(s, withYear = true) {
  return parse(s).toLocaleDateString("en-US", { month: "short", day: "numeric", ...withYear ? { year: "numeric" } : {} });
}
var inPeriod = (t, p) => t.date >= p.start && t.date <= p.end;
function rangeSummary(transactions, p) {
  return { ...summarize(transactions.filter((t) => inPeriod(t, p))), month: p.ym || null, period: p };
}
function previousPeriods(p, n = 3) {
  const out = [];
  if (p.ym) {
    let [y, m] = p.ym.split("-").map(Number);
    for (let i = 0; i < n; i++) {
      m--;
      if (m === 0) {
        m = 12;
        y--;
      }
      out.push(monthPeriod(`${y}-${pad(m)}`));
    }
    return out;
  }
  const len = daysIn(p);
  let end = addDays(parse(p.start), -1);
  for (let i = 0; i < n; i++) {
    const start = addDays(end, -(len - 1));
    out.push({ start: iso(start), end: iso(end), label: `${fmtDay(iso(start))} \u2013 ${fmtDay(iso(end))}` });
    end = addDays(start, -1);
  }
  return out;
}
function budgetScale(p) {
  return p.ym ? 1 : daysIn(p) / 30.44;
}

// src/lib/payments.js
var pad2 = (n) => String(n).padStart(2, "0");
var iso2 = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
var parse2 = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
var addDays2 = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
var GRACE_LATE = 10;
var GENERIC = /* @__PURE__ */ new Set(["CARD", "CREDIT", "LOAN", "AUTO", "BANK", "THE", "ACCOUNT", "CHECKING", "SAVINGS", "PERSONAL", "VISA", "MASTERCARD"]);
var bankText = (t) => `${t.description || ""} ${t.originalDescription || ""}`;
function dueDateIn(year, month0, dueDay) {
  const last = new Date(year, month0 + 1, 0).getDate();
  return new Date(year, month0, Math.min(Number(dueDay) || last, last));
}
function paymentsFor(debt, transactions, allDebts = []) {
  if (debt.account) {
    const own = transactions.filter((t) => t.account === debt.account);
    if (own.length) {
      const pays = own.filter((t) => t.amount > 0 && (debt.kind === "loan" || t.category === "Transfer" || /PAYMENT|PYMT|PMT|AUTOPAY/i.test(bankText(t))));
      const dates = own.map((t) => t.date).sort();
      return { payments: pays.map((t) => ({ date: t.date, amount: t.amount })), source: "account", dataFrom: dates[0], dataThrough: dates.at(-1) };
    }
  }
  if (debt.payee && String(debt.payee).trim()) {
    const needle = String(debt.payee).toUpperCase().replace(/\s+/g, " ").trim();
    const out2 = transactions.filter((t) => t.amount < 0 && t.account !== debt.account && bankText(t).toUpperCase().replace(/\s+/g, " ").includes(needle));
    const accts = new Set(out2.map((t) => t.account));
    const dates = transactions.filter((t) => accts.has(t.account)).map((t) => t.date).sort();
    const same = allDebts.filter((o) => String(o.payee || "").toUpperCase().replace(/\s+/g, " ").trim() === needle);
    const total = same.reduce((s, o) => s + (Number(o.minPayment) || 0), 0);
    const share = same.length > 1 && total > 0 && Number(debt.minPayment) > 0 ? Number(debt.minPayment) / total : 1;
    return {
      payments: out2.map((t) => ({ date: t.date, amount: Math.round(-t.amount * share * 100) / 100 })),
      source: "bank",
      shared: share < 1 ? same.length : 0,
      dataFrom: dates[0] || null,
      dataThrough: dates.at(-1) || null
    };
  }
  const words = String(debt.name).toUpperCase().split(/[^A-Z]+/).filter((w) => w.length >= 4 && !GENERIC.has(w));
  if (!words.length) return { payments: [], source: "none", dataThrough: null };
  const out = transactions.filter((t) => t.amount < 0 && ["Debt Payments", "Transfer"].includes(t.category) && t.account !== debt.account && words.some((w) => bankText(t).toUpperCase().includes(w)));
  const bankDates = transactions.filter((t) => t.account && t.account !== debt.account).map((t) => t.date).sort();
  return { payments: out.map((t) => ({ date: t.date, amount: -t.amount })), source: out.length ? "bank" : "none", dataFrom: bankDates[0] || null, dataThrough: bankDates.at(-1) || null };
}
function paymentHistory(debt, transactions, today = /* @__PURE__ */ new Date(), n = 6, allDebts = []) {
  const { payments, source, dataFrom, dataThrough: dataThrough2, shared } = paymentsFor(debt, transactions, allDebts);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const todayIso = iso2(t0);
  const cycles = [];
  for (let i = n - 1; i >= -1; i--) {
    const d = dueDateIn(t0.getFullYear(), t0.getMonth() - i, debt.dueDay);
    cycles.push({ due: iso2(d), prevDue: iso2(dueDateIn(d.getFullYear(), d.getMonth() - 1, debt.dueDay)) });
  }
  const sorted = [...payments].sort((a, b) => a.date.localeCompare(b.date));
  const used = /* @__PURE__ */ new Set();
  const min = Number(debt.minPayment) || 0;
  const results = cycles.map((c) => {
    const inWindow = sorted.filter((p, k) => !used.has(k) && p.date > c.prevDue && p.date <= c.due);
    let late = false, picked = inWindow;
    if (!picked.length) {
      const lateEnd = iso2(addDays2(parse2(c.due), GRACE_LATE));
      const k = sorted.findIndex((p, j) => !used.has(j) && p.date > c.due && p.date <= lateEnd);
      if (k >= 0 && c.due < todayIso) {
        picked = [sorted[k]];
        late = true;
      }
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
    if (!dataThrough2 || dataThrough2 < c.due || !dataFrom || dataFrom > c.prevDue) return { ...base, status: "no-data" };
    return { ...base, status: "missed" };
  });
  const zero = debt.balance !== "" && debt.balance != null && Number(debt.balance) === 0;
  if (zero) {
    for (const r of results.slice(n - 1)) if (!["paid", "late", "partial"].includes(r.status)) r.status = "nothing-due";
  }
  const history = results.slice(0, n);
  const current = history.at(-1);
  const next = results.at(-1);
  return { history, current, next, dataThrough: dataThrough2, source, shared, hasDueDay: !!Number(debt.dueDay) };
}
var STATUS_TEXT = {
  paid: "Paid",
  late: "Paid late",
  partial: "Partly paid",
  upcoming: "Not paid yet",
  "due-today": "Due today",
  missed: "Not paid",
  "no-data": "No data yet",
  "nothing-due": "Nothing due ($0 balance)"
};

// src/lib/reading.js
var pad3 = (n) => String(n).padStart(2, "0");
var iso3 = (d) => `${d.getFullYear()}-${pad3(d.getMonth() + 1)}-${pad3(d.getDate())}`;
var parse3 = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
var addDays3 = (s, n) => {
  const d = parse3(s);
  d.setDate(d.getDate() + n);
  return iso3(d);
};
var weekday = (s) => parse3(s).getDay();
var r1 = (n) => Math.round(n * 10) / 10;
var TRACKS = ["main", "side"];
var bookLength = (b) => Math.max(1, Math.round(Number(b.pages) || 1));
var printed = (b, offset) => (Number(b.firstPage) || 1) + offset - 1;
var toOffset = (b, page) => Math.max(0, Math.min(bookLength(b), Number(page) - (Number(b.firstPage) || 1) + 1));
function planBooks(books, year, track) {
  return books.filter((b) => b.planYear === year && (!track || (b.track || "main") === track)).sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.title).localeCompare(b.title));
}
function readingDates(start, end, catchUpWeeks = 0) {
  const last = addDays3(end, -7 * (Number(catchUpWeeks) || 0));
  const out = [];
  for (let d = start; d <= last; d = addDays3(d, 1)) if (weekday(d) !== 0) out.push(d);
  return out;
}
function positions(books, log = []) {
  const pos = {};
  for (const b of books) pos[b.id] = b.finishedOn ? bookLength(b) : 0;
  for (const e of log) {
    for (const part of [e.main, e.side]) {
      if (!part?.bookId || part.page == null) continue;
      const b = books.find((x) => x.id === part.bookId);
      if (b) pos[b.id] = Math.max(pos[b.id] || 0, toOffset(b, part.page));
    }
  }
  return pos;
}
function buildSchedule(plan, books, { from = plan.start, pos = {} } = {}) {
  const start = from > plan.start ? from : plan.start;
  const days = readingDates(start, plan.end, plan.catchUpWeeks);
  const kept = (plan.schedule || []).filter((d) => d.date < start);
  const fresh = new Map(days.map((d) => [d, { date: d, main: [], side: [] }]));
  for (const track of TRACKS) {
    const queue = planBooks(books, plan.year, track).map((b) => ({ b, done: Math.min(bookLength(b), pos[b.id] || 0) })).filter((x) => x.done < bookLength(x.b));
    const total = queue.reduce((s, x) => s + bookLength(x.b) - x.done, 0);
    if (!total || !days.length) continue;
    let qi = 0, at = queue[0].done, placed = 0;
    days.forEach((d, i) => {
      const target = Math.round(total * (i + 1) / days.length);
      let need = target - placed;
      while (need > 0 && qi < queue.length) {
        const { b } = queue[qi];
        const take = Math.min(need, bookLength(b) - at);
        fresh.get(d)[track].push({ bookId: b.id, from: at + 1, to: at + take });
        at += take;
        placed += take;
        need -= take;
        if (at >= bookLength(b)) {
          qi++;
          at = qi < queue.length ? queue[qi].done : 0;
        }
      }
    });
  }
  return [...kept, ...[...fresh.values()].filter((d) => d.main.length || d.side.length)];
}
function pace(plan, books, { from = plan.start, pos = {} } = {}) {
  const start = from > plan.start ? from : plan.start;
  const days = readingDates(start, plan.end, plan.catchUpWeeks).length;
  const left = (track) => planBooks(books, plan.year, track).reduce((s, b) => s + bookLength(b) - Math.min(bookLength(b), pos[b.id] || 0), 0);
  return { days, main: days ? r1(left("main") / days) : 0, side: days ? r1(left("side") / days) : 0, mainLeft: left("main"), sideLeft: left("side") };
}
var unitOf = (b, offset) => Math.min(b.unitCount, Math.max(1, Math.ceil(offset / (bookLength(b) / b.unitCount))));
function segLabel(seg, books, { short = false } = {}) {
  const b = books.find((x) => x.id === seg.bookId);
  if (!b) return "";
  const name = short ? shortTitle(b.title) : b.title;
  if (b.unitLabel && b.unitCount) {
    const u1 = unitOf(b, seg.from), u2 = unitOf(b, seg.to);
    return `${name}: ${b.unitLabel} ${u1}${u2 !== u1 ? `\u2013${u2}` : ""}`;
  }
  const p1 = printed(b, seg.from), p2 = printed(b, seg.to);
  return `${name} ${p1 === p2 ? `p. ${p1}` : `pp. ${p1}\u2013${p2}`}`;
}
var shortTitle = (t) => String(t).replace(/^The /, "").split(/[:(]/)[0].trim();
var dayLabel = (day2, books, opts) => [...day2.main, ...day2.side].map((s) => segLabel(s, books, opts)).join(" \xB7 ");
function trackDone(plan, books, pos, track) {
  return planBooks(books, plan.year, track).reduce((s, b) => s + Math.min(bookLength(b), pos[b.id] || 0), 0);
}
function cumByDay(plan, books, track) {
  const order = planBooks(books, plan.year, track);
  const before = {};
  let s = 0;
  for (const b of order) {
    before[b.id] = s;
    s += bookLength(b);
  }
  const out = [];
  for (const d of plan.schedule || []) {
    const segs = d[track];
    if (!segs?.length) continue;
    const last = segs[segs.length - 1];
    if (before[last.bookId] == null) continue;
    out.push({ date: d.date, cum: before[last.bookId] + last.to });
  }
  return { out, total: s, before, order };
}
function atCum(info, cum) {
  for (const b2 of info.order) if (cum < info.before[b2.id] + bookLength(b2)) return { book: b2, offset: cum - info.before[b2.id] };
  const b = info.order[info.order.length - 1];
  return b ? { book: b, offset: bookLength(b) } : null;
}
function readingStatus(plan, books, log = [], todayIso) {
  const pos = positions(books, log);
  const today = (plan.schedule || []).find((d) => d.date === todayIso) || null;
  const entry = log.filter((e) => e.date === todayIso).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))[0] || null;
  const tracks = {};
  for (const track of TRACKS) {
    const info = cumByDay(plan, books, track);
    const done = trackDone(plan, books, pos, track);
    const before = info.out.filter((d) => d.date < todayIso);
    const expected = before.length ? before[before.length - 1].cum : 0;
    const todayCum = info.out.find((d) => d.date === todayIso)?.cum ?? null;
    const behindDays = before.filter((d) => d.cum > done).length;
    const here = done < info.total ? atCum(info, done) : null;
    tracks[track] = {
      total: info.total,
      done,
      expected,
      behindPages: Math.max(0, expected - done),
      aheadPages: Math.max(0, done - (todayCum ?? expected)),
      behindDays,
      finished: info.total > 0 && done >= info.total,
      next: here ? { bookId: here.book.id, title: here.book.title, page: printed(here.book, here.offset + 1) } : null,
      goal: todayCum != null ? (() => {
        const a = atCum(info, todayCum);
        return a ? { bookId: a.book.id, title: a.book.title, page: printed(a.book, a.offset), offset: a.offset } : null;
      })() : null
    };
  }
  const isSunday = weekday(todayIso) === 0;
  const inPlan = todayIso >= plan.start && todayIso <= plan.end;
  return {
    date: todayIso,
    inPlan,
    isSunday,
    today,
    entry,
    done: !!entry?.done,
    pos,
    tracks,
    starts: todayIso < plan.start ? plan.start : null,
    firstDay: todayIso < plan.start ? (plan.schedule || [])[0] || null : null,
    needsRespread: tracks.main.behindDays > 12
  };
}
function recapsBetween(log, from, to) {
  return log.filter((e) => e.date >= from && e.date <= to && e.recap && (e.recap.idea || e.recap.why || e.recap.use)).sort((a, b) => a.date.localeCompare(b.date));
}
var weekStart = (s) => addDays3(s, -((weekday(s) + 6) % 7));
function finishedBy(entry, books) {
  return [entry?.main, entry?.side].filter(Boolean).map((p) => books.find((b) => b.id === p.bookId)).filter((b) => b && toOffset(b, (entry.main?.bookId === b.id ? entry.main : entry.side).page) >= bookLength(b) && !b.summary);
}
var DEFAULT_LIMIT = 12;
var DEFAULT_MIN_PER_PAGE = 2.5;
var LIMIT_SLACK = 0.5;
var limitOf = (plan) => Number(plan?.dailyLimit) || DEFAULT_LIMIT;
var minutesFor = (pages, plan) => Math.round(pages * (Number(plan?.minutesPerPage) || DEFAULT_MIN_PER_PAGE));
var totalPace = (plan, books, opts) => {
  const p = pace(plan, books, opts);
  return Math.round((p.main + p.side) * 10) / 10;
};
function holdOffSuggestion(plan, books, { from = plan.start, pos = {}, limit = limitOf(plan) } = {}) {
  const now = totalPace(plan, books, { from, pos });
  if (now <= limit + LIMIT_SLACK) return { over: false, pace: now, move: [] };
  const unstarted = planBooks(books, plan.year).filter((b) => !(pos[b.id] > 0));
  const without = (ids) => totalPace(plan, books.filter((b) => !ids.includes(b.id)), { from, pos });
  const single = unstarted.filter((b) => without([b.id]) <= limit + LIMIT_SLACK).sort((a, b) => (b.position ?? 0) - (a.position ?? 0))[0];
  if (single) return { over: true, pace: now, move: [single.id], after: without([single.id]) };
  const move = [];
  for (const b of [...unstarted].reverse()) {
    move.push(b.id);
    if (without(move) <= limit + LIMIT_SLACK) break;
  }
  return { over: true, pace: now, move, after: without(move) };
}
function finishedBooks(books, log = []) {
  const out = [];
  for (const b of books) {
    const mine = log.filter((e) => [e.main, e.side].some((p) => p?.bookId === b.id)).sort((x, y) => x.date.localeCompare(y.date));
    const reachedEnd = mine.find((e) => [e.main, e.side].some((p) => p?.bookId === b.id && toOffset(b, p.page) >= bookLength(b)));
    const finished = b.finishedOn || reachedEnd?.date || null;
    if (!finished) continue;
    const started = mine[0]?.date || finished;
    out.push({
      book: b,
      started,
      finished,
      days: Math.round((parse3(finished) - parse3(started)) / 864e5) + 1,
      recaps: mine.filter((e) => e.main?.bookId === b.id && e.recap && (e.recap.idea || e.recap.use)),
      hasSummary: !!b.summary
    });
  }
  return out.sort((a, b) => b.finished.localeCompare(a.finished));
}
function autoRespread(plan, books, log, today) {
  if (!plan?.schedule?.length || today > plan.end) return null;
  const early = today < plan.start;
  const pos = positions(books, log);
  const inPlan = books.filter((b) => b.planYear === plan.year);
  if (!inPlan.some((b) => (pos[b.id] || 0) > 0)) return null;
  if (!early) {
    const st = readingStatus(plan, books, log, today);
    if (!(st.tracks.main.aheadPages > 0 || st.tracks.side.aheadPages > 0)) return null;
  }
  const from = early ? plan.start : addDays3(today, 1);
  if (from > plan.end) return null;
  const schedule = buildSchedule(plan, books, { from, pos });
  if (JSON.stringify(schedule) === JSON.stringify(plan.schedule)) return null;
  return { ...plan, schedule, builtOn: today };
}
var DAILY = "daily";
var dailyCount = (b) => Math.max(1, Number(b?.unitCount) || 365);
var monthDay = (s) => parse3(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });
var dailyTitle = (t) => {
  const s = shortTitle(t);
  return s.length > 24 ? s.split(" ").slice(0, 3).join(" ") : s;
};
function dailyFor(plan, book, date) {
  if (!plan || !book || date < plan.start || date > plan.end) return null;
  const n = Math.round((parse3(date) - parse3(plan.start)) / 864e5) + 1;
  if (n < 1 || n > dailyCount(book)) return null;
  return { bookId: book.id, day: n, date, title: book.title, label: `${dailyTitle(book.title)}: day ${n} \xB7 ${monthDay(date)}` };
}
var dailyToday = (plan, books, date) => planBooks(books, plan?.year, DAILY).map((b) => dailyFor(plan, b, date)).filter(Boolean);
var dailyLabel = (plan, books, date) => dailyToday(plan, books, date).map((d) => d.label).join(" \xB7 ");

// src/lib/calendar.js
var pad4 = (n) => String(n).padStart(2, "0");
var iso4 = (d) => `${d.getFullYear()}-${pad4(d.getMonth() + 1)}-${pad4(d.getDate())}`;
var parse4 = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
var addDays4 = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
var daysBetween = (a, b) => Math.round((parse4(b) - parse4(a)) / 864e5);
var median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  return !n ? 0 : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
var r22 = (n) => Math.round(n * 100) / 100;
function monthsIn(start, end) {
  const out = [];
  const s = parse4(start), e = parse4(end);
  for (let y = s.getFullYear(), m = s.getMonth(); y < e.getFullYear() || y === e.getFullYear() && m <= e.getMonth(); m === 11 ? (y++, m = 0) : m++) out.push({ year: y, month0: m });
  return out;
}
var MIN_PAYCHECK = 100;
var NOT_PAY = /INTEREST|DIVIDEND|\bAPY\b|INVESTMENT INCOME|CASH ?BACK|REWARD|REDEMPTION|REFUND|RETURN|ADJUSTMENT|REVERSAL/i;
var payerKey = (t) => t.merchant || merchantKey(t.originalDescription || t.description) || t.description;
var looksLikePay = (t) => t.amount >= MIN_PAYCHECK && !NOT_PAY.test(`${t.description} ${t.originalDescription || ""}`);
function findPaydays(transactions, ignore = []) {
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
    const dates = [...new Set(txs.map((t) => t.date))].sort();
    if (dates.length < 3) continue;
    const recent = dates.slice(-8);
    const gaps = recent.slice(1).map((d, i) => daysBetween(recent[i], d));
    const gap = median(gaps);
    const amount = r22(median(txs.filter((t) => recent.includes(t.date)).map((t) => t.amount)));
    if (amount < MIN_PAYCHECK) continue;
    const last = dates.at(-1);
    const account = txs.at(-1).account;
    const name = cleanPayer(txs.at(-1).description, payer);
    const slack = gap >= 25 ? 5 : 3;
    const steady = gaps.filter((g) => Math.abs(g - gap) <= slack).length >= Math.ceil(gaps.length * 0.6);
    if (!steady) continue;
    if (gap >= 6 && gap <= 8) out.push({ key: payer, payer: name, amount, rhythm: "weekly", every: 7, last, account });
    else if (gap >= 13 && gap <= 16) {
      const days = [...new Set(recent.map((d) => parse4(d).getDate()))];
      const twiceMonthly = gaps.some((g) => g !== 14) && days.length <= 4;
      if (twiceMonthly) out.push({ key: payer, payer: name, amount, rhythm: "twice a month", days: commonDays(recent), last, account });
      else out.push({ key: payer, payer: name, amount, rhythm: "every 2 weeks", every: 14, last, account });
    } else if (gap >= 27 && gap <= 33) out.push({ key: payer, payer: name, amount, rhythm: "monthly", days: commonDays(recent).slice(0, 1), last, account });
  }
  return out.sort((a, b) => b.amount - a.amount);
}
function commonDays(dates) {
  const count = {};
  for (const d of dates) {
    const day2 = Math.min(parse4(d).getDate(), 28) <= 3 ? 1 : parse4(d).getDate() >= 28 ? 31 : parse4(d).getDate();
    count[day2] = (count[day2] || 0) + 1;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([d]) => Number(d)).sort((a, b) => a - b);
}
function cleanPayer(description, key) {
  const m = String(description).match(/ORIG CO NAME:\s*(.+?)\s+CO ENTRY/i);
  const raw = m ? m[1] : key;
  return raw.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\s+/g, " ").trim().slice(0, 40);
}
function paydayDates(p, start, end) {
  const out = [];
  if (p.every) {
    let d = parse4(p.last);
    while (iso4(d) < start) d = addDays4(d, p.every);
    for (; iso4(d) <= end; d = addDays4(d, p.every)) if (iso4(d) > p.last) out.push(iso4(d));
  } else {
    for (const { year, month0 } of monthsIn(start, end)) for (const day2 of p.days) {
      const d = dueDateIn(year, month0, day2);
      const s = iso4(d);
      if (s >= start && s <= end && s > p.last) out.push(s);
    }
  }
  return out;
}
function upcomingBills(transactions, today = /* @__PURE__ */ new Date(), ignore = []) {
  const cutoff = iso4(addDays4(today, -45));
  return findRecurring(transactions, ignore).filter((r) => r.lastDate >= cutoff && r.category !== "Debt Payments");
}
function billDates(b, start, end) {
  const day2 = parse4(b.lastDate).getDate();
  const out = [];
  for (const { year, month0 } of monthsIn(start, end)) {
    const s = iso4(dueDateIn(year, month0, day2));
    if (s >= start && s <= end && daysBetween(b.lastDate, s) >= 20) out.push(s);
  }
  return out;
}
function calendarEvents({ debts = [], transactions = [], start, end, today = /* @__PURE__ */ new Date(), ignorePayers = [], ignoreBills = [], reading = null }) {
  const events = [];
  const todayIso = iso4(today);
  for (const d of debts) {
    if (!Number(d.dueDay)) continue;
    const hist = paymentHistory(d, transactions, today, 36, debts);
    const known = new Map([...hist.history, hist.next].filter(Boolean).map((h) => [h.due, h]));
    for (const { year, month0 } of monthsIn(start, end)) {
      const due = iso4(dueDateIn(year, month0, d.dueDay));
      if (due < start || due > end) continue;
      const h = known.get(due);
      const zero = d.balance !== "" && d.balance != null && Number(d.balance) === 0;
      const status = h?.status || (due > todayIso ? zero ? "nothing-due" : "upcoming" : "no-data");
      events.push({
        id: `due-${d.id}-${due}`,
        date: due,
        kind: "due",
        debtId: d.id,
        title: `${d.name} due`,
        amount: Number(d.minPayment) || null,
        status,
        paid: h?.paid || 0,
        paidOn: h?.paidOn || null
      });
    }
    if (d.kind === "credit_card" && Number(d.closingDay)) {
      for (const { year, month0 } of monthsIn(start, end)) {
        const close = iso4(dueDateIn(year, month0, d.closingDay));
        if (close < start || close > end) continue;
        events.push({ id: `close-${d.id}-${close}`, date: close, kind: "closing", debtId: d.id, title: `${d.name} statement closes`, amount: null });
      }
    }
  }
  for (const p of findPaydays(transactions, ignorePayers)) {
    for (const date of paydayDates(p, start, end)) {
      events.push({ id: `pay-${slug(p.payer)}-${date}`, date, kind: "payday", title: `Payday: ${p.payer}`, amount: p.amount, rhythm: p.rhythm, account: p.account, expected: true });
    }
  }
  const skip = new Set(ignorePayers);
  for (const t of transactions.filter(isIncome)) {
    if (t.date >= start && t.date <= end && looksLikePay(t) && !skip.has(payerKey(t))) events.push({ id: `inc-${t.id}`, date: t.date, kind: "payday", title: `Paid: ${cleanPayer(t.description, t.merchant || merchantKey(t.description))}`, amount: t.amount, account: t.account, expected: false });
  }
  for (const b of upcomingBills(transactions, today, ignoreBills)) {
    for (const date of billDates(b, start, end)) {
      if (date < todayIso) continue;
      events.push({ id: `bill-${slug(b.merchant)}-${date}`, date, kind: "bill", title: b.merchant, merchant: b.merchant, amount: b.amount, previous: b.previous, category: b.category, expected: true });
    }
  }
  if (reading) events.push(...readingEvents(reading, start, end));
  const order = { reading: -1, due: 0, closing: 1, bill: 2, payday: 3 };
  return events.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
}
var slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
function untilNextPayday(events, today = /* @__PURE__ */ new Date()) {
  const t = iso4(today);
  const next = events.find((e) => e.kind === "payday" && e.expected && e.date > t);
  const until = next ? next.date : iso4(addDays4(today, 14));
  const owed = events.filter((e) => e.date >= t && e.date <= until && (e.kind === "due" && ["upcoming", "due-today", "partial"].includes(e.status) || e.kind === "bill"));
  return { next, until, owed, total: r22(owed.reduce((s, e) => s + (e.kind === "due" && e.status === "partial" ? Math.max(0, (e.amount || 0) - e.paid) : e.amount || 0), 0)) };
}
function readingEvents({ plans = [], books = [], log = [] }, start, end) {
  const out = [];
  const done = new Map(log.filter((e) => e.done).map((e) => [e.date, e]));
  for (const plan of plans) {
    const time = plan.reminderTime || "09:00";
    const covered = /* @__PURE__ */ new Set();
    const withDaily = (text, date) => {
      const d = dailyLabel(plan, books, date);
      return d ? text ? `${text} \xB7 ${d}` : d : text;
    };
    for (const d of plan.schedule || []) {
      if (d.date < start || d.date > end) continue;
      const st = done.get(d.date);
      covered.add(d.date);
      out.push({
        id: `read-${d.date}`,
        date: d.date,
        kind: "reading",
        time,
        minutes: 30,
        title: withDaily(dayLabel(d, books, { short: true }), d.date),
        full: withDaily(dayLabel(d, books), d.date),
        done: !!st,
        recap: st?.recap || null
      });
    }
    for (let x = parse4(start > plan.start ? start : plan.start); iso4(x) <= (end < plan.end ? end : plan.end); x = addDays4(x, 1)) {
      const day2 = iso4(x), st = done.get(day2);
      if (x.getDay() === 0) {
        out.push({ id: `review-${day2}`, date: day2, kind: "reading", review: true, time, minutes: 15, title: withDaily("Weekly reading review", day2), done: !!st, note: st?.note || "" });
      } else if (!covered.has(day2)) {
        const d = dailyLabel(plan, books, day2);
        if (d) out.push({ id: `daily-${day2}`, date: day2, kind: "reading", time, minutes: 10, title: d, full: d, done: false });
      }
    }
  }
  return out;
}

// src/lib/debtinfo.js
var DEBT_KINDS = [["credit_card", "Credit card"], ["loan", "Loan"], ["other", "Other"]];
var kindLabel = (k) => (DEBT_KINDS.find(([v]) => v === k) || [, "Other"])[1];
var entered = (v) => v !== "" && v != null && !Number.isNaN(Number(v));
var CARD_MIN_DEFAULTS = { minPct: 1, minFloor: 35 };
var orDefault = (v, d) => v === "" || v == null || Number.isNaN(Number(v)) ? d : Number(v);
function cardMinimum(balance, apr, minPct, minFloor) {
  minPct = orDefault(minPct, CARD_MIN_DEFAULTS.minPct);
  minFloor = orDefault(minFloor, CARD_MIN_DEFAULTS.minFloor);
  const b = Math.max(0, Number(balance) || 0);
  if (b === 0) return 0;
  const interest = b * (Number(apr) || 0) / 1200;
  const m = Math.max(Number(minFloor) || 0, b * (Number(minPct) || 0) / 100 + interest);
  return Math.round(Math.min(b, m) * 100) / 100;
}
function estimatedBalance(debt, transactions) {
  if (debt.kind !== "credit_card" || !debt.account || !debt.balanceAsOf) return null;
  const since = transactions.filter((t) => t.account === debt.account && t.date > debt.balanceAsOf);
  if (!since.length) return null;
  const est = Number(debt.balance) - since.reduce((s, t) => s + t.amount, 0);
  return { balance: Math.round(Math.max(0, est) * 100) / 100, through: since.map((t) => t.date).sort().at(-1), count: since.length };
}
function liveDebt(debt, transactions = []) {
  const est = estimatedBalance(debt, transactions);
  const balance = est ? est.balance : Number(debt.balance) || 0;
  const calc = debt.kind === "credit_card" && (debt.minMode || "calc") === "calc";
  const minPayment = calc ? cardMinimum(balance, debt.apr, debt.minPct, debt.minFloor) : Number(debt.minPayment) || 0;
  return { ...debt, balance, minPayment, estimated: est, minCalculated: calc };
}

// src/lib/debt.js
var MAX_MONTHS = 600;
var r23 = (n) => Math.round(n * 100) / 100;
function orderDebts(debts, strategy) {
  const list = [...debts];
  if (strategy === "snowball") list.sort((a, b) => a.balance - b.balance || b.apr - a.apr);
  else list.sort((a, b) => b.apr - a.apr || a.balance - b.balance);
  return list;
}
function simulatePayoff(debtsIn, extraMonthly = 0, strategy = "avalanche") {
  const debts = debtsIn.filter((d) => Number(d.balance) > 0).map((d) => ({
    id: d.id,
    name: d.name,
    balance: Number(d.balance) || 0,
    apr: Number(d.apr) || 0,
    minPayment: Math.max(0, Number(d.minPayment) || 0),
    interestPaid: 0,
    paidOffMonth: null,
    focusFrom: null,
    paidThisMonth: 0,
    firstMonthPay: 0,
    firstMonthExtra: 0
  }));
  const budget = debts.reduce((s, d) => s + d.minPayment, 0) + Math.max(0, Number(extraMonthly) || 0);
  const timeline = [{ month: 0, total: r23(debts.reduce((s, d) => s + d.balance, 0)) }];
  if (debts.length === 0) return { months: 0, totalInterest: 0, debts: [], timeline, stuck: false, monthlyBudget: 0 };
  let month = 0;
  while (debts.some((d) => d.balance > 5e-3) && month < MAX_MONTHS) {
    month++;
    for (const d of debts) {
      if (d.balance <= 0) continue;
      const interest = d.balance * (d.apr / 100) / 12;
      d.balance += interest;
      d.interestPaid += interest;
    }
    let available = budget;
    for (const d of debts) {
      d.paidThisMonth = 0;
      if (d.balance <= 0) continue;
      const pay = Math.min(d.minPayment, d.balance, available);
      d.balance -= pay;
      available -= pay;
      d.paidThisMonth += pay;
    }
    for (const d of orderDebts(debts.filter((x) => x.balance > 5e-3), strategy)) {
      if (available <= 5e-3) break;
      const pay = Math.min(d.balance, available);
      d.balance -= pay;
      available -= pay;
      d.paidThisMonth += pay;
      if (pay > 5e-3 && d.focusFrom == null) d.focusFrom = month;
      if (month === 1) d.firstMonthExtra += pay;
    }
    if (month === 1) for (const d of debts) d.firstMonthPay = d.paidThisMonth;
    for (const d of debts) {
      if (d.balance <= 5e-3 && d.paidOffMonth == null) {
        d.balance = 0;
        d.paidOffMonth = month;
      }
    }
    timeline.push({ month, total: r23(debts.reduce((s, d) => s + Math.max(0, d.balance), 0)) });
  }
  const stuck = debts.some((d) => d.balance > 5e-3);
  return {
    months: stuck ? null : month,
    totalInterest: r23(debts.reduce((s, d) => s + d.interestPaid, 0)),
    monthlyBudget: r23(budget),
    stuck,
    timeline,
    debts: debts.map((d) => ({
      id: d.id,
      name: d.name,
      paidOffMonth: d.paidOffMonth,
      interestPaid: r23(d.interestPaid),
      firstMonthPay: r23(d.firstMonthPay),
      firstMonthExtra: r23(d.firstMonthExtra),
      focusFrom: d.focusFrom
    }))
  };
}
function addMonths(fromDate, n) {
  const d = new Date(fromDate.getFullYear(), fromDate.getMonth() + n, 1);
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

// src/lib/eventtext.js
var isPaid = (e) => ["paid", "late"].includes(e.status);
function zonedTime(date, hhmm, tz) {
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = String(hhmm || "09:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const offset = (at) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at;
  };
  let t = guess - offset(guess);
  t = guess - offset(t);
  return new Date(t);
}
var money = (n) => `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
function eventText(e) {
  let summary, description = "", colorId, remind = [];
  if (e.kind === "due") {
    const done = isPaid(e);
    summary = `${done ? "\u2705" : e.status === "missed" ? "\u26A0\uFE0F" : "\u{1F4B3}"} ${e.title}${e.amount ? ` ${money(e.amount)}` : ""}${done ? " \xB7 paid" : e.status === "partial" ? " \xB7 partly paid" : ""}`;
    description = `Status: ${STATUS_TEXT[e.status] || e.status}${e.paidOn ? `
Paid ${money(e.paid)} on ${e.paidOn}` : ""}${e.amount ? `
Payment: ${money(e.amount)}` : ""}`;
    colorId = { paid: "10", late: "5", partial: "5", missed: "11", "due-today": "5", upcoming: "9", "no-data": "8", "nothing-due": "8" }[e.status] || "9";
    if (!done && e.status !== "nothing-due") remind = [3780, 900];
  } else if (e.kind === "reading") {
    colorId = e.done ? "10" : "7";
    if (e.review) {
      summary = `${e.done ? "\u2705" : "\u{1F5D2}\uFE0F"} Reading review (10 min)`;
      description = `Re-read this week's recaps, then pick one idea to apply this week.${e.note ? `
This week: ${e.note}` : ""}`;
    } else {
      summary = `${e.done ? "\u2705" : "\u{1F4D6}"} ${e.title}`;
      description = `Today: ${e.full || e.title}

1. Skim the chapter headings (2 min)
2. Read with a pen; mark 1\u20132 ideas (20 min)
3. 3-line recap: the idea, why it matters, how you'll use it

Tell Claude "I finished today's reading" with your recap, or check it off in the app.${e.recap?.idea ? `

Your recap: ${e.recap.idea}` : ""}`;
    }
    if (!e.done) remind = [0];
  } else if (e.kind === "week") {
    summary = `\u{1F5D3}\uFE0F ${e.title}`;
    colorId = "9";
    description = e.full || "";
    remind = [0];
  } else if (e.kind === "closing") {
    summary = `\u{1F9FE} ${e.title}`;
    colorId = "3";
    description = "Purchases after today go on next month's statement. Paying the balance down before today lowers the balance that gets reported to credit bureaus.";
  } else if (e.kind === "payday") {
    summary = `\u{1F4B5} ${e.expected ? "Payday" : "Paid"}${e.amount ? ` ~${money(Math.round(e.amount))}` : ""}${e.title.includes(":") ? ` \xB7 ${e.title.split(": ")[1]}` : ""}`;
    colorId = "2";
    description = e.expected ? `Expected (${e.rhythm}), based on your past deposits${e.account ? ` into ${e.account}` : ""}.` : `Deposited${e.account ? ` into ${e.account}` : ""}.`;
  } else {
    summary = `\u{1F501} ${e.title} ${money(e.amount)}`;
    colorId = "6";
    description = `Charged around this day (${e.category}). Amount is your most recent charge${e.previous != null ? ` (was ${money(e.previous)} before that)` : ""}.`;
  }
  return { summary, description: `${description}

\u2014 from Budget Assistant`.trim(), colorId, remind };
}

// src/lib/ics.js
var pad5 = (n) => String(n).padStart(2, "0");
var ymd = (s) => s.replace(/-/g, "");
var nextDay = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return `${t.getUTCFullYear()}${pad5(t.getUTCMonth() + 1)}${pad5(t.getUTCDate())}`;
};
var stamp = (d) => `${d.getUTCFullYear()}${pad5(d.getUTCMonth() + 1)}${pad5(d.getUTCDate())}T${pad5(d.getUTCHours())}${pad5(d.getUTCMinutes())}${pad5(d.getUTCSeconds())}Z`;
var esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
function fold(line) {
  const out = [];
  let cur = "", bytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}
function toICS(events, { name = "Budget Assistant", now = /* @__PURE__ */ new Date(), timeZone = "America/New_York" } = {}) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Budget Assistant//Money calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(name)}`,
    "X-WR-CALDESC:Due dates\\, paydays and bills from Budget Assistant",
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
    "X-PUBLISHED-TTL:PT15M"
    // as often as iPhones allow (Settings → Calendar → Fetch New Data)
  ];
  for (const e of events) {
    const t = eventText(e);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${esc(e.id)}@budget-assistant`,
      `DTSTAMP:${stamp(now)}`,
      ...e.time ? (() => {
        const s = zonedTime(e.date, e.time, timeZone);
        return [`DTSTART:${stamp(s)}`, `DTEND:${stamp(new Date(s.getTime() + (e.minutes || 30) * 6e4))}`];
      })() : [`DTSTART;VALUE=DATE:${ymd(e.date)}`, `DTEND;VALUE=DATE:${nextDay(e.date)}`],
      `SUMMARY:${esc(t.summary)}`,
      `DESCRIPTION:${esc(t.description)}`,
      "TRANSP:TRANSPARENT"
    );
    for (const m of t.remind) {
      const h = Math.floor(m / 60), min = m % 60;
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(t.summary)}`, `TRIGGER:${m ? `-PT${h}H${min ? `${min}M` : ""}` : "PT0M"}`, "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// src/lib/recovery.js
var ROUNDS = 15e4;
var subtle = () => globalThis.crypto.subtle;
var unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function normalizeCode(code) {
  return String(code || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
}
async function derive(code, saltBytes) {
  const key = await subtle().importKey("raw", new TextEncoder().encode(normalizeCode(code)), "PBKDF2", false, ["deriveBits"]);
  return subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: ROUNDS }, key, 256);
}
async function codeMatches(code, row) {
  if (!row?.salt || !row?.hash) return false;
  const got = new Uint8Array(await derive(code, unb64(row.salt)));
  const want = unb64(row.hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

// src/lib/bills.js
var pad6 = (n) => String(n).padStart(2, "0");
var iso5 = (d) => `${d.getFullYear()}-${pad6(d.getMonth() + 1)}-${pad6(d.getDate())}`;
var parse5 = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
var addDays5 = (s, n) => {
  const d = parse5(s);
  d.setDate(d.getDate() + n);
  return iso5(d);
};
var r24 = (n) => Math.round(n * 100) / 100;
var nice = (s) => parse5(s).toLocaleDateString("en-US", { month: "short", day: "numeric", ...s.slice(0, 4) !== String((/* @__PURE__ */ new Date()).getFullYear()) ? { year: "numeric" } : {} });
var median2 = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
function nextMonthSameDay(s) {
  const d = parse5(s), day2 = d.getDate();
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const last = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
  return iso5(new Date(n.getFullYear(), n.getMonth(), Math.min(day2, last)));
}
var dataThrough = (transactions) => transactions.reduce((m, t) => t.date > m ? t.date : m, "");
function cancelledBills(transactions, notes = []) {
  const last = {};
  for (const t of transactions.filter(isSpending)) {
    const k = merchantKey(t.description);
    if (k && (!last[k] || t.date > last[k])) last[k] = t.date;
  }
  return notes.filter((n) => n.status === "cancelled" && !(last[n.merchant] > (n.checkedOn || ""))).map((n) => n.merchant);
}
function billAlerts({ transactions = [], ignoreBills = [], notes = [] } = {}) {
  const through = dataThrough(transactions);
  if (!through) return [];
  const byNote = new Map(notes.map((n) => [n.merchant, n]));
  const cancelled = new Set(cancelledBills(transactions, notes));
  const recurring = findRecurring(transactions, ignoreBills).filter((r) => r.category !== "Debt Payments" && !cancelled.has(r.merchant));
  const charges = {};
  for (const t of transactions.filter(isSpending)) {
    const k = merchantKey(t.description);
    if (k) (charges[k] = charges[k] || []).push(t);
  }
  const out = [];
  const monthOf2 = (d) => d.slice(0, 7);
  const seen = new Set(recurring.map((r) => r.merchant));
  const skip = /* @__PURE__ */ new Set([...ignoreBills, ...cancelled]);
  for (const [merchant, all] of Object.entries(charges)) {
    if (skip.has(merchant)) continue;
    const list = [...all].sort((a, b) => a.date.localeCompare(b.date));
    const last = list.at(-1), before = list.slice(0, -1).slice(-6).map((t) => -t.amount);
    if (before.length < 2 || new Set(list.slice(0, -1).map((t) => monthOf2(t.date))).size < 2) continue;
    if (last.category === "Debt Payments" || last.date < addDays5(through, -45)) continue;
    const usual = r24(median2(before));
    if (!before.every((a) => Math.abs(a - usual) <= Math.max(2, usual * 0.15))) continue;
    const latest = r24(-last.amount), diff = r24(latest - usual);
    const note = byNote.get(merchant);
    const accepted = note && note.status === "price" && Math.abs((note.amount || 0) - latest) < 0.01;
    if (accepted || Math.abs(diff) < 5 || Math.abs(diff) < usual * 0.1) continue;
    seen.add(merchant);
    out.push({
      id: `${diff > 0 ? "up" : "down"}:${merchant}`,
      kind: diff > 0 ? "up" : "down",
      tone: diff > 0 ? "warn" : "good",
      merchant,
      category: last.category,
      amount: latest,
      usual,
      diff,
      date: last.date,
      text: diff > 0 ? `${merchant} went up to $${latest.toFixed(2)} (usually about $${usual.toFixed(2)}, +$${diff.toFixed(2)}).` : `${merchant} went down to $${latest.toFixed(2)} (usually about $${usual.toFixed(2)}).`
    });
  }
  for (const r of recurring) {
    const list = (charges[r.merchant] || []).sort((a, b) => a.date.localeCompare(b.date));
    const note = byNote.get(r.merchant);
    const latest = r.amount;
    const first = list[0]?.date;
    if (first && first >= addDays5(through, -70) && !(note && (note.status === "active" || note.status === "price"))) {
      out.push({
        id: `new:${r.merchant}`,
        kind: "new",
        tone: "info",
        merchant: r.merchant,
        category: r.category,
        amount: latest,
        date: first,
        text: `New recurring charge: ${r.merchant}, about $${latest.toFixed(2)} a month (since ${nice(first)}).`
      });
    }
    const expected = nextMonthSameDay(r.lastDate);
    const okUntil = note?.status === "active" ? note.checkedOn || "" : "";
    if (addDays5(expected, 10) <= through && okUntil < expected) {
      out.push({
        id: `missing:${r.merchant}`,
        kind: "missing",
        tone: "warn",
        merchant: r.merchant,
        category: r.category,
        amount: latest,
        date: expected,
        text: `${r.merchant} (about $${latest.toFixed(2)}) usually charges around the ${parse5(r.lastDate).getDate()}${ordinal(parse5(r.lastDate).getDate())} but hasn't shown up since ${nice(r.lastDate)}. Did you cancel it?`
      });
    }
  }
  const order = { missing: 0, up: 1, new: 2, down: 3 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || b.amount - a.amount);
}
var ordinal = (n) => n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th";

// src/lib/goals.js
var pad7 = (n) => String(n).padStart(2, "0");
var iso6 = (d) => `${d.getFullYear()}-${pad7(d.getMonth() + 1)}-${pad7(d.getDate())}`;
var r25 = (n) => Math.round(n * 100) / 100;
function contributions(goal, transactions) {
  const from = goal.startDate || "0000-00-00";
  if (goal.sourceType === "category") return transactions.filter((t) => t.category === goal.source && t.date >= from).map((t) => ({ date: t.date, amount: -t.amount }));
  if (goal.sourceType === "account") return transactions.filter((t) => (t.account || "") === goal.source && t.date >= from).map((t) => ({ date: t.date, amount: t.amount }));
  return [];
}
function goalProgress(goal, transactions = [], today = /* @__PURE__ */ new Date()) {
  const target = Number(goal.target) || 0;
  const list = contributions(goal, transactions);
  const saved = r25((Number(goal.startingAmount) || 0) + list.reduce((s, c) => s + c.amount, 0));
  const pct = target > 0 ? Math.max(0, Math.min(100, Math.round(saved / target * 100))) : 0;
  const remaining = r25(Math.max(0, target - saved));
  const t = new Date(today.getFullYear(), today.getMonth(), 1);
  const from3 = iso6(new Date(t.getFullYear(), t.getMonth() - 3, 1)), to3 = iso6(new Date(t.getFullYear(), t.getMonth(), 0));
  const recentMonthly = r25(list.filter((c) => c.date >= from3 && c.date <= to3).reduce((s, c) => s + c.amount, 0) / 3);
  let monthsLeft = null, perMonth = null;
  if (goal.targetDate) {
    const [y, m] = goal.targetDate.split("-").map(Number);
    monthsLeft = Math.max(0, (y - today.getFullYear()) * 12 + (m - 1 - today.getMonth()));
    perMonth = remaining > 0 ? r25(remaining / Math.max(1, monthsLeft)) : 0;
  }
  const status = remaining <= 0 ? "done" : goal.sourceType === "manual" ? perMonth != null ? "set" : "no-date" : perMonth == null ? "no-date" : recentMonthly >= perMonth * 0.95 ? "on-track" : "behind";
  return { saved, pct, remaining, recentMonthly, monthsLeft, perMonth, status };
}
var STATUS_WORDS = { done: "Reached \u{1F389}", "on-track": "On track", behind: "Behind", "no-date": "No target date", set: "" };

// src/lib/week.js
var addDays6 = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
var money2 = (n) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
var day = (s) => parse4(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
function weekAhead({ debts = [], transactions = [], budgets = [], billNotes = [], billIgnore = [], paydayIgnore = [], reading = null, goals = [], today = /* @__PURE__ */ new Date() } = {}) {
  const start = iso4(today), end = iso4(addDays6(today, 6));
  const ignoreBills = [...billIgnore, ...cancelledBills(transactions, billNotes)];
  const base = { debts, transactions, today, ignorePayers: paydayIgnore, ignoreBills };
  const events = calendarEvents({ ...base, start, end, reading });
  const ahead = calendarEvents({ ...base, start, end: iso4(addDays6(today, 45)) });
  const beforePayday = untilNextPayday(ahead, today);
  const payments = events.filter((e) => e.kind === "due" || e.kind === "bill");
  const paydays = events.filter((e) => e.kind === "payday" && e.expected);
  const readingDays = events.filter((e) => e.kind === "reading");
  const unpaid = payments.filter((e) => e.kind === "bill" || ["upcoming", "due-today", "partial", "no-data", "missed"].includes(e.status));
  const ym = start.slice(0, 7);
  const spent = monthSummary(transactions, ym).categories;
  const budgetFlags = budgets.map((b) => {
    const limit = Number(b.monthlyLimit) || 0;
    const s = spent.find((c) => c.category === b.category)?.spent || 0;
    return { category: b.category, spent: s, limit, pct: limit ? Math.round(s / limit * 100) : 0 };
  }).filter((b) => b.limit > 0 && b.pct >= 85).sort((a, b) => b.pct - a.pct);
  const through = dataThrough(transactions);
  const staleDays = through ? Math.round((parse4(start) - parse4(through)) / 864e5) : null;
  const goalList = goals.filter((g) => !g.doneAt).map((g) => ({ goal: g, ...goalProgress(g, transactions, today) }));
  return {
    start,
    end,
    payments,
    unpaid,
    paydays,
    readingDays,
    owedThisWeek: Math.round(unpaid.reduce((s, e) => s + (e.kind === "due" && e.status === "partial" ? Math.max(0, (e.amount || 0) - (e.paid || 0)) : e.amount || 0), 0) * 100) / 100,
    beforePayday: { next: beforePayday.next, total: beforePayday.total, until: beforePayday.until },
    budgets: budgetFlags,
    alerts: billAlerts({ transactions, ignoreBills: billIgnore, notes: billNotes }),
    goals: goalList,
    dataThrough: through || null,
    stale: staleDays != null && staleDays > 7,
    staleDays
  };
}
function weekText(w) {
  const L = [];
  L.push(`Week of ${day(w.start)} \u2013 ${day(w.end)}`);
  L.push("");
  if (w.unpaid.length) {
    L.push(`TO PAY (${money2(w.owedThisWeek)}):`);
    for (const e of w.unpaid) L.push(`\u2022 ${day(e.date)}: ${e.title}${e.amount ? ` ${money2(e.amount)}` : ""}${e.kind === "due" && e.status === "partial" ? " (partly paid)" : ""}`);
  } else L.push("TO PAY: nothing due this week.");
  const paid = w.payments.filter((e) => e.kind === "due" && ["paid", "late"].includes(e.status));
  if (paid.length) L.push(`Already paid: ${paid.map((e) => e.title.replace(/ due$/, "")).join(", ")}.`);
  L.push("");
  if (w.paydays.length) L.push(`PAYDAY: ${w.paydays.map((e) => `${day(e.date)} ~${money2(Math.round(e.amount || 0))}`).join(", ")}`);
  if (w.beforePayday.next) L.push(`Still to pay before your next payday (${day(w.beforePayday.next.date)}): ${money2(w.beforePayday.total)}`);
  if (w.budgets.length) {
    L.push("");
    L.push("BUDGETS TO WATCH:");
    for (const b of w.budgets) L.push(`\u2022 ${b.category}: ${money2(b.spent)} of ${money2(b.limit)} (${b.pct}%)`);
  }
  const alerts = w.alerts.filter((a) => a.kind !== "down");
  if (alerts.length) {
    L.push("");
    L.push("BILL CHANGES:");
    for (const a of alerts) L.push(`\u2022 ${a.text}`);
  }
  const read = w.readingDays.filter((e) => !e.review);
  if (read.length) {
    L.push("");
    L.push(`READING (${read.length} day${read.length === 1 ? "" : "s"}${w.readingDays.some((e) => e.review) ? " + Sunday review" : ""}):`);
    for (const e of read) L.push(`\u2022 ${day(e.date)}: ${e.full || e.title}${e.done ? " \u2713" : ""}`);
  }
  if (w.goals.length) {
    L.push("");
    L.push("SAVINGS GOALS:");
    for (const g of w.goals) L.push(`\u2022 ${g.goal.name}: ${money2(g.saved)} of ${money2(g.goal.target)} (${g.pct}%)${g.perMonth ? `, ${money2(g.perMonth)}/month to stay on track` : ""}`);
  }
  if (w.stale) {
    L.push("");
    L.push(`Note: your bank data only runs through ${day(w.dataThrough)}. Import new statements so paid/not paid is accurate.`);
  }
  return L.join("\n");
}
function weekEvent(w, today = /* @__PURE__ */ new Date(), text = weekText(w)) {
  const d = parse4(iso4(today));
  const monday = addDays6(d, (8 - d.getDay()) % 7);
  return {
    id: `week-${iso4(monday)}`,
    date: iso4(monday),
    kind: "week",
    time: "08:00",
    minutes: 15,
    title: `Week ahead: ${w.unpaid.length ? `${money2(w.owedThisWeek)} to pay` : "nothing due"}`,
    full: text
  };
}

// server/phone.js
var VERSION = "1.3.0";
var env = (name) => (globalThis.Deno ? Deno.env.get(name) : globalThis.process?.env?.[name]) || "";
function dbKey() {
  try {
    const keys = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}");
    if (keys.default) return keys.default;
  } catch {
  }
  return env("SUPABASE_SERVICE_ROLE_KEY");
}
async function db(path, { from, fetchImpl = fetch } = {}) {
  const key = dbKey();
  const headers = { apikey: key, Accept: "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  if (from != null) headers.Range = `${from}-${from + 999}`;
  const res = await fetchImpl(`${env("SUPABASE_URL").replace(/\/+$/, "")}/rest/v1/${path}`, { headers });
  if (!res.ok) throw new Error(`Database: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
async function dbWrite(path, { method = "POST", body, fetchImpl = fetch, prefer = "resolution=merge-duplicates,return=minimal" } = {}) {
  const key = dbKey();
  const headers = { apikey: key, "Content-Type": "application/json", Prefer: prefer };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const res = await fetchImpl(`${env("SUPABASE_URL").replace(/\/+$/, "")}/rest/v1/${path}`, { method, headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Database: ${res.status} ${(await res.text()).slice(0, 200)}`);
}
async function allRows(table, userId, opts) {
  const out = [];
  for (let from = 0; ; from += 1e3) {
    const rows = await db(`${table}?select=*&user_id=eq.${encodeURIComponent(userId)}&order=id`, { ...opts, from });
    out.push(...rows);
    if (rows.length < 1e3) break;
  }
  return out;
}
async function findOwner(column, key, opts) {
  if (!key || key.length < 20) return null;
  const rows = await db(`app_prefs?select=user_id,prefs&${column}=eq.${encodeURIComponent(key)}`, opts);
  return rows[0] || null;
}
async function loadData(owner, opts) {
  const uid = owner.user_id;
  const optional = (t) => allRows(t, uid, opts).catch(() => []);
  const [transactions, debts, budgets, categories, readingBooks, readingPlans, readingLog, savingsGoals, billNotes] = await Promise.all([
    allRows("transactions", uid, opts),
    allRows("debts", uid, opts),
    allRows("budgets", uid, opts),
    allRows("custom_categories", uid, opts),
    optional("reading_books"),
    optional("reading_plans"),
    optional("reading_log"),
    optional("savings_goals"),
    optional("bill_notes")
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
    prefs: owner.prefs || {}
  };
}
function todayIn(tz) {
  try {
    const s = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(/* @__PURE__ */ new Date());
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
  } catch {
    const n = /* @__PURE__ */ new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }
}
var iso7 = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
var addDays7 = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
var $ = (n, cents = true) => `${n < 0 ? "-" : ""}$${Math.abs(Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`;
var r26 = (n) => Math.round(n * 100) / 100;
function calendarFor(data, today) {
  const p = data.prefs, kinds = { due: true, closing: true, payday: true, bill: true, reading: true, week: true, ...p.kinds || {} };
  const debts = data.debts.map((d) => liveDebt(d, data.transactions));
  const ignoreBills = [...p.billIgnore || [], ...cancelledBills(data.transactions, data.billNotes || [])];
  const events = calendarEvents({
    debts,
    transactions: data.transactions,
    start: iso7(addDays7(today, -62)),
    end: iso7(addDays7(today, 185)),
    today,
    ignorePayers: p.paydayIgnore || [],
    ignoreBills,
    reading: { plans: data.readingPlans || [], books: data.readingBooks || [], log: data.readingLog || [] }
  });
  if (kinds.week !== false) {
    const monday = addDays7(today, (8 - today.getDay()) % 7);
    events.push(weekEvent(weekFor(data, monday), monday));
  }
  return events.filter((e) => kinds[e.kind] !== false && !(e.kind === "payday" && !e.expected) && !(p.hidePaid && e.kind === "due" && isPaid(e)));
}
function weekFor(data, today) {
  const p = data.prefs;
  return weekAhead({
    debts: data.debts.map((d) => liveDebt(d, data.transactions)),
    transactions: data.transactions,
    budgets: data.budgets,
    billNotes: data.billNotes || [],
    billIgnore: p.billIgnore || [],
    paydayIgnore: p.paydayIgnore || [],
    goals: data.savingsGoals || [],
    reading: { plans: data.readingPlans || [], books: data.readingBooks || [], log: data.readingLog || [] },
    today
  });
}
var PERIOD_HELP = `"this-month" (default), "last-month", "last-7", "last-30", "last-90", "this-quarter", "last-quarter", "ytd", "last-year", "last-12m", "all", a month like "2026-11", or give start/end dates (YYYY-MM-DD)`;
var TOOLS = [
  {
    name: "get_overview",
    description: "Money summary for a period: income, spending, saved/invested, what's left over, spending by category with budgets, and the change vs the previous period. Use for questions like 'how am I doing this month', 'how much did I spend last month', 'am I over budget'.",
    inputSchema: { type: "object", properties: {
      period: { type: "string", description: `Period: ${PERIOD_HELP}` },
      start: { type: "string", description: "Custom start date YYYY-MM-DD (with end)" },
      end: { type: "string", description: "Custom end date YYYY-MM-DD" },
      account: { type: "string", description: "Only this account (name as in the app). Optional." }
    } }
  },
  {
    name: "get_upcoming",
    description: "What's coming up: debt due dates (with paid / not paid), card statement closing dates, expected paydays and recurring bills, plus how much is still due before the next payday. Use for 'what's due this week', 'when do I get paid', 'what bills are coming'.",
    inputSchema: { type: "object", properties: { days: { type: "number", description: "How many days ahead (default 14, max 90)" } } }
  },
  {
    name: "get_week_ahead",
    description: "The week ahead in one summary: bills and due dates for today + the next 6 days (paid or not), paydays, what's still owed before the next payday, budgets close to their limit, bill changes (price went up, new recurring charges, bills that didn't show up), this week's reading and savings goals. Use for 'what does my week look like', 'weekly briefing', 'anything I should know this week'.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_savings_goals",
    description: "Savings goals: each goal's target, amount saved so far, percent, target date, how much per month is needed to stay on track, and whether it's on track.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_debts",
    description: "All debts (credit cards, loans): current balance, APR, monthly payment, due day, whether this month's payment is made, credit used, and the payoff plan (which to pay first, when each is paid off, total interest).",
    inputSchema: { type: "object", properties: { strategy: { type: "string", enum: ["avalanche", "snowball"], description: "avalanche = highest interest first (default), snowball = smallest balance first" }, extra: { type: "number", description: "Extra $ per month on top of minimums (default: the amount set in the app)" } } }
  },
  {
    name: "get_budget_status",
    description: "Monthly budgets: limit, spent so far, what's left, and how much per day is left to stay on budget this month.",
    inputSchema: { type: "object", properties: { month: { type: "string", description: "YYYY-MM (default: this month)" } } }
  },
  {
    name: "search_transactions",
    description: "Find transactions by store/description text, category, account, type and date range. Returns matching rows (newest first) and totals. Use for 'how much did I spend at Target', 'show my Uber trips last month', 'did my paycheck come in'.",
    inputSchema: { type: "object", properties: {
      query: { type: "string", description: "Text to look for in the description (case-insensitive)" },
      category: { type: "string", description: "Category name, e.g. Dining" },
      account: { type: "string", description: "Account name" },
      type: { type: "string", enum: ["all", "spending", "income", "money_in", "money_out"], description: "Default all" },
      period: { type: "string", description: `Period: ${PERIOD_HELP}. Default: all time` },
      start: { type: "string" },
      end: { type: "string" },
      limit: { type: "number", description: "Max rows (default 25, max 100)" }
    } }
  },
  {
    name: "get_reading_today",
    description: "The user's reading plan for a day: which book and pages to read (and the page to reach), side reading, whether it's checked off, and whether they're behind or ahead. On Sundays it's the weekly review: it returns the week's 3-line recaps and asks which idea they'll apply this week. Use for 'what do I read today', 'am I behind on reading'.",
    inputSchema: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD (default today)" } } }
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
      idea: { type: "string" },
      why: { type: "string", description: "Why it matters" },
      use: { type: "string", description: "How they'll use it in trading or business" },
      recap: { type: "string", description: "Free-text recap, if not split into idea/why/use (lines are split in order)" },
      apply_idea: { type: "string", description: "Sunday review: the idea they'll apply this week" },
      side_idea: { type: "string", description: "Optional one line for the side book: one idea worth keeping" },
      daily_done: { type: "boolean", description: "They read today's entry of their daily book (e.g. a 365-day devotional). Default true when they say they did it." },
      daily_note: { type: "string", description: "Optional one line for the daily book: what stuck with them today" },
      only_daily: { type: "boolean", description: "true when they ONLY did the daily book (don't check off the main reading)" },
      done: { type: "boolean", description: "Default true. false = un-check the day" }
    } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
  },
  {
    name: "get_reading_recaps",
    description: "The user's saved 3-line recaps, newest first: for the last N days (default 7, for the Sunday review) or for one book. Also returns their 1-page book summaries.",
    inputSchema: { type: "object", properties: { days: { type: "number" }, book: { type: "string", description: "Only this book (title or part of it)" } } }
  },
  {
    name: "get_reading_plan",
    description: "The reading plan for a year: books in order with page counts, dates and progress, the daily pace (pages per day, Mon\u2013Sat), the reminder time, and books in the library not planned yet.",
    inputSchema: { type: "object", properties: { year: { type: "number" } } }
  },
  {
    name: "list_finished_books",
    description: "The books the user has finished, newest first: finish date, when they started, how many days it took, how many recaps they saved, and whether they wrote their 1-page summary. Use for 'what books have I finished', 'how many books did I read this year'.",
    inputSchema: { type: "object", properties: { year: { type: "number", description: "Only books finished in this year" } } }
  },
  {
    name: "save_book_summary",
    description: "Save the user's 1-page summary for a book they finished (their top 5 ideas in their own words). Changes only that book's summary.",
    inputSchema: { type: "object", properties: { book: { type: "string" }, summary: { type: "string" } }, required: ["book", "summary"] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
  },
  {
    name: "list_categories_and_accounts",
    description: "The category names and account names in the app, and the date range of the imported data. Use when unsure what names to pass to the other tools.",
    inputSchema: { type: "object", properties: {} }
  }
];
function periodFrom(args, data, today, fallback = "this-month") {
  if (args.start && args.end) return resolvePeriod({ key: "custom", start: args.start, end: args.end }, data.transactions, today);
  const p = String(args.period || fallback).trim().toLowerCase();
  if (/^\d{4}-\d{2}$/.test(p)) return resolvePeriod({ key: "month", ym: p }, data.transactions, today);
  const key = PRESETS.some((x) => x.key === p) ? p : { "this month": "this-month", "last month": "last-month", "last 30 days": "last-30", "year to date": "ytd" }[p] || fallback;
  return resolvePeriod({ key }, data.transactions, today);
}
var forAccount = (txs, account) => !account ? txs : txs.filter((t) => String(t.account).toLowerCase() === String(account).toLowerCase() || String(t.account).toLowerCase().includes(String(account).toLowerCase()));
function runTool(name, args = {}, data, today) {
  setCustomCategoryKinds(data.categories);
  const tx = data.transactions;
  const dataThrough2 = tx.map((t) => t.date).sort().at(-1) || null;
  const note = dataThrough2 ? `Imported data runs through ${fmtDay(dataThrough2)}.` : "No transactions imported yet.";
  if (name === "get_overview") {
    const period = periodFrom(args, data, today);
    const txs = forAccount(tx, args.account);
    const s = rangeSummary(txs, period);
    const prev = rangeSummary(txs, previousPeriods(period, 1)[0]);
    const scale = budgetScale(period);
    const budgetOf = (c) => {
      const b = data.budgets.find((x) => x.category === c);
      return b ? r26(b.monthlyLimit * scale) : null;
    };
    const cats = s.categories.slice(0, 12).map((c) => ({ category: c.category, spent: c.spent, budget: budgetOf(c.category) }));
    const lines = [
      `${period.label} (${fmtDay(period.start)} \u2013 ${fmtDay(period.end)})${args.account ? ` \xB7 ${args.account}` : ""}`,
      `Income ${$(s.income)} \xB7 Spending ${$(s.spending)}${s.saved ? ` \xB7 Saved/invested ${$(s.saved)}` : ""} \xB7 Left over ${$(s.leftover)}${s.savingsRate != null ? ` \xB7 Savings rate ${s.savingsRate}%` : ""}`,
      `Previous period: income ${$(prev.income)}, spending ${$(prev.spending)}.`,
      "Spending by category:",
      ...cats.map((c) => `- ${c.category}: ${$(c.spent)}${c.budget ? ` of ${$(c.budget, false)} budget${c.spent > c.budget ? " (OVER)" : ""}` : ""}`),
      ...s.topMerchants.length ? ["Top places: " + s.topMerchants.slice(0, 5).map((m) => `${m.merchant} ${$(m.spent)}`).join(", ")] : [],
      ...s.uncategorized ? [`${s.uncategorized} transaction(s) still Uncategorized.`] : [],
      note
    ];
    return { text: lines.join("\n"), data: { period, income: s.income, spending: s.spending, saved: s.saved, leftover: s.leftover, savingsRate: s.savingsRate, previous: { income: prev.income, spending: prev.spending }, categories: cats, topMerchants: s.topMerchants.slice(0, 8), dataThrough: dataThrough2 } };
  }
  if (name === "get_week_ahead") {
    const w = weekFor(data, today);
    return { text: weekText(w), data: { start: w.start, end: w.end, owedThisWeek: w.owedThisWeek, unpaid: w.unpaid.map((e) => ({ date: e.date, title: e.title, amount: e.amount, status: e.status })), paydays: w.paydays.map((e) => ({ date: e.date, amount: e.amount })), beforePayday: w.beforePayday.total, budgets: w.budgets, alerts: w.alerts.map((a) => ({ kind: a.kind, merchant: a.merchant, amount: a.amount, usual: a.usual, text: a.text })), dataThrough: w.dataThrough } };
  }
  if (name === "get_savings_goals") {
    const goals = (data.savingsGoals || []).filter((g) => !g.doneAt).sort((a, b) => a.position - b.position);
    if (!goals.length) return { text: "No savings goals set up yet. They're added on the Dashboard in the Budget Assistant app.", data: { goals: [] } };
    const rows = goals.map((g) => ({ g, p: goalProgress(g, tx, today) }));
    const lines = rows.map(({ g, p }) => `- ${g.name}: ${$(p.saved)} of ${$(g.target)} (${p.pct}%)${g.targetDate ? ` \xB7 target ${fmtDay(g.targetDate)}` : ""}${p.perMonth ? ` \xB7 ${$(p.perMonth)}/month needed` : ""}${p.recentMonthly ? ` \xB7 lately about ${$(p.recentMonthly)}/month` : ""}${STATUS_WORDS[p.status] ? ` \xB7 ${STATUS_WORDS[p.status]}` : ""}`);
    return { text: ["Savings goals:", ...lines, note].join("\n"), data: { goals: rows.map(({ g, p }) => ({ name: g.name, target: g.target, targetDate: g.targetDate || null, ...p })) } };
  }
  if (name === "get_upcoming") {
    const days = Math.min(90, Math.max(1, Number(args.days) || 14));
    const debts = data.debts.map((d) => liveDebt(d, tx));
    const p = data.prefs;
    const evs = calendarEvents({ debts, transactions: tx, start: iso7(today), end: iso7(addDays7(today, Math.max(days, 45))), today, ignorePayers: p.paydayIgnore || [], ignoreBills: [...p.billIgnore || [], ...cancelledBills(tx, data.billNotes || [])] }).filter((e) => !(e.kind === "payday" && !e.expected));
    const soon = untilNextPayday(evs, today);
    const list = evs.filter((e) => e.date <= iso7(addDays7(today, days)));
    const what = (e) => e.kind === "due" ? `${e.title}${e.amount ? ` ${$(e.amount)}` : ""} \u2014 ${STATUS_TEXT[e.status] || e.status}${e.paidOn ? ` (paid ${$(e.paid)} on ${fmtDay(e.paidOn, false)})` : ""}` : e.kind === "closing" ? e.title : e.kind === "payday" ? `${e.title} ~${$(e.amount, false)} (expected)` : `${e.title} ~${$(e.amount)} (recurring bill)`;
    const lines = [
      `Next ${days} days (from ${fmtDay(iso7(today))}):`,
      ...list.length ? list.map((e) => `- ${fmtDay(e.date, false)}: ${what(e)}`) : ["- Nothing scheduled."],
      soon.next ? `Next payday: ${fmtDay(soon.next.date, false)} (~${$(soon.next.amount, false)}). Still to pay before then: ${$(soon.total)}.` : `No regular paycheck detected. Still to pay in the next 2 weeks: ${$(soon.total)}.`,
      note
    ];
    return { text: lines.join("\n"), data: { events: list.map((e) => ({ date: e.date, kind: e.kind, title: e.title, amount: e.amount, status: e.status })), nextPayday: soon.next?.date || null, dueBeforeNextPayday: soon.total } };
  }
  if (name === "get_debts") {
    const debts = data.debts.map((d) => liveDebt(d, tx));
    const strategy = args.strategy === "snowball" ? "snowball" : "avalanche";
    const extra = args.extra != null ? Number(args.extra) || 0 : Number(data.prefs.extraPayment ?? 100) || 0;
    const plan = simulatePayoff(debts.filter((d) => !d.excludeFromPlan), extra, strategy);
    const now = today;
    const rows = debts.map((d) => {
      const h = paymentHistory(d, tx, today, 6, debts);
      const p = plan.debts.find((x) => x.id === d.id);
      const limit = Number(d.creditLimit) || 0;
      return {
        name: d.name,
        type: kindLabel(d.kind),
        balance: entered(d.balance) ? Number(d.balance) : null,
        estimated: !!d.estimated,
        apr: entered(d.apr) ? Number(d.apr) : null,
        payment: entered(d.minPayment) ? Number(d.minPayment) : null,
        dueDay: Number(d.dueDay) || null,
        thisMonth: h.current ? STATUS_TEXT[h.current.status] : "No due day",
        creditUsed: limit && entered(d.balance) ? Math.round(Number(d.balance) / limit * 100) : null,
        paidOff: p?.paidOffMonth != null ? addMonths(now, p.paidOffMonth) : null,
        payThisMonth: p?.firstMonthPay ?? null
      };
    });
    const total = r26(rows.reduce((s, r) => s + (r.balance || 0), 0));
    const order = [...plan.debts].sort((a, b) => (a.focusFrom ?? 999) - (b.focusFrom ?? 999)).map((d) => d.name);
    const lines = [
      `Total debt ${$(total)} across ${rows.length} account(s).`,
      ...rows.map((r) => `- ${r.name} (${r.type}): ${r.balance == null ? "balance ?" : `${r.estimated ? "\u2248" : ""}${$(r.balance)}`}${r.apr != null ? ` at ${r.apr}%` : ""}${r.payment != null ? `, payment ${$(r.payment)}` : ""}${r.dueDay ? `, due day ${r.dueDay}` : ""} \u2014 this month: ${r.thisMonth}${r.creditUsed != null ? `, ${r.creditUsed}% of limit used` : ""}${r.paidOff ? `, paid off ~${r.paidOff}` : ""}`),
      plan.stuck ? "Payoff plan: minimums don't cover interest on at least one debt." : `Payoff plan (${strategy}, ${$(extra, false)}/mo extra): debt-free ~${addMonths(now, plan.months)}, ${$(plan.totalInterest)} total interest. Order: ${order.join(" \u2192 ")}.`,
      note
    ];
    return { text: lines.join("\n"), data: { total, debts: rows, plan: { strategy, extra, months: plan.months, totalInterest: plan.totalInterest, order } } };
  }
  if (name === "get_budget_status") {
    const ym = /^\d{4}-\d{2}$/.test(args.month || "") ? args.month : iso7(today).slice(0, 7);
    const period = resolvePeriod({ key: "month", ym }, tx, today);
    const s = rangeSummary(tx, period);
    const isNow = ym === iso7(today).slice(0, 7);
    const daysLeft = isNow ? daysIn({ start: iso7(today), end: period.end }) : 0;
    const rows = data.budgets.filter((b) => Number(b.monthlyLimit) > 0).map((b) => {
      const spent = s.categories.find((c) => c.category === b.category)?.spent || 0;
      const left = r26(b.monthlyLimit - spent);
      return { category: b.category, limit: Number(b.monthlyLimit), spent, left, perDayLeft: isNow && daysLeft ? r26(Math.max(0, left) / daysLeft) : null };
    }).sort((a, b) => a.left - b.left);
    const lines = rows.length ? [
      `Budgets for ${period.label}${isNow ? ` (${daysLeft} day(s) left)` : ""}:`,
      ...rows.map((r) => `- ${r.category}: ${$(r.spent)} of ${$(r.limit, false)} \u2014 ${r.left < 0 ? `OVER by ${$(-r.left)}` : `${$(r.left)} left${r.perDayLeft != null ? ` (~${$(r.perDayLeft)}/day)` : ""}`}`),
      note
    ] : ["No budgets set in the app yet.", note];
    return { text: lines.join("\n"), data: { month: ym, daysLeft, budgets: rows } };
  }
  if (name === "search_transactions") {
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 25));
    const period = args.period || args.start && args.end ? periodFrom(args, data, today, "all") : null;
    const q = String(args.query || "").trim().toLowerCase();
    const cat = String(args.category || "").trim().toLowerCase();
    const type = args.type || "all";
    let rows = forAccount(tx, args.account).filter((t) => (!period || t.date >= period.start && t.date <= period.end) && (!q || `${t.description} ${t.originalDescription || ""} ${t.merchant || merchantKey(t.description)}`.toLowerCase().includes(q)) && (!cat || String(t.category).toLowerCase() === cat) && (type === "all" || type === "money_in" && t.amount > 0 || type === "money_out" && t.amount < 0 || type === "income" && t.amount > 0 && categoryKind(t.category) === "income" || type === "spending" && categoryKind(t.category) === "spending"));
    rows.sort((a, b) => b.date.localeCompare(a.date));
    const moneyIn = r26(rows.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0));
    const moneyOut = r26(rows.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0));
    const shown = rows.slice(0, limit);
    const lines = [
      `${rows.length} matching transaction(s)${period ? ` in ${period.label}` : ""}. Money in ${$(moneyIn)}, money out ${$(-moneyOut)}.${rows.length > limit ? ` Showing the newest ${limit}.` : ""}`,
      ...shown.map((t) => `- ${t.date} ${t.description} \xB7 ${$(t.amount)} \xB7 ${t.category} \xB7 ${t.account}`),
      note
    ];
    return { text: lines.join("\n"), data: { count: rows.length, moneyIn, moneyOut: -moneyOut, transactions: shown.map((t) => ({ date: t.date, description: t.description, amount: t.amount, category: t.category, account: t.account })) } };
  }
  if (name === "get_reading_today") return readingToday(args, data, today);
  if (name === "get_reading_recaps") return readingRecaps(args, data, today);
  if (name === "get_reading_plan") return readingPlan(args, data, today);
  if (name === "list_finished_books") {
    let list = finishedBooks(data.readingBooks || [], data.readingLog || []);
    if (args.year) list = list.filter((f) => f.finished.startsWith(String(args.year)));
    return {
      text: list.length ? [`${list.length} finished book(s)${args.year ? ` in ${args.year}` : ""}:`, ...list.map((f) => `- ${f.book.title} (${f.book.author}): finished ${fmtDay(f.finished)}, ${f.days} days, ${f.recaps.length} recaps, summary ${f.hasSummary ? "written" : "not written yet"}`)].join("\n") : `No finished books${args.year ? ` in ${args.year}` : ""} yet.`,
      data: { books: list.map((f) => ({ title: f.book.title, author: f.book.author, started: f.started, finished: f.finished, days: f.days, recaps: f.recaps.length, summary: f.hasSummary })) }
    };
  }
  if (name === "list_categories_and_accounts") {
    const accounts = [...new Set(tx.map((t) => t.account).filter(Boolean))].sort();
    const dates = tx.map((t) => t.date).sort();
    const cats = categoryList(data.categories);
    const pay = findPaydays(tx, data.prefs.paydayIgnore || []);
    return {
      text: [
        `Categories: ${cats.join(", ")}`,
        `Accounts: ${accounts.join(", ") || "none"}`,
        `Data: ${dates.length ? `${fmtDay(dates[0])} \u2013 ${fmtDay(dates.at(-1))}, ${dates.length} transactions` : "none"}`,
        ...pay.length ? [`Paychecks: ${pay.map((p) => `${p.payer} (${p.rhythm}, ~${$(p.amount, false)})`).join("; ")}`] : []
      ].join("\n"),
      data: { categories: cats, accounts, from: dates[0] || null, through: dates.at(-1) || null }
    };
  }
  throw new Error(`Unknown tool: ${name}`);
}
var NO_PLAN = { text: "No reading plan is set up yet. It's in the Budget Assistant app \u2192 Reading tab.", data: { plan: null } };
var fmtD = (s) => fmtDay(s, false);
function planFor(data, dateIso) {
  const ps = (data.readingPlans || []).slice().sort((a, b) => a.year - b.year);
  return ps.find((p) => p.start <= dateIso && dateIso <= p.end) || ps.find((p) => p.start > dateIso) || ps.at(-1) || null;
}
var findBook = (books, q) => {
  const s = String(q || "").toLowerCase().trim();
  return s ? books.find((b) => b.title.toLowerCase() === s) || books.find((b) => b.title.toLowerCase().includes(s)) : null;
};
var recapText = (r) => [r.idea && `Idea: ${r.idea}`, r.why && `Why: ${r.why}`, r.use && `Use: ${r.use}`].filter(Boolean).join(" | ");
function readingToday(args, data, today) {
  const r = readingTodayCore(args, data, today);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(args.date || "") ? args.date : iso7(today);
  const plan = planFor(data, date);
  const items = plan ? dailyToday(plan, data.readingBooks || [], date) : [];
  if (!items.length || r === NO_PLAN) return r;
  const entry = (data.readingLog || []).filter((e) => e.date === date).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))[0];
  const lines = items.map((d) => {
    const x = entry?.recap?.daily?.[d.bookId];
    return `Daily: ${d.title}, day ${d.day}${x?.done ? " \u2014 \u2713 done" : ""}${x?.note ? ` ("${x.note}")` : ""}. (Every day; doesn't pile up if missed.)`;
  });
  return { ...r, text: `${r.text}
${lines.join("\n")}`, data: { ...r.data || {}, daily: items.map((d) => ({ book: d.title, day: d.day, done: !!entry?.recap?.daily?.[d.bookId]?.done })) } };
}
function readingTodayCore(args, data, today) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(args.date || "") ? args.date : iso7(today);
  const plan = planFor(data, date);
  if (!plan) return NO_PLAN;
  const books = data.readingBooks, log = data.readingLog || [];
  const st = readingStatus(plan, books, log, date);
  const m = st.tracks.main;
  if (st.starts) {
    const first = st.firstDay;
    return { text: `The ${plan.year} reading plan starts ${fmtDay(st.starts)}.${first ? ` First day: ${dayLabel(first, books)}.` : ""} Daily reminder at ${plan.reminderTime}.`, data: { starts: st.starts, firstDay: first && dayLabel(first, books) } };
  }
  if (st.isSunday) {
    const from = weekStart(iso7(addDays7(parse3(date), -1)));
    const recaps = recapsBetween(log, from, date);
    return {
      text: [
        `${fmtDay(date)} is the Sunday review (10 minutes): re-read this week's recaps and pick one idea to apply this week.${st.done ? ` Done${st.entry?.note ? ` \u2014 this week's idea: ${st.entry.note}` : ""}.` : ""}`,
        ...recaps.length ? recaps.map((r) => `- ${fmtD(r.date)}: ${recapText(r.recap)}`) : ["- No recaps saved this week."],
        m.behindDays ? `Behind by about ${m.behindPages} pages (${m.behindDays} reading days): Sunday is a good day to catch up.` : ""
      ].filter(Boolean).join("\n"),
      data: { sunday: true, done: st.done, recaps: recaps.map((r) => ({ date: r.date, ...r.recap })), behindPages: m.behindPages }
    };
  }
  if (!st.today) return { text: m.finished ? "Every book in this plan is finished. \u{1F389}" : `Nothing scheduled on ${fmtDay(date)}.`, data: { scheduled: false } };
  const lines = [
    `${fmtDay(date)}${st.done ? " \u2014 \u2713 checked off" : ""}: ${dayLabel(st.today, books)}.`,
    m.goal ? `Be at page ${m.goal.page} of ${m.goal.title} by tonight (about ${minutesFor([...st.today.main, ...st.today.side].reduce((s, x) => s + x.to - x.from + 1, 0), plan)} minutes).` : "",
    m.behindDays ? `They're at p. ${m.next?.page} of ${m.next?.title}: about ${m.behindPages} pages (${m.behindDays} reading days) behind. Encourage today's pages and catching up on Sunday, not cramming.${st.needsRespread ? " More than 2 weeks behind: the app's Reading tab can re-spread the rest to Dec 31 or move extra books to next year." : ""}` : m.aheadPages ? `${m.aheadPages} pages ahead.` : "On track.",
    st.entry?.recap?.idea ? `Recap saved: ${recapText(st.entry.recap)}` : ""
  ].filter(Boolean);
  return { text: lines.join("\n"), data: { date, assignment: dayLabel(st.today, books), beAtPage: m.goal?.page ?? null, book: m.goal?.title ?? null, done: st.done, behindPages: m.behindPages, behindDays: m.behindDays, aheadPages: m.aheadPages } };
}
function readingRecaps(args, data, today) {
  const books = data.readingBooks || [], log = data.readingLog || [];
  const b = findBook(books, args.book);
  let list = log.filter((e) => e.recap && (e.recap.idea || e.recap.use));
  if (b) list = list.filter((e) => e.main?.bookId === b.id);
  else {
    const days = Math.min(366, Math.max(1, Number(args.days) || 7));
    const from = iso7(addDays7(today, -days + 1));
    list = list.filter((e) => e.date >= from);
  }
  list.sort((x, y) => y.date.localeCompare(x.date));
  const summaries = books.filter((x) => x.summary && (!b || x.id === b.id));
  const title = (id) => books.find((x) => x.id === id)?.title || "";
  return {
    text: [
      list.length ? `${list.length} recap(s)${b ? ` for ${b.title}` : ""}:` : `No recaps${b ? ` for ${b.title}` : " in that time"}.`,
      ...list.slice(0, 60).map((e) => `- ${fmtD(e.date)}${e.main?.bookId ? ` (${title(e.main.bookId)}, p. ${e.main.page})` : ""}: ${recapText(e.recap)}`),
      ...summaries.length ? ["1-page summaries:", ...summaries.map((x) => `${x.title}: ${x.summary}`)] : []
    ].join("\n"),
    data: { recaps: list.map((e) => ({ date: e.date, book: title(e.main?.bookId), page: e.main?.page, ...e.recap })), summaries: summaries.map((x) => ({ book: x.title, summary: x.summary })) }
  };
}
function readingPlan(args, data, today) {
  const books = data.readingBooks || [], log = data.readingLog || [];
  const plan = args.year ? (data.readingPlans || []).find((p) => p.year === Number(args.year)) : planFor(data, iso7(today));
  if (!plan) return NO_PLAN;
  const pos = positions(books, log);
  const from = iso7(today) > plan.start ? iso7(today) : plan.start;
  const pace2 = pace(plan, books, { from, pos });
  const span = (id) => {
    const ds = plan.schedule.filter((d) => [...d.main, ...d.side].some((s) => s.bookId === id)).map((d) => d.date);
    return ds.length ? `${fmtD(ds[0])} \u2013 ${fmtD(ds.at(-1))}` : "";
  };
  const row = (b) => ({ title: b.title, author: b.author, track: b.track, length: b.unitLabel ? `${b.unitCount} ${b.unitLabel}s` : `${b.pages} pages`, dates: span(b.id), percentDone: Math.round(100 * Math.min(bookLength(b), pos[b.id] || 0) / bookLength(b)), summary: !!b.summary });
  const main = planBooks(books, plan.year, "main").map(row), side = planBooks(books, plan.year, "side").map(row);
  const total = Math.round((pace2.main + pace2.side) * 10) / 10, limit = limitOf(plan);
  const hold = holdOffSuggestion(plan, books, { from, pos });
  const holdTitles = hold.move.map((id) => books.find((b) => b.id === id)?.title);
  const library = books.filter((b) => b.planYear == null).map((b) => b.title);
  return {
    text: [
      `${plan.year} plan: ${fmtDay(plan.start)} \u2013 ${fmtDay(plan.end)}, Mon\u2013Sat, about ${pace2.main} pages a day${pace2.side ? ` + ${pace2.side} side` : ""} = ${total} pages (\u2248${minutesFor(total, plan)} min); their limit is ${limit} pages. Reminder at ${plan.reminderTime}.`,
      hold.over ? `Over their daily limit. Suggest holding off on ${holdTitles.join(", ")} until ${plan.year + 1} (brings it to about ${hold.after} pages a day); they can do that in the app's Reading tab.` : "",
      "Main books:",
      ...main.map((b, i) => `${i + 1}. ${b.title} (${b.length}) ${b.dates} \u2014 ${b.percentDone}%`),
      ...side.length ? ["Side reading:", ...side.map((b) => `- ${b.title} (${b.length}) ${b.dates} \u2014 ${b.percentDone}%`)] : [],
      ...library.length ? [`In the library, not planned: ${library.join(", ")}`] : []
    ].filter(Boolean).join("\n"),
    data: { year: plan.year, start: plan.start, end: plan.end, pace: pace2, pagesPerDay: total, minutesPerDay: minutesFor(total, plan), dailyLimit: limit, overLimit: hold.over, suggestHoldOff: holdTitles, main, side, library }
  };
}
var WRITE_TOOLS = /* @__PURE__ */ new Set(["log_reading", "save_book_summary"]);
var rid = () => `mcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
async function runWriteTool(name, args = {}, data, today, opts = {}) {
  const books = data.readingBooks || [], log = data.readingLog || [];
  if (name === "save_book_summary") {
    const b = findBook(books, args.book);
    if (!b) return { text: `No book matching "${args.book}" in the reading list.`, data: { saved: false }, isError: true };
    const row = { ...TABLES.readingBooks.toRow({ ...b, summary: String(args.summary || "").trim(), finishedOn: b.finishedOn || iso7(today), updatedAt: (/* @__PURE__ */ new Date()).toISOString() }), user_id: data.userId };
    await dbWrite("reading_books?on_conflict=id", { body: [row], ...opts });
    return { text: `Saved the 1-page summary for ${b.title}.`, data: { saved: true, book: b.title } };
  }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(args.date || "") ? args.date : iso7(today);
  const plan = planFor(data, date);
  if (!plan) return NO_PLAN;
  const st = readingStatus(plan, books, log, date);
  const existing = st.entry;
  const { user_id: _u, ...prev } = existing || {};
  const entry = { ...prev, id: existing?.id || rid(), date, done: args.only_daily ? !!existing?.done : args.done !== false, updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
  if (st.isSunday && args.apply_idea) entry.note = String(args.apply_idea).trim();
  if (!args.only_daily && (!st.isSunday || args.page_reached != null || args.book)) {
    let named = findBook(planBooks(books, plan.year, "main"), args.book);
    const goal = st.tracks.main.goal;
    if (!named && args.page_reached != null && st.today) {
      const seg = st.today.main.find((sg2) => {
        const b = books.find((x) => x.id === sg2.bookId);
        return b && Number(args.page_reached) >= printed(b, sg2.from) && Number(args.page_reached) <= printed(b, sg2.to);
      });
      if (seg) named = books.find((x) => x.id === seg.bookId);
    }
    const bookId = named?.id || goal?.bookId || st.tracks.main.next?.bookId;
    const page = args.page_reached != null ? Number(args.page_reached) : named && named.id !== goal?.bookId ? null : goal?.page;
    if (bookId && page != null) entry.main = { bookId, page };
    const sg = st.tracks.side.goal;
    const sideNamed = findBook(planBooks(books, plan.year, "side"), args.side_book);
    if (sideNamed && args.side_page_reached != null) entry.side = { bookId: sideNamed.id, page: Number(args.side_page_reached) };
    else if (sg && args.side_reading_done !== false) entry.side = { bookId: sg.bookId, page: sg.page };
    let { idea, why, use } = args;
    if (!idea && args.recap) [idea, why, use] = String(args.recap).split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9])/).map((x) => x.trim()).filter(Boolean);
    const recap = { ...existing?.recap || {}, idea: (idea || existing?.recap?.idea || "").trim(), why: (why || existing?.recap?.why || "").trim(), use: (use || existing?.recap?.use || "").trim() };
    if (recap.idea || recap.why || recap.use || existing?.recap) entry.recap = recap;
  }
  if (args.side_idea) entry.recap = { ...entry.recap || existing?.recap || {}, sideIdea: String(args.side_idea).trim() };
  const dailies = dailyToday(plan, books, date);
  if (dailies.length && (args.daily_done != null || args.daily_note || args.only_daily)) {
    const cur = { ...(entry.recap || existing?.recap || {}).daily || {} };
    for (const d of dailies) cur[d.bookId] = { ...cur[d.bookId] || {}, day: d.day, done: args.daily_done !== false, ...args.daily_note ? { note: String(args.daily_note).trim() } : {} };
    entry.recap = { ...entry.recap || existing?.recap || {}, daily: cur };
  }
  await dbWrite("reading_log?on_conflict=id", { body: [{ ...TABLES.readingLog.toRow(entry), user_id: data.userId }], ...opts });
  const after = [...log.filter((e) => e.id !== entry.id), entry];
  const st2 = readingStatus(plan, books, after, date);
  const finished = entry.main ? finishedBy(entry, books) : [];
  const newlyDone = finished.filter((b) => !b.finishedOn);
  if (newlyDone.length) await dbWrite("reading_books?on_conflict=id", { body: newlyDone.map((b) => ({ ...TABLES.readingBooks.toRow({ ...b, finishedOn: date, updatedAt: (/* @__PURE__ */ new Date()).toISOString() }), user_id: data.userId })), ...opts });
  const todayIso = iso7(today);
  const booksNow = books.map((b) => newlyDone.some((n) => n.id === b.id) ? { ...b, finishedOn: date } : b);
  const respread = autoRespread(plan, booksNow, after, todayIso);
  if (respread) {
    await dbWrite("reading_plans?on_conflict=id", { body: [{ ...TABLES.readingPlans.toRow({ ...respread, updatedAt: (/* @__PURE__ */ new Date()).toISOString() }), user_id: data.userId }], ...opts });
    plan.schedule = respread.schedule;
  }
  const next = (plan.schedule || []).find((d) => d.date > date);
  const lines = [
    entry.done ? `\u2713 Checked off ${fmtDay(date)}${entry.main ? ` \u2014 ${books.find((b) => b.id === entry.main.bookId)?.title}, p. ${entry.main.page}` : ""}.` : `Un-checked ${fmtDay(date)}.`,
    ...dailies.map((d) => entry.recap?.daily?.[d.bookId]?.done ? `\u2713 ${d.title}: day ${d.day} done${entry.recap.daily[d.bookId].note ? ` \u2014 "${entry.recap.daily[d.bookId].note}"` : ""}.` : `Daily reading not checked yet: ${d.title}, day ${d.day}.`),
    entry.recap?.sideIdea ? `Side idea saved: ${entry.recap.sideIdea}` : "",
    args.only_daily ? "" : entry.recap?.idea || entry.recap?.use ? `Recap saved: ${recapText(entry.recap)}` : !st.isSunday && entry.done ? "No recap saved yet \u2014 a 3-line recap (idea, why it matters, how to use it) helps it stick." : "",
    st.isSunday && entry.note ? `This week's idea to apply: ${entry.note}` : "",
    st2.starts ? `The plan starts ${fmtDay(st2.starts)}.` : st2.tracks.main.behindDays ? `Still about ${st2.tracks.main.behindPages} pages behind.` : st2.tracks.main.aheadPages ? `${st2.tracks.main.aheadPages} pages ahead.` : "On track.",
    respread ? "They're ahead, so the rest of the plan was spread again: same end date, a little less each day, and the next books start sooner." : "",
    ...finished.map((b) => `They just finished ${b.title}! Ask for their 1-page summary (top 5 ideas in their own words) and save it with save_book_summary.`),
    next ? `Next: ${fmtDay(next.date)} \u2014 ${dayLabel(next, books)}.` : ""
  ].filter(Boolean);
  return { text: lines.join("\n"), data: { logged: entry, finished: finished.map((b) => b.title) } };
}
var INSTRUCTIONS = "Access to the user's personal budget app (Budget Assistant): transactions imported from their bank CSVs, budgets, debts and payoff plan, upcoming due dates, paydays and bills (all read-only), and their yearly reading plan, where you can also check off reading days, save their 3-line recaps and save book summaries. Amounts are USD. Money data is only as current as the last import; mention the 'data runs through' date when it matters. Never give personalized investment advice. For reading: be encouraging and brief; small daily wins matter more than long sessions; never push cramming when they're behind. They aim for about 10\u201312 pages (25\u201330 minutes) a day: if a plan goes over their limit, suggest holding a book for next year rather than reading more.";
async function handleMcp(body, load) {
  const one = async (msg) => {
    const { id, method, params = {} } = msg || {};
    if (id === void 0 || id === null) return null;
    const ok = (result) => ({ jsonrpc: "2.0", id, result });
    const err = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
    if (method === "initialize") return ok({ protocolVersion: params.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "budget-assistant", title: "Budget Assistant", version: VERSION }, instructions: INSTRUCTIONS });
    if (method === "ping") return ok({});
    if (method === "tools/list") return ok({ tools: TOOLS.map((t) => ({ ...t, annotations: { readOnlyHint: true, openWorldHint: false, ...t.annotations || {} } })) });
    if (method === "tools/call") {
      const tool = TOOLS.find((t) => t.name === params.name);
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
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(one))).filter(Boolean);
    return out.length ? out : null;
  }
  return one(body);
}
var MAX_FAILS = 5;
var WINDOW_MS = 60 * 60 * 1e3;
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
    const hit = users.find((u) => (u.email || "").toLowerCase() === want);
    if (hit) return hit;
    if (users.length < 200) return null;
  }
  return null;
}
async function recover({ email, code, password }, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const wait = opts.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const no = { status: 400, body: { ok: false, error: "That email and code don't match an unused recovery code. Check both and try again." } };
  if (!email || !code) return { status: 400, body: { ok: false, error: "Enter your email and one recovery code." } };
  if (!password || password.length < 6) return { status: 400, body: { ok: false, error: "The new password needs at least 6 characters." } };
  const user = await findUserByEmail(email, fetchImpl);
  if (!user) {
    await wait(800);
    return no;
  }
  const uid = encodeURIComponent(user.id);
  const [att] = await db(`recovery_attempts?select=fails,window_start&user_id=eq.${uid}`, { fetchImpl });
  const fresh = !att || Date.now() - Date.parse(att.window_start) > WINDOW_MS;
  if (!fresh && att.fails >= MAX_FAILS) return { status: 429, body: { ok: false, error: "Too many wrong tries. For safety it's locked for an hour; try again after that." } };
  const rows = await db(`recovery_codes?select=id,salt,hash&user_id=eq.${uid}&used_at=is.null`, { fetchImpl });
  let match = null;
  for (const r of rows) if (await codeMatches(code, r)) {
    match = r;
    break;
  }
  if (!match) {
    await dbWrite("recovery_attempts?on_conflict=user_id", { fetchImpl, body: [{ user_id: user.id, fails: fresh ? 1 : att.fails + 1, window_start: fresh ? (/* @__PURE__ */ new Date()).toISOString() : att.window_start }] });
    await wait(800);
    return rows.length ? no : { status: 400, body: { ok: false, error: "There are no unused recovery codes for this account. Make new ones in Settings on a device where you're signed in." } };
  }
  await dbWrite(`recovery_codes?id=eq.${encodeURIComponent(match.id)}`, { method: "PATCH", fetchImpl, prefer: "return=minimal", body: { used_at: (/* @__PURE__ */ new Date()).toISOString() } });
  const res = await fetchImpl(`${env("SUPABASE_URL").replace(/\/+$/, "")}/auth/v1/admin/users/${uid}`, { method: "PUT", headers: adminHeaders(), body: JSON.stringify({ password }) });
  if (!res.ok) throw new Error(`Couldn't set the new password: ${res.status} ${(await res.text()).slice(0, 200)}`);
  if (att) await dbWrite(`recovery_attempts?user_id=eq.${uid}`, { method: "DELETE", fetchImpl, prefer: "return=minimal" });
  return { status: 200, body: { ok: true, left: rows.length - 1 } };
}
var json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...extra } });
async function handle(req, opts = {}) {
  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const at = parts.lastIndexOf("budget");
  const route = parts.slice(at >= 0 ? at + 1 : 0);
  try {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (route[0] === "health" || route.length === 0) return json({ ok: true, app: "Budget Assistant phone server", version: VERSION, database: !!(env("SUPABASE_URL") && dbKey()) }, 200, cors);
    if (route[0] === "recover") {
      if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST", ...cors } });
      let body;
      try {
        body = await req.json();
      } catch {
        return json({ ok: false, error: "Bad request" }, 400, cors);
      }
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
      if (!owner) return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Wrong or missing key. Copy the key from Budget Assistant \u2192 Settings \u2192 Phone access into the connector's API key." } }, 401);
      let cache = null;
      const load = async () => cache ||= loadData(owner, opts).then((data) => ({ data, today: todayIn(data.prefs.timeZone), opts }));
      let body;
      try {
        body = await req.json();
      } catch {
        return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
      }
      const out = await handleMcp(body, load);
      return out ? json(out) : new Response(null, { status: 202 });
    }
    return new Response("Not found", { status: 404 });
  } catch (e) {
    return json({ error: e.message }, 500, { "Access-Control-Allow-Origin": "*" });
  }
}
if (globalThis.Deno?.serve) Deno.serve((req) => handle(req));
export {
  TOOLS,
  VERSION,
  WRITE_TOOLS,
  calendarFor,
  handle,
  handleMcp,
  loadData,
  recover,
  runTool,
  runWriteTool,
  todayIn,
  weekFor
};
