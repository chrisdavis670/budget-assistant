import { C, money } from "./ui.jsx";
import { STATUS_TEXT, fmtShort, daysOld } from "../lib/payments.js";

export const STATUS_COLOR = { // getters: follow the view mode
  get paid() { return C.accent; }, get late() { return C.yellow; }, get partial() { return C.yellow; }, get upcoming() { return C.blue; },
  get "due-today"() { return C.yellow; }, get missed() { return C.loss; }, "no-data": "#94a3b8", get "nothing-due"() { return C.muted; },
};

// Row of dots, oldest → newest due date, with a tooltip on each
export function PaymentDots({ history }) {
  return (
    <span style={{ display: "inline-flex", gap: 4, verticalAlign: "middle" }}>
      {history.map(h => (
        <span key={h.due} title={`Due ${fmtShort(h.due)}: ${STATUS_TEXT[h.status]}${h.paidOn ? ` (${money(h.paid)} on ${fmtShort(h.paidOn)})` : ""}`}
          style={{
            width: 10, height: 10, borderRadius: "50%",
            background: ["upcoming", "no-data", "nothing-due"].includes(h.status) ? "transparent" : STATUS_COLOR[h.status],
            border: `2px solid ${STATUS_COLOR[h.status]}`,
          }} />
      ))}
    </span>
  );
}

// One-line summary of the current cycle, e.g. "✓ Paid Dec 4" or "Due Dec 15 · not paid yet"
export function CurrentStatus({ info, compact }) {
  const c = info.current;
  if (c.status === "nothing-due") return <span style={{ color: C.muted, fontWeight: 600 }}>Nothing due · $0 balance</span>;
  if (!info.hasDueDay && c.status !== "paid") return <span style={{ color: C.muted }}>Add a due day to track payments</span>;
  const due = fmtShort(c.due);
  // Functions, so only the matching message is built (paidOn is empty when unpaid)
  const text = {
    paid: () => <>✓ Paid {fmtShort(c.paidOn)}{!compact && <span style={{ color: C.muted }}> · {money(c.paid)}</span>}</>,
    late: () => <>Paid late, {fmtShort(c.paidOn)} <span style={{ color: C.muted }}>(due {due})</span></>,
    partial: () => <>Partly paid: {money(c.paid)} <span style={{ color: C.muted }}>(due {due})</span></>,
    upcoming: () => <>Due {due} · not paid yet</>,
    "due-today": () => <>Due today</>,
    missed: () => <>Not paid · was due {due}</>,
    "no-data": () => <>Due {due} · import a newer file to check</>,
  }[c.status]();
  return <span style={{ color: STATUS_COLOR[c.status], fontWeight: 600 }}>{text}</span>;
}

// "Data through Dec 4" — yellow once it's over ~5 weeks old
export function Freshness({ info, today = new Date() }) {
  if (!info.dataThrough) return <span style={{ color: C.muted }}>No transactions imported for this yet</span>;
  const age = daysOld(info.dataThrough, today);
  const stale = age > 35;
  return (
    <span style={{ color: stale ? C.yellow : C.muted }}>
      {info.source === "bank" ? `From your bank account${info.shared ? ` (payment shared by ${info.shared} loans)` : ""} · ` : ""}Data through {fmtShort(info.dataThrough)}
      {stale ? ` (${age} days ago, import a newer file)` : ""}
    </span>
  );
}

