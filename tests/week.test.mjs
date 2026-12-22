import { test } from "node:test";
import assert from "node:assert/strict";
import { billAlerts, cancelledBills, noteFor, dataThrough } from "../src/lib/bills.js";
import { goalProgress } from "../src/lib/goals.js";
import { weekAhead, weekText, weekEvent } from "../src/lib/week.js";

let n = 0;
const T = (date, amount, description, category = "Subscriptions", account = "Chase Checking") => ({ id: `t${++n}`, date, amount, description, category, account });

test("bill alerts: price went up vs the usual amount", () => {
  const tx = [T("2026-08-25", -100, "T MOBILE PCS"), T("2026-09-25", -100, "T MOBILE PCS"), T("2026-10-25", -100, "T MOBILE PCS"), T("2026-11-25", -112, "T MOBILE PCS"), T("2026-11-30", -5, "COFFEE")];
  const a = billAlerts({ transactions: tx });
  const up = a.find(x => x.kind === "up");
  assert.ok(up, "flags the increase");
  assert.equal(up.usual, 100); assert.equal(up.amount, 112); assert.equal(up.diff, 12);
  // "That's the new price" stops it
  const note = noteFor(up, "price", new Date(2026, 11, 1));
  assert.equal(billAlerts({ transactions: tx, notes: [note] }).find(x => x.kind === "up"), undefined);
  // a big jump (more than 15%) still counts as the same bill
  const big = [T("2026-08-25", -120, "T MOBILE PCS"), T("2026-09-25", -120, "T MOBILE PCS"), T("2026-10-25", -120, "T MOBILE PCS"), T("2026-11-25", -149.7, "T MOBILE PCS")];
  const bu = billAlerts({ transactions: big }).find(x => x.kind === "up");
  assert.equal(bu?.usual, 120); assert.equal(bu.diff, 29.7);
  // small changes (under $5 or 10%) are ignored
  const tx2 = [T("2026-08-25", -100, "GEICO AUTO"), T("2026-09-25", -100, "GEICO AUTO"), T("2026-10-25", -103, "GEICO AUTO")];
  assert.equal(billAlerts({ transactions: tx2 }).filter(x => x.kind === "up").length, 0);
});

test("bill alerts: a new recurring charge, until you say it's fine", () => {
  const tx = [T("2026-05-02", -60, "OLD GYM"), T("2026-06-02", -60, "OLD GYM"), T("2026-07-02", -60, "OLD GYM"), T("2026-08-02", -60, "OLD GYM"), T("2026-09-02", -60, "OLD GYM"), T("2026-10-02", -60, "OLD GYM"), T("2026-11-02", -60, "OLD GYM"), T("2026-12-02", -60, "OLD GYM"),
    T("2026-10-15", -12.99, "NEWSTREAM"), T("2026-11-15", -12.99, "NEWSTREAM")];
  const a = billAlerts({ transactions: tx });
  const fresh = a.find(x => x.kind === "new");
  assert.equal(fresh?.merchant, "NEWSTREAM");
  assert.ok(!a.some(x => x.kind === "new" && x.merchant === "OLD GYM"));
  assert.equal(billAlerts({ transactions: tx, notes: [noteFor(fresh, "active")] }).find(x => x.kind === "new"), undefined);
});

test("bill alerts: missing only inside the imported data, and cancelling hides it", () => {
  const base = [T("2026-08-05", -15.49, "NETFLIX.COM"), T("2026-09-05", -15.49, "NETFLIX.COM"), T("2026-10-05", -15.49, "NETFLIX.COM")];
  // data only runs to Nov 10: Nov 5 + 10 days isn't covered yet → not missing
  assert.equal(billAlerts({ transactions: [...base, T("2026-11-10", -20, "KROGER", "Groceries")] }).find(x => x.kind === "missing"), undefined);
  // data runs to Nov 20 with no Netflix since Oct 5 → missing
  const tx = [...base, T("2026-11-20", -20, "KROGER", "Groceries")];
  assert.equal(dataThrough(tx), "2026-11-20");
  const miss = billAlerts({ transactions: tx }).find(x => x.kind === "missing");
  assert.equal(miss?.merchant, "NETFLIX"); assert.equal(miss.date, "2026-11-05");
  // "Still active" hides it for that cycle
  assert.equal(billAlerts({ transactions: tx, notes: [noteFor(miss, "active")] }).find(x => x.kind === "missing"), undefined);
  // "I cancelled it" removes it from bills (and the calendar via cancelledBills)
  const cancel = noteFor(miss, "cancelled", new Date(2026, 10, 21));
  assert.deepEqual(cancelledBills(tx, [cancel]), ["NETFLIX"]);
  assert.equal(billAlerts({ transactions: tx, notes: [cancel] }).length, 0);
  // charged again later → it's back
  assert.deepEqual(cancelledBills([...tx, T("2026-12-05", -15.49, "NETFLIX.COM")], [cancel]), []);
});

