import test from "node:test";
import assert from "node:assert/strict";
import * as cloud from "../src/lib/supabase.js";

test("change password sends PUT /auth/v1/user with the session token", async () => {
  const calls = [];
  globalThis.fetch = async (url, opt) => {
    calls.push([url, opt]);
    if (url.includes("grant_type=refresh_token")) return new Response(JSON.stringify({ access_token: "AT", refresh_token: "RT2", expires_in: 3600, user: { email: "c@x.com" } }));
    return new Response(JSON.stringify({ id: "u" }));
  };
  cloud.configure({ url: "xxxxtestproject00000", anonKey: "sb_publishable_x", refreshToken: "RT", email: "c@x.com" }, () => {});
  await cloud.changePassword("brandnew1");
  const [url, opt] = calls.at(-1);
  assert.equal(url, "https://xxxxtestproject00000.supabase.co/auth/v1/user");
  assert.equal(opt.method, "PUT");
  assert.equal(opt.headers.Authorization, "Bearer AT");
  assert.deepEqual(JSON.parse(opt.body), { password: "brandnew1" });
});
