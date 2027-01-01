import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/reading.js";

const mk = () => R.STARTER_BOOKS.map((b, i) => ({ id: "b" + i, firstPage: 1, track: "main", ...b, planYear: 2027, position: i }));

test("reading: the whole list fits Jan 1 – Dec 31, every page once, Mon–Sat only", () => {
  const books = mk();
  const plan = { ...R.newPlan(2027) };
  plan.schedule = R.buildSchedule(plan, books);
  assert.equal(plan.schedule[0].date, "2027-01-01");
  assert.equal(plan.schedule.at(-1).date, "2027-12-31");
  assert.ok(plan.schedule.every(d => R.weekday(d.date) !== 0));
  for (const b of books) {
    const segs = plan.schedule.flatMap(d => [...d.main, ...d.side]).filter(s => s.bookId === b.id);
    assert.equal(segs.reduce((s, x) => s + x.to - x.from + 1, 0), b.pages, b.title);
    assert.equal(segs[0].from, 1); assert.equal(segs.at(-1).to, b.pages);
  }
  const p = R.pace(plan, books);
  assert.equal(p.days, 313);
  assert.ok(p.main > 8.5 && p.main < 9.5, `main pace ${p.main}`);
  // first day label
  assert.equal(R.dayLabel(plan.schedule[0], books), "As a Man Thinketh pp. 1–9 · Meditations pp. 1–3");
  // the 12 Habitudes starts on printed page 11; lessons show as lessons
  const hab = books.find(b => b.title.startsWith("12 Habitudes"));
  const habDay = plan.schedule.find(d => d.main.some(s => s.bookId === hab.id && s.from === 1));
  assert.match(R.segLabel(habDay.main.find(s => s.bookId === hab.id), books), /pp\. 11–/);
  const dtc = books.find(b => b.title === "The Daily Trading Coach");
  const dtcDay = plan.schedule.find(d => d.side.some(s => s.bookId === dtc.id));
  assert.match(R.segLabel(dtcDay.side.find(s => s.bookId === dtc.id), books), /lesson 1/);
});

test("reading: status, behind, done, and re-spreading from today", () => {
  const books = mk();
  const plan = R.newPlan(2027); plan.schedule = R.buildSchedule(plan, books);
  // Before the plan starts
  let s = R.readingStatus(plan, books, [], "2026-12-10");
  assert.equal(s.starts, "2027-01-01"); assert.equal(s.tracks.main.behindDays, 0);
  // Jan 6: read days 1–3, nothing since → behind 2 days
  const d3 = plan.schedule[2];
  const log = [{ id: "l1", date: d3.date, done: true, main: { bookId: d3.main.at(-1).bookId, page: d3.main.at(-1).to }, recap: { idea: "Thoughts shape character", why: "x", use: "y" } }];
  s = R.readingStatus(plan, books, log, "2027-01-07");
  assert.equal(s.tracks.main.behindDays, 2);
  assert.ok(s.tracks.main.behindPages >= 15 && s.tracks.main.behindPages <= 22);
  assert.equal(s.tracks.main.next.title, "As a Man Thinketh");
  // Re-spread from today keeps history and still ends Dec 31
  const pos = R.positions(books, log);
  const again = R.buildSchedule(plan, books, { from: "2027-01-07", pos });
  assert.ok(again.filter(d => d.date < "2027-01-07").length === plan.schedule.filter(d => d.date < "2027-01-07").length);
  assert.equal(again.at(-1).date, "2027-12-31");
  const firstNew = again.find(d => d.date === "2027-01-07");
  assert.equal(firstNew.main[0].from, pos[firstNew.main[0].bookId] + 1);
  // recaps for the week
  assert.equal(R.recapsBetween(log, R.weekStart("2027-01-07"), "2027-01-07").length, 1);
});

