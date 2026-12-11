// ── Google Calendar sync ─────────────────────────────────────────────────────
// Puts your money dates on a separate "Budget Assistant" calendar in your Google
// account (so it shows on your iPhone). It only asks Google for access to calendars
// it creates itself (calendar.app.created): it can't see or change your other calendars.
//
// Events have stable ids, so syncing again updates them (e.g. "not paid yet" → "paid")
// instead of making copies. Events this app made that no longer apply are removed.

import { calendarEvents, iso } from "./calendar.js";
import { eventText, isPaid } from "./eventtext.js";
const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York";

export const GOOGLE_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
export const CALENDAR_NAME = "Budget Assistant";
export { isPaid };
const DAYS_BACK = 31, DAYS_AHEAD = 120;

const api = () => {
  if (!window.electronAPI?.googleApi) throw new Error("Google Calendar sync works in the desktop app only.");
  return window.electronAPI;
};

export async function signIn(settings) {
  if (!settings.googleClientId) throw new Error("Paste your Google Client ID first.");
  const t = await api().googleSignIn({ clientId: settings.googleClientId.trim(), clientSecret: (settings.googleClientSecret || "").trim(), scope: GOOGLE_SCOPE });
  if (!t.refresh_token) throw new Error("Google didn't give a long-term sign-in. Remove Budget Assistant at myaccount.google.com → Security → Third-party connections, then connect again.");
  cachedToken = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 };
  return t.refresh_token;
}

let cachedToken = null;
async function accessToken(settings) {
  if (cachedToken && cachedToken.until > Date.now()) return cachedToken.token;
  if (!settings.googleRefreshToken) throw new Error("Connect Google Calendar in Settings first.");
  try {
    const t = await api().googleRefresh({ clientId: settings.googleClientId.trim(), clientSecret: (settings.googleClientSecret || "").trim(), refreshToken: settings.googleRefreshToken });
    cachedToken = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 };
    return t.access_token;
  } catch (e) {
    if (/invalid_grant|expired|revoked/i.test(e.message)) {
      const err = new Error("Google needs you to sign in again (it does this about weekly for personal apps). Click Reconnect. Your calendar and events stay in place.");
      err.expired = true; throw err;
    }
    throw e;
  }
}
export function forgetToken() { cachedToken = null; }

const sleep = ms => new Promise(res => setTimeout(res, ms));
export const _timing = { pause: 120, backoff: 1000 }; // tests shorten these
const limited = r => r.status === 429 || (r.status === 403 && /rate ?limit|quota|usageLimits/i.test(JSON.stringify(r.body?.error || "")));

// Google allows only so many changes per minute. Space them out, and when Google
// says "slow down", wait (1s, 2s, 4s, 8s, 16s) and try again.
async function call(settings, method, path, body) {
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(settings);
    if (method !== "GET") await sleep(_timing.pause);
    const r = await api().googleApi({ method, path: `/calendar/v3${path}`, token, body });
    if (!limited(r) || attempt >= 5) return r;
    await sleep(_timing.backoff * 2 ** attempt);
  }
}
const fail = (r, what) => new Error(`${what}: ${r.body?.error?.message || `Google said ${r.status}`}`);

// Makes the "Budget Assistant" calendar the first time (and again if you deleted it)
async function ensureCalendar(settings) {
  if (settings.googleCalendarId) {
    const r = await call(settings, "GET", `/calendars/${encodeURIComponent(settings.googleCalendarId)}`);
    if (r.status === 200) return { id: settings.googleCalendarId, created: false };
    if (r.status !== 404 && r.status !== 403) throw fail(r, "Couldn't open your Budget Assistant calendar");
  }
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York";
  const r = await call(settings, "POST", "/calendars", { summary: CALENDAR_NAME, description: "Due dates, statement dates, paydays and bills from the Budget Assistant app. Updated by the app; changes made here are overwritten.", timeZone: tz });
  if (r.status !== 200) throw fail(r, "Couldn't create the Budget Assistant calendar");
  return { id: r.body.id, created: true };
}

// Google event ids: 5–1024 characters from a–v and 0–9. Hex fits.
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}
export const googleId = key => `ba${fnv(key, 0x811c9dc5)}${fnv(key, 0x01000193)}${fnv(key.split("").reverse().join(""), 0x9e3779b9)}`;

