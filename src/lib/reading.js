// ── Reading plan ─────────────────────────────────────────────────────────────
// A library of books, and year plans that spread the books in them evenly over the
// reading days (Mon–Sat) up to the end of the year. Sundays are for reviewing the
// week's recaps. Two tracks run side by side: "main" (one book at a time, most of
// the time) and "side" (a few minutes a day).
//
// Positions inside a book are "offsets": 1 = the first page you read. A book's printed
// page = firstPage + offset - 1 (e.g. a book whose text starts on printed p. 11).
// Books counted in lessons or interviews still use pages for pacing (an estimate);
// they're shown as lessons / interviews.
//
//   book  { id, title, author, pages, firstPage, track, unitLabel?, unitCount?, note,
//           planYear (number | null), position, summary, finishedOn, updatedAt }
//   plan  { id, year, start, end, reminderTime "09:00", catchUpWeeks,
//           schedule: [{ date, main: [seg], side: [seg] }], builtOn, updatedAt }
//   seg   { bookId, from, to }   (offsets)
//   log   { id, date, done, main?: { bookId, page }, side?: { bookId, page },
//           recap?: { idea, why, use }, note?, updatedAt }

const pad = n => String(n).padStart(2, "0");
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const weekday = s => parse(s).getDay(); // 0 = Sunday
const r1 = n => Math.round(n * 10) / 10;

export const TRACKS = ["main", "side"]; // paced by pages. "daily" books (one entry every day, e.g. a devotional) are separate: see below
export const bookLength = b => Math.max(1, Math.round(Number(b.pages) || 1));
export const printed = (b, offset) => (Number(b.firstPage) || 1) + offset - 1;
export const toOffset = (b, page) => Math.max(0, Math.min(bookLength(b), Number(page) - (Number(b.firstPage) || 1) + 1));

// Books in a plan, in reading order
export function planBooks(books, year, track) {
  return books.filter(b => b.planYear === year && (!track || (b.track || "main") === track))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.title).localeCompare(b.title));
}

// Reading days (Mon–Sat) from start to end, leaving the last `catchUpWeeks` weeks free
export function readingDates(start, end, catchUpWeeks = 0) {
  const last = addDays(end, -7 * (Number(catchUpWeeks) || 0));
  const out = [];
  for (let d = start; d <= last; d = addDays(d, 1)) if (weekday(d) !== 0) out.push(d);
  return out;
}

// How far into each book you are (offset), from your log
export function positions(books, log = []) {
  const pos = {};
  for (const b of books) pos[b.id] = b.finishedOn ? bookLength(b) : 0;
  for (const e of log) {
    for (const part of [e.main, e.side]) {
      if (!part?.bookId || part.page == null) continue;
      const b = books.find(x => x.id === part.bookId);
      if (b) pos[b.id] = Math.max(pos[b.id] || 0, toOffset(b, part.page));
    }
  }
  return pos;
}

// Lay the remaining pages of each track evenly over the reading days from `from` to the
// end of the plan. Days before `from` keep their old assignments (your history).
export function buildSchedule(plan, books, { from = plan.start, pos = {} } = {}) {
  const start = from > plan.start ? from : plan.start;
  const days = readingDates(start, plan.end, plan.catchUpWeeks);
  const kept = (plan.schedule || []).filter(d => d.date < start);
  const fresh = new Map(days.map(d => [d, { date: d, main: [], side: [] }]));
  for (const track of TRACKS) {
    const queue = planBooks(books, plan.year, track)
      .map(b => ({ b, done: Math.min(bookLength(b), pos[b.id] || 0) }))
      .filter(x => x.done < bookLength(x.b));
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
        at += take; placed += take; need -= take;
        if (at >= bookLength(b)) { qi++; at = qi < queue.length ? queue[qi].done : 0; }
      }
    });
  }
  return [...kept, ...[...fresh.values()].filter(d => d.main.length || d.side.length)];
}

// Pages a day for each track if the remaining books are spread from `from`
export function pace(plan, books, { from = plan.start, pos = {} } = {}) {
  const start = from > plan.start ? from : plan.start;
  const days = readingDates(start, plan.end, plan.catchUpWeeks).length;
  const left = track => planBooks(books, plan.year, track).reduce((s, b) => s + bookLength(b) - Math.min(bookLength(b), pos[b.id] || 0), 0);
  return { days, main: days ? r1(left("main") / days) : 0, side: days ? r1(left("side") / days) : 0, mainLeft: left("main"), sideLeft: left("side") };
}

