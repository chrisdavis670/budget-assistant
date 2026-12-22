import { useMemo, useState } from "react";
import { C, MONO, Card, Button, money } from "./ui.jsx";
import { calendarEvents, untilNextPayday, findPaydays, iso, parse } from "../lib/calendar.js";
import { liveDebt } from "../lib/debtinfo.js";
import { cancelledBills } from "../lib/bills.js";
import { STATUS_TEXT, fmtShort } from "../lib/payments.js";
import { STATUS_COLOR } from "./PaymentStatus.jsx";

// Colors follow the view mode (getters read the current palette)
const KINDS = {
  due: { label: "Due dates", get color() { return C.blue; } },
  closing: { label: "Statement closes", color: "#a78bfa" },
  payday: { label: "Paydays", get color() { return C.accent; } },
  bill: { label: "Recurring bills", color: "#f59e0b" },
  reading: { label: "Reading", color: "#38bdf8" },
};
const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function Calendar({ data, actions, settings = {}, patchSettings, goToDebts, goToReading, onDrill, google }) {
  const today = new Date();
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  // Remembered between visits (saved in your settings)
  const show = { due: true, closing: true, payday: true, bill: true, reading: true, ...(settings.calendarShow || {}) };
  const setShow = next => patchSettings?.({ calendarShow: next });
  const hidePaid = !!settings.hidePaid;
  const visible = e => show[e.kind] && !(hidePaid && e.kind === "due" && ["paid", "late"].includes(e.status));
  const [picked, setPicked] = useState(null); // a day

  const ignore = data.paydayIgnore || [];
  const billIgnore = data.billIgnore || [];
  // plus bills you said you cancelled (Dashboard → This week)
  const billSkip = useMemo(() => [...billIgnore, ...cancelledBills(data.transactions, data.billNotes || [])], [billIgnore, data.transactions, data.billNotes]);
  const notBill = e => actions.setBillIgnore([...billIgnore, e.merchant || e.title]);
  const debts = useMemo(() => data.debts.map(d => liveDebt(d, data.transactions)), [data.debts, data.transactions]);
  const y = cursor.getFullYear(), m = cursor.getMonth();
  const gridStart = new Date(y, m, 1 - new Date(y, m, 1).getDay());
  const gridEnd = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + 41);
  const reading = useMemo(() => ({ plans: data.readingPlans || [], books: data.readingBooks || [], log: data.readingLog || [] }), [data.readingPlans, data.readingBooks, data.readingLog]);
  const events = useMemo(() => calendarEvents({ debts, transactions: data.transactions, start: iso(gridStart), end: iso(gridEnd), today, ignorePayers: ignore, ignoreBills: billSkip, reading }),
    [debts, data.transactions, iso(gridStart), ignore, billSkip, reading]); // eslint-disable-line react-hooks/exhaustive-deps
  const ahead = useMemo(() => calendarEvents({ debts, transactions: data.transactions, start: iso(today), end: iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 45)), today, ignorePayers: ignore, ignoreBills: billSkip, reading }),
    [debts, data.transactions, ignore, billSkip, reading]); // eslint-disable-line react-hooks/exhaustive-deps
  const paydays = useMemo(() => findPaydays(data.transactions, ignore), [data.transactions, ignore]);
  const soon = untilNextPayday(ahead, today);
  const byDay = {};
  for (const e of events) if (visible(e)) (byDay[e.date] ||= []).push(e);
  const todayIso = iso(today);
  const soonIso = iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2));
  // Reading shows for the next couple of days only, so bills and due dates aren't crowded out
  const upcoming = ahead.filter(e => visible(e) && e.date >= todayIso && !(e.kind === "payday" && !e.expected) && !(e.kind === "reading" && e.date > soonIso)).slice(0, 25);
  const noDueDays = data.debts.filter(d => !Number(d.dueDay));

  const open = e => {
    if (e.kind === "due" || e.kind === "closing") goToDebts();
    else if (e.kind === "reading") goToReading?.();
    else if (e.kind === "bill") onDrill({ show: "spending", merchant: e.title, label: e.title, periodLabel: "all dates" });
    else if (e.kind === "payday") onDrill({ show: "income", label: "Income", periodLabel: "all dates" });
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Button small onClick={() => setCursor(new Date(y, m - 1, 1))}>◀</Button>
        <div style={{ fontSize: 18, fontWeight: 700, minWidth: 170, textAlign: "center" }}>{cursor.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</div>
        <Button small onClick={() => setCursor(new Date(y, m + 1, 1))}>▶</Button>
        {(y !== today.getFullYear() || m !== today.getMonth()) && <Button small kind="ghost" style={{ color: C.accent }} onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}>Today</Button>}
        <div style={{ flex: 1 }} />
        {Object.entries(KINDS).map(([k, v]) => (
          <label key={k} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, cursor: "pointer" }}>
            <input type="checkbox" checked={show[k]} onChange={e => setShow({ ...show, [k]: e.target.checked })} />
            <span style={{ width: 8, height: 8, borderRadius: 2, background: v.color }} />{v.label}
          </label>
        ))}
        <label title="Due dates your imported payments show as paid disappear, here and on Google Calendar" style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, cursor: "pointer", paddingLeft: 10, borderLeft: `1px solid ${C.border}` }}>
          <input type="checkbox" checked={hidePaid} onChange={e => patchSettings?.({ hidePaid: e.target.checked })} /> Hide paid
        </label>
        {google}
      </div>

      <div className="two-col" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(330px, 380px)", gap: 16, alignItems: "start" }}>
        <Card pad={0}>
          <div className="keep-cols cal-grid" style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
            {WEEK.map(w => <div key={w} style={{ padding: "8px 10px", fontSize: 11, fontWeight: 700, color: C.muted, textTransform: "uppercase", borderBottom: `1px solid ${C.border}` }}>{w}</div>)}
            {Array.from({ length: 42 }, (_, i) => {
              const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
              const key = iso(d);
              const inMonth = d.getMonth() === m;
              const evs = byDay[key] || [];
              return (
                <div key={key} onClick={() => setPicked(picked === key ? null : key)}
                  style={{ minHeight: 92, padding: 6, borderRight: i % 7 < 6 ? `1px solid ${C.border}` : "none", borderBottom: i < 35 ? `1px solid ${C.border}` : "none",
                    background: picked === key ? "#ffffff0a" : inMonth ? "transparent" : "#00000033", cursor: "pointer" }}>
                  <div style={{ fontSize: 12, marginBottom: 4, color: key === todayIso ? C.onAccent : inMonth ? C.text : C.muted,
                    background: key === todayIso ? C.accent : "transparent", borderRadius: 10, width: 22, height: 22, display: "grid", placeItems: "center", fontWeight: key === todayIso ? 700 : 400 }}>{d.getDate()}</div>
                  <div style={{ display: "grid", gap: 3 }}>
                    {evs.slice(0, 3).map(e => <Chip key={e.id} e={e} />)}
                    {evs.length > 3 && <div className="cal-more" style={{ fontSize: 10, color: C.muted }}>+{evs.length - 3} more</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <div style={{ display: "grid", gap: 16 }}>
          {picked && (
            <Card title={parse(picked).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} right={<Button small kind="ghost" onClick={() => setPicked(null)}>✕</Button>}>
              {(byDay[picked] || []).length === 0 ? <div style={{ fontSize: 13, color: C.muted }}>Nothing on this day.</div>
                : <div style={{ display: "grid", gap: 8 }}>{byDay[picked].map(e => <Row key={e.id} e={e} onClick={() => open(e)} onNotBill={notBill} />)}</div>}
            </Card>
          )}
          <Card title="Before your next payday">
            {soon.next
              ? <div style={{ fontSize: 13, color: C.muted, marginBottom: 8 }}>Next payday: <b style={{ color: C.text }}>{fmtShort(soon.next.date)}</b> · {soon.next.title.replace("Payday: ", "")} · ~{money(soon.next.amount, { cents: false })}</div>
              : <div style={{ fontSize: 13, color: C.muted, marginBottom: 8 }}>No regular paycheck found yet, so this covers the next 2 weeks.</div>}
            <div style={{ fontSize: 26, fontWeight: 700, fontFamily: MONO }}>{money(soon.total)}</div>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>still to pay by {fmtShort(soon.until)} ({soon.owed.length} item{soon.owed.length === 1 ? "" : "s"})</div>
            <div style={{ display: "grid", gap: 6 }}>{soon.owed.map(e => <Row key={e.id} e={e} small onClick={() => open(e)} onNotBill={notBill} />)}</div>
          </Card>
          <Card title="Coming up" right={<span style={{ fontSize: 11, color: C.muted }}>next 45 days</span>}>
            {upcoming.length === 0 && <div style={{ fontSize: 13, color: C.muted }}>Nothing scheduled.</div>}
            <div style={{ display: "grid", gap: 8 }}>{upcoming.map(e => <Row key={e.id} e={e} showDate onClick={() => open(e)} onNotBill={notBill} />)}</div>
          </Card>
          <Card title="Paydays found">
            {paydays.length === 0 && <div style={{ fontSize: 12, color: C.muted }}>None yet. A payday shows up once 3+ deposits of $100 or more from the same payer are marked Income.</div>}
            <div style={{ display: "grid", gap: 8 }}>
              {paydays.map(p => (
                <div key={p.key} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: KINDS.payday.color, flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0 }}>{p.payer}<div style={{ fontSize: 11, color: C.muted }}>{p.rhythm} · ~{money(p.amount, { cents: false })} · last {fmtShort(p.last)}</div></span>
                  <Button small kind="ghost" title="Stop showing these deposits as paydays" onClick={() => actions.setPaydayIgnore([...ignore, p.key])}>Not a paycheck</Button>
                </div>
              ))}
            </div>
            {ignore.length > 0 && (
              <div style={{ fontSize: 12, color: C.muted, marginTop: 10 }}>
                Hidden: {ignore.map(k => (
                  <span key={k} style={{ marginRight: 8 }}>{k} <button onClick={() => actions.setPaydayIgnore(ignore.filter(x => x !== k))}
                    style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 12, padding: 0 }}>show again</button></span>
                ))}
              </div>
            )}
          </Card>
          <Card title="How dates are found">
            <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
              Due and closing dates come from the Debts tab. Paid / not paid comes from your imported payments.
              {" "}Paydays come from regular deposits marked Income (interest, dividends, cash back and amounts under $100 are left out).
              {" "}Bills are monthly charges seen 2+ months in a row.
              {billIgnore.length > 0 && (
                <div style={{ marginTop: 6 }}>Not recurring bills: {billIgnore.map(k => (
                  <span key={k} style={{ marginRight: 8 }}>{k} <button onClick={() => actions.setBillIgnore(billIgnore.filter(x => x !== k))}
                    style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 12, padding: 0 }}>show again</button></span>
                ))}</div>
              )}
              {noDueDays.length > 0 && <div style={{ color: C.yellow, marginTop: 6 }}>No due day yet: {noDueDays.map(d => d.name).join(", ")}.</div>}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Chip({ e }) {
  const color = e.kind === "due" ? STATUS_COLOR[e.status] || KINDS.due.color : KINDS[e.kind].color;
  const done = e.kind === "due" && ["paid", "late"].includes(e.status);
  return (
    <div className="cal-chip" title={tip(e)} style={{ "--c": color, fontSize: 10.5, lineHeight: 1.3, padding: "2px 5px", borderRadius: 4, borderLeft: `3px solid ${color}`, background: color + "1f",
      color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", opacity: e.kind === "payday" && !e.expected ? 0.6 : 1 }}>
      {done ? "✓ " : e.kind === "due" && e.status === "missed" ? "! " : ""}{short(e)}
    </div>
  );
}

function Row({ e, onClick, showDate, small, onNotBill }) {
  const color = e.kind === "due" ? STATUS_COLOR[e.status] || KINDS.due.color : KINDS[e.kind].color;
  return (
    <div onClick={onClick} className="drill-row" style={{ display: "flex", gap: 8, alignItems: "center", fontSize: small ? 12 : 13, cursor: "pointer", padding: "2px 4px" }} title={tip(e)}>
      <span style={{ width: 8, height: 8, borderRadius: 2, background: color, flexShrink: 0 }} />
      {showDate && <span style={{ color: C.muted, fontFamily: MONO, fontSize: 12, width: 48 }}>{fmtShort(e.date)}</span>}
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {e.kind === "reading" ? `${e.done ? "✓ " : "📖 "}` : ""}{e.title}
        {e.kind === "due" && <span style={{ color, fontSize: 11 }}> · {STATUS_TEXT[e.status]}</span>}
      </span>
      {e.amount ? <span style={{ fontFamily: MONO, color: e.kind === "payday" ? C.accent : C.text }}>{e.kind === "payday" ? "+" : ""}{money(e.amount, { cents: e.amount < 100 })}</span> : null}
      {e.kind === "bill" && onNotBill && (
        <button title="Not a recurring bill: stop showing it" onClick={ev => { ev.stopPropagation(); onNotBill(e); }}
          style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 12, padding: "0 2px" }}>✕</button>
      )}
    </div>
  );
}