test("reading: adding a book raises the pace; keeping pace moves books to next year", () => {
  const books = mk();
  const plan = R.newPlan(2027); plan.schedule = R.buildSchedule(plan, books);
  const before = R.pace(plan, books).main;
  books.push({ id: "new", title: "Market Mind Games", author: "Denise Shull", pages: 300, firstPage: 1, track: "main", planYear: 2027, position: 99 });
  assert.ok(R.pace(plan, books).main > before);
  const move = R.overflowAtPace(plan, books, {}, before, "2027-01-01");
  assert.deepEqual(move, ["new"]);
});

test("reading: 9 AM events in your time zone, ✅ when done, on Google and the calendar link", async () => {
  const { zonedTime } = await import("../src/lib/eventtext.js");
  const { readingEvents } = await import("../src/lib/calendar.js");
  const { toGoogleEvent } = await import("../src/lib/google.js");
  const { toICS } = await import("../src/lib/ics.js");
  assert.equal(zonedTime("2027-01-04", "09:00", "America/New_York").toISOString(), "2027-01-04T14:00:00.000Z");
  assert.equal(zonedTime("2027-07-05", "09:00", "America/New_York").toISOString(), "2027-07-05T13:00:00.000Z"); // daylight saving
  const books = mk();
  const plan = R.newPlan(2027); plan.schedule = R.buildSchedule(plan, books);
  const log = [{ id: "x", date: "2027-01-01", done: true, recap: { idea: "Thoughts shape outcomes" } }];
  const ev = readingEvents({ plans: [plan], books, log }, "2027-01-01", "2027-01-10");
  assert.equal(ev.filter(e => e.review).map(e => e.date).join(), "2027-01-03,2027-01-10");
  const first = ev.find(e => e.date === "2027-01-01" && !e.review);
  assert.equal(first.done, true);
  const g = toGoogleEvent(first, "America/New_York");
  assert.deepEqual(g.start, { dateTime: "2027-01-01T09:00:00", timeZone: "America/New_York" });
  assert.equal(g.end.dateTime, "2027-01-01T09:30:00");
  assert.match(g.summary, /^✅ As a Man Thinketh pp\. 1–9/);
  assert.equal(g.reminders.overrides.length, 0); // done: no reminder
  const next = toGoogleEvent(ev.find(e => e.date === "2027-01-02"), "America/New_York");
  assert.deepEqual(next.reminders.overrides, [{ method: "popup", minutes: 0 }]); // at 9:00
  const ics = toICS(ev, { timeZone: "America/New_York" });
  assert.match(ics, /DTSTART:20270102T140000Z/);
  assert.match(ics, /TRIGGER:PT0M/);
});

test("reading: your 12-pages-a-day limit — fits now, over after adding books, suggests what to hold off", () => {
  const books = mk();
  const plan = R.newPlan(2027); plan.schedule = R.buildSchedule(plan, books);
  assert.ok(R.fits(R.totalPace(plan, books), plan), `starter list ${R.totalPace(plan, books)} pages a day`);
  assert.equal(R.holdOffSuggestion(plan, books).over, false);
  assert.ok(R.minutesFor(R.totalPace(plan, books), plan) <= 31);
  books.push({ id: "n1", title: "Market Mind Games", pages: 300, firstPage: 1, track: "main", planYear: 2027, position: 50 });
  books.push({ id: "n2", title: "The Intelligent Investor", pages: 640, firstPage: 1, track: "main", planYear: 2027, position: 51 });
  const s = R.holdOffSuggestion(plan, books);
  assert.equal(s.over, true);
  assert.ok(R.fits(s.after, plan));
  assert.deepEqual(s.move, ["n2", "n1"]); // both extra books have to wait (from the bottom up)
  books.pop(); // with only one extra book, holding off on just that one is enough
  assert.deepEqual(R.holdOffSuggestion(plan, books).move, ["n1"]);
});