// ── Labels ───────────────────────────────────────────────────────────────────
const unitOf = (b, offset) => Math.min(b.unitCount, Math.max(1, Math.ceil(offset / (bookLength(b) / b.unitCount))));
export function segLabel(seg, books, { short = false } = {}) {
  const b = books.find(x => x.id === seg.bookId);
  if (!b) return "";
  const name = short ? shortTitle(b.title) : b.title;
  if (b.unitLabel && b.unitCount) {
    const u1 = unitOf(b, seg.from), u2 = unitOf(b, seg.to);
    return `${name}: ${b.unitLabel} ${u1}${u2 !== u1 ? `–${u2}` : ""}`;
  }
  const p1 = printed(b, seg.from), p2 = printed(b, seg.to);
  return `${name} ${p1 === p2 ? `p. ${p1}` : `pp. ${p1}–${p2}`}`;
}
export const shortTitle = t => String(t).replace(/^The /, "").split(/[:(]/)[0].trim();
export const dayLabel = (day, books, opts) => [...day.main, ...day.side].map(s => segLabel(s, books, opts)).join(" · ");

// ── Where you are ────────────────────────────────────────────────────────────
// Pages read so far along a track, counting books in reading order
function trackDone(plan, books, pos, track) {
  return planBooks(books, plan.year, track).reduce((s, b) => s + Math.min(bookLength(b), pos[b.id] || 0), 0);
}
// Cumulative pages along a track at the end of each scheduled day
function cumByDay(plan, books, track) {
  const order = planBooks(books, plan.year, track);
  const before = {}; let s = 0;
  for (const b of order) { before[b.id] = s; s += bookLength(b); }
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
// The book and offset at a cumulative page count
function atCum(info, cum) {
  for (const b of info.order) if (cum < info.before[b.id] + bookLength(b)) return { book: b, offset: cum - info.before[b.id] };
  const b = info.order[info.order.length - 1];
  return b ? { book: b, offset: bookLength(b) } : null;
}

// Everything the Reading tab, the calendar and Claude need for one day
export function readingStatus(plan, books, log = [], todayIso) {
  const pos = positions(books, log);
  const today = (plan.schedule || []).find(d => d.date === todayIso) || null;
  const entry = log.filter(e => e.date === todayIso).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))[0] || null;
  const tracks = {};
  for (const track of TRACKS) {
    const info = cumByDay(plan, books, track);
    const done = trackDone(plan, books, pos, track);
    const before = info.out.filter(d => d.date < todayIso);
    const expected = before.length ? before[before.length - 1].cum : 0;
    const todayCum = info.out.find(d => d.date === todayIso)?.cum ?? null;
    const behindDays = before.filter(d => d.cum > done).length;
    const here = done < info.total ? atCum(info, done) : null; // next page to read is offset+1
    tracks[track] = {
      total: info.total, done, expected, behindPages: Math.max(0, expected - done), aheadPages: Math.max(0, done - (todayCum ?? expected)),
      behindDays, finished: info.total > 0 && done >= info.total,
      next: here ? { bookId: here.book.id, title: here.book.title, page: printed(here.book, here.offset + 1) } : null,
      goal: todayCum != null ? (() => { const a = atCum(info, todayCum); return a ? { bookId: a.book.id, title: a.book.title, page: printed(a.book, a.offset), offset: a.offset } : null; })() : null,
    };
  }
  const isSunday = weekday(todayIso) === 0;
  const inPlan = todayIso >= plan.start && todayIso <= plan.end;
  return {
    date: todayIso, inPlan, isSunday, today, entry, done: !!entry?.done, pos, tracks,
    starts: todayIso < plan.start ? plan.start : null,
    firstDay: todayIso < plan.start ? (plan.schedule || [])[0] || null : null,
    needsRespread: tracks.main.behindDays > 12,
  };
}

// Recaps saved between two dates (inclusive), oldest first
export function recapsBetween(log, from, to) {
  return log.filter(e => e.date >= from && e.date <= to && e.recap && (e.recap.idea || e.recap.why || e.recap.use))
    .sort((a, b) => a.date.localeCompare(b.date));
}
export const weekStart = s => addDays(s, -((weekday(s) + 6) % 7)); // Monday

