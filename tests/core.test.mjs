import { test } from "node:test";
import assert from "node:assert/strict";
import { csvToTransactions, parseDate, parseAmount, looksSignFlipped } from "../src/lib/csv.js";
import { guessCategory, merchantKey } from "../src/lib/categorize.js";
import { simulatePayoff } from "../src/lib/debt.js";
import { monthSummary, findRecurring, buildInsights } from "../src/lib/report.js";
import { mergeById } from "../src/lib/supabase.js";
import { extractJSON } from "../src/lib/ai.js";

test("dates", () => {
  assert.equal(parseDate("03/05/2026"), "2026-03-05");
  assert.equal(parseDate("3/5/26"), "2026-03-05");
  assert.equal(parseDate("2026-11-30"), "2026-11-30");
  assert.equal(parseDate("Nov 3, 2026"), "2026-11-03");
  assert.equal(parseDate("Sept 3, 2026"), "2026-09-03");
  assert.equal(parseDate("garbage"), null);
});

test("amounts", () => {
  assert.equal(parseAmount("$1,234.50"), 1234.5);
  assert.equal(parseAmount("(45.00)"), -45);
  assert.equal(parseAmount("-12.3"), -12.3);
  assert.equal(parseAmount("12.00 DR"), -12);
  assert.equal(parseAmount(""), null);
});