test("reading: finished books shelf with the date you reached the last page", () => {
  const books = mk();
  const log = [
    { id: "1", date: "2027-01-01", done: true, main: { bookId: "b0", page: 9 }, recap: { idea: "a" } },
    { id: "2", date: "2027-01-05", done: true, main: { bookId: "b0", page: 34 }, recap: { idea: "b" } },
    { id: "3", date: "2027-01-06", done: true, main: { bookId: "b1", page: 9 } },
  ];
  const f = R.finishedBooks(books, log);
  assert.equal(f.length, 1);
  assert.equal(f[0].book.title, "As a Man Thinketh");
  assert.equal(f[0].started, "2027-01-01"); assert.equal(f[0].finished, "2027-01-05"); assert.equal(f[0].days, 5);
  assert.equal(f[0].recaps.length, 2); assert.equal(f[0].hasSummary, false);
  // a date you set yourself (e.g. a book finished before using the app) counts too
  books[5].finishedOn = "2026-06-30";
  assert.equal(R.finishedBooks(books, log).length, 2);
});

test("reading: every book's status for the Library", async () => {
  const R = await import("../src/lib/reading.js");
  const books = [
    { id: "a", title: "A", pages: 30, firstPage: 1, planYear: 2027, position: 0 },
    { id: "b", title: "B", pages: 100, firstPage: 1, planYear: 2027, position: 1 },
    { id: "c", title: "C", pages: 200, firstPage: 1, planYear: 2027, position: 2 },
    { id: "d", title: "D", pages: 150, firstPage: 1, planYear: null },
    { id: "e", title: "E", pages: 90, firstPage: 1, planYear: null, finishedOn: "2026-06-01" },
  ];
  const plan = R.newPlan(2027, { start: "2027-01-01" });
  plan.schedule = R.buildSchedule(plan, books);
  const log = [
    { id: "l1", date: "2027-01-04", done: true, main: { bookId: "a", page: 30 }, recap: { idea: "x" } },
    { id: "l2", date: "2027-01-05", done: true, main: { bookId: "b", page: 40 } },
  ];
  const info = id => R.bookInfo(books.find(b => b.id === id), books, [plan], log, "2027-01-05");
  assert.equal(info("a").status, "finished"); assert.equal(info("a").finished, "2027-01-04"); assert.equal(info("a").recaps.length, 1);
  assert.equal(info("b").status, "reading"); assert.equal(info("b").page, 40); assert.equal(info("b").pct, 40);
  assert.equal(info("c").status, "scheduled"); assert.ok(info("c").span.from > "2027-01-05");
  assert.equal(info("d").status, "library");
  assert.equal(info("e").status, "finished"); assert.equal(info("e").finished, "2026-06-01");
});

test("reading: reading ahead (even before Jan 1) re-spreads the rest so it still ends Dec 31", async () => {
  const R = await import("../src/lib/reading.js");
  const books = R.STARTER_BOOKS.map((b, i) => ({ id: "b" + i, firstPage: 1, track: "main", ...b, planYear: 2027, position: i }));
  const plan = R.newPlan(2027, { start: "2027-01-01" });
  plan.schedule = R.buildSchedule(plan, books);
  const thinketh = books[0];
  const firstDay = plan.schedule[0].main;
  assert.deepEqual(firstDay.map(s => [s.from, s.to]), [[1, 9]]);           // Jan 1: As a Man Thinketh pp. 1–9

  // Nothing read: nothing to change
  assert.equal(R.autoRespread(plan, books, [], "2026-12-11"), null);

  // Dec 11: read pp. 1–9 early → the plan starts at p. 10 and every day after gets a little lighter
  const log = [{ id: "e1", date: "2026-12-11", done: true, main: { bookId: thinketh.id, page: 9 } }];
  const p2 = R.autoRespread(plan, books, log, "2026-12-11");
  assert.ok(p2);
  assert.equal(p2.schedule[0].main[0].from, 10);
  const pagesDay = p => p.schedule.find(d => d.date === "2027-03-01").main.reduce((n, s) => n + s.to - s.from + 1, 0);
  assert.ok(pagesDay(p2) <= pagesDay(plan));
  assert.equal(p2.schedule.at(-1).date <= "2027-12-31", true);
  assert.equal(R.autoRespread(p2, books, log, "2026-12-11"), null);        // running it again changes nothing

  // Jan 1: finished the whole book (p. 34, well ahead) → re-spread from Jan 2; Jan 1 stays as it was
  const log2 = [...log, { id: "e2", date: "2027-01-01", done: true, main: { bookId: thinketh.id, page: 34 } }];
  const p3 = R.autoRespread(p2, books, log2, "2027-01-01");
  assert.ok(p3);
  assert.deepEqual(p3.schedule.filter(d => d.date <= "2027-01-01"), p2.schedule.filter(d => d.date <= "2027-01-01"));
  const jan2 = p3.schedule.find(d => d.date === "2027-01-02");
  assert.equal(jan2.main[0].bookId, books[1].id);                          // next day starts the next book
  assert.equal(jan2.main[0].from, 1);

  // Behind: the plan is left alone
  const log3 = [{ id: "e3", date: "2027-01-08", done: true, main: { bookId: thinketh.id, page: 5 } }];
  assert.equal(R.autoRespread(plan, books, log3, "2027-01-08"), null);
});