// Books whose last page was reached in this log entry (to ask for the 1-page summary)
export function finishedBy(entry, books) {
  return [entry?.main, entry?.side].filter(Boolean).map(p => books.find(b => b.id === p.bookId))
    .filter(b => b && toOffset(b, (entry.main?.bookId === b.id ? entry.main : entry.side).page) >= bookLength(b) && !b.summary);
}

// Keep today's pace and move books that won't fit before the end of the year to next year.
// Returns the ids of the books to move.
export function overflowAtPace(plan, books, pos, pagesPerDay, from) {
  const days = readingDates(from > plan.start ? from : plan.start, plan.end, plan.catchUpWeeks).length;
  let room = Math.floor(pagesPerDay * days);
  const move = [];
  for (const b of planBooks(books, plan.year, "main")) {
    const left = bookLength(b) - Math.min(bookLength(b), pos[b.id] || 0);
    if (left <= room) room -= left; else if ((pos[b.id] || 0) > 0) room = 0; else move.push(b.id);
  }
  return move;
}

// Your daily comfort limit: pages a day (main + side together), and roughly how many
// minutes a page takes you, to show the time.
export const DEFAULT_LIMIT = 12, DEFAULT_MIN_PER_PAGE = 2.5;
export const LIMIT_SLACK = 0.5; // within half a page of the limit still counts as fitting
export const fits = (pagesPerDay, plan) => pagesPerDay <= limitOf(plan) + LIMIT_SLACK;
export const limitOf = plan => Number(plan?.dailyLimit) || DEFAULT_LIMIT;
export const minutesFor = (pages, plan) => Math.round(pages * (Number(plan?.minutesPerPage) || DEFAULT_MIN_PER_PAGE));

export function newPlan(year, { start, reminderTime = "09:00", catchUpWeeks = 0, dailyLimit = DEFAULT_LIMIT, minutesPerPage = DEFAULT_MIN_PER_PAGE } = {}) {
  return { id: `plan-${year}-${Math.random().toString(36).slice(2, 8)}`, year, start: start || `${year}-01-01`, end: `${year}-12-31`, reminderTime, catchUpWeeks, dailyLimit, minutesPerPage, schedule: [], builtOn: null };
}

// Total pages a day (main + side) if the plan's books are spread from `from`
export const totalPace = (plan, books, opts) => { const p = pace(plan, books, opts); return Math.round((p.main + p.side) * 10) / 10; };

// Over your limit? Suggest books to hold off on (move to a later year) so the daily
// pages fit again. Only books you haven't started; prefers one book that's just big
// enough, otherwise the books furthest down the list.
export function holdOffSuggestion(plan, books, { from = plan.start, pos = {}, limit = limitOf(plan) } = {}) {
  const now = totalPace(plan, books, { from, pos });
  if (now <= limit + LIMIT_SLACK) return { over: false, pace: now, move: [] };
  const unstarted = planBooks(books, plan.year).filter(b => !(pos[b.id] > 0));
  const without = ids => totalPace(plan, books.filter(b => !ids.includes(b.id)), { from, pos });
  // the book furthest down your list that fixes it on its own (keeps your planned order)
  const single = unstarted.filter(b => without([b.id]) <= limit + LIMIT_SLACK).sort((a, b) => (b.position ?? 0) - (a.position ?? 0))[0];
  if (single) return { over: true, pace: now, move: [single.id], after: without([single.id]) };
  const move = [];
  for (const b of [...unstarted].reverse()) { move.push(b.id); if (without(move) <= limit + LIMIT_SLACK) break; }
  return { over: true, pace: now, move, after: without(move) };
}

