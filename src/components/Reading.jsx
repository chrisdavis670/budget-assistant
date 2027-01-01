import { useMemo, useState } from "react";
import { C, MONO, Card, Button, Field, Modal, ProgressBar, inputStyle, ask, tell, useIsPhone } from "./ui.jsx";
import * as R from "../lib/reading.js";
import { searchBooks, findCover } from "../lib/books.js";
import { newId } from "../lib/store.js";
import { logError, resolveErrors } from "../lib/errors.js";

const todayIso = () => R.iso(new Date());
const fmt = s => R.parse(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const fmtLong = s => R.parse(s).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const time12 = t => { const [h, m] = String(t || "09:00").split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

// Re-lay the plan from today (or its start, if that's later), keeping past days as they were
function rebuilt(plan, books, log) {
  const pos = R.positions(books, log);
  const from = todayIso() > plan.start ? todayIso() : plan.start;
  return { ...plan, schedule: R.buildSchedule(plan, books, { from, pos }), builtOn: todayIso() };
}

export default function Reading({ data, actions }) {
  const books = data.readingBooks || [];
  const plans = (data.readingPlans || []).slice().sort((a, b) => a.year - b.year);
  const log = data.readingLog || [];
  const today = todayIso();
  // The plan for right now (or the next one coming up). A plan that has already ended is
  // never used for new books: those go to this year's plan (next year's from November).
  const active = plans.find(p => p.start <= today && today <= p.end) || plans.find(p => p.start > today) || null;
  const current = active || plans.at(-1) || null; // what to show when you open the tab
  const addYear = () => { const n = new Date(); return n.getMonth() >= 10 ? n.getFullYear() + 1 : n.getFullYear(); };
  const [year, setYear] = useState(current?.year ?? null);
  const plan = plans.find(p => p.year === year) || current;
  const [editing, setEditing] = useState(null); // book being added/edited
  const [summaryFor, setSummaryFor] = useState(null);
  const [detail, setDetail] = useState(null); // id of the book whose details are open

  const save = (patch) => actions.saveReading(patch);
  // Save books and rebuild every plan they touch
  const saveBooks = (changed, { deleteBooks = [] } = {}) => {
    const nextBooks = [...books.filter(b => !changed.some(c => c.id === b.id) && !deleteBooks.includes(b.id)), ...changed];
    const years = new Set([...changed.map(b => b.planYear), ...books.filter(b => [...changed.map(c => c.id), ...deleteBooks].includes(b.id)).map(b => b.planYear)].filter(y => y != null));
    const touched = plans.filter(p => years.has(p.year)).map(p => rebuilt(p, nextBooks, log));
    save({ books: changed, plans: touched, deleteBooks });
  };
  const ensurePlan = y => plans.find(p => p.year === y) || R.newPlan(y);

  // Move a book to a year's plan (or back to "not planned"), checking your daily limit
  const setBookYear = async (b, y) => {
    const year = y === "" || y == null ? null : Number(y);
    if (year === (b.planYear ?? null)) return;
    if (year == null) return saveBooks([{ ...b, planYear: null }]);
    const p = ensurePlan(year);
    const position = Math.max(-1, ...books.filter(x => x.planYear === year).map(x => x.position ?? 0)) + 1;
    const nb = { ...b, planYear: year, position };
    const nextBooks = books.map(x => (x.id === b.id ? nb : x));
    const from = today > p.start ? today : p.start, pos = R.positions(books, log);
    const after = R.totalPace(p, nextBooks, { from, pos });
    if (!R.fits(after, p) && !await ask(`Adding "${b.title}" to ${year} makes it about ${after} pages (≈${R.minutesFor(after, p)} min) a day, over your ${R.limitOf(p)}-page limit. Add it anyway?`, { ok: "Add anyway", cancel: "Not now" })) return;
    const touched = [rebuilt(p, nextBooks, log), ...plans.filter(x => x.year === b.planYear).map(x => rebuilt(x, nextBooks, log))];
    save({ books: [nb], plans: touched });
  };
  const deleteBook = async b => {
    if (!await ask(`Delete "${b.title}"? Its recaps stay in your reading log.`, { ok: "Delete", danger: true })) return false;
    saveBooks([], { deleteBooks: [b.id] }); return true;
  };
  const yearChoices = (() => { const y = new Date().getFullYear(); return [...new Set([y, y + 1, y + 2, ...plans.map(p => p.year)])].sort(); })();
  const detailBook = detail && books.find(b => b.id === detail);

  if (!plans.length && !books.length) return <Welcome onStart={(start) => {
    // A plan starting in November or December runs through the end of next year
    const y = Number(start.slice(0, 4)) + (start.slice(5) >= "11-01" ? 1 : 0);
    const p = R.newPlan(y, { start });
    const bs = R.STARTER_BOOKS.map((b, i) => ({ id: newId(), firstPage: 1, track: "main", ...b, planYear: y, position: i }));
    save({ books: bs, plans: [{ ...p, schedule: R.buildSchedule(p, bs), builtOn: today }] });
    setYear(y);
  }} onEmpty={() => setEditing({})} editing={editing} setEditing={setEditing} onSaveBook={b => saveBooks([b])} />;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ fontSize: 18, fontWeight: 700 }}>Reading plan</div>
        <select value={plan?.year ?? ""} onChange={e => setYear(Number(e.target.value))} style={{ ...inputStyle, width: 120 }}>
          {plans.map(p => <option key={p.id} value={p.year}>{p.year}</option>)}
        </select>
        <div style={{ flex: 1 }} />
        <Button onClick={() => setEditing({})}>+ Add a book</Button>
      </div>

      {plan && <TodayCard plan={plan} books={books} log={log} today={today} save={save} onFinished={setSummaryFor} />}
      {plan && <WeekAhead plan={plan} books={books} today={today} log={log} />}
      {plan && <PlanCard plan={plan} books={books} log={log} today={today} save={save} saveBooks={saveBooks} ensurePlan={ensurePlan} onEdit={setEditing} onOpen={setDetail} />}
      <FinishedCard books={books} log={log} onOpen={setDetail} />
      <LibraryCard books={books} plans={plans} log={log} today={today} onOpen={setDetail} saveCovers={found => save({ books: found })} />
      <RecapsCard log={log} books={books} />

      {editing && <BookModal book={editing} plans={plans} onClose={() => setEditing(null)} onSave={async b => {
        setEditing(null);
        if (b.id) return saveBooks([b]);
        const nb = { ...b, id: newId() };
        // New book: ask whether it joins this year's plan, showing what it does to the daily pages
        const target = active || ensurePlan(addYear());
        const inPlan = [...books, { ...nb, planYear: target.year, position: 999 }];
        const pos = R.positions(books, log);
        const from = today > target.start ? today : target.start;
        const before = R.totalPace(target, books, { from, pos }), after = R.totalPace(target, inPlan, { from, pos });
        const limit = R.limitOf(target), mins = n => R.minutesFor(n, target);
        let yes;
        if (!R.fits(after, target)) {
          // Over your daily limit: suggest holding it for next year first
          const hold = await ask(`Adding "${nb.title}" to ${target.year} would make your reading about ${after} pages (≈${mins(after)} min) a day, over your ${limit}-page limit (now ${before} pages, ≈${mins(before)} min).\n\nSuggestion: hold it for ${target.year + 1}.`, { ok: `Hold it for ${target.year + 1}`, cancel: "Other options" });
          if (hold) {
            const next = ensurePlan(target.year + 1);
            const bk = { ...nb, planYear: next.year, position: Math.max(-1, ...books.filter(x => x.planYear === next.year).map(x => x.position ?? 0)) + 1 };
            return save({ books: [bk], plans: [rebuilt(next, [...books, bk], log)] });
          }
          yes = await ask(`Add "${nb.title}" to ${target.year} anyway? You'd be at about ${after} pages a day; the plan will then suggest which book to hold off on.\n\nOr keep it in your library and pick a year later.`, { ok: "Add anyway", cancel: "Keep in library" });
        } else {
          yes = await ask(`Add "${nb.title}" to your ${target.year} reading plan?\n\nEverything still fits by Dec 31, ${target.year}: about ${after} pages (≈${mins(after)} min) a day, Mon–Sat (now ${before}). Your limit is ${limit}.\n\nOr keep it in your library and pick a year for it later.`, { ok: `Add to ${target.year}`, cancel: "Keep in library" });
        }
        if (yes) {
          const position = Math.max(-1, ...books.filter(x => x.planYear === target.year).map(x => x.position ?? 0)) + 1;
          const bk = { ...nb, planYear: target.year, position };
          const nextBooks = [...books, bk];
          save({ books: [bk], plans: [rebuilt(target, nextBooks, log)] });
        } else save({ books: [{ ...nb, planYear: null, position: 0 }] });
      }} />}
      {detailBook && <BookDetail info={R.bookInfo(detailBook, books, plans, log, today)} years={yearChoices} onClose={() => setDetail(null)}
        onYear={y => setBookYear(detailBook, y)} onEdit={() => { setDetail(null); setEditing(detailBook); }}
        onDelete={async () => { if (await deleteBook(detailBook)) setDetail(null); }}
        onSummary={() => { setDetail(null); setSummaryFor(detailBook); }} />}
      {summaryFor && <SummaryModal book={summaryFor} onClose={() => setSummaryFor(null)} onSave={text => { save({ books: [{ ...summaryFor, summary: text }] }); setSummaryFor(null); }} />}
    </div>
  );
}