test("daily book: one entry every day, calendar shows it, Sunday review extras", async () => {
  const R = await import("../src/lib/reading.js");
  const { readingEvents } = await import("../src/lib/calendar.js");
  const books = [{ id: "m", title: "Mindset", pages: 60, firstPage: 1, track: "main", planYear: 2027, position: 0 },
                 { id: "d", title: "Prevail 365 Days Of Enduring Strength From God's Word", pages: 380, track: "daily", unitCount: 365, planYear: 2027 }];
  const plan = R.newPlan(2027, { start: "2027-01-01" });
  plan.schedule = R.buildSchedule(plan, books);
  assert.ok(plan.schedule.every(d => [...d.main, ...d.side].every(s => s.bookId === "m")), "daily book isn't in the page schedule");
  assert.equal(R.pace(plan, books).side, 0);
  assert.equal(R.dailyFor(plan, books[1], "2027-01-01").day, 1);
  assert.equal(R.dailyFor(plan, books[1], "2027-01-03").day, 3);   // a Sunday still counts
  assert.equal(R.dailyFor(plan, books[1], "2027-12-31").day, 365);
  assert.equal(R.dailyFor(plan, books[1], "2026-12-31"), null);
  const ev = readingEvents({ plans: [plan], books, log: [] }, "2027-01-01", "2027-01-10");
  assert.match(ev.find(e => e.date === "2027-01-01").title, /Prevail 365 Days: day 1/);
  assert.match(ev.find(e => e.date === "2027-01-03" && e.review).title, /Weekly reading review · Prevail 365 Days: day 3/);
  // every day of the range has the daily entry somewhere
  for (let i = 1; i <= 10; i++) { const d = `2027-01-${String(i).padStart(2, "0")}`; assert.ok(ev.some(e => e.date === d && /day \d+/.test(e.title)), d); }
  const log = [{ id: "a", date: "2027-01-04", done: true, side: { bookId: "m" }, recap: { idea: "x", sideIdea: "Side thought", daily: { d: { day: 4, done: true, note: "Be still" } } } },
               { id: "b", date: "2027-01-05", done: false, recap: { daily: { d: { day: 5, done: true } } } }];
  assert.deepEqual(R.dailyProgress(books[1], log), { done: 2, last: "2027-01-05", total: 365 });
  const ex = R.weekExtras(log, books, "2027-01-04", "2027-01-10");
  assert.equal(ex.side[0].idea, "Side thought"); assert.equal(ex.daily[0].note, "Be still"); assert.equal(ex.daily.length, 1);
  assert.equal(R.bookInfo(books[1], books, [plan], log, "2027-01-06").read, 2);
});