// Your starting list (from your Trader Reading Plan). Page counts are typical editions;
// lessons and interviews are given an estimated page count for pacing.
export const STARTER_BOOKS = [
  { title: "As a Man Thinketh", author: "James Allen", pages: 34, note: "Your PDF (34 pages)" },
  { title: "The Psychology of Money", author: "Morgan Housel", pages: 250, note: "Paperback" },
  { title: "Mindset", author: "Carol Dweck", pages: 280, note: "Updated edition" },
  { title: "Atomic Habits", author: "James Clear", pages: 270, note: "Hardcover" },
  { title: "Trading in the Zone", author: "Mark Douglas", pages: 230, note: "Paperback" },
  { title: "12 Habitudes of Highly Successful Traders", author: "Ruth Barrons Roosevelt", pages: 88, firstPage: 11, note: "Your PDF; text runs printed pp. 11–98" },
  { title: "Exceptional Trading: The Mind Game", author: "Ruth Barrons Roosevelt", pages: 211, note: "Your scanned PDF is missing printed pp. 181–186 (mid Chapter X)" },
  { title: "Thinking in Bets", author: "Annie Duke", pages: 260, note: "Paperback" },
  { title: "The Most Important Thing", author: "Howard Marks", pages: 180, note: "Hardcover" },
  { title: "Mastering the Market Cycle", author: "Howard Marks", pages: 310, note: "Hardcover" },
  { title: "Reminiscences of a Stock Operator", author: "Edwin Lefèvre", pages: 300, note: "Page counts vary by edition; go by chapters if different" },
  { title: "The 48 Laws of Power", author: "Robert Greene", pages: 430, note: "Your PDF; about 1 law per day" },
  { title: "Meditations", author: "Marcus Aurelius", pages: 240, track: "side", note: "Gregory Hays translation" },
  { title: "The Daily Trading Coach", author: "Brett Steenbarger", pages: 300, track: "side", unitLabel: "lesson", unitCount: 101, note: "101 lessons (≈3 pages each, for pacing)" },
  { title: "Market Wizards", author: "Jack Schwager", pages: 450, track: "side", unitLabel: "interview", unitCount: 17, note: "17 interviews (≈26 pages each, for pacing)" },
];

// ── Your finished books ──────────────────────────────────────────────────────
// A book is finished the day your log reaches its last page (or the date you set).
// Returns newest first: [{ book, started, finished, days, recaps, hasSummary }]
export function finishedBooks(books, log = []) {
  const out = [];
  for (const b of books) {
    const mine = log.filter(e => [e.main, e.side].some(p => p?.bookId === b.id)).sort((x, y) => x.date.localeCompare(y.date));
    const reachedEnd = mine.find(e => [e.main, e.side].some(p => p?.bookId === b.id && toOffset(b, p.page) >= bookLength(b)));
    const finished = b.finishedOn || reachedEnd?.date || null;
    if (!finished) continue;
    const started = mine[0]?.date || finished;
    out.push({
      book: b, started, finished,
      days: Math.round((parse(finished) - parse(started)) / 86400000) + 1,
      recaps: mine.filter(e => e.main?.bookId === b.id && e.recap && (e.recap.idea || e.recap.use)),
      hasSummary: !!b.summary,
    });
  }
  return out.sort((a, b) => b.finished.localeCompare(a.finished));
}

// ── One book at a glance (for the Library) ───────────────────────────────────
// status: "finished" | "reading" | "scheduled" (in a plan, not started) | "library" (no plan yet)
export function bookInfo(book, books, plans = [], log = [], today = iso(new Date())) {
  const fin = finishedBooks([book], log)[0];
  const length = bookLength(book);
  const read = Math.min(length, positions(books, log)[book.id] || 0);
  const mine = log.filter(e => [e.main, e.side].some(p => p?.bookId === book.id)).sort((a, b) => a.date.localeCompare(b.date));
  const recaps = log.filter(e => e.main?.bookId === book.id && e.recap && (e.recap.idea || e.recap.use)).sort((a, b) => b.date.localeCompare(a.date));
  const plan = plans.find(p => p.year === book.planYear) || null;
  const days = (plan?.schedule || []).filter(d => [...d.main, ...d.side].some(s => s.bookId === book.id)).map(d => d.date);
  const span = days.length ? { from: days[0], to: days.at(-1) } : null;
  const pct = length ? Math.round((read / length) * 100) : 0;
  const base = { book, length, read, pct, recaps, plan, span, started: mine[0]?.date || null, page: read ? printed(book, read) : null };
  if (isDaily(book)) { // daily books: days checked off, not pages
    const pr = dailyProgress(book, log);
    const dspan = plan ? { from: plan.start, to: dailyFor(plan, book, plan.end) ? plan.end : addDays(plan.start, pr.total - 1) } : null;
    return { ...base, daily: true, length: pr.total, read: pr.done, pct: Math.round((pr.done / pr.total) * 100), span: dspan, started: log.filter(e => e.recap?.daily?.[book.id]?.done).map(e => e.date).sort()[0] || null,
      status: pr.done >= pr.total ? "finished" : pr.done > 0 ? "reading" : book.planYear != null ? "scheduled" : "library", page: null, late: false, finished: pr.last };
  }
  if (fin) return { ...base, status: "finished", read: length, pct: 100, finished: fin.finished, started: fin.started, days: fin.days };
  if (read > 0) return { ...base, status: "reading" };
  if (book.planYear != null) return { ...base, status: "scheduled", late: !!(span && span.from < today) };
  return { ...base, status: "library" };
}

