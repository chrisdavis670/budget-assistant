// ── Bill-change alerts ───────────────────────────────────────────────────────
// Watches your recurring bills (see findRecurring) and flags:
//   up      – a bill went up more than 10% and at least $5 vs its usual amount
//   down    – it went down by as much (good news, shown once)
//   new     – a new recurring charge (first seen in the last ~2 months)
//   missing – an expected charge didn't show up within 10 days of its usual day
// Only dates your imported bank data covers are judged, so an old import can't make
// a bill look missing. Your answers ("That's the new price", "I cancelled it",
// "Still active") are saved as bill notes and sync to every device.
import { findRecurring, isSpending } from "./report.js";
import { merchantKey } from "./categorize.js";

const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const r2 = n => Math.round(n * 100) / 100;
const nice = s => parse(s).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(s.slice(0, 4) !== String(new Date().getFullYear()) ? { year: "numeric" } : {}) });
const median = a => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const noteId = merchant => `bill:${String(merchant).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)}`;

// The same day next month (clamped to the month's last day)
function nextMonthSameDay(s) {
  const d = parse(s), day = d.getDate();
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const last = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
  return iso(new Date(n.getFullYear(), n.getMonth(), Math.min(day, last)));
}

// Latest date your imported transactions reach
export const dataThrough = transactions => transactions.reduce((m, t) => (t.date > m ? t.date : m), "");

// Bills you said you cancelled (and that haven't been charged again since): leave them
// out of the calendar and upcoming bills. A new charge after that brings them back.
export function cancelledBills(transactions, notes = []) {
  const last = {};
  for (const t of transactions.filter(isSpending)) { const k = merchantKey(t.description); if (k && (!last[k] || t.date > last[k])) last[k] = t.date; }
  return notes.filter(n => n.status === "cancelled" && !(last[n.merchant] > (n.checkedOn || ""))).map(n => n.merchant);
}

export function billAlerts({ transactions = [], ignoreBills = [], notes = [] } = {}) {
  const through = dataThrough(transactions);
  if (!through) return [];
  const byNote = new Map(notes.map(n => [n.merchant, n]));
  const cancelled = new Set(cancelledBills(transactions, notes));
  const recurring = findRecurring(transactions, ignoreBills).filter(r => r.category !== "Debt Payments" && !cancelled.has(r.merchant));
  // Every charge per store (newest last)
  const charges = {};
  for (const t of transactions.filter(isSpending)) { const k = merchantKey(t.description); if (k) (charges[k] = charges[k] || []).push(t); }
  const out = [];
  const monthOf = d => d.slice(0, 7);
  // up / down: a store charged a steady amount for 2+ months, and the newest charge is
  // different. (findRecurring drops a bill whose price jumps a lot, so check here.)
  const seen = new Set(recurring.map(r => r.merchant));
  const skip = new Set([...ignoreBills, ...cancelled]);
  for (const [merchant, all] of Object.entries(charges)) {
    if (skip.has(merchant)) continue;
    const list = [...all].sort((a, b) => a.date.localeCompare(b.date));
    const last = list.at(-1), before = list.slice(0, -1).slice(-6).map(t => -t.amount);
    if (before.length < 2 || new Set(list.slice(0, -1).map(t => monthOf(t.date))).size < 2) continue;
    if (last.category === "Debt Payments" || last.date < addDays(through, -45)) continue;
    const usual = r2(median(before));
    if (!before.every(a => Math.abs(a - usual) <= Math.max(2, usual * 0.15))) continue; // wasn't steady before
    const latest = r2(-last.amount), diff = r2(latest - usual);
    const note = byNote.get(merchant);
    const accepted = note && note.status === "price" && Math.abs((note.amount || 0) - latest) < 0.01;
    if (accepted || Math.abs(diff) < 5 || Math.abs(diff) < usual * 0.1) continue;
    seen.add(merchant);
    out.push({ id: `${diff > 0 ? "up" : "down"}:${merchant}`, kind: diff > 0 ? "up" : "down", tone: diff > 0 ? "warn" : "good", merchant, category: last.category,
      amount: latest, usual, diff, date: last.date,
      text: diff > 0 ? `${merchant} went up to $${latest.toFixed(2)} (usually about $${usual.toFixed(2)}, +$${diff.toFixed(2)}).`
                     : `${merchant} went down to $${latest.toFixed(2)} (usually about $${usual.toFixed(2)}).` });
  }
  for (const r of recurring) {
    const list = (charges[r.merchant] || []).sort((a, b) => a.date.localeCompare(b.date));
    const note = byNote.get(r.merchant);
    const latest = r.amount;
    // new: first charged within the last ~70 days of your data
    const first = list[0]?.date;
    if (first && first >= addDays(through, -70) && !(note && (note.status === "active" || note.status === "price"))) {
      out.push({ id: `new:${r.merchant}`, kind: "new", tone: "info", merchant: r.merchant, category: r.category, amount: latest, date: first,
        text: `New recurring charge: ${r.merchant}, about $${latest.toFixed(2)} a month (since ${nice(first)}).` });
    }
    // missing: its usual day + 10 days has passed inside your data, with no charge since
    const expected = nextMonthSameDay(r.lastDate);
    const okUntil = note?.status === "active" ? note.checkedOn || "" : "";
    if (addDays(expected, 10) <= through && okUntil < expected) {
      out.push({ id: `missing:${r.merchant}`, kind: "missing", tone: "warn", merchant: r.merchant, category: r.category, amount: latest, date: expected,
        text: `${r.merchant} (about $${latest.toFixed(2)}) usually charges around the ${parse(r.lastDate).getDate()}${ordinal(parse(r.lastDate).getDate())} but hasn't shown up since ${nice(r.lastDate)}. Did you cancel it?` });
    }
  }
  const order = { missing: 0, up: 1, new: 2, down: 3 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || b.amount - a.amount);
}
const ordinal = n => (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");

// What each button saves (a bill note; id is stable per store so it syncs as one row)
export function noteFor(alert, answer, today = new Date()) {
  const base = { id: noteId(alert.merchant), merchant: alert.merchant, checkedOn: iso(today), updatedAt: new Date().toISOString() };
  if (answer === "price") return { ...base, status: "price", amount: alert.amount };
  if (answer === "cancelled") return { ...base, status: "cancelled", amount: alert.amount };
  return { ...base, status: "active", amount: alert.amount, checkedOn: alert.kind === "missing" ? alert.date : base.checkedOn };
}