test("savings goals: category, account and manual", () => {
  const tx = [T("2026-09-01", -200, "TRANSFER TO WEBULL", "Savings & Investing"), T("2026-10-01", -200, "TRANSFER TO WEBULL", "Savings & Investing"), T("2026-11-01", -200, "TRANSFER TO WEBULL", "Savings & Investing"),
    T("2026-11-03", 500, "DEPOSIT", "Transfer", "Ally Savings"), T("2026-11-20", -100, "WITHDRAWAL", "Transfer", "Ally Savings")];
  const today = new Date(2026, 11, 21);
  const cat = goalProgress({ name: "Invest", target: 2000, targetDate: "2027-06-30", sourceType: "category", source: "Savings & Investing", startingAmount: 400 }, tx, today);
  assert.equal(cat.saved, 1000); assert.equal(cat.pct, 50); assert.equal(cat.remaining, 1000);
  assert.equal(cat.monthsLeft, 6); assert.equal(cat.perMonth, 166.67); assert.equal(cat.recentMonthly, 200); assert.equal(cat.status, "on-track");
  const acct = goalProgress({ name: "Emergency", target: 1000, sourceType: "account", source: "Ally Savings", startDate: "2026-11-01" }, tx, today);
  assert.equal(acct.saved, 400); assert.equal(acct.status, "no-date");
  const man = goalProgress({ name: "Trip", target: 500, sourceType: "manual", startingAmount: 600 }, tx, today);
  assert.equal(man.pct, 100); assert.equal(man.status, "done");
});

test("week ahead: bills due this week, payday, budgets, reading, stale data, Monday event", () => {
  const today = new Date(2026, 11, 21); // Monday
  const tx = [
    T("2026-09-25", -149.7, "T MOBILE PCS", "Utilities"), T("2026-10-25", -149.7, "T MOBILE PCS", "Utilities"), T("2026-11-25", -149.7, "T MOBILE PCS", "Utilities"),
    T("2026-12-02", -390, "KROGER", "Groceries"),
  ];
  const debts = [{ id: "d1", name: "Chase Freedom", kind: "credit_card", balance: 500, apr: 20, minPayment: 35, dueDay: 27, closingDay: 2 }];
  const w = weekAhead({ debts, transactions: tx, budgets: [{ category: "Groceries", monthlyLimit: 400 }], today,
    goals: [{ id: "g", name: "Emergency fund", target: 1000, sourceType: "manual", startingAmount: 300 }],
    reading: { plans: [{ start: "2026-12-21", end: "2026-12-31", reminderTime: "09:00", schedule: [{ date: "2026-12-22", main: [], side: [] }] }], books: [], log: [] } });
  assert.equal(w.start, "2026-12-21"); assert.equal(w.end, "2026-12-27");
  assert.ok(w.unpaid.some(e => e.title === "T MOBILE PCS" && e.date === "2026-12-25"));
  assert.ok(w.unpaid.some(e => e.title === "Chase Freedom due" && e.date === "2026-12-27"));
  assert.equal(w.budgets[0].category, "Groceries"); assert.equal(w.budgets[0].pct, 98);
  assert.equal(w.stale, true); assert.equal(w.dataThrough, "2026-12-02");
  assert.equal(w.goals[0].pct, 30);
  const text = weekText(w);
  assert.match(text, /TO PAY \(\$184\.70\)/);
  assert.match(text, /Groceries: \$390\.00 of \$400\.00 \(98%\)/);
  assert.match(text, /only runs through/);
  const ev = weekEvent(w, today);
  assert.equal(ev.date, "2026-12-21"); assert.equal(ev.time, "08:00"); assert.equal(ev.kind, "week");
  assert.equal(weekEvent(w, new Date(2026, 11, 23)).date, "2026-12-28", "midweek → next Monday");
});