// ── Read ahead? Re-spread the rest ───────────────────────────────────────────
// When you've read more than the plan expected (including before the plan starts),
// the pages you still have are spread again over the days left, so the plan still
// ends on time with fewer pages a day and the next books start sooner. Days up to
// today keep their history. Behind or on pace: the plan is left alone (no cramming;
// the "re-spread" offer handles falling far behind).
// Returns the updated plan, or null when nothing needs to change.
export function autoRespread(plan, books, log, today) {
  if (!plan?.schedule?.length || today > plan.end) return null;
  const early = today < plan.start;
  const pos = positions(books, log);
  const inPlan = books.filter(b => b.planYear === plan.year);
  if (!inPlan.some(b => (pos[b.id] || 0) > 0)) return null;
  if (!early) {
    const st = readingStatus(plan, books, log, today);
    if (!(st.tracks.main.aheadPages > 0 || st.tracks.side.aheadPages > 0)) return null;
  }
  const from = early ? plan.start : addDays(today, 1);
  if (from > plan.end) return null;
  const schedule = buildSchedule(plan, books, { from, pos });
  if (JSON.stringify(schedule) === JSON.stringify(plan.schedule)) return null; // already spread this way
  return { ...plan, schedule, builtOn: today };
}

// ── Daily books ──────────────────────────────────────────────────────────────
// A book read one entry a day, every day (Sundays too), e.g. a 365-day devotional.
// Day 1 is the plan's first day. Missing a day doesn't pile up: you just read today's.
// It isn't part of the page pace or the daily page limit. Checking it off and its
// one-line note live in the day's log entry: recap.daily[bookId] = { day, done, note }.
// The side book's optional one-liner is recap.sideIdea; Sunday's picks are recap.review.
export const DAILY = "daily";
export const isDaily = b => (b?.track || "main") === DAILY;
export const dailyCount = b => Math.max(1, Number(b?.unitCount) || 365);
const monthDay = s => parse(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const dailyTitle = t => { const s = shortTitle(t); return s.length > 24 ? s.split(" ").slice(0, 3).join(" ") : s; };

export function dailyFor(plan, book, date) {
  if (!plan || !book || date < plan.start || date > plan.end) return null;
  const n = Math.round((parse(date) - parse(plan.start)) / 86400000) + 1;
  if (n < 1 || n > dailyCount(book)) return null;
  return { bookId: book.id, day: n, date, title: book.title, label: `${dailyTitle(book.title)}: day ${n} · ${monthDay(date)}` };
}
export const dailyToday = (plan, books, date) => planBooks(books, plan?.year, DAILY).map(b => dailyFor(plan, b, date)).filter(Boolean);
export const dailyDone = (entry, bookId) => !!entry?.recap?.daily?.[bookId]?.done;
export const dailyLabel = (plan, books, date) => dailyToday(plan, books, date).map(d => d.label).join(" · ");

// How many days of a daily book you've checked off (and the last one)
export function dailyProgress(book, log = []) {
  const days = log.filter(e => e.recap?.daily?.[book.id]?.done).map(e => e.date).sort();
  return { done: days.length, last: days.at(-1) || null, total: dailyCount(book) };
}

// This week's side-book ideas and daily-book notes (for the Sunday review)
export function weekExtras(log, books, from, to) {
  const inWeek = log.filter(e => e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const side = inWeek.filter(e => e.recap?.sideIdea).map(e => ({ date: e.date, idea: e.recap.sideIdea, book: books.find(b => b.id === e.side?.bookId) || null }));
  const daily = [];
  for (const e of inWeek) for (const [bookId, d] of Object.entries(e.recap?.daily || {})) {
    if (d?.note) daily.push({ date: e.date, day: d.day, note: d.note, book: books.find(b => b.id === bookId) || null });
  }
  return { side, daily };
}