// ── First visit ──────────────────────────────────────────────────────────────
function Welcome({ onStart, onEmpty, editing, setEditing, onSaveBook }) {
  // Suggested start: today, or next Jan 1 if it's already November or December
  const now = new Date();
  const suggested = now.getMonth() >= 10 ? `${now.getFullYear() + 1}-01-01` : todayIso();
  const [start, setStart] = useState(suggested);
  return (
    <Card title="Reading plan">
      <div style={{ fontSize: 14, lineHeight: 1.7, marginBottom: 16 }}>
        Books are spread over Mon–Sat to finish by Dec 31, with a 9 AM reminder and a short recap each day. Sundays: a 10-minute review.
      </div>
      <div style={{ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" }}>
        <Field label="Start on" style={{ width: 180 }}><input type="date" style={inputStyle} value={start} onChange={e => setStart(e.target.value)} /></Field>
        <Button kind="primary" onClick={() => onStart(start)}>Set up my plan with my 15 books</Button>
        <Button onClick={onEmpty}>Start with an empty list</Button>
      </div>
      <div style={{ fontSize: 12, marginTop: 12, color: C.muted }}>
        12 main + 3 side books. Add or remove any time.
      </div>
      {editing && <BookModal book={editing} plans={[]} onClose={() => setEditing(null)} onSave={b => { setEditing(null); onSaveBook({ ...b, id: newId(), planYear: null, position: 0 }); }} />}
    </Card>
  );
}

// ── Today ────────────────────────────────────────────────────────────────────
function TodayCard({ plan, books, log, today, save, onFinished }) {
  const st = useMemo(() => R.readingStatus(plan, books, log, today), [plan, books, log, today]);
  const main = st.tracks.main, side = st.tracks.side;
  if (st.starts) {
    const first = st.firstDay;
    return (
      <Card title="Today" right={st.done ? <span style={{ color: C.accent, fontWeight: 700 }}>✓ Logged</span> : null}>
        <div style={{ fontSize: 14 }}>Your {plan.year} plan starts <b>{fmtLong(st.starts)}</b>.</div>
        {first && <div style={{ fontSize: 13, color: C.muted, marginTop: 6, marginBottom: 12 }}>First day: {R.dayLabel(first, books)}</div>}
        <div style={{ fontSize: 12, color: C.muted, marginBottom: 10 }}>Starting early? Log your page and the rest re-spreads.</div>
        <DoneForm st={st} books={books} plan={plan} save={save} today={today} onFinished={onFinished} mode="early" />
      </Card>
    );
  }
  const dailies = R.dailyToday(plan, books, today);
  const daily = dailies.length ? <DailyBox items={dailies} entry={st.entry} today={today} save={save} /> : null;
  if (!st.inPlan) return <Card title="Today"><div style={{ fontSize: 14, color: C.muted }}>This plan ended {fmtLong(plan.end)}. Pick another year above, or add books to a new year.</div></Card>;
  if (st.isSunday) return <SundayCard plan={plan} books={books} log={log} today={today} entry={st.entry} save={save} daily={daily}
    extra={<DoneForm st={st} books={books} plan={plan} save={save} today={today} onFinished={onFinished} mode="extra" />} />;
  if (!st.today) return (
    <Card title="Today">
      {daily}
      <div style={{ fontSize: 14, color: C.muted, marginBottom: 10 }}>{main.finished && side.finished ? "🎉 You've finished every book in this plan." : "Nothing scheduled today."}</div>
      {!(main.finished && side.finished) && <DoneForm st={st} books={books} plan={plan} save={save} today={today} onFinished={onFinished} mode="extra" />}
    </Card>
  );

  return (
    <Card title={`Today · ${fmt(today)}`} right={st.done ? <span style={{ color: C.accent, fontWeight: 700 }}>✓ Done</span> : <span style={{ fontSize: 12, color: C.muted }}>reminder {time12(plan.reminderTime)}</span>}>
      {daily}
      <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
        {st.today.main.map((s, i) => <div key={i} style={{ fontSize: 17, fontWeight: 700 }}>📖 {R.segLabel(s, books)}</div>)}
        {main.goal && <div style={{ fontSize: 13, color: C.muted }}>Be at page <b style={{ color: C.text }}>{main.goal.page}</b> of {main.goal.title} by tonight · about {R.minutesFor([...st.today.main, ...st.today.side].reduce((s, x) => s + x.to - x.from + 1, 0), plan)} minutes.</div>}
        {st.today.side.map((s, i) => <div key={i} style={{ fontSize: 14 }}>Side: {R.segLabel(s, books)}</div>)}
        <Behind t={main} />
      </div>
      <DoneForm st={st} books={books} plan={plan} save={save} today={today} onFinished={onFinished} />
    </Card>
  );
}

// The daily book(s): today's entry, a check box and one optional line
function DailyBox({ items, entry, today, save }) {
  const saved = entry?.recap?.daily || {};
  const [notes, setNotes] = useState(() => Object.fromEntries(items.map(d => [d.bookId, saved[d.bookId]?.note || ""])));
  const [editing, setEditing] = useState({});
  const write = (d, patch) => {
    const cur = saved[d.bookId] || {};
    const next = { day: d.day, done: !!cur.done, note: cur.note || "", ...patch };
    save({ log: [{ ...(entry || {}), date: today, done: !!entry?.done, recap: { ...(entry?.recap || {}), daily: { ...saved, [d.bookId]: next } } }] });
  };
  return (
    <div style={{ display: "grid", gap: 8, marginBottom: 12, paddingBottom: 12, borderBottom: `1px solid ${C.border}` }}>
      {items.map(d => {
        const cur = saved[d.bookId] || {}, open = editing[d.bookId] ?? (!cur.done || !cur.note);
        return (
          <div key={d.bookId} style={{ display: "grid", gap: 6 }}>
            <label className="no-wrap" style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 15, cursor: "pointer" }}>
              <input type="checkbox" checked={!!cur.done} onChange={e => write(d, { done: e.target.checked })} style={{ width: 18, height: 18 }} />
              <span style={{ flex: 1, minWidth: 0, textDecoration: cur.done ? "none" : "none", color: cur.done ? C.muted : C.text }}>🙏 <b>{R.dailyTitle(d.title)}</b>: day {d.day}</span>
              {cur.done && <span style={{ color: C.accent, fontSize: 12, fontWeight: 700 }}>✓</span>}
            </label>
            {cur.done && cur.note && !open && (
              <div style={{ fontSize: 13, color: C.muted, marginLeft: 28 }}>"{cur.note}" <Button small kind="ghost" onClick={() => setEditing(x => ({ ...x, [d.bookId]: true }))}>Edit</Button></div>
            )}
            {open && (
              <div className="no-wrap" style={{ display: "flex", gap: 8, marginLeft: 28 }}>
                <input style={{ ...inputStyle, flex: 1, minWidth: 0 }} placeholder="What stuck with you today? (optional)" value={notes[d.bookId] || ""}
                  onChange={e => setNotes(x => ({ ...x, [d.bookId]: e.target.value }))}
                  onKeyDown={e => { if (e.key === "Enter") { write(d, { note: (notes[d.bookId] || "").trim(), done: true }); setEditing(x => ({ ...x, [d.bookId]: false })); } }} />
                <Button small onClick={() => { write(d, { note: (notes[d.bookId] || "").trim(), done: true }); setEditing(x => ({ ...x, [d.bookId]: false })); }}>Save</Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Behind({ t }) {
  if (t.behindDays > 0) return (
    <div style={{ fontSize: 13, color: C.yellow }}>
      {t.behindPages} pages behind ({t.behindDays} day{t.behindDays === 1 ? "" : "s"}). Just read today's pages; catch up on Sunday.
    </div>
  );
  if (t.aheadPages > 0) return <div style={{ fontSize: 13, color: C.accent }}>{t.aheadPages} pages ahead. Nice.</div>;
  return null;
}

// mode: "today" (a reading day), "early" (before the plan starts), "extra" (Sunday or a
// day with nothing scheduled: log pages you read anyway)
function DoneForm({ st, books, plan, save, today, onFinished, mode = "today" }) {
  const e = st.entry;
  const mainBooks = R.planBooks(books, plan.year, "main"), sideBooks = R.planBooks(books, plan.year, "side");
  const goalMain = st.tracks.main.goal, goalSide = st.tracks.side.goal;
  const nextMain = st.tracks.main.next, nextSide = st.tracks.side.next;
  const [open, setOpen] = useState(false);
  const [bookId, setBookId] = useState(e?.main?.bookId || goalMain?.bookId || nextMain?.bookId || mainBooks[0]?.id || "");
  const [page, setPage] = useState(e?.main?.page ?? goalMain?.page ?? "");
  const [sideDone, setSideDone] = useState(!!e?.side || !!goalSide);
  const [sideBook, setSideBook] = useState(e?.side?.bookId || nextSide?.bookId || sideBooks[0]?.id || "");
  const [sidePage, setSidePage] = useState(e?.side?.page ?? "");
  const [idea, setIdea] = useState(e?.recap?.idea || ""), [why, setWhy] = useState(e?.recap?.why || ""), [use, setUse] = useState(e?.recap?.use || "");
  const [sideIdea, setSideIdea] = useState(e?.recap?.sideIdea || "");
  if (st.done && !open && (e?.main || e?.recap)) return (
    <div style={{ display: "grid", gap: 6, fontSize: 13 }}>
      {e.recap?.idea && <div><b>Idea:</b> {e.recap.idea}</div>}
      {e.recap?.why && <div><b>Why it matters:</b> {e.recap.why}</div>}
      {e.recap?.use && <div><b>How I'll use it:</b> {e.recap.use}</div>}
      {e.recap?.sideIdea && <div><b>Side idea:</b> {e.recap.sideIdea}</div>}
      <div><Button small kind="ghost" onClick={() => setOpen(true)}>Edit</Button></div>
    </div>
  );
  if (!open) return mode === "today"
    ? <Button kind="primary" onClick={() => setOpen(true)}>✓ I did today's reading</Button>
    : <Button kind={mode === "early" ? "primary" : "default"} onClick={() => setOpen(true)}>{mode === "early" ? "✓ Log what I've read so far" : "+ Log pages I read today"}</Button>;
  const submit = () => {
    const entry = {
      ...(e || {}), date: today, done: true, // keeps anything else on today's entry (e.g. Sunday's note)
      main: bookId && page !== "" ? { bookId, page: Number(page) } : e?.main,
      side: goalSide ? (sideDone ? { bookId: goalSide.bookId, page: goalSide.page } : undefined)
        : (sideBook && sidePage !== "" ? { bookId: sideBook, page: Number(sidePage) } : e?.side),
      recap: { ...(e?.recap || {}), idea: idea.trim(), why: why.trim(), use: use.trim(), sideIdea: sideIdea.trim() }, // keeps the daily book's check-off
    };
    save({ log: [entry] });
    setOpen(false);
    const done = R.finishedBy(entry, books);
    if (done.length) {
      save({ books: done.map(b => ({ ...b, finishedOn: b.finishedOn || today })) }); // goes on your Finished shelf
      setTimeout(() => onFinished({ ...done[0], finishedOn: done[0].finishedOn || today }), 50);
    }
  };
  return (
    <div style={{ display: "grid", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 140px", gap: 10 }}>
        <Field label="Book"><select style={inputStyle} value={bookId} onChange={x => setBookId(x.target.value)}>{mainBooks.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}</select></Field>
        <Field label="I'm at page"><input type="number" inputMode="numeric" style={inputStyle} value={page} onChange={x => setPage(x.target.value)} /></Field>
      </div>
      {goalSide && <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={sideDone} onChange={x => setSideDone(x.target.checked)} /> Did the side reading</label>}
      {!goalSide && sideBooks.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 140px", gap: 10 }}>
          <Field label="Side book (optional)"><select style={inputStyle} value={sideBook} onChange={x => setSideBook(x.target.value)}>{sideBooks.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}</select></Field>
          <Field label="At page"><input type="number" inputMode="numeric" style={inputStyle} value={sidePage} onChange={x => setSidePage(x.target.value)} /></Field>
        </div>
      )}
      <div style={{ fontSize: 12, color: C.muted }}>3-line recap (about 2 minutes){mode === "today" ? "" : ", optional"}:</div>
      <Field label="1. The idea"><input style={inputStyle} value={idea} onChange={x => setIdea(x.target.value)} /></Field>
      <Field label="2. Why it matters"><input style={inputStyle} value={why} onChange={x => setWhy(x.target.value)} /></Field>
      <Field label="3. How I'll use it in trading or business"><input style={inputStyle} value={use} onChange={x => setUse(x.target.value)} /></Field>
      {(goalSide || sideBooks.length > 0) && <Field label="Side reading: one idea worth keeping (optional)"><input style={inputStyle} value={sideIdea} onChange={x => setSideIdea(x.target.value)} /></Field>}
      <div style={{ display: "flex", gap: 10 }}><Button kind="primary" onClick={submit}>Save</Button><Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
    </div>
  );
}

function SundayCard({ plan, books, log, today, entry, save, extra, daily }) {
  const reviewed = entry?.note != null && entry?.note !== ""; // the review saves your idea for the week
  const from = R.weekStart(R.iso(new Date(R.parse(today).getTime() - 86400000)));
  const recaps = R.recapsBetween(log, from, today);
  const extras = R.weekExtras(log, books, from, today);
  const [note, setNote] = useState(entry?.note || "");
  const [bestSide, setBestSide] = useState(entry?.recap?.review?.side || "");
  const [bestDaily, setBestDaily] = useState(entry?.recap?.review?.daily || "");
  return (
    <Card title={`Sunday review · ${fmt(today)}`} right={reviewed ? <span style={{ color: C.accent, fontWeight: 700 }}>✓ Done</span> : null}>
      {daily}
      <div style={{ fontSize: 13, color: C.muted, marginBottom: 10 }}>Re-read this week's recaps (10 minutes), then pick one idea to use this week. Behind? Sunday is a good day to catch up.</div>
      {recaps.length === 0 ? <div style={{ fontSize: 13, color: C.muted, marginBottom: 10 }}>No recaps saved this week.</div> : (
        <div style={{ display: "grid", gap: 10, marginBottom: 12 }}>
          {recaps.map(r => <RecapRow key={r.id} r={r} books={books} />)}
        </div>
      )}
      {extras.side.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: "uppercase", marginBottom: 6 }}>Side reading ideas</div>
          {extras.side.map((x, i) => <div key={i} style={{ fontSize: 13, marginBottom: 4 }}><span style={{ color: C.muted }}>{fmt(x.date)}{x.book ? ` · ${R.shortTitle(x.book.title)}` : ""}:</span> {x.idea}</div>)}
        </div>
      )}
      {extras.daily.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: "uppercase", marginBottom: 6 }}>What stuck with you (daily)</div>
          {extras.daily.map((x, i) => <div key={i} style={{ fontSize: 13, marginBottom: 4 }}><span style={{ color: C.muted }}>Day {x.day}{x.book ? ` · ${R.dailyTitle(x.book.title)}` : ""}:</span> {x.note}</div>)}
        </div>
      )}
      <Field label="The idea I'll apply this week"><input style={inputStyle} value={note} onChange={x => setNote(x.target.value)} placeholder="e.g. a journal rule, a habit, or a change to how I review trades" /></Field>
      {(extras.side.length > 0 || R.planBooks(books, plan.year, "side").length > 0) && <div style={{ marginTop: 8 }}><Field label="Best side idea this week (optional)"><input style={inputStyle} value={bestSide} onChange={x => setBestSide(x.target.value)} /></Field></div>}
      {(extras.daily.length > 0 || R.planBooks(books, plan.year, R.DAILY).length > 0) && <div style={{ marginTop: 8 }}><Field label="The daily reading that hit hardest (optional)"><input style={inputStyle} value={bestDaily} onChange={x => setBestDaily(x.target.value)} placeholder="e.g. Day 3: …" /></Field></div>}
      <div style={{ marginTop: 10 }}><Button kind="primary" onClick={() => save({ log: [{ ...(entry || {}), date: today, done: true, note: note.trim() || "✓", recap: { ...(entry?.recap || {}), review: { side: bestSide.trim(), daily: bestDaily.trim() } } }] })}>{reviewed ? "Update" : "✓ Done reviewing"}</Button></div>
      {extra && <div style={{ marginTop: 16, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
        <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>Catching up or reading ahead today?</div>{extra}
      </div>}
    </Card>
  );
}

function RecapRow({ r, books }) {
  const b = books.find(x => x.id === r.main?.bookId);
  return (
    <div style={{ fontSize: 13, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 10px" }}>
      <div style={{ color: C.muted, fontSize: 11, marginBottom: 3 }}>{fmt(r.date)}{b ? ` · ${b.title}${r.main?.page ? `, p. ${r.main.page}` : ""}` : ""}</div>
      {r.recap.idea && <div><b>Idea:</b> {r.recap.idea}</div>}
      {r.recap.why && <div><b>Why:</b> {r.recap.why}</div>}
      {r.recap.use && <div><b>Use:</b> {r.recap.use}</div>}
    </div>
  );
}

// ── The plan for a year ──────────────────────────────────────────────────────
function PlanCard({ plan, books, log, today, save, saveBooks, ensurePlan, onEdit, onOpen }) {
  const phone = useIsPhone();
  const pos = useMemo(() => R.positions(books, log), [books, log]);
  const from = today > plan.start ? today : plan.start;
  const p = R.pace(plan, books, { from, pos });
  const st = R.readingStatus(plan, books, log, today);
  const total = Math.round((p.main + p.side) * 10) / 10, limit = R.limitOf(plan);
  const hold = R.holdOffSuggestion(plan, books, { from, pos });
  const holdOff = async () => {
    const moved = hold.move.map(id => ({ ...books.find(b => b.id === id), planYear: plan.year + 1 }));
    const nextBooks = books.map(b => moved.find(m => m.id === b.id) || b);
    save({ books: moved, plans: [rebuilt(plan, nextBooks, log), rebuilt(ensurePlan(plan.year + 1), nextBooks, log)] });
  };
  const raise = () => save({ plans: [{ ...plan, dailyLimit: Math.ceil(total) }] });
  const [settings, setSettings] = useState(false);
  const span = id => { const ds = plan.schedule.filter(d => [...d.main, ...d.side].some(s => s.bookId === id)).map(d => d.date); return ds.length ? `${fmt(ds[0])} – ${fmt(ds.at(-1))}` : "—"; };
  const move = (track, id, dir) => {
    const list = R.planBooks(books, plan.year, track);
    const i = list.findIndex(b => b.id === id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    saveBooks(list.map((b, k) => ({ ...b, position: k })));
  };
  const remove = async b => {
    if (await ask(`Take "${b.title}" out of your ${plan.year} plan? It stays in your library, and the rest is re-spread to finish by Dec 31.`, { ok: "Take it out" })) saveBooks([{ ...b, planYear: null }]);
  };
  const respread = async () => {
    const t = Math.round((p.main + p.side) * 10) / 10;
    const msg = R.fits(t, plan)
      ? `Spread what's left evenly from today to Dec 31? About ${t} pages (≈${R.minutesFor(t, plan)} min) a day.`
      : `Spreading what's left to Dec 31 would mean about ${t} pages (≈${R.minutesFor(t, plan)} min) a day, over your ${R.limitOf(plan)}-page limit.\n\n"Keep my pace" (move extra books to ${plan.year + 1}) is the better fit. Re-spread anyway?`;
    if (await ask(msg, { ok: "Re-spread" })) save({ plans: [rebuilt(plan, books, log)] });
  };
  const keepPace = async () => {
    const days = R.readingDates(plan.start, plan.end, plan.catchUpWeeks).length;
    const orig = R.planBooks(books, plan.year, "main").reduce((s, b) => s + R.bookLength(b), 0) / Math.max(1, days);
    const ids = R.overflowAtPace(plan, books, pos, orig, from);
    if (!ids.length) return tell("Everything still fits at your original pace. Use Re-spread to even it out.");
    const names = ids.map(id => books.find(b => b.id === id).title);
    if (!await ask(`Keep about ${Math.round(orig * 10) / 10} pages a day and move these to ${plan.year + 1}?\n\n${names.join("\n")}`, { ok: `Move to ${plan.year + 1}` })) return;
    const moved = ids.map(id => ({ ...books.find(b => b.id === id), planYear: plan.year + 1 }));
    const nextBooks = books.map(b => moved.find(m => m.id === b.id) || b);
    const nextPlan = ensurePlan(plan.year + 1);
    save({ books: moved, plans: [rebuilt(plan, nextBooks, log), rebuilt(nextPlan, nextBooks, log)] });
  };
  return (
    <Card collapse="r_plan" defaultOpen={!phone} title={`${plan.year} plan · ${total} pages/day`} right={<Button small kind="ghost" onClick={() => setSettings(!settings)}>{settings ? "Close" : "Settings"}</Button>}>
      <div style={{ fontSize: 13, color: C.muted, marginBottom: 12 }}>
        Mon–Sat · <b style={{ color: C.text }}>{p.main}</b>{p.side ? <> + <b style={{ color: C.text }}>{p.side}</b> side</> : null}
        {" "}= <b style={{ color: hold.over ? C.yellow : C.text }}>{total} pages ≈ {R.minutesFor(total, plan)} min</b> (limit {limit}) · {time12(plan.reminderTime)}
        {plan.catchUpWeeks ? ` · ${plan.catchUpWeeks} wk catch-up` : ""}
      </div>
      {hold.over && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", background: `${C.yellow}14`, border: `1px solid ${C.yellow}55`, borderRadius: 8, padding: "10px 12px", marginBottom: 12, fontSize: 13 }}>
          <span style={{ flex: 1 }}>
            Over your {limit}-page limit. Hold off on <b>{hold.move.map(id => books.find(b => b.id === id)?.title).join(", ")}</b> until {plan.year + 1}? That makes it about {hold.after} pages a day.
          </span>
          <Button small kind="primary" onClick={holdOff}>Hold off until {plan.year + 1}</Button>
          <Button small onClick={raise}>Raise my limit to {Math.ceil(total)}</Button>
        </div>
      )}
      {st.needsRespread && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", background: `${C.yellow}14`, border: `1px solid ${C.yellow}55`, borderRadius: 8, padding: "10px 12px", marginBottom: 12, fontSize: 13 }}>
          <span style={{ flex: 1 }}>You're more than 2 weeks behind. Choose one:</span>
          <Button small onClick={respread}>Re-spread to Dec 31</Button>
          <Button small onClick={keepPace}>Keep my pace, move extra to {plan.year + 1}</Button>
        </div>
      )}
      {settings && <PlanSettings plan={plan} books={books} log={log} save={save} onClose={() => setSettings(false)} respread={respread} keepPace={keepPace} />}
      {R.planBooks(books, plan.year, R.DAILY).length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: "uppercase", marginBottom: 6 }}>Daily (every day, not counted in pages/day)</div>
          {R.planBooks(books, plan.year, R.DAILY).map(b => {
            const pr = R.dailyProgress(b, log), d = R.dailyFor(plan, b, today);
            return (
              <div key={b.id} className="drill-row no-wrap" onClick={() => onOpen(b.id)} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13, padding: "6px 2px", cursor: "pointer" }}>
                <span style={{ flex: 1, minWidth: 0 }}>🙏 <b>{b.title}</b><div style={{ fontSize: 12, color: C.muted }}>{d ? `Today: day ${d.day} of ${pr.total}` : today < plan.start ? `Starts ${fmt(plan.start)}` : `${pr.total} days`} · {pr.done} day{pr.done === 1 ? "" : "s"} done</div></span>
                {!phone && <span style={{ width: 130 }}><ProgressBar value={pr.done} max={pr.total} /></span>}
                {!phone && <Button small kind="ghost" onClick={e => { e.stopPropagation(); onEdit(b); }}>Edit</Button>}
                <span style={{ color: C.muted }}>›</span>
              </div>
            );
          })}
        </div>
      )}
      {R.TRACKS.map(track => {
        const list = R.planBooks(books, plan.year, track);
        if (!list.length) return null;
        return (
          <div key={track} style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: "uppercase", marginBottom: 6 }}>{track === "main" ? "Main books" : "Side reading"}</div>
            <div style={{ display: "grid", gap: 6 }}>
              {list.map((b, i) => {
                const done = Math.min(R.bookLength(b), pos[b.id] || 0);
                return (
                  phone ? (
                    // Phone: just the book and its dates; tap for details (edit, move, delete are there)
                    <div key={b.id} className="drill-row no-wrap" onClick={() => onOpen(b.id)} style={{ display: "flex", gap: 10, alignItems: "baseline", fontSize: 13, padding: "6px 2px", cursor: "pointer" }}>
                      <span style={{ color: C.muted, fontFamily: MONO, width: 18, flexShrink: 0 }}>{i + 1}</span>
                      <span style={{ flex: 1, minWidth: 0 }}><b>{b.title}</b>{b.summary ? " ✓" : ""}<div style={{ fontSize: 12, color: C.muted }}>{span(b.id)}</div></span>
                      <span style={{ color: C.muted }}>›</span>
                    </div>
                  ) :
                  <div key={b.id} className="row-grid num-first" style={{ display: "grid", gridTemplateColumns: "26px 1fr 170px 130px auto", gap: 10, alignItems: "center", fontSize: 13 }}>
                    <span style={{ color: C.muted, fontFamily: MONO }}>{i + 1}</span>
                    <span style={{ minWidth: 0, cursor: "pointer" }} onClick={() => onOpen(b.id)} title="Details">
                      <b>{b.title}</b>{b.summary ? " ✓" : ""}<span style={{ color: C.muted }}> · {b.author} · {b.unitLabel ? `${b.unitCount} ${b.unitLabel}s` : `${b.pages} pages`}</span>
                      {b.note && <div style={{ fontSize: 11, color: C.muted }}>{b.note}</div>}
                    </span>
                    <span style={{ color: C.muted, fontSize: 12 }}>{span(b.id)}</span>
                    <span><ProgressBar value={done} max={R.bookLength(b)} /></span>
                    <span style={{ display: "flex", gap: 2 }}>
                      <Button small kind="ghost" title="Read earlier" onClick={() => move(track, b.id, -1)}>↑</Button>
                      <Button small kind="ghost" title="Read later" onClick={() => move(track, b.id, 1)}>↓</Button>
                      <Button small kind="ghost" onClick={() => onEdit(b)}>Edit</Button>
                      <Button small kind="ghost" onClick={() => remove(b)}>✕</Button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </Card>
  );
}

function PlanSettings({ plan, books, log, save, respread, keepPace }) {
  const [start, setStart] = useState(plan.start);
  const [time, setTime] = useState(plan.reminderTime || "09:00");
  const [catchUp, setCatchUp] = useState(plan.catchUpWeeks || 0);
  const [limit, setLimit] = useState(R.limitOf(plan));
  const [mpp, setMpp] = useState(plan.minutesPerPage || R.DEFAULT_MIN_PER_PAGE);
  const apply = () => {
    const next = { ...plan, start, reminderTime: time, catchUpWeeks: Number(catchUp) || 0, dailyLimit: Number(limit) || R.DEFAULT_LIMIT, minutesPerPage: Number(mpp) || R.DEFAULT_MIN_PER_PAGE };
    const changedShape = start !== plan.start || Number(catchUp) !== (plan.catchUpWeeks || 0);
    save({ plans: [changedShape ? rebuilt(next, books, log) : next] });
  };
  return (
    <div style={{ display: "grid", gap: 12, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, marginBottom: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
        <Field label="Plan starts"><input type="date" style={inputStyle} value={start} onChange={e => setStart(e.target.value)} /></Field>
        <Field label="Daily reminder" hint="On your phone calendar"><input type="time" style={inputStyle} value={time} onChange={e => setTime(e.target.value)} /></Field>
        <Field label="Catch-up weeks at year end" hint="0 = read right up to Dec 31"><input type="number" min="0" max="8" style={inputStyle} value={catchUp} onChange={e => setCatchUp(e.target.value)} /></Field>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
        <Field label="Daily limit (pages, main + side)" hint="You'll be told if the plan needs more"><input type="number" min="1" style={inputStyle} value={limit} onChange={e => setLimit(e.target.value)} /></Field>
        <Field label="Minutes per page (about)" hint={`${limit} pages ≈ ${Math.round(limit * (Number(mpp) || 2.5))} min`}><input type="number" step="0.5" min="0.5" style={inputStyle} value={mpp} onChange={e => setMpp(e.target.value)} /></Field>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Button kind="primary" onClick={apply}>Save settings</Button>
        <Button onClick={respread}>Re-spread from today</Button>
        <Button onClick={keepPace}>Keep pace, move extra to next year</Button>
      </div>
    </div>
  );
}

function WeekAhead({ plan, books, today, log }) {
  const phone = useIsPhone();
  const days = plan.schedule.filter(d => d.date >= today).slice(0, phone ? 4 : 6);
  if (!days.length) return null;
  const done = new Set(log.filter(e => e.done).map(e => e.date));
  return (
    <Card collapse="r_week" defaultOpen title="Coming up">
      <div style={{ display: "grid", gap: 4 }}>
        {days.map(d => <div key={d.date} className="no-wrap" style={{ fontSize: 13, display: "flex", gap: 10 }}>
          <span style={{ color: C.muted, fontFamily: MONO, width: 90, flexShrink: 0 }}>{fmt(d.date)}</span><span>{done.has(d.date) ? "✓ " : ""}{R.dayLabel(d, books)}{R.dailyToday(plan, books, d.date).map(x => <span key={x.bookId} style={{ color: C.muted }}> · 🙏 day {x.day}</span>)}</span>
        </div>)}
      </div>
    </Card>
  );
}

// ── Library: every book, planned or not ──────────────────────────────────────
// Every book you have, with where it stands. Click one for its progress, recaps and summary.
const STATUS_ORDER = { reading: 0, scheduled: 1, library: 2, finished: 3 };
function statusText(i) {
  if (i.status === "finished") return { text: `Finished ${fmt(i.finished)}${i.finished.slice(0, 4) !== String(new Date().getFullYear()) ? ` ${i.finished.slice(0, 4)}` : ""}`, color: C.accent };
  if (i.status === "reading" && i.daily) return { text: `Daily · ${i.read} of ${i.length} days done · ${i.pct}%`, color: C.blue };
  if (i.status === "reading") return { text: i.book.unitLabel ? `Reading · ${i.pct}%` : `Reading · p. ${i.page} of ${R.printed(i.book, i.length)} · ${i.pct}%`, color: C.blue };
  if (i.status === "scheduled") {
    if (i.late) return { text: `Not started · was due ${fmt(i.span.from)}`, color: C.yellow };
    return { text: i.span ? `Not started · ${i.plan?.year !== new Date().getFullYear() && i.span.from.slice(0, 4) !== String(new Date().getFullYear()) ? `${i.plan.year} plan, ` : ""}starts ${fmt(i.span.from)}` : `Not started · ${i.book.planYear} plan`, color: C.muted };
  }
  return { text: "Not started · not in a plan yet", color: C.muted };
}

function LibraryCard({ books, plans, log, today, onOpen, saveCovers }) {
  const [show, setShow] = useState("all");
  const [coverJob, setCoverJob] = useState(null); // { done, total, found }
  const noCover = books.filter(b => !b.cover);
  const findCovers = async () => {
    const found = [];
    setCoverJob({ done: 0, total: noCover.length, found: 0 });
    for (const [k, b] of noCover.entries()) {
      try { const cover = await findCover(b); if (cover) found.push({ ...b, cover }); } catch {}
      setCoverJob({ done: k + 1, total: noCover.length, found: found.length });
    }
    if (found.length) saveCovers(found); // covers only: your schedule is untouched
    setTimeout(() => setCoverJob(null), 4000);
  };
  const infos = useMemo(() => books.map(b => R.bookInfo(b, books, plans, log, today))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
      || (a.status === "finished" ? b.finished.localeCompare(a.finished) : 0)
      || (a.book.planYear ?? 9999) - (b.book.planYear ?? 9999)
      || (a.span?.from || "").localeCompare(b.span?.from || "")
      || a.book.title.localeCompare(b.book.title)), [books, plans, log, today]);
  const count = k => infos.filter(i => (k === "notStarted" ? ["scheduled", "library"].includes(i.status) : i.status === k)).length;
  const FILTERS = [["all", `All ${infos.length}`], ["reading", `Reading ${count("reading")}`], ["notStarted", `Not started ${count("notStarted")}`], ["finished", `Finished ${count("finished")}`]];
  const shown = infos.filter(i => show === "all" || (show === "notStarted" ? ["scheduled", "library"].includes(i.status) : i.status === show));
  return (
    <Card collapse="r_library" defaultOpen title="Library" right={coverJob
      ? <span style={{ fontSize: 12, color: C.muted }}>{coverJob.done < coverJob.total ? `Finding covers… ${coverJob.done} of ${coverJob.total}` : `Found ${coverJob.found} of ${coverJob.total} covers`}</span>
      : noCover.length > 0 ? <Button small kind="ghost" onClick={findCovers} title="Looks up each book's cover on Open Library (free)">Find covers ({noCover.length})</Button> : null}>
      <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        {FILTERS.map(([k, label]) => <Button key={k} small kind={show === k ? "primary" : "default"} onClick={() => setShow(k)}>{label}</Button>)}
      </div>
      {!shown.length ? <div style={{ fontSize: 13, color: C.muted }}>No books here yet.</div> : (
        <div style={{ display: "grid", gap: 2 }}>
          {shown.map(i => {
            const st = statusText(i);
            return (
              <div key={i.book.id} className="drill-row row-grid" onClick={() => onOpen(i.book.id)}
                style={{ display: "grid", gridTemplateColumns: "1fr 260px 90px", gap: 12, alignItems: "center", fontSize: 13, cursor: "pointer", padding: "6px 6px" }}>
                <span className="no-wrap" style={{ display: "flex", gap: 10, alignItems: "center", minWidth: 0 }}><Cover book={i.book} size={26} /><span><b>{i.book.title}</b><span style={{ color: C.muted }}> · {i.book.author}{i.book.track === "side" ? " · side" : ""}</span></span></span>
                <span style={{ fontSize: 12, color: st.color }}>{st.text}</span>
                <span style={{ minWidth: 60 }}><ProgressBar value={i.read} max={i.length} color={i.status === "finished" ? C.accent : C.blue} /></span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function RecapsCard({ log, books }) {
  const [all, setAll] = useState(false);
  const recaps = log.filter(e => e.recap && (e.recap.idea || e.recap.use)).sort((a, b) => b.date.localeCompare(a.date));
  if (!recaps.length) return null;
  const shown = all ? recaps : recaps.slice(0, 6);
  return (
    <Card collapse="r_recaps" defaultOpen={false} title={`Your recaps (${recaps.length})`} right={recaps.length > 6 ? <Button small kind="ghost" onClick={() => setAll(!all)}>{all ? "Show fewer" : "Show all"}</Button> : null}>
      <div style={{ display: "grid", gap: 8 }}>{shown.map(r => <RecapRow key={r.id} r={r} books={books} />)}</div>
    </Card>
  );
}

// ── Add / edit a book ────────────────────────────────────────────────────────
// A book's cover, or a plain tile with its initials when there isn't one (or it won't load)
function Cover({ book, src, size = 40 }) {
  const [bad, setBad] = useState(false);
  const url = src ?? book?.cover;
  const w = size, h = Math.round(size * 1.5);
  if (url && !bad) return <img src={url} alt="" onError={() => setBad(true)} loading="lazy" referrerPolicy="no-referrer"
    style={{ width: w, height: h, objectFit: "cover", borderRadius: 3, flexShrink: 0, background: C.bg, border: `1px solid ${C.border}` }} />;
  const initials = String(book?.title || "?").replace(/^(the|a|an) /i, "").split(/\s+/).slice(0, 2).map(x => x[0]).join("").toUpperCase();
  return <div style={{ width: w, height: h, borderRadius: 3, flexShrink: 0, background: C.bg, border: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: Math.max(9, size / 3.2), fontWeight: 700, color: C.muted }}>{initials}</div>;
}

// Search the public book catalogs and fill in the form from a result
function BookLookup({ initial, onPick }) {
  const [q, setQ] = useState(initial || "");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const [err, setErr] = useState("");
  const go = async () => {
    if (q.trim().length < 2) return;
    setBusy(true); setErr("");
    try { setResults(await searchBooks(q)); resolveErrors("Book lookup"); } catch (e) { logError("Book lookup", e); setErr(e.message); setResults(null); }
    setBusy(false);
  };
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12 }}>
      <div style={{ display: "flex", gap: 8 }} className="no-wrap">
        <input style={{ ...inputStyle, flex: 1 }} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && (e.preventDefault(), go())}
          placeholder="Look up a book: title, author or ISBN" autoFocus={!initial} />
        <Button kind="primary" onClick={go} disabled={busy}>{busy ? "Searching…" : "Search"}</Button>
      </div>
      {err && <div style={{ fontSize: 12, color: C.loss, marginTop: 8 }}>{err}</div>}
      {results && !results.length && <div style={{ fontSize: 12, color: C.muted, marginTop: 8 }}>Nothing found. Try fewer words, or fill in the details below yourself.</div>}
      {results?.length > 0 && (
        <div style={{ display: "grid", gap: 4, marginTop: 10, maxHeight: 300, overflowY: "auto" }}>
          {results.map(r => (
            <div key={r.id} className="drill-row no-wrap" onClick={() => { onPick(r); setResults(null); }}
              style={{ display: "flex", gap: 10, alignItems: "center", padding: 6, cursor: "pointer", borderRadius: 6 }}>
              <Cover book={r} size={32} />
              <div style={{ minWidth: 0, fontSize: 13 }}>
                <div style={{ fontWeight: 600 }}>{r.title}</div>
                <div style={{ color: C.muted, fontSize: 12 }}>{[r.author, r.year, r.pages ? `${r.pages} pages` : "pages unknown"].filter(Boolean).join(" · ")}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      <div style={{ fontSize: 11, color: C.muted, marginTop: 8 }}>From Open Library (and Google Books when needed). Only your search words are sent. Free, no Claude credits.</div>
    </div>
  );
}

function BookModal({ book, onClose, onSave }) {
  const [f, setF] = useState({ title: "", author: "", pages: "", firstPage: 1, track: "main", unitLabel: "", unitCount: "", note: "", cover: "", ...book });
  const [picked, setPicked] = useState(null);
  const set = (k, v) => setF({ ...f, [k]: v });
  const ok = f.title.trim() && Number(f.pages) > 0 && (!f.unitLabel || Number(f.unitCount) > 0);
  const out = () => ({ ...f, title: f.title.trim(), author: f.author.trim(), pages: Math.round(Number(f.pages)), firstPage: Number(f.firstPage) || 1,
    ...(f.unitLabel ? { unitLabel: f.unitLabel, unitCount: Number(f.unitCount) } : { unitLabel: undefined, unitCount: undefined }) });
  return (
    <Modal title={book.id ? "Edit book" : "Add a book"} onClose={onClose} width={560}
      footer={<><Button kind="ghost" onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={() => onSave(out())}>Save</Button></>}>
      <div style={{ display: "grid", gap: 12 }}>
        <BookLookup initial={book.id ? f.title : ""} onPick={r => {
          setF({ ...f, title: r.title, author: r.author || f.author, pages: r.pages || f.pages, cover: r.cover || f.cover || "" });
          setPicked(r);
        }} />
        {picked && <div style={{ fontSize: 12, color: C.accent }}>Filled in from {picked.source}.{picked.pages ? " The page count is typical for this book. Check your copy's last page and change it if needed." : " No page count was listed, so enter your copy's."}</div>}
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }} className="no-wrap">
          <div style={{ display: "grid", gap: 6, justifyItems: "center" }}>
            <Cover book={f} size={64} />
            {f.cover && <Button small kind="ghost" onClick={() => set("cover", "")}>Remove</Button>}
          </div>
          <div style={{ display: "grid", gap: 12, flex: 1, minWidth: 0 }}>
        <Field label="Title"><input style={inputStyle} value={f.title} onChange={e => set("title", e.target.value)} /></Field>
        <Field label="Author"><input style={inputStyle} value={f.author} onChange={e => set("author", e.target.value)} /></Field>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          <Field label="Pages to read" hint="Your copy's page count"><input type="number" style={inputStyle} value={f.pages} onChange={e => set("pages", e.target.value)} /></Field>
          <Field label="Starts on printed page" hint="Usually 1"><input type="number" style={inputStyle} value={f.firstPage} onChange={e => set("firstPage", e.target.value)} /></Field>
          <Field label="Track"><select style={inputStyle} value={f.track} onChange={e => set("track", e.target.value)}><option value="main">Main (one at a time)</option><option value="side">Side (a little each day)</option><option value="daily">Daily (one entry every day, e.g. a 365-day devotional)</option></select></Field>
        </div>
        {f.track === "daily" && <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.5 }}>Daily books get one entry a day, Sundays too: day 1 is your plan's first day. Missing a day doesn't pile up, and they don't count toward your pages-per-day limit.</div>}
        {f.track === "daily" ? (
          <Field label="How many days" hint="Usually 365"><input type="number" style={inputStyle} value={f.unitCount || 365} onChange={e => setF(x => ({ ...x, unitLabel: "day", unitCount: e.target.value }))} /></Field>
        ) :
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Show progress as" hint="Pages still set the pace"><select style={inputStyle} value={f.unitLabel || ""} onChange={e => set("unitLabel", e.target.value)}><option value="">Pages</option><option value="lesson">Lessons</option><option value="chapter">Chapters</option><option value="interview">Interviews</option></select></Field>
          {f.unitLabel && <Field label={`How many ${f.unitLabel}s`}><input type="number" style={inputStyle} value={f.unitCount} onChange={e => set("unitCount", e.target.value)} /></Field>}
        </div>}
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
          <Field label="Note (optional)" hint="e.g. edition, missing pages"><input style={inputStyle} value={f.note} onChange={e => set("note", e.target.value)} /></Field>
          <Field label="Finished on (optional)" hint="For a book you've already read"><input type="date" style={inputStyle} value={f.finishedOn || ""} onChange={e => set("finishedOn", e.target.value || null)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function SummaryModal({ book, onClose, onSave }) {
  const [text, setText] = useState(book.summary || "1. \n2. \n3. \n4. \n5. ");
  return (
    <Modal title={`🎉 Finished: ${book.title}`} onClose={onClose} width={620}
      footer={<><Button kind="ghost" onClick={onClose}>Later</Button><Button kind="primary" onClick={() => onSave(text.trim())}>Save summary</Button></>}>
      <div style={{ fontSize: 13, color: C.muted, marginBottom: 10 }}>Your 1-page summary: the top 5 ideas, in your own words (about 20 minutes).</div>
      <textarea style={{ ...inputStyle, minHeight: 220, fontFamily: "inherit" }} value={text} onChange={e => setText(e.target.value)} />
    </Modal>
  );
}

// ── Finished books ───────────────────────────────────────────────────────────
function FinishedCard({ books, log, onOpen }) {
  const all = useMemo(() => R.finishedBooks(books, log), [books, log]);
  const years = [...new Set(all.map(f => f.finished.slice(0, 4)))].sort().reverse();
  const [year, setYear] = useState("all");
  if (!all.length) return (
    <Card title="Finished books"><div style={{ fontSize: 13, color: C.muted }}>None yet. Finished books show here with dates and your summary.</div></Card>
  );
  const shown = year === "all" ? all : all.filter(f => f.finished.startsWith(year));
  return (
    <Card collapse="r_finished" defaultOpen title={`Finished books (${shown.length})`} right={years.length > 1 ? (
      <select value={year} onChange={e => setYear(e.target.value)} style={{ ...inputStyle, width: 110, padding: "4px 8px" }}>
        <option value="all">All years</option>{years.map(y => <option key={y}>{y}</option>)}
      </select>) : null}>
      <div style={{ display: "grid", gap: 4 }}>
        {shown.map(f => (
          <div key={f.book.id} className="drill-row row-grid" onClick={() => onOpen(f.book.id)} style={{ display: "grid", gridTemplateColumns: "1fr 120px 110px 90px 130px", gap: 10, alignItems: "center", fontSize: 13, cursor: "pointer", padding: "6px 6px" }}>
            <span className="no-wrap" style={{ display: "flex", gap: 10, alignItems: "center", minWidth: 0 }}><Cover book={f.book} size={26} /><span><b>{f.book.title}</b><span style={{ color: C.muted }}> · {f.book.author}</span></span></span>
            <span style={{ fontFamily: MONO, fontSize: 12 }}>{fmt(f.finished)}</span>
            <span style={{ color: C.muted, fontSize: 12 }}>{f.days} day{f.days === 1 ? "" : "s"}</span>
            <span style={{ color: C.muted, fontSize: 12 }}>{f.recaps.length} recap{f.recaps.length === 1 ? "" : "s"}</span>
            <span style={{ fontSize: 12, color: f.hasSummary ? C.accent : C.yellow }}>{f.hasSummary ? "✓ Summary" : "Write summary →"}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function BookDetail({ info, years, onClose, onYear, onEdit, onDelete, onSummary }) {
  const b = info.book, st = statusText(info);
  const done = info.status === "finished";
  const label = { fontSize: 11, fontWeight: 700, color: C.muted, textTransform: "uppercase", marginBottom: 6 };
  return (
    <Modal title={b.title} onClose={onClose} width={680} footer={<>
      <Button kind="ghost" onClick={onDelete} style={{ color: C.loss, marginRight: "auto" }}>Delete book</Button>
      <Button kind="ghost" onClick={onEdit}>Edit</Button>
      <Button kind={done ? "default" : "primary"} onClick={onClose}>Close</Button>
      {(done || b.summary) && <Button kind="primary" onClick={onSummary}>{b.summary ? "Edit summary" : "Write my 1-page summary"}</Button>}
    </>}>
      <div className="no-wrap" style={{ display: "flex", gap: 14, alignItems: "flex-start", marginBottom: 6 }}>
        <Cover book={b} size={72} />
        <div style={{ minWidth: 0, flex: 1 }}>
      <div style={{ fontSize: 13, color: C.muted, marginBottom: 10 }}>
        {b.author} · {b.unitLabel ? `${b.unitCount} ${b.unitLabel}s (${b.pages} pages)` : `${b.pages} pages`} · {b.track === "side" ? "side reading" : b.track === "daily" ? "daily reading (one entry a day)" : "main book"}{b.note ? ` · ${b.note}` : ""}
      </div>
      <div style={{ fontSize: 14, color: st.color, fontWeight: 600, marginBottom: 8 }}>{st.text}</div>
      <div style={{ marginBottom: 10 }}><ProgressBar value={info.read} max={info.length} color={done ? C.accent : C.blue} /></div>
        </div>
      </div>
      <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.7, marginBottom: 14 }}>
        {info.started && <div>Started {fmtLong(info.started)}</div>}
        {done && <div>Finished <b style={{ color: C.text }}>{fmtLong(info.finished)}</b>{info.days ? ` (${info.days} day${info.days === 1 ? "" : "s"})` : ""}</div>}
        {!done && info.span && <div>Scheduled {fmtLong(info.span.from)} – {fmtLong(info.span.to)} in your {info.plan.year} plan</div>}
      </div>
      {!done && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16, fontSize: 13 }}>
          <span style={{ color: C.muted }}>Reading plan</span>
          <select style={{ ...inputStyle, width: 170 }} value={b.planYear ?? ""} onChange={e => onYear(e.target.value)}>
            <option value="">Not planned yet</option>
            {years.map(y => <option key={y} value={y}>{y} plan</option>)}
          </select>
        </div>
      )}
      <div style={label}>Your 1-page summary</div>
      {b.summary ? <div style={{ fontSize: 13, whiteSpace: "pre-wrap", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, marginBottom: 14 }}>{b.summary}</div>
        : <div style={{ fontSize: 13, color: done ? C.yellow : C.muted, marginBottom: 14 }}>{done ? "Not written yet: your top 5 ideas in your own words (about 20 minutes)." : "You'll write it when you finish the book."}</div>}
      <div style={label}>Your recaps ({info.recaps.length})</div>
      <div style={{ display: "grid", gap: 8, maxHeight: 340, overflowY: "auto" }}>
        {info.recaps.length ? info.recaps.map(r => <RecapRow key={r.id} r={r} books={[b]} />) : <div style={{ fontSize: 13, color: C.muted }}>{info.status === "reading" || done ? "No recaps saved for this book." : "Your daily recaps will show up here once you start."}</div>}
      </div>
    </Modal>
  );
}
