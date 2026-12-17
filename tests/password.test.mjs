import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import * as cloud from "../src/lib/supabase.js";

test("forgot-password command holds a working hash, never the password", async () => {
  const sql = await cloud.passwordResetSql(" Chris@Example.com ", "n3w-Pass'word");
  assert.ok(!sql.includes("n3w-Pass"), "password itself must not appear");
  assert.match(sql, /^update auth\.users set encrypted_password = '\$2a\$10\$[./A-Za-z0-9]{53}', updated_at = now\(\) where lower\(email\) = 'chris@example\.com' returning email;$/);
  const hash = sql.match(/'(\$2a\$[^']+)'/)[1];
  assert.equal(await bcrypt.compare("n3w-Pass'word", hash), true);
  assert.equal(await bcrypt.compare("wrong", hash), false);
});

test("quotes in the email can't break out of the command", async () => {
  const sql = await cloud.passwordResetSql("o'neil@x.com'; drop table x; --", "secret12");
  assert.match(sql, /where lower\(email\) = 'o''neil@x\.com''; drop table x; --' returning email;$/);
});

test("change password sends PUT /auth/v1/user with the session token", async () => {
  const calls = [];
  globalThis.fetch = async (url, opt) => {
    calls.push([url, opt]);
    if (url.includes("grant_type=refresh_token")) return new Response(JSON.stringify({ access_token: "AT", refresh_token: "RT2", expires_in: 3600, user: { email: "c@x.com" } }));
    return new Response(JSON.stringify({ id: "u" }));
  };
  cloud.configure({ url: "abcdefghijklmnopqrst", anonKey: "sb_publishable_x", refreshToken: "RT", email: "c@x.com" }, () => {});
  await cloud.changePassword("brandnew1");
  const [url, opt] = calls.at(-1);
  assert.equal(url, "https://abcdefghijklmnopqrst.supabase.co/auth/v1/user");
  assert.equal(opt.method, "PUT");
  assert.equal(opt.headers.Authorization, "Bearer AT");
  assert.deepEqual(JSON.parse(opt.body), { password: "brandnew1" });
});