const short = e => {
  const amt = e.amount ? ` ${money(e.amount, { cents: false })}` : "";
  if (e.kind === "closing") return `${e.title.replace(" statement closes", "")} closes`;
  if (e.kind === "payday") return `${e.expected ? "Payday" : "Paid"}${amt}`;
  if (e.kind === "reading") return `${e.done ? "✓ " : "📖 "}${e.review ? "Review" : e.title}`;
  return `${e.title.replace(/ due$/, "")}${amt}`;
};
const tip = e => {
  if (e.kind === "due") return `${e.title} ${fmtShort(e.date)}${e.amount ? ` · payment ${money(e.amount)}` : ""} · ${STATUS_TEXT[e.status]}${e.paidOn ? ` (${money(e.paid)} on ${fmtShort(e.paidOn)})` : ""}`;
  if (e.kind === "payday") return `${e.title} · ${e.expected ? `expected (${e.rhythm})` : "received"} · ${money(e.amount)}`;
  if (e.kind === "reading") return `${e.review ? "Weekly reading review" : e.full} · ${e.time}${e.done ? " · done ✓" : ""}`;
  if (e.kind === "bill") return `${e.title} · last charged ${money(e.amount)}${e.previous != null ? ` (was ${money(e.previous)})` : ""} · ${e.category}`;
  return e.title;
};
