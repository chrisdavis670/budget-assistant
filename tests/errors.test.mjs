import test from "node:test";
import assert from "node:assert/strict";

// A tiny stand-in for the browser's storage
const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
const { diagnose, logError, resolveErrors, readErrors, openProblems, clearErrors } = await import("../src/lib/errors.js");

test("problems: each common error gets a plain-words title and a fix", () => {
  const d = (m, area = "Sync") => diagnose(new Error(m), area);
  assert.equal(d("Cloud GET transactions (HTTP 540): project paused").title, "Your Supabase project is paused");
  assert.match(d("Cloud GET transactions (HTTP 540): ").fix.join(" "), /Resume project/);
  assert.equal(d("Cloud GET transactions (HTTP 540): ").link.url, "https://supabase.com/dashboard/projects");
  assert.equal(d("Failed to fetch").title, "Can't reach your Supabase project");
  assert.equal(d("Load failed").title, "Can't reach your Supabase project");           // Safari's wording
  assert.equal(d('Cloud POST reading_books (HTTP 400): {"code":"PGRST204","message":"Could not find the \'cover_url\' column"}').title, "Supabase needs the latest update");
  assert.equal(d("Cloud GET x (HTTP 403): permission denied for table transactions").title, "Supabase needs the latest update");
  assert.equal(d("Your cloud session expired. Sign in again in Settings.").title, "Your sign-in expired");
  assert.equal(d("Invalid login credentials", "Sign in").title, "Email or password not accepted");
  assert.equal(d("Your credit balance is too low to access the Anthropic API.", "Claude AI (coach)").title, "Your Claude API credits ran out");
  assert.equal(d("invalid x-api-key", "Claude AI (categorize)").title, "Claude didn't accept your API key");
  assert.equal(d('invalid input syntax for type numeric: ""').title, "The app sent Supabase a value it couldn't read");
  assert.equal(d("something odd").title, "Something went wrong");
});

test("problems: repeats become one entry with a count, and fix themselves when things work again", () => {
  clearErrors();
  for (let i = 0; i < 5; i++) logError("Sync", new Error("Cloud GET transactions (HTTP 540): "));
  logError("Book lookup", new Error("Couldn't reach the book catalogs."));
  let list = readErrors();
  assert.equal(list.length, 2);
  assert.equal(list.find(e => e.area === "Sync").count, 5);
  assert.equal(openProblems(), 2);
  resolveErrors("Sync");
  assert.equal(openProblems(), 1);
  assert.equal(readErrors().find(e => e.area === "Sync").resolved, true);
  // after it's fixed, the same problem again is a new entry
  logError("Sync", new Error("Cloud GET transactions (HTTP 540): "));
  assert.equal(readErrors().filter(e => e.area === "Sync").length, 2);
});

test("problems: Mark fixed, and Google problems clear once Google works again", async () => {
  const { markFixed } = await import("../src/lib/errors.js");
  clearErrors();
  logError("Google Calendar", new Error("invalid_grant: Token has been expired or revoked (google)"));
  logError("Google Calendar", new Error("Google Calendar: invalid_grant"));
  assert.equal(readErrors()[0].title, "Google Calendar needs reconnecting");
  resolveErrors("Google Calendar");
  assert.equal(openProblems(), 0);
  logError("Book lookup", new Error("Couldn't reach the book catalogs."));
  markFixed(readErrors()[0].id);
  assert.equal(openProblems(), 0);
});