test("Chase-style checking CSV (single Amount column, quoted commas)", () => {
  const csv = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,11/28/2026,"STARBUCKS STORE 1234, NEW YORK NY",-6.45,DEBIT_CARD,1000.00,
CREDIT,11/27/2026,ACME CORP PAYROLL PPD ID: 123,2500.00,ACH_CREDIT,1006.45,
DEBIT,11/26/2026,NETFLIX.COM,-15.49,DEBIT_CARD,-1493.55,
`;
  const { transactions, skipped } = csvToTransactions(csv);
  assert.equal(skipped, 0);
  assert.equal(transactions.length, 3);
  assert.deepEqual(transactions[0], { date: "2026-11-28", description: "STARBUCKS STORE 1234, NEW YORK NY", amount: -6.45, balance: 1000 });
  assert.equal(guessCategory(transactions[0].description, -6.45), "Dining");
  assert.equal(guessCategory(transactions[1].description, 2500), "Income");
  assert.equal(guessCategory(transactions[2].description, -15.49), "Subscriptions");
});

test("Debit/Credit columns + preamble rows", () => {
  const csv = `Account: Checking ****1234
Date range: Nov 2026

Date,Description,Debit,Credit
2026-11-02,KROGER #123,82.10,
2026-11-03,ONLINE TRANSFER FROM SAVINGS,,300.00
`;
  const { transactions } = csvToTransactions(csv);
  assert.deepEqual(transactions.map(t => t.amount), [-82.1, 300]);
  assert.equal(guessCategory("ONLINE TRANSFER FROM SAVINGS", 300), "Transfer");
  assert.equal(guessCategory("KROGER #123", -82.1), "Groceries");
});

test("credit card CSV with positive purchases is flagged", () => {
  const txs = [{ amount: 10 }, { amount: 20 }, { amount: 5 }, { amount: -100 }];
  assert.equal(looksSignFlipped(txs), true);
});

test("keyword matching respects word starts", () => {
  assert.notEqual(guessCategory("CURRENT ACCOUNT FEE XYZ", -5), "Housing");
  assert.equal(guessCategory("T-MOBILE AUTOPAY", -80), "Utilities");
  assert.equal(guessCategory("SHELL OIL 5744", -40), "Gas");
});

test("merchant key strips processor noise", () => {
  assert.equal(merchantKey("SQ *JOE'S COFFEE #123 NEW YORK NY"), "JOES COFFEE NEW");
  assert.equal(merchantKey("NETFLIX.COM 866-579-7172 CA"), "NETFLIX");
  assert.equal(merchantKey("AMZN Mktp US*2K4AB1"), merchantKey("AMZN Mktp US*9ZZ881"));
});

test("learned rules beat keywords", () => {
  const rules = [{ match: "merchant", pattern: merchantKey("STARBUCKS STORE 1234"), category: "Entertainment" }];
  assert.equal(guessCategory("STARBUCKS STORE 1234", -5, rules), "Entertainment");
});

test("debt payoff: single debt matches amortization", () => {
  // $1,000 at 12% APR paying $100/mo → 11 months, ~$58 interest
  const r = simulatePayoff([{ id: "a", name: "A", balance: 1000, apr: 12, minPayment: 100 }], 0);
  assert.equal(r.months, 11);
  assert.ok(Math.abs(r.totalInterest - 58.98) < 1, `interest ${r.totalInterest}`);
});

test("debt payoff: avalanche never costs more interest than snowball", () => {
  const debts = [
    { id: "a", name: "Card", balance: 5000, apr: 24.99, minPayment: 125 },
    { id: "b", name: "Store", balance: 800, apr: 9.9, minPayment: 30 },
    { id: "c", name: "Car", balance: 12000, apr: 6.5, minPayment: 280 },
  ];
  const av = simulatePayoff(debts, 300, "avalanche");
  const sb = simulatePayoff(debts, 300, "snowball");
  const min = simulatePayoff(debts, 0, "avalanche");
  assert.ok(!av.stuck && !sb.stuck);
  assert.ok(av.totalInterest <= sb.totalInterest);
  assert.ok(av.months < min.months);
  assert.equal(sb.debts.find(d => d.id === "b").paidOffMonth < av.debts.find(d => d.id === "b").paidOffMonth, true);
  // Balance never increases with this budget
  for (let i = 1; i < av.timeline.length; i++) assert.ok(av.timeline[i].total <= av.timeline[i - 1].total + 0.01);
});

test("debt payoff: minimum below interest is flagged as stuck", () => {
  const r = simulatePayoff([{ id: "a", name: "A", balance: 10000, apr: 30, minPayment: 100 }], 0);
  assert.equal(r.stuck, true);
  assert.equal(r.months, null);
});

test("monthly report math", () => {
  const txs = [
    { date: "2026-11-01", description: "PAYROLL", amount: 3000, category: "Income" },
    { date: "2026-11-02", description: "KROGER", amount: -200, category: "Groceries" },
    { date: "2026-11-03", description: "KROGER REFUND", amount: 20, category: "Groceries" },
    { date: "2026-11-04", description: "PAYMENT THANK YOU", amount: -500, category: "Transfer" },
    { date: "2026-11-05", description: "NETFLIX", amount: -15.49, category: "Subscriptions" },
    { date: "2026-10-05", description: "NETFLIX", amount: -15.49, category: "Subscriptions" },
  ];
  const s = monthSummary(txs, "2026-11");
  assert.equal(s.income, 3000);
  assert.equal(s.spending, 195.49); // refund nets out, transfer excluded
  assert.equal(s.net, 2804.51);
  assert.equal(s.savingsRate, 93);
  const rec = findRecurring(txs);
  assert.equal(rec.length, 1);
  assert.equal(rec[0].merchant, "NETFLIX");
  const ins = buildInsights(txs, "2026-11", [{ category: "Groceries", monthlyLimit: 150 }]);
  assert.ok(ins.some(i => i.tone === "bad" && i.text.includes("Groceries")));
});

test("sync merge: newest wins, missing rows get pushed", () => {
  const local = [{ id: "1", v: "old", updatedAt: "2026-01-01" }, { id: "2", v: "local-only", updatedAt: "2026-01-01" }, { id: "3", v: "newer", updatedAt: "2026-03-01" }];
  const remote = [{ id: "1", v: "new", updatedAt: "2026-02-01" }, { id: "3", v: "older", updatedAt: "2026-02-01" }, { id: "4", v: "remote-only", updatedAt: "2026-01-01" }];
  const { merged, toPush } = mergeById(local, remote);
  const byId = Object.fromEntries(merged.map(x => [x.id, x.v]));
  assert.deepEqual(byId, { 1: "new", 2: "local-only", 3: "newer", 4: "remote-only" });
  assert.deepEqual(toPush.map(x => x.id).sort(), ["2", "3"]);
});

test("reads JSON out of a fenced AI answer", () => {
  assert.deepEqual(extractJSON('Here you go:\n```json\n{"a": [1,2]}\n```'), { a: [1, 2] });
});

test("Zelle from Ally to Chase is a transfer, paycheck stays income", async () => {
  const { findTransferPairs, guessCategory } = await import("../src/lib/categorize.js");
  const existingChase = [
    { id: "c1", date: "2026-11-02", description: "Zelle payment from CHRISTOPHER DAVIS 12345", amount: 1000, category: "Uncategorized", account: "Chase Checking" },
    { id: "c2", date: "2026-11-05", description: "DUKE ENERGY", amount: -120, category: "Utilities", account: "Chase Checking" },
  ];
  const newAlly = [
    { date: "2026-11-01", description: "ACME CORP DIRECT DEP", amount: 2650, category: "Income", account: "Ally" },
    { date: "2026-11-01", description: "Zelle payment to CHRISTOPHER DAVIS", amount: -1000, category: "Uncategorized", account: "Ally" },
    { date: "2026-11-20", description: "Zelle payment to LANDLORD", amount: -1450, category: "Uncategorized", account: "Ally" },
  ];
  const { newIdx, existingIds } = findTransferPairs(newAlly, existingChase);
  assert.deepEqual([...newIdx], [1]);
  assert.deepEqual([...existingIds], ["c1"]);
  assert.equal(guessCategory("Zelle payment from CHRISTOPHER DAVIS", 1000), "Uncategorized");
  assert.equal(guessCategory("ACME CORP DIRECT DEP", 2650), "Income");
});

test("same-account and far-apart amounts are not paired", async () => {
  const { findTransferPairs } = await import("../src/lib/categorize.js");
  const txs = [
    { date: "2026-11-01", description: "A", amount: -50, account: "X" },
    { date: "2026-11-02", description: "B", amount: 50, account: "X" },
    { date: "2026-11-01", description: "C", amount: -75, account: "X" },
    { date: "2026-11-20", description: "D", amount: 75, account: "Y" },
  ];
  assert.equal(findTransferPairs(txs).newIdx.size, 0);
});

test("Zelle store keys keep the person, so rules don't spread to every Zelle", async () => {
  const { merchantKey, categoryList, categoryColor } = await import("../src/lib/categorize.js");
  assert.equal(merchantKey("Zelle payment to JOHN SMITH JPM99abc123"), "ZELLE TO JOHN SMITH");
  assert.equal(merchantKey("Zelle Payment From Mary Lee 18833"), "ZELLE FROM MARY LEE");
  assert.notEqual(merchantKey("Zelle payment to JOHN SMITH"), merchantKey("Zelle payment to OAK APARTMENTS"));
  assert.equal(merchantKey("VENMO PAYMENT TO ALEX R"), "VENMO TO ALEX R");
  const list = categoryList([{ name: "Pets" }, { name: "Dining" }]);
  assert.equal(list.at(-1), "Uncategorized");
  assert.ok(list.includes("Pets") && list.filter(c => c === "Dining").length === 1);
  assert.match(categoryColor("Pets"), /^#/);
});

test("bank + account guessing from Chase / Ally files", async () => {
  const { guessAccountParts, splitAccount, joinAccount } = await import("../src/lib/accounts.js");
  assert.deepEqual(guessAccountParts("Chase1234_Activity_20261203.CSV", ["Details", "Posting Date", "Description", "Amount", "Type", "Balance", "Check or Slip #"]), { bank: "Chase", nickname: "Checking ...1234" });
  assert.deepEqual(guessAccountParts("Chase5678_Activity20261203.CSV", ["Transaction Date", "Post Date", "Description", "Category", "Type", "Amount", "Memo"]), { bank: "Chase", nickname: "Credit Card ...5678" });
  assert.equal(guessAccountParts("transactions.csv", ["Date", " Time", " Amount", " Type", " Description"]).bank, "Ally");
  assert.equal(guessAccountParts("export.csv", ["Date", "Description", "Amount"]).bank, "");
  assert.deepEqual(splitAccount("Bank of America Checking"), { bank: "Bank of America", nickname: "Checking" });
  assert.equal(joinAccount("Chase", " "), "Chase");
});

test("date range presets", async () => {
  const { resolvePeriod, previousPeriods, daysIn, trendBuckets, budgetScale, rangeSummary } = await import("../src/lib/periods.js");
  const today = new Date(2026, 11, 4); // Fri Dec 4 2026
  const r = k => { const p = resolvePeriod({ key: k }, [], today); return [p.start, p.end]; };
  assert.deepEqual(r("this-month"), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(r("last-month"), ["2026-11-01", "2026-11-30"]);
  assert.deepEqual(r("this-week"), ["2026-11-30", "2026-12-04"]);
  assert.deepEqual(r("last-week"), ["2026-11-23", "2026-11-29"]);
  assert.deepEqual(r("last-7"), ["2026-11-28", "2026-12-04"]);
  assert.deepEqual(r("last-30"), ["2026-11-05", "2026-12-04"]);
  assert.deepEqual(r("last-quarter"), ["2026-07-01", "2026-09-30"]);
  assert.deepEqual(r("this-quarter"), ["2026-10-01", "2026-12-04"]);
  assert.deepEqual(r("ytd"), ["2026-01-01", "2026-12-04"]);
  assert.deepEqual(r("last-year"), ["2025-01-01", "2025-12-31"]);
  assert.deepEqual(r("last-12m"), ["2026-01-01", "2026-12-31"]);
  // January edge: last quarter is Q4 of the previous year
  const jan = resolvePeriod({ key: "last-quarter" }, [], new Date(2027, 0, 10));
  assert.deepEqual([jan.start, jan.end, jan.label], ["2026-10-01", "2026-12-31", "Q4 2026"]);

  const p30 = resolvePeriod({ key: "last-30" }, [], today);
  assert.equal(daysIn(p30), 30);
  const [before] = previousPeriods(p30, 1);
  assert.deepEqual([before.start, before.end], ["2026-10-06", "2026-11-04"]);
  assert.ok(Math.abs(budgetScale(p30) - 0.986) < 0.01);
  const nov = resolvePeriod({ key: "month", ym: "2026-11" });
  assert.deepEqual(previousPeriods(nov, 2).map(p => p.ym), ["2026-10", "2026-09"]);
  assert.equal(trendBuckets([], p30).length, 30);
  assert.equal(trendBuckets([], resolvePeriod({ key: "last-90" }, [], today)).length, 13);
  assert.equal(trendBuckets([], resolvePeriod({ key: "last-year" }, [], today)).length, 12);

  const txs = [
    { date: "2026-11-30", description: "KROGER", amount: -50, category: "Groceries" },
    { date: "2026-12-02", description: "PAYROLL", amount: 1000, category: "Income" },
    { date: "2026-10-01", description: "KROGER", amount: -70, category: "Groceries" },
  ];
  const s = rangeSummary(txs, resolvePeriod({ key: "this-week" }, [], today));
  assert.equal(s.spending, 50); assert.equal(s.income, 1000); assert.equal(s.count, 2);
  const custom = resolvePeriod({ key: "custom", start: "2026-12-03", end: "2026-09-01" });
  assert.deepEqual([custom.start, custom.end], ["2026-09-01", "2026-12-03"]);
});

test("AI spending guards: monthly limit, usage tracking, cheap model for small jobs", async () => {
  const ai = await import("../src/lib/ai.js");
  assert.equal(ai.hashString("abc"), ai.hashString("abc"));
  assert.notEqual(ai.hashString("abc"), ai.hashString("abd"));

  let usage = null, sentModel = null, calls = 0;
  ai.setUsageHooks({ get: () => usage, record: u => { usage = u; } });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls++; sentModel = JSON.parse(opts.body).model;
    return { json: async () => ({ content: [{ type: "text", text: '{"NETFLIX": "Subscriptions"}' }], usage: { input_tokens: 120, output_tokens: 15 } }) };
  };
  try {
    const settings = { anthropicKey: "test", aiMonthlyLimit: 2 };
    const map = await ai.suggestCategories(settings, [{ key: "NETFLIX", example: "NETFLIX.COM", amount: -15 }]);
    assert.deepEqual(map, { NETFLIX: "Subscriptions" });
    assert.equal(sentModel, ai.LIGHT_MODEL);
    assert.equal(usage.calls, 1); assert.equal(usage.inputTokens, 120);
    await ai.suggestCategories(settings, [{ key: "X", example: "X", amount: -1 }]);
    await assert.rejects(ai.suggestCategories(settings, [{ key: "Y", example: "Y", amount: -1 }]), /AI requests for this month/);
    assert.equal(calls, 2, "the blocked request must not reach the API");
    await assert.rejects(ai.suggestCategories({ ...settings, anthropicKey: "" }, [{ key: "Z", example: "Z", amount: -1 }]), /API key/);
    // limit 0 = unlimited; last month's usage doesn't count
    usage = { month: "2000-01", calls: 999, inputTokens: 0, outputTokens: 0 };
    await ai.suggestCategories({ anthropicKey: "t", aiMonthlyLimit: 1 }, [{ key: "Q", example: "Q", amount: -1 }]);
    assert.equal(usage.calls, 1);
  } finally { globalThis.fetch = realFetch; }
});

test("loan CSV: payments, origination, balance, payment, due day and APR", async () => {
  const { csvToTransactions, looksSignFlipped } = await import("../src/lib/csv.js");
  const { looksLikeLoan, analyzeLoan } = await import("../src/lib/loans.js");
  const { findTransferPairs } = await import("../src/lib/categorize.js");
  // Build a loan file the way a credit union exports it: newest first, all amounts positive
  const apr = 7.5, pay = 500;
  let bal = 20000 + 300 + 15;
  const dates = ["2026-02-09", "2026-03-11", "2026-04-10", "2026-05-12", "2026-06-10", "2026-07-13"];
  const rows = [["01/05/2026", "DISBURSED BY CHECK", 20000, 20000], ["01/05/2026", "GAP INSURANCE ADD", 300, 20300], ["01/05/2026", "DELIVERY FEE", 15, 20315]];
  let prev = "2026-01-05";
  for (const d of dates) {
    const days = (Date.parse(d) - Date.parse(prev)) / 86400000;
    bal = Math.round((bal + bal * apr / 100 / 365 * days - pay) * 100) / 100;
    rows.push([`${d.slice(5, 7)}/${d.slice(8)}/${d.slice(0, 4)}`, "CHASE BANK TRANSFER", pay, bal]);
    prev = d;
  }
  const csv = "Date,Description,Amount,Balance\n" + rows.reverse().map(r => `"${r[0]}","${r[1]}","${r[2]}","${r[3]}"`).join("\n") + "\n";
  const { transactions } = csvToTransactions(csv);
  assert.equal(looksSignFlipped(transactions), true, "would have been flipped by the old logic");
  assert.equal(looksLikeLoan(transactions, "2026-12-04.CSV"), true);
  const loan = analyzeLoan(transactions);
  assert.equal(loan.payments, 6);
  assert.equal(loan.payment, 500);
  assert.equal(loan.balance, bal);
  assert.ok(loan.dueDay >= 10 && loan.dueDay <= 12);
  assert.ok(Math.abs(loan.apr - 7.5) < 0.05, `apr ${loan.apr}`);
  const kinds = Object.fromEntries(loan.rows.map(r => [r.description, r.loanKind]));
  assert.equal(kinds["DISBURSED BY CHECK"], "advance");
  assert.equal(kinds["GAP INSURANCE ADD"], "advance");
  assert.equal(kinds["CHASE BANK TRANSFER"], "payment");
  assert.ok(loan.rows.filter(r => r.loanKind === "payment").every(r => r.amount > 0));

  // Paying the loan from checking: checking side = Debt Payments, loan side = Transfer
  const checking = [{ id: "c1", date: "2026-07-12", description: "PENFED AUTO PAY", amount: -500, category: "Debt Payments", account: "Chase Checking" }];
  const newLoanRows = loan.rows.map(r => ({ ...r, account: "PenFed Auto Loan" }));
  const p = findTransferPairs(newLoanRows, checking, 4, new Set(["PenFed Auto Loan"]));
  assert.equal(p.existingCats.get("c1"), "Debt Payments");
  assert.equal([...p.newCats.values()][0], "Transfer");
  // A normal checking account with a Balance column is NOT a loan
  assert.equal(looksLikeLoan([{ date: "2026-01-01", description: "KROGER", amount: -50, balance: 950 }, { date: "2026-01-02", description: "PAYROLL", amount: 1000, balance: 1950 }]), false);
});

test("debt details: term estimate, missing info, blanks never overwrite", async () => {
  const { estimateTermMonths, missingInfo, cleanDebtFields, loanEndDate, utilization } = await import("../src/lib/debtinfo.js");
  assert.equal(estimateTermMonths(42374.29, 6.29, 709.76), 72);
  assert.equal(estimateTermMonths(10000, 0, 500), 20);
  assert.equal(estimateTermMonths(10000, 30, 100), null); // payment below interest
  const card = { kind: "credit_card", balance: 1200, apr: 24.99, minPayment: 35, dueDay: "", closingDay: "", creditLimit: "" };
  assert.deepEqual(missingInfo(card).filter(m => m.required).map(m => m.field), ["dueDay", "closingDay"]);
  assert.ok(missingInfo(card).some(m => m.field === "creditLimit" && !m.required));
  assert.deepEqual(cleanDebtFields({ apr: "", balance: 5, dueDay: null, x: NaN, startDate: "2026-01-05" }), { balance: 5, startDate: "2026-01-05" });
  assert.equal(loanEndDate("2026-01-05", 72).getFullYear(), 2032);
  assert.equal(utilization({ balance: 300, creditLimit: 1000 }), 30);
  const { analyzeLoan } = await import("../src/lib/loans.js");
  const l = analyzeLoan([
    { date: "2026-02-05", description: "PAYMENT", amount: 500, balance: 19900 },
    { date: "2026-01-05", description: "FEE", amount: 15, balance: 20315 },
    { date: "2026-01-05", description: "GAP", amount: 300, balance: 20300 },
    { date: "2026-01-05", description: "DISBURSED BY CHECK", amount: 20000, balance: 20000 },
  ]);
  assert.equal(l.originalAmount, 20315);
  assert.equal(l.startDate, "2026-01-05");
});

test("debt payment status: paid, late, partial, missed, no data, upcoming", async () => {
  const { paymentHistory, dueDateIn } = await import("../src/lib/payments.js");
  assert.equal(dueDateIn(2026, 1, 31).getDate(), 28); // Feb
  const loan = { name: "PenFed Auto Loan", kind: "loan", account: "PenFed Auto Loan", minPayment: 709.76, dueDay: 15 };
  const pays = ["2026-07-11", "2026-08-03", "2026-09-02", "2026-10-12", "2026-11-06", "2026-12-04"]
    .map(date => ({ date, description: "CHASE TRANSFER", amount: 709.76, category: "Transfer", account: "PenFed Auto Loan" }));
  const today = new Date(2026, 11, 4);
  const h = paymentHistory(loan, pays, today);
  assert.deepEqual(h.history.map(x => x.status), ["paid", "paid", "paid", "paid", "paid", "paid"]);
  assert.equal(h.current.due, "2026-12-15");
  assert.equal(h.current.paidOn, "2026-12-04");

  // Missing November, December not paid yet, data is current → Nov missed, Dec upcoming
  const gap = pays.filter(p => !["2026-11-06", "2026-12-04"].includes(p.date)).concat([{ date: "2026-12-01", description: "INTEREST", amount: -1, category: "Transfer", account: "PenFed Auto Loan" }]);
  const g = paymentHistory(loan, gap, today);
  assert.equal(g.history.at(-2).status, "missed");
  assert.equal(g.current.status, "upcoming");

  // Paid a few days after the due date → late (and not double-counted next month)
  const late = [{ date: "2026-11-18", description: "PMT", amount: 709.76, category: "Transfer", account: "PenFed Auto Loan" }];
  const l = paymentHistory(loan, late, today);
  assert.equal(l.history.at(-2).status, "late");
  assert.equal(l.current.status, "upcoming");

  // Partial
  const part = [{ date: "2026-12-01", description: "PMT", amount: 300, category: "Transfer", account: "PenFed Auto Loan" }];
  assert.equal(paymentHistory(loan, part, today).current.status, "partial");

  // Data stops in September → October onward can't be known
  const old = pays.slice(0, 3);
  const o = paymentHistory(loan, old, new Date(2026, 11, 20));
  assert.equal(o.history.at(-2).status, "no-data");

  // Card with no card file imported: found from the bank side by lender name
  const card = { name: "Discover It", kind: "credit_card", account: "Discover It Card", minPayment: 35, dueDay: 10 };
  const bank = [{ date: "2026-12-02", description: "DISCOVER E-PAYMENT 1234", amount: -150, category: "Transfer", account: "Chase Checking" }];
  const c = paymentHistory(card, bank, today);
  assert.equal(c.source, "bank");
  assert.equal(c.current.status, "paid");
});

test("no 'missed' before your data starts; bad days are ignored", async () => {
  const { paymentHistory } = await import("../src/lib/payments.js");
  const { cleanDebtFields } = await import("../src/lib/debtinfo.js");
  const card = { name: "Card", kind: "credit_card", account: "Chase Card", minPayment: 35, dueDay: 25 };
  const txs = [{ date: "2026-11-10", description: "SHELL", amount: -41, category: "Gas", account: "Chase Card" },
               { date: "2026-11-20", description: "TARGET", amount: -54, category: "Shopping", account: "Chase Card" }];
  const h = paymentHistory(card, txs, new Date(2026, 11, 4));
  assert.ok(h.history.slice(0, -2).every(x => x.status === "no-data"), h.history.map(x => x.status).join(","));
  assert.equal(h.current.status, "upcoming");
  assert.deepEqual(cleanDebtFields({ dueDay: 800, closingDay: 25, apr: 5 }), { closingDay: 25, apr: 5 });
});

test("mortgage paid in two parts, matched by how it shows up in the bank", async () => {
  const { paymentHistory } = await import("../src/lib/payments.js");
  const { merchantKey, guessCategory } = await import("../src/lib/categorize.js");
  const chase = [
    { date: "2026-10-20", description: "Online Payment 31500000001 To HMG 9627 10/20", amount: -3500.43, category: "Housing", account: "Chase Checking" },
    { date: "2026-11-17", description: "Online Payment 31662234908 To HMG 9627 11/17", amount: -1600.43, category: "Housing", account: "Chase Checking" },
    { date: "2026-11-23", description: "Online Payment 31734133681 To HMG 9627 11/23", amount: -1900, category: "Housing", account: "Chase Checking" },
    { date: "2026-12-03", description: "KROGER", amount: -50, category: "Groceries", account: "Chase Checking" },
  ];
  const mortgage = { name: "Mortgage", kind: "loan", minPayment: 3500.43, dueDay: 1, payee: "hmg 9627" };
  const h = paymentHistory(mortgage, chase, new Date(2026, 11, 4));
  assert.equal(h.current.due, "2026-12-01");
  assert.equal(h.current.status, "paid");
  assert.equal(h.current.paid, 3500.43);
  assert.equal(h.history.at(-2).status, "paid"); // Nov 1, from the Oct 20 payment
  // Each bill-pay payee is its own store, and bill pay is not a "transfer"
  assert.equal(merchantKey(chase[1].description), "PAYMENT TO HMG");
  assert.notEqual(merchantKey("Online Payment 123 To CITY WATER 11/02"), merchantKey(chase[1].description));
  assert.notEqual(guessCategory(chase[1].description, -1600.43), "Transfer");
  assert.equal(guessCategory("DEPT EDUCATION STUDENT LN", -250), "Debt Payments");
  assert.equal(guessCategory("WEBULL FINANCIAL", -500), "Savings & Investing");
  assert.equal(guessCategory("EQUITABLE FINANCIAL LIFE", -80), "Insurance");
});

test("saving / investing categories are not spending", async () => {
  const { summarize } = await import("../src/lib/report.js");
  const { setCustomCategoryKinds } = await import("../src/lib/categorize.js");
  setCustomCategoryKinds([{ name: "Webull investing", kind: "saving" }, { name: "Side gig", kind: "income" }]);
  const s = summarize([
    { date: "2026-11-01", description: "PAYROLL", amount: 3000, category: "Income" },
    { date: "2026-11-02", description: "SIDE", amount: 400, category: "Side gig" },
    { date: "2026-11-03", description: "WEBULL", amount: -500, category: "Webull investing" },
    { date: "2026-11-04", description: "VANGUARD", amount: -200, category: "Savings & Investing" },
    { date: "2026-11-05", description: "KROGER", amount: -300, category: "Groceries" },
  ]);
  assert.equal(s.income, 3400);
  assert.equal(s.spending, 300);
  assert.equal(s.saved, 700);
  assert.equal(s.leftover, 2400);
  assert.equal(s.savingsRate, 91);
  setCustomCategoryKinds([]);
});

test("Chase ACH lines: each company is its own store", async () => {
  const { merchantKey, guessCategory } = await import("../src/lib/categorize.js");
  const lyft = "ORIG CO NAME:PAYPAL CO ENTRY DESCR:PURCHASE SEC:WEB IND ID:LYFT STANDARD 1 ORIG ID:PAYPALSI77";
  const eq = "ORIG CO NAME:EQUITABLE CO ENTRY DESCR:INS. SEC:PPD ORIG ID:9413799001";
  const ed = "ORIG CO NAME:DEPT EDUCATION CO ENTRY DESCR:STUDENT LN SEC:WEB IND ID:6SGPUICA821 ORIG ID:9102001002";
  const wb = "ORIG CO NAME:WEBULL FINANCIAL CO ENTRY DESCR:DEPOSIT SEC:WEB IND ID:ABC123 ORIG ID:1";
  assert.equal(merchantKey(lyft), "PAYPAL LYFT");
  assert.equal(merchantKey(eq), "EQUITABLE");
  assert.equal(merchantKey(ed), "DEPT EDUCATION");
  assert.equal(merchantKey(wb), "WEBULL FINANCIAL");
  assert.equal(new Set([lyft, eq, ed, wb].map(merchantKey)).size, 4);
  assert.equal(guessCategory(eq, -150), "Insurance");
  assert.equal(guessCategory(ed, -250), "Debt Payments");
  assert.equal(guessCategory(lyft, -60), "Transportation");
  assert.equal(guessCategory(wb, -500), "Savings & Investing");
});

test("one payment covering two student loans is split between them", async () => {
  const { paymentHistory } = await import("../src/lib/payments.js");
  const aa = { id: "aa", name: "Student Loan AA", kind: "loan", minPayment: 125.43, dueDay: 5, payee: "DEPT EDUCATION" };
  const ab = { id: "ab", name: "Student Loan AB", kind: "loan", minPayment: 103.76, dueDay: 5, payee: "dept education" };
  const tx = [{ date: "2026-12-03", description: "ORIG CO NAME:DEPT EDUCATION CO ENTRY DESCR:STUDENT LN SEC:WEB", amount: -229.19, category: "Debt Payments", account: "Chase Checking" },
              { date: "2026-11-01", description: "KROGER", amount: -10, category: "Groceries", account: "Chase Checking" }];
  const a = paymentHistory(aa, tx, new Date(2026, 11, 4), 6, [aa, ab]);
  const b = paymentHistory(ab, tx, new Date(2026, 11, 4), 6, [aa, ab]);
  assert.equal(a.current.status, "paid"); assert.equal(a.current.paid, 125.43);
  assert.equal(b.current.status, "paid"); assert.equal(b.current.paid, 103.76);
  assert.equal(a.shared, 2);
  // Paying only part of the bill shows as partly paid on both
  const half = [{ ...tx[0], amount: -120 }, tx[1]];
  assert.equal(paymentHistory(aa, half, new Date(2026, 11, 4), 6, [aa, ab]).current.status, "partial");
});

test("payoff plan says what to pay each debt this month", async () => {
  const { simulatePayoff } = await import("../src/lib/debt.js");
  const r = simulatePayoff([
    { id: "cc", name: "Card", balance: 800, apr: 24.99, minPayment: 35 },
    { id: "aa", name: "AA", balance: 10128.23, apr: 6.6, minPayment: 125.43 },
    { id: "ab", name: "AB", balance: 8549.8, apr: 6.08, minPayment: 103.76 },
  ], 150, "avalanche");
  const by = Object.fromEntries(r.debts.map(d => [d.id, d]));
  assert.equal(by.cc.firstMonthPay, 185); // 35 minimum + 150 extra
  assert.equal(by.cc.focusFrom, 1);
  assert.equal(by.aa.firstMonthPay, 125.43);
  assert.ok(by.aa.focusFrom > by.cc.focusFrom && by.ab.focusFrom > by.aa.focusFrom);
  const total = r.debts.reduce((s, d) => s + d.firstMonthPay, 0);
  assert.ok(Math.abs(total - (35 + 125.43 + 103.76 + 150)) < 0.01);
});

test("card minimum is calculated from a balance kept current by the card's CSV", async () => {
  const { cardMinimum, estimatedBalance, liveDebt, missingInfo } = await import("../src/lib/debtinfo.js");
  assert.equal(cardMinimum(800, 24.99), 35);                 // floor wins on small balances
  assert.equal(cardMinimum(5000, 24.99), 154.13);            // 1% ($50) + interest ($104.13)
  assert.equal(cardMinimum(20, 24.99), 20);                  // never more than you owe
  assert.equal(cardMinimum(5000, 24.99, 2, 40), 204.13);     // adjustable per card
  const card = { kind: "credit_card", account: "Chase Freedom", balance: 1000, balanceAsOf: "2026-12-01", apr: 24.99, dueDay: 22, closingDay: 25 };
  const txs = [
    { date: "2026-11-30", description: "OLD", amount: -999, account: "Chase Freedom" },          // before the balance date: ignored
    { date: "2026-12-02", description: "TARGET", amount: -250, account: "Chase Freedom" },
    { date: "2026-12-03", description: "PAYMENT THANK YOU", amount: 400, account: "Chase Freedom" },
    { date: "2026-12-03", description: "KROGER", amount: -60, account: "Chase Checking" },          // other account: ignored
  ];
  const est = estimatedBalance(card, txs);
  assert.equal(est.balance, 850); assert.equal(est.through, "2026-12-03");
  const live = liveDebt(card, txs);
  assert.equal(live.balance, 850);
  assert.equal(live.minPayment, 35);
  assert.equal(live.minCalculated, true);
  assert.ok(!missingInfo(card).some(m => m.field === "minPayment"));   // nothing to fill in
  assert.equal(liveDebt({ ...card, minMode: "fixed", minPayment: 60 }, txs).minPayment, 60);
});

test("$0 balance cards: accepted, nothing due, not nagged", async () => {
  const { missingInfo, liveDebt } = await import("../src/lib/debtinfo.js");
  const { paymentHistory } = await import("../src/lib/payments.js");
  const card = { kind: "credit_card", name: "Old Card", account: "Discover", balance: 0, apr: 0, dueDay: "", closingDay: "" };
  assert.deepEqual(missingInfo(card).filter(m => m.required), []);
  assert.deepEqual(missingInfo({ ...card, balance: "" }).filter(m => m.required).map(m => m.field), ["balance", "dueDay", "closingDay"]);
  assert.equal(liveDebt(card).minPayment, 0);
  const h = paymentHistory({ ...card, dueDay: 10 }, [{ date: "2026-11-02", description: "X", amount: -5, account: "Discover" }], new Date(2026, 11, 4));
  assert.equal(h.current.status, "nothing-due");
});

test("cleanup: rows imported before and after flip signs are found, newer kept", async () => {
  const { mirroredDuplicates } = await import("../src/lib/cleanup.js");
  const tx = [
    { id: "a1", account: "Chase Checking", date: "2026-11-02", amount: 45.1, description: "KROGER #123", updatedAt: "2026-12-01T10:00:00Z" },
    { id: "a2", account: "Chase Checking", date: "2026-11-02", amount: -45.1, description: "KROGER  #123", updatedAt: "2026-12-01T10:05:00Z" },
    { id: "b1", account: "Chase Checking", date: "2026-11-03", amount: -12, description: "NETFLIX", updatedAt: "2026-12-01T10:05:00Z" },
    { id: "c1", account: "Ally", date: "2026-11-02", amount: -45.1, description: "KROGER #123", updatedAt: "2026-12-01T10:05:00Z" },
  ];
  assert.deepEqual(mirroredDuplicates(tx), { "Chase Checking": ["a1"] });
});

test("csv: unsigned amounts with a Credit Debit Indicator column", async () => {
  const { csvToTransactions, looksSignFlipped } = await import("../src/lib/csv.js");
  const csv = "Posting Date,Transaction Date,Amount,Credit Debit Indicator,type,Description\n11/06/2026,11/06/2026,436.41,Debit,Transfer,Transfer To Davis Bnb Suites Llc -2176\n11/06/2026,11/06/2026,436.41,Credit,Transfer,Transfer via Zelle\n10/13/2026,10/13/2026,20.00,Debit,POS,Coffee\n";
  const { transactions: t, columns } = csvToTransactions(csv);
  assert.deepEqual(t.map(x => x.amount), [-436.41, 436.41, -20]);
  assert.equal(columns.signed, true);
  assert.equal(looksSignFlipped(t), false);
});

test("drill: dashboard links match the dashboard totals", async () => {
  const { matchDrill } = await import("../src/lib/drill.js");
  const { summarize } = await import("../src/lib/report.js");
  const tx = [
    { date: "2026-12-02", amount: 2700, category: "Income", description: "PAYROLL", account: "Ally" },
    { date: "2026-12-03", amount: -80, category: "Groceries", description: "KROGER #1", account: "Chase" },
    { date: "2026-12-04", amount: 10, category: "Groceries", description: "KROGER #1", account: "Chase" },
    { date: "2026-12-05", amount: -500, category: "Transfer", description: "TRANSFER TO X", account: "Chase" },
    { date: "2026-11-30", amount: -40, category: "Dining", description: "CHIPOTLE", account: "Chase" },
  ];
  const d = { start: "2026-12-01", end: "2026-12-31" };
  const s = summarize(tx.filter(t => t.date >= d.start && t.date <= d.end));
  const sum = show => tx.filter(t => matchDrill(t, { ...d, show })).reduce((a, t) => a + t.amount, 0);
  assert.equal(sum("income"), s.income);
  assert.equal(-sum("spending"), s.spending);
  assert.equal(tx.filter(t => matchDrill(t, { ...d, show: "spending", categories: ["Groceries"] })).length, 2);
  assert.equal(tx.filter(t => matchDrill(t, { ...d, show: "flow" })).length, 3);
});

test("renamed transactions are still found as duplicates and payments", async () => {
  const { mirroredDuplicates } = await import("../src/lib/cleanup.js");
  const { paymentsFor } = await import("../src/lib/payments.js");
  const a = { id: "a", account: "Chase", date: "2026-11-02", amount: 420, description: "PenFed car payment", originalDescription: "ORIG CO NAME:PENTAGON FEDERAL", updatedAt: "1" };
  const b = { id: "b", account: "Chase", date: "2026-11-02", amount: -420, description: "ORIG CO NAME:PENTAGON FEDERAL", updatedAt: "2" };
  assert.deepEqual(mirroredDuplicates([a, b]), { Chase: ["a"] });
  const pay = { ...a, amount: -420, category: "Debt Payments" };
  const hits = paymentsFor({ id: "d", name: "Auto", kind: "loan", payee: "PENTAGON FEDERAL", minPayment: 420 }, [pay], []);
  assert.equal(hits.payments.length, 1);
});

test("credit card credits are payments, refunds or rewards, not income", async () => {
  const { guessCategory } = await import("../src/lib/categorize.js");
  assert.equal(guessCategory("AUTOMATIC PAYMENT - THANK", 250, [], "credit_card"), "Transfer");
  assert.equal(guessCategory("PAYMENT RECEIVED", 250, [], "credit_card"), "Transfer");
  assert.equal(guessCategory("BOB'S FURNITURE", 89.99, [], "credit_card"), "Uncategorized");
  assert.equal(guessCategory("CASH BACK REDEMPTION", 25, [], "credit_card"), "Income");
  assert.equal(guessCategory("BOB'S FURNITURE", 89.99, [], "checking"), "Income");
});

test("calendar: paydays, due dates with status, closing dates, bills", async () => {
  const { findPaydays, calendarEvents, untilNextPayday } = await import("../src/lib/calendar.js");
  const tx = [];
  // every other Friday
  for (const d of ["2026-09-18", "2026-10-02", "2026-10-16", "2026-10-30", "2026-11-13", "2026-11-27"]) tx.push({ id: "p" + d, date: d, amount: 1350, category: "Income", description: "ACME CORP PAYROLL", account: "Ally" });
  // twice a month 1st & 15th
  for (const d of ["2026-09-01", "2026-09-15", "2026-10-01", "2026-10-15", "2026-11-02", "2026-11-16"]) tx.push({ id: "s" + d, date: d, amount: 900, category: "Income", description: "CITY OF X DIRECT DEP", account: "Chase" });
  // Netflix monthly
  for (const d of ["2026-09-08", "2026-10-08", "2026-11-08"]) tx.push({ id: "n" + d, date: d, amount: -15.49, category: "Subscriptions", description: "NETFLIX.COM", account: "Chase" });
  // card payment in November
  tx.push({ id: "c1", date: "2026-11-10", amount: -40, category: "Transfer", description: "CHASE CARD PAYMENT FREEDOM", account: "Chase" });
  const pd = findPaydays(tx);
  assert.equal(pd.find(p => p.amount === 1350).rhythm, "every 2 weeks");
  assert.equal(pd.find(p => p.amount === 900).rhythm, "twice a month");
  const debts = [{ id: "d1", name: "Freedom", kind: "credit_card", balance: 500, minPayment: 40, dueDay: 12, closingDay: 18 }];
  const today = new Date(2026, 11, 4);
  const ev = calendarEvents({ debts, transactions: tx, start: "2026-11-01", end: "2026-12-31", today });
  const due = ev.filter(e => e.kind === "due");
  assert.deepEqual(due.map(e => [e.date, e.status]), [["2026-11-12", "paid"], ["2026-12-12", "upcoming"]]);
  assert.ok(ev.some(e => e.kind === "closing" && e.date === "2026-12-18"));
  const pays = ev.filter(e => e.kind === "payday" && e.expected).map(e => e.date);
  assert.ok(pays.includes("2026-12-11") && pays.includes("2026-12-25") && pays.includes("2026-12-01") && pays.includes("2026-12-15"));
  assert.ok(ev.some(e => e.kind === "bill" && e.date === "2026-12-08"));
  const u = untilNextPayday(ev, today);
  assert.equal(u.next.date, "2026-12-11");
  assert.equal(u.total, 15.49); // Netflix on the 8th; the card isn't due until the 12th
});

test("google sync: creates calendar, adds events, updates status, removes stale ones", async () => {
  const g = await import("../src/lib/google.js");
  const store = new Map(); const calls = [];
  globalThis.window = { electronAPI: {
    googleRefresh: async () => ({ access_token: "t", expires_in: 3600 }),
    googleApi: async ({ method, path, body }) => {
      calls.push(method);
      if (method === "POST" && path === "/calendar/v3/calendars") return { status: 200, body: { id: "cal1" } };
      if (method === "GET" && path.startsWith("/calendar/v3/calendars/") && !path.includes("/events")) return { status: 200, body: {} };
      const m = path.match(/events\/?(.*)$/); const id = m[1] || body.id;
      if (!/^[a-v0-9]{5,1024}$/.test(id)) return { status: 400, body: { error: { message: "bad id " + id } } };
      if (method === "PUT") { if (!store.has(id)) return { status: 404 }; store.set(id, body); return { status: 200, body }; }
      if (method === "POST") { store.set(id, body); return { status: 200, body }; }
      if (method === "DELETE") { store.delete(id); return { status: 204 }; }
    } } };
  g.forgetToken();
  g._timing.pause = 0; g._timing.backoff = 1;
  // Google says "slow down" once for the first write: the app waits and retries
  let throttled = false; const realApi = globalThis.window.electronAPI.googleApi;
  globalThis.window.electronAPI.googleApi = async req => {
    if (!throttled && req.method !== "GET" && req.path.includes("/events")) { throttled = true; return { status: 403, body: { error: { message: "Rate Limit Exceeded", errors: [{ reason: "rateLimitExceeded" }] } } }; }
    return realApi(req);
  };
  const today = new Date(2026, 11, 4);
  const debts = [{ id: "d1", name: "Freedom", kind: "credit_card", balance: 500, minPayment: 40, dueDay: 12, closingDay: 18 }];
  const kinds = { due: true, closing: true, payday: true, bill: true };
  let settings = { googleClientId: "x", googleRefreshToken: "r", googleSynced: {} };
  const r1 = await g.syncToGoogle({ settings, debts, transactions: [], kinds, today });
  assert.equal(r1.errors.length, 0); assert.ok(throttled);
  assert.ok(r1.created >= 8 && store.size === r1.created); // due + closing dates over ~5 months
  const dec = [...store.values()].find(e => e.start.date === "2026-12-12");
  assert.match(dec.summary, /💳 Freedom due \$40/);
  assert.equal(dec.reminders.overrides.length, 2);
  // Pay it: the December event turns ✅, nothing else changes
  settings = { ...settings, googleCalendarId: r1.calendarId, googleSynced: r1.state };
  const paid = [{ id: "p", date: "2026-12-05", amount: 40, category: "Transfer", description: "PAYMENT THANK YOU", account: "Freedom card" }];
  const r2 = await g.syncToGoogle({ settings, debts: [{ ...debts[0], account: "Freedom card" }], transactions: paid, kinds, today });
  assert.equal(r2.updated, 1); assert.equal(r2.created, 0);
  assert.match(store.get(dec.id).summary, /✅ .* paid/);
  // "Hide paid" on: the paid December event is removed from Google
  settings = { ...settings, googleSynced: r2.state };
  const rh = await g.syncToGoogle({ settings, debts: [{ ...debts[0], account: "Freedom card" }], transactions: paid, kinds, today, hidePaid: true });
  assert.equal(rh.removed, 1); assert.ok(!store.has(dec.id));
  const r2b = await g.syncToGoogle({ settings: { ...settings, googleSynced: rh.state }, debts: [{ ...debts[0], account: "Freedom card" }], transactions: paid, kinds, today });
  assert.equal(r2b.created, 1); // turning it off brings it back
  // Remove the debt: its future events go away
  settings = { ...settings, googleSynced: r2b.state };
  const r3 = await g.syncToGoogle({ settings, debts: [], transactions: [], kinds, today });
  assert.equal(r3.removed, r1.created);
  assert.equal(store.size, 0);
  delete globalThis.window;
});

test("calendar: interest, dividends and small deposits aren't paydays; ignored payers hidden", async () => {
  const { findPaydays, calendarEvents } = await import("../src/lib/calendar.js");
  const tx = [];
  for (const d of ["2026-09-30", "2026-10-31", "2026-11-30"]) {
    tx.push({ id: "i" + d, date: d, amount: 0.01, category: "Income", description: "Interest Paid", account: "Ally" });
    tx.push({ id: "a" + d, date: d, amount: 1.09, category: "Income", description: "APY Earned", account: "Ally" });
  }
  for (const d of ["2026-09-11", "2026-10-09", "2026-11-13"]) tx.push({ id: "z" + d, date: d, amount: 202, category: "Income", description: "Zelle From Fiercest Fitness", account: "Chase" });
  for (const d of ["2026-10-02", "2026-10-16", "2026-10-30", "2026-11-13", "2026-11-27"]) tx.push({ id: "p" + d, date: d, amount: 2289, category: "Income", description: "ACME PAYROLL", account: "Chase" });
  const pd = findPaydays(tx);
  assert.deepEqual(pd.map(p => p.amount).sort((a, b) => a - b), [202, 2289]);
  const zelle = pd.find(p => p.amount === 202);
  const ev = calendarEvents({ transactions: tx, start: "2026-11-01", end: "2026-12-31", today: new Date(2026, 11, 4), ignorePayers: [zelle.key] });
  assert.ok(ev.filter(e => e.kind === "payday").every(e => e.amount === 2289));
});

test("recurring bills use the latest price, even after a price change or promo", async () => {
  const { findRecurring } = await import("../src/lib/report.js");
  const tx = [
    ...["2026-08-21", "2026-09-21", "2026-10-21"].map(d => ({ date: d, amount: -11.99, category: "Subscriptions", description: "SPOTIFY USA" })),
    { date: "2026-11-21", amount: -12.99, category: "Subscriptions", description: "SPOTIFY USA" },
    { date: "2026-09-05", amount: -4.99, category: "Subscriptions", description: "HULU" }, // promo month
    { date: "2026-10-05", amount: -9.99, category: "Subscriptions", description: "HULU" },
    { date: "2026-11-05", amount: -9.99, category: "Subscriptions", description: "HULU" },
  ];
  const r = Object.fromEntries(findRecurring(tx).map(x => [x.merchant, x]));
  assert.equal(r["SPOTIFY USA"].amount, 12.99);
  assert.equal(r["SPOTIFY USA"].previous, 11.99);
  assert.equal(r["HULU"].amount, 9.99);
  assert.equal(r["HULU"].previous, undefined);
});

test("bills you mark as not recurring disappear from the calendar and the list", async () => {
  const { findRecurring } = await import("../src/lib/report.js");
  const { calendarEvents } = await import("../src/lib/calendar.js");
  const tx = ["2026-09-06", "2026-10-06", "2026-11-06"].map(d => ({ id: d, date: d, amount: -49.23, category: "Shopping", description: "PAYPAL PURCHASE FINANCIALVO" }));
  assert.equal(findRecurring(tx).length, 1);
  assert.equal(findRecurring(tx, ["PAYPAL PURCHASE FINANCIALVO"]).length, 0);
  const ev = calendarEvents({ transactions: tx, start: "2026-12-01", end: "2026-12-31", today: new Date(2026, 11, 4), ignoreBills: ["PAYPAL PURCHASE FINANCIALVO"] });
  assert.equal(ev.filter(e => e.kind === "bill").length, 0);
});

test("memberships are their own bill, separate from one-off orders and rides", async () => {
  const { merchantKey, guessCategory } = await import("../src/lib/categorize.js");
  const { findRecurring } = await import("../src/lib/report.js");
  assert.equal(merchantKey("DOORDASH*DASHPASS"), "DOORDASH DASHPASS");
  assert.equal(merchantKey("UBER *ONE MEMBERSHIP"), "UBER ONE");
  assert.equal(merchantKey("UBER *EATS"), "UBER EATS");
  assert.equal(merchantKey("UBER *TRIP"), "UBER TRIP");
  assert.equal(guessCategory("UBER *ONE MEMBERSHIP", -9.99), "Dining");
  assert.equal(guessCategory("UBER *TRIP", -18), "Transportation");
  const tx = [];
  for (const [d, a] of [["2026-09-03", 31.2], ["2026-09-19", 22.5], ["2026-10-07", 45], ["2026-10-28", 18.75], ["2026-11-12", 27.4]]) tx.push({ date: d, amount: -a, category: "Dining", description: "DOORDASH*CHIPOTLE" });
  for (const d of ["2026-09-14", "2026-10-14", "2026-11-14"]) tx.push({ date: d, amount: -9.99, category: "Dining", description: "DOORDASH*DASHPASS" });
  const r = findRecurring(tx);
  assert.deepEqual(r.map(x => [x.merchant, x.amount]), [["DOORDASH DASHPASS", 9.99]]);
});

test("bank's own category fills gaps, never overrides your rules or the store list", async () => {
  const { csvToTransactions } = await import("../src/lib/csv.js");
  const { guessCategoryWithSource, mapBankCategory } = await import("../src/lib/categorize.js");
  const csv = "Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n11/20/2026,11/21/2026,LA CASITA DE ROSA,Food & Drink,Sale,-38.40,\n11/18/2026,11/19/2026,UBER *ONE MEMBERSHIP,Travel,Sale,-9.99,\n11/15/2026,11/16/2026,KROGER #123,Groceries,Sale,-80.00,\n11/14/2026,11/14/2026,BLUE RIDGE OUTFITTERS,Shopping,Return,25.00,\n11/10/2026,11/10/2026,Payment Thank You-Mobile,,Payment,500.00,\n";
  const { transactions: t } = csvToTransactions(csv);
  assert.equal(t[0].bankCategory, "Food & Drink");
  const g = x => guessCategoryWithSource(x.description, x.amount, [], "credit_card", x.bankCategory);
  assert.deepEqual(g(t[0]), { category: "Dining", source: "bank" });      // unknown restaurant: bank fills the gap
  assert.deepEqual(g(t[1]), { category: "Dining", source: "store" });     // Uber One: our fix beats "Travel"
  assert.deepEqual(g(t[2]), { category: "Groceries", source: "store" });
  assert.deepEqual(g(t[3]), { category: "Shopping", source: "bank" });    // a store refund on the card
  assert.deepEqual(g(t[4]), { category: "Transfer", source: "store" });   // card payment
  const rules = [{ match: "merchant", pattern: "LA CASITA DE", category: "Entertainment" }];
  assert.equal(guessCategoryWithSource(t[0].description, t[0].amount, rules, "credit_card", t[0].bankCategory).source, "rule");
  assert.equal(mapBankCategory("Investment Income", -5), null);
  assert.equal(mapBankCategory("Loans", -186.41), "Debt Payments");
});

// Supabase rejects "" in a number column ("invalid input syntax for type numeric"),
// e.g. a card's blank "Min: % of balance" box. Every number column must get a number or null.
test("cloud sync: blank number boxes are sent as empty, never as \"\"", async () => {
  const { TABLES } = await import("../src/lib/supabase.js");
  const fs = await import("node:fs");
  const sql = fs.readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  const numeric = {};
  for (const m of sql.matchAll(/create table if not exists public\.(\w+) \(([\s\S]*?)\n\);/g))
    numeric[m[1]] = [...m[2].matchAll(/^\s+(\w+)\s+(numeric|int|integer)\b/gm)].map(x => x[1]);
  for (const m of sql.matchAll(/alter table public\.(\w+) add column if not exists (\w+) (numeric|int|integer)/g)) numeric[m[1]].push(m[2]);
  const blank = new Proxy({ id: "x", date: "2027-01-01", title: "T", name: "N", category: "C", description: "D", updatedAt: "2027-01-01T00:00:00Z" },
    { get: (o, p) => (p in o ? o[p] : "") });
  for (const t of Object.values(TABLES)) {
    const row = t.toRow(blank);
    for (const c of numeric[t.table] || []) if (c in row) assert.ok(row[c] === null || typeof row[c] === "number", `${t.table}.${c} sent ${JSON.stringify(row[c])}`);
  }
});

// Deleting on one device must delete on the others, not get uploaded again from them
test("cloud sync: deletes reach every device; newer edits and same-moment times are handled", async () => {
  const { mergeById } = await import("../src/lib/supabase.js");
  const local = [
    { id: "a", updatedAt: "2026-12-11T06:00:00.000Z" },   // deleted on the phone after this → goes
    { id: "b", updatedAt: "2026-12-11T08:00:00.000Z" },   // changed here after the delete → stays, re-sent
    { id: "c", updatedAt: "2026-12-11T06:00:00.000Z" },   // new here, never deleted → sent
    { id: "d", updatedAt: "2026-12-11T06:42:25.123Z" },   // same moment as the cloud copy → nothing to do
  ];
  const remote = [{ id: "d", updatedAt: "2026-12-11T06:42:25.123+00:00" }];
  const deleted = new Map([["a", "2026-12-11T07:00:00+00:00"], ["b", "2026-12-11T07:00:00+00:00"]]);
  const { merged, toPush } = mergeById(local, remote, deleted);
  assert.deepEqual(merged.map(x => x.id).sort(), ["b", "c", "d"]);
  assert.deepEqual(toPush.map(x => x.id).sort(), ["b", "c"]);
  // without a deletions list it behaves as before (everything local is kept)
  assert.equal(mergeById(local, remote).merged.length, 4);
});