const nextDay = s => { const [y, m, d] = s.split("-").map(Number); return iso(new Date(y, m - 1, d + 1)); };

// One app event → one Google event
export function toGoogleEvent(e, tz = localTz()) {
  const t = eventText(e);
  const when = e.time
    ? (() => { const s = `${e.date}T${e.time}:00`; const [h, m] = e.time.split(":").map(Number); const em = h * 60 + m + (e.minutes || 30);
        return { start: { dateTime: s, timeZone: tz }, end: { dateTime: `${e.date}T${String(Math.floor(em / 60)).padStart(2, "0")}:${String(em % 60).padStart(2, "0")}:00`, timeZone: tz } }; })()
    : { start: { date: e.date }, end: { date: nextDay(e.date) } };
  return {
    id: googleId(e.id), summary: t.summary, description: t.description, colorId: t.colorId,
    ...when, transparency: "transparent",
    reminders: { useDefault: false, overrides: t.remind.map(minutes => ({ method: "popup", minutes })) },
    extendedProperties: { private: { budgetAssistant: "1", key: e.id } },
  };
}
const fingerprint = g => JSON.stringify([g.summary, g.description, g.colorId, g.start.date || g.start.dateTime, g.reminders.overrides.length]);

// kinds: which kinds to send, e.g. { due: true, closing: true, payday: true, bill: false }
// state: settings.googleSynced = { [googleId]: { fp, date } } from last time
// Returns { calendarId, synced, created, updated, removed, unchanged, errors, state }
export async function syncToGoogle({ settings, debts, transactions, kinds, today = new Date(), onProgress, ignorePayers = [], ignoreBills = [], hidePaid = false, reading = null }) {
  const cal = await ensureCalendar(settings);
  const prev = cal.created ? {} : { ...(settings.googleSynced || {}) };
  const start = iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - DAYS_BACK));
  const end = iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + DAYS_AHEAD));
  const events = calendarEvents({ debts, transactions, start, end, today, ignorePayers, ignoreBills, reading })
    .filter(e => kinds[e.kind] !== false && !(e.kind === "payday" && !e.expected)) // past paychecks are already in your bank
    .filter(e => !(hidePaid && e.kind === "due" && isPaid(e))); // "Hide paid": paid ones are removed from Google too
  const want = new Map(events.map(e => { const g = toGoogleEvent(e); return [g.id, g]; }));
  const out = { created: 0, updated: 0, removed: 0, unchanged: 0, errors: [] };
  const state = {};
  const base = `/calendars/${encodeURIComponent(cal.id)}/events`;
  let done = 0; const total = want.size;
  for (const [id, g] of want) {
    const fp = fingerprint(g);
    if (prev[id]?.fp === fp) { state[id] = prev[id]; out.unchanged++; onProgress?.(++done, total); continue; }
    let r = await call(settings, "PUT", `${base}/${id}`, { ...g, status: "confirmed" });
    if (r.status === 404) { r = await call(settings, "POST", base, g); if (r.status === 200) out.created++; }
    else if (r.status === 200) out.updated++;
    if (r.status === 200) state[id] = { fp, date: g.start.date || g.start.dateTime.slice(0, 10) };
    else out.errors.push(r.body?.error?.message || `Google said ${r.status}`);
    onProgress?.(++done, total);
  }
  // Events we made before that no longer apply (inside the window we manage)
  for (const [id, info] of Object.entries(prev)) {
    if (want.has(id)) continue;
    if (info.date < start) continue; // old history: leave it
    const r = await call(settings, "DELETE", `${base}/${id}`);
    if ([200, 204, 404, 410].includes(r.status)) out.removed++;
    else { state[id] = info; out.errors.push(r.body?.error?.message || `Google said ${r.status}`); }
  }
  // keep older history entries so we never touch them again
  for (const [id, info] of Object.entries(prev)) if (!want.has(id) && info.date < start) state[id] = info;
  return { calendarId: cal.id, ...out, state, at: new Date().toISOString(), total };
}

// Remove the whole Budget Assistant calendar from Google (used by Disconnect, if you choose)
export async function deleteCalendar(settings) {
  if (!settings.googleCalendarId) return;
  const r = await call(settings, "DELETE", `/calendars/${encodeURIComponent(settings.googleCalendarId)}`);
  if (![200, 204, 404, 410].includes(r.status)) throw fail(r, "Couldn't delete the calendar");
}
