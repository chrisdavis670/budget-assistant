import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "../server/phone.js";

process.env.SUPABASE_URL = "https://demo.supabase.co";
process.env.SUPABASE_SECRET_KEYS = JSON.stringify({ default: "sb_secret_test" });

const UID = "u-1", ACCESS = "a".repeat(40), CAL = "c".repeat(40);
const T = (id, date, amount, category, description, account = "Chase Checking") => ({ id, user_id: UID, date, amount, category, description, account, merchant: null, updated_at: "x" });
// "Today" as the server sees it (New York time, from the prefs below), so the sample months line up
// even when the test computer's own clock (often UTC) is already in the next month.
const nyParts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).split("-").map(Number);
const today = new Date(nyParts[0], nyParts[1] - 1, nyParts[2]);
const ym = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const m0 = new Date(today.getFullYear(), today.getMonth(), 1), m1 = new Date(today.getFullYear(), today.getMonth() - 1, 1), m2 = new Date(today.getFullYear(), today.getMonth() - 2, 1);
const day = (m, d) => `${ym(new Date(m.getFullYear(), m.getMonth(), 15))}-${String(d).padStart(2, "0")}`;
const DB = {
  app_prefs: [{ user_id: UID, access_key: ACCESS, calendar_key: CAL, prefs: { timeZone: "America/New_York", extraPayment: 100, billIgnore: [], paydayIgnore: [] } }],
  transactions: [
    T("1", day(m2, 1), 2289, "Income", "ACME PAYROLL"), T("2", day(m1, 1), 2289, "Income", "ACME PAYROLL"), T("3", day(m0, 1), 2289, "Income", "ACME PAYROLL"),
    T("4", day(m0, 2), -82.5, "Groceries", "KROGER #123"), T("5", day(m0, 3), -15.49, "Subscriptions", "NETFLIX.COM"),
    T("6", day(m1, 3), -15.49, "Subscriptions", "NETFLIX.COM"), T("7", day(m2, 3), -15.49, "Subscriptions", "NETFLIX.COM"),
    T("8", day(m0, 2), -18.2, "Transportation", "UBER *TRIP"),
  ],
  debts: [{ id: "d1", user_id: UID, name: "Freedom", kind: "credit_card", balance: 1200, apr: 24.99, min_payment: 40, due_day: 25, closing_day: 28, credit_limit: 5000, updated_at: "x" }],
  budgets: [{ id: "b1", user_id: UID, category: "Groceries", monthly_limit: 400, updated_at: "x" }],
  custom_categories: [],
  savings_goals: [{ id: "g1", user_id: UID, name: "Emergency fund", target: 1000, target_date: null, source_type: "manual", source: null, start_date: null, starting_amount: 250, position: 0, done_at: null, updated_at: "x" }],
  bill_notes: [],
};
const calls = [];
async function fakeFetch(url, { headers }) {
  calls.push({ url, headers });
  assert.equal(headers.apikey, "sb_secret_test");
  const u = new URL(url); const table = u.pathname.split("/").pop();
  let rows = DB[table] || [];
  for (const [k, v] of u.searchParams) { const m = v.match(/^eq\.(.*)$/); if (m && k !== "select" && k !== "order") rows = rows.filter(r => String(r[k]) === m[1]); }
  return new Response(JSON.stringify(rows), { status: 200 });
}
const call = (path, init = {}) => handle(new Request(`https://demo.supabase.co/functions/v1/budget${path}`, init), { fetchImpl: fakeFetch });
const rpc = (body, key = ACCESS) => call("/mcp", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("phone server: health, wrong key, MCP handshake and tool list", async () => {
  assert.equal((await (await call("/health")).json()).ok, true);
  assert.equal((await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "wrong-key-wrong-key-wrong-key")).status, 401);
  const init = await (await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude", version: "1" } } })).json();
  assert.equal(init.result.serverInfo.name, "budget-assistant");
  assert.equal((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const list = await (await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
  assert.deepEqual(list.result.tools.map(t => t.name), ["get_overview", "get_upcoming", "get_week_ahead", "get_savings_goals", "get_debts", "get_budget_status", "search_transactions", "get_reading_today", "log_reading", "get_reading_recaps", "get_reading_plan", "list_finished_books", "save_book_summary", "list_categories_and_accounts"]);
  assert.equal(list.result.tools.find(t => t.name === "log_reading").annotations.readOnlyHint, false);
  assert.equal((await rpc({ jsonrpc: "2.0", id: 3, method: "nope" })).status, 200);
});

test("phone server: every tool answers from the user's data", async () => {
  const tool = async (name, args = {}) => (await (await rpc({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: args } })).json()).result;
  const o = await tool("get_overview");
  assert.equal(o.isError, false); assert.equal(o.structuredContent.income, 2289);
  assert.match(o.content[0].text, /Groceries: \$82\.50 of \$400 budget/);
  const up = await tool("get_upcoming", { days: 45 });
  assert.ok(up.structuredContent.events.some(e => e.kind === "due" && e.title === "Freedom due"));
  const debts = await tool("get_debts");
  assert.equal(debts.structuredContent.total, 1200); assert.equal(debts.structuredContent.debts[0].creditUsed, 24);
  const b = await tool("get_budget_status");
  assert.equal(b.structuredContent.budgets[0].left, 317.5);
  const s = await tool("search_transactions", { query: "netflix" });
  assert.equal(s.structuredContent.count, 3); assert.equal(s.structuredContent.moneyOut, 46.47);
  const w = await tool("get_week_ahead");
  assert.equal(w.isError, false);
  assert.match(w.content[0].text, /^Week of /);
  const g = await tool("get_savings_goals");
  assert.equal(g.structuredContent.goals[0].saved, 250); assert.equal(g.structuredContent.goals[0].pct, 25);
  const l = await tool("list_categories_and_accounts");
  assert.deepEqual(l.structuredContent.accounts, ["Chase Checking"]);
  // queries only ever ask for this user's rows
  assert.ok(calls.filter(c => /transactions|debts|budgets/.test(c.url)).every(c => c.url.includes(`user_id=eq.${UID}`)));
});

test("phone server: private calendar link", async () => {
  assert.equal((await call(`/calendar/${"x".repeat(40)}.ics`)).status, 404);
  const res = await call(`/calendar/${CAL}.ics`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/calendar/);
  const ics = await res.text();
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/); assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.match(ics, /SUMMARY:(💳|⚠️) Freedom due \$\d/);
  assert.match(ics, /DTSTART;VALUE=DATE:\d{8}/);
  assert.match(ics, /SUMMARY:🗓️ Week ahead: /, "Monday week-ahead event");
  assert.match(ics, /UID:week-\d{4}-\d{2}-\d{2}@budget-assistant/);
  assert.ok(ics.split("\r\n").every(line => new TextEncoder().encode(line).length <= 75));
});

test("phone server: reading plan — today's pages, check off with recap, recaps, summary, calendar", async () => {
  const R = await import("../src/lib/reading.js");
  const { TABLES } = await import("../src/lib/supabase.js");
  const books = R.STARTER_BOOKS.slice(0, 3).map((b, i) => ({ id: "rb" + i, firstPage: 1, track: "main", ...b, planYear: 2026, position: i }));
  const plan = R.newPlan(2026, { start: "2026-01-01" });
  plan.schedule = R.buildSchedule(plan, books);
  DB.reading_books = books.map(b => ({ ...TABLES.readingBooks.toRow(b), user_id: UID }));
  DB.reading_plans = [{ ...TABLES.readingPlans.toRow(plan), user_id: UID }];
  DB.reading_log = [];
  const writes = [];
  const realFetch = fakeFetch;
  const fetchW = async (url, init) => {
    if (init.method === "POST") { const body = JSON.parse(init.body); writes.push({ url, body }); const t = new URL(url).pathname.split("/").pop(); for (const r of body) { DB[t] = (DB[t] || []).filter(x => x.id !== r.id); DB[t].push(r); } return new Response("", { status: 201 }); }
    return realFetch(url, init);
  };
  const rpcW = body => handle(new Request("https://demo.supabase.co/functions/v1/budget/mcp", { method: "POST", headers: { Authorization: `Bearer ${ACCESS}` }, body: JSON.stringify(body) }), { fetchImpl: fetchW });
  const tool = async (name, args = {}) => (await (await rpcW({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })).json()).result;
  // pick a weekday in the plan near the start
  const day = plan.schedule[0].date;
  const t = await tool("get_reading_today", { date: day });
  assert.match(t.content[0].text, /As a Man Thinketh pp\. 1–/);
  const lg = await tool("log_reading", { date: day, idea: "Thoughts shape outcomes", why: "Mindset drives trading", use: "Pre-market intention" });
  assert.equal(lg.isError, false, lg.content[0].text);
  assert.match(lg.content[0].text, /Checked off/);
  assert.equal(writes.at(-1).body[0].user_id, UID);
  assert.equal(writes.at(-1).body[0].done, true);
  assert.equal(writes.at(-1).body[0].main.bookId, "rb0");
  const rc = await tool("get_reading_recaps", { book: "man thinketh" });
  assert.match(rc.content[0].text, /Thoughts shape outcomes/);
  // finishing the book prompts for the summary
  const lastDay = plan.schedule.find(d => d.main.some(s => s.bookId === "rb0" && s.to === 34)).date;
  const fin = await tool("log_reading", { date: lastDay, page_reached: 34, recap: "Circumstances reveal us. Self-control matters. Journal reactions after losses." });
  assert.match(fin.content[0].text, /just finished As a Man Thinketh/);
  assert.equal(writes.filter(w => w.url.includes("reading_log")).at(-1).body[0].recap.use, "Journal reactions after losses.");
  assert.ok(writes.some(w => w.url.includes("reading_books") && w.body[0].finished_on === lastDay)); // finish date recorded
  const fb = await tool("list_finished_books", {});
  assert.match(fb.content[0].text, /As a Man Thinketh.*finished/);
  const sm = await tool("save_book_summary", { book: "As a Man Thinketh", summary: "1. ..." });
  assert.match(sm.content[0].text, /Saved/);
  const pl = await tool("get_reading_plan", { year: 2026 });
  assert.match(pl.content[0].text, /As a Man Thinketh \(34 pages\).*100%/);
  // calendar link has 9 AM reading events (14:00 UTC in winter for New York)
  const ics = await (await handle(new Request(`https://demo.supabase.co/functions/v1/budget/calendar/${CAL}.ics`), { fetchImpl: fetchW })).text();
  // (the link covers the last 2 months and next 6; December in New York is UTC-5)
  assert.match(ics, /DTSTART:202612\d\dT140000Z\r\nDTEND:202612\d\dT143000Z\r\nSUMMARY:📖 /);
  assert.match(ics, /SUMMARY:🗒️ Reading review/);
  // a daily book (one entry every day): shown today, checked off alone without checking off the main reading
  const daily = { id: "rbd", title: "Prevail 365 Days Of Enduring Strength From God's Word", author: "x", pages: 380, firstPage: 1, track: "daily", unitLabel: "day", unitCount: 365, planYear: 2026, position: 0 };
  DB.reading_books.push({ ...TABLES.readingBooks.toRow(daily), user_id: UID });
  const d3 = "2026-01-03";
  const td = await tool("get_reading_today", { date: d3 });
  assert.match(td.content[0].text, /Daily: Prevail 365 Days Of Enduring Strength From God's Word, day 3\./);
  const od = await tool("log_reading", { date: d3, only_daily: true, daily_note: "Strength comes from the Word" });
  assert.equal(od.isError, false, od.content[0].text);
  const row = writes.filter(w => w.url.includes("reading_log")).at(-1).body[0];
  assert.equal(row.done, false, "main reading not checked off");
  assert.deepEqual(row.recap.daily.rbd, { day: 3, done: true, note: "Strength comes from the Word" });
  const both = await tool("log_reading", { date: d3, idea: "A", side_idea: "Keep it simple" });
  const row2 = writes.filter(w => w.url.includes("reading_log")).at(-1).body[0];
  assert.equal(row2.done, true); assert.equal(row2.recap.idea, "A"); assert.equal(row2.recap.sideIdea, "Keep it simple");
  assert.equal(row2.recap.daily.rbd.done, true, "the daily check-off is kept");
  const ics2 = await (await handle(new Request(`https://demo.supabase.co/functions/v1/budget/calendar/${CAL}.ics`), { fetchImpl: fetchW })).text();
  assert.match(ics2.replace(/\r\n /g, ""), /Prevail 365 Days: day \d+/);
  delete DB.reading_books; delete DB.reading_plans; delete DB.reading_log;
});

test("phone server: telling Claude you read before the plan starts logs it and re-spreads the plan", async () => {
  const R = await import("../src/lib/reading.js");
  const { TABLES } = await import("../src/lib/supabase.js");
  const year = new Date().getFullYear() + 1; // a plan that hasn't started yet
  const books = R.STARTER_BOOKS.slice(0, 3).map((b, i) => ({ id: "eb" + i, firstPage: 1, track: "main", ...b, planYear: year, position: i }));
  const plan = R.newPlan(year, { start: `${year}-01-01` });
  plan.schedule = R.buildSchedule(plan, books);
  DB.reading_books = books.map(b => ({ ...TABLES.readingBooks.toRow(b), user_id: UID }));
  DB.reading_plans = [{ ...TABLES.readingPlans.toRow(plan), user_id: UID }];
  DB.reading_log = [];
  const writes = [];
  const fetchW = async (url, init) => {
    if (init.method === "POST") { const body = JSON.parse(init.body); writes.push({ url, body }); const t = new URL(url).pathname.split("/").pop(); for (const r of body) { DB[t] = (DB[t] || []).filter(x => x.id !== r.id); DB[t].push(r); } return new Response("", { status: 201 }); }
    return fakeFetch(url, init);
  };
  const rpcW = body => handle(new Request("https://demo.supabase.co/functions/v1/budget/mcp", { method: "POST", headers: { Authorization: `Bearer ${ACCESS}` }, body: JSON.stringify(body) }), { fetchImpl: fetchW });
  const tool = async (name, args = {}) => (await (await rpcW({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })).json()).result;
  const lg = await tool("log_reading", { book: "As a Man Thinketh", page_reached: 9, idea: "Thoughts shape outcomes" });
  assert.equal(lg.isError, false, lg.content[0].text);
  assert.match(lg.content[0].text, /p\. 9/);
  assert.match(lg.content[0].text, /spread again/);
  const planWrite = writes.find(w => w.url.includes("reading_plans"));
  assert.ok(planWrite, "plan re-spread was saved");
  assert.equal(planWrite.body[0].schedule[0].main[0].from, 10); // Jan 1 now starts at p. 10
});
