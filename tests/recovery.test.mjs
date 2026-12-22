import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCodes, normalizeCode, hashCode, codeMatches, CODE_COUNT } from "../src/lib/recovery.js";
import { handle } from "../server/phone.js";

process.env.SUPABASE_URL = "https://demo.supabase.co";
process.env.SUPABASE_SECRET_KEYS = JSON.stringify({ default: "sb_secret_test" });

test("recovery codes: readable format, unique, normalized when typed", () => {
  const codes = makeCodes();
  assert.equal(codes.length, CODE_COUNT);
  assert.equal(new Set(codes).size, CODE_COUNT);
  for (const c of codes) assert.match(c, /^[2-9A-HJKMNP-TV-Z]{5}-[2-9A-HJKMNP-TV-Z]{5}$/);
  assert.equal(normalizeCode(" 7kq4m 2xp9r "), "7KQ4M2XP9R");
  assert.equal(normalizeCode("7KQ4M-2XP9R"), normalizeCode("7kq4m2xp9r"));
});

test("recovery codes: only a salted hash is stored, and it checks correctly", async () => {
  const [code] = makeCodes(1);
  const a = await hashCode(code), b = await hashCode(code);
  assert.notEqual(a.hash, b.hash, "each code gets its own salt");
  assert.ok(!a.hash.includes(normalizeCode(code)));
  assert.equal(await codeMatches(code, a), true);
  assert.equal(await codeMatches(code.toLowerCase().replace("-", " "), a), true);
  assert.equal(await codeMatches("AAAAA-AAAAA", a), false);
  assert.equal(await codeMatches(code, null), false);
});

// A small stand-in for Supabase: admin users API + the two recovery tables
function fakeSupabase(users) {
  const db = { recovery_codes: [], recovery_attempts: [] };
  const passwords = {};
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url), method = init.method || "GET";
    assert.equal(init.headers.apikey, "sb_secret_test");
    if (u.pathname === "/auth/v1/admin/users") return new Response(JSON.stringify({ users }), { status: 200 });
    const m = u.pathname.match(/^\/auth\/v1\/admin\/users\/(.+)$/);
    if (m && method === "PUT") { passwords[decodeURIComponent(m[1])] = JSON.parse(init.body).password; return new Response("{}", { status: 200 }); }
    const table = u.pathname.split("/").pop();
    const match = r => [...u.searchParams].every(([k, v]) => k === "select" || k === "on_conflict" || (v === "is.null" ? r[k] == null : v.startsWith("eq.") ? String(r[k]) === v.slice(3) : true));
    if (method === "GET") return new Response(JSON.stringify(db[table].filter(match)), { status: 200 });
    if (method === "PATCH") { db[table].filter(match).forEach(r => Object.assign(r, JSON.parse(init.body))); return new Response(null, { status: 204 }); }
    if (method === "DELETE") { db[table] = db[table].filter(r => !match(r)); return new Response(null, { status: 204 }); }
    if (method === "POST") { for (const row of JSON.parse(init.body)) { const i = db[table].findIndex(r => r.user_id === row.user_id); if (i >= 0) db[table][i] = row; else db[table].push(row); } return new Response(null, { status: 201 }); }
    throw new Error(`unexpected ${method} ${url}`);
  };
  return { db, passwords, fetchImpl };
}
const post = (sb, body) => handle(new Request("https://demo.supabase.co/functions/v1/budget/recover", { method: "POST", body: JSON.stringify(body) }), { fetchImpl: sb.fetchImpl, wait: async () => {} });

test("forgot password: a valid code sets the new password once, then it's spent", async () => {
  const sb = fakeSupabase([{ id: "u-1", email: "Chris@Example.com" }]);
  const codes = makeCodes(3);
  for (const [i, c] of codes.entries()) sb.db.recovery_codes.push({ id: `r${i}`, user_id: "u-1", ...(await hashCode(c)), used_at: null });

  let r = await post(sb, { email: "chris@example.com", code: codes[1].toLowerCase(), password: "brandnew1" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(await r.json(), { ok: true, left: 2 });
  assert.equal(sb.passwords["u-1"], "brandnew1");
  assert.ok(sb.db.recovery_codes[1].used_at);

  r = await post(sb, { email: "chris@example.com", code: codes[1], password: "again123" });
  assert.equal(r.status, 400, "a used code doesn't work twice");
  assert.equal(sb.passwords["u-1"], "brandnew1");
});

test("forgot password: wrong codes, unknown emails, short passwords; locks after 5 tries", async () => {
  const sb = fakeSupabase([{ id: "u-1", email: "c@x.com" }]);
  const [good] = makeCodes(1);
  sb.db.recovery_codes.push({ id: "r0", user_id: "u-1", ...(await hashCode(good)), used_at: null });

  assert.equal((await post(sb, { email: "c@x.com", code: good, password: "123" })).status, 400);
  const unknown = await post(sb, { email: "nobody@x.com", code: good, password: "secret12" });
  assert.equal(unknown.status, 400);
  assert.match((await unknown.json()).error, /don't match/, "same answer as a wrong code: doesn't reveal which emails exist");

  for (let i = 0; i < 5; i++) assert.equal((await post(sb, { email: "c@x.com", code: "AAAAA-AAAAA", password: "secret12" })).status, 400);
  const locked = await post(sb, { email: "c@x.com", code: good, password: "secret12" });
  assert.equal(locked.status, 429, "even the right code waits once locked");
  assert.equal(sb.passwords["u-1"], undefined);

  sb.db.recovery_attempts[0].window_start = new Date(Date.now() - 61 * 60 * 1000).toISOString();
  const after = await post(sb, { email: "c@x.com", code: good, password: "secret12" });
  assert.equal(after.status, 200, "works again after the hour");
  assert.equal(sb.db.recovery_attempts.length, 0, "tries reset after success");
});

test("forgot password: no codes made yet gets a clear message", async () => {
  const sb = fakeSupabase([{ id: "u-1", email: "c@x.com" }]);
  const r = await post(sb, { email: "c@x.com", code: "AAAAA-AAAAA", password: "secret12" });
  assert.match((await r.json()).error, /no unused recovery codes/);
});
