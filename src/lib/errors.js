// ── Problems & fixes ─────────────────────────────────────────────────────────
// Every error the app runs into is kept (on this device) with what it means in plain
// words and how to fix it, so Settings → Problems & fixes can show the history.
// No AI involved: the explanations come from the rules below.

const KEY = "ba_error_log";
const MAX = 60;

const SUPABASE_DASH = { label: "Open Supabase", url: "https://supabase.com/dashboard/projects" };
const ANTHROPIC_BILLING = { label: "Open Claude Console billing", url: "https://console.anthropic.com/settings/billing" };
const ANTHROPIC_KEYS = { label: "Open Claude Console API keys", url: "https://console.anthropic.com/settings/keys" };

const online = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

// What went wrong, in plain words, and what to do. `area` is where it happened.
export function diagnose(err, area = "") {
  const m = String(err?.message || err || "");
  const has = re => re.test(m);
  const sync = /sync|supabase|sign/i.test(area);

  if (!online()) return {
    title: "No internet connection",
    fix: ["Your changes are saved on this device and will sync on their own when you're back online.", "Nothing else to do."],
  };
  if (has(/\b540\b|project (is )?paused|paused/i)) return {
    title: "Your Supabase project is paused",
    fix: [
      "Supabase pauses free projects after about a week without use. Your data is safe.",
      "Open the Supabase dashboard, pick your Budget Assistant project, and click \"Resume project\" (or \"Restore\").",
      "Wait a minute or two until it says it's running, then tap Sync on any page.",
    ],
    link: SUPABASE_DASH,
  };
  if (sync && has(/Failed to fetch|Load failed|NetworkError|ENOTFOUND|ERR_NAME|network/i)) return {
    title: "Can't reach your Supabase project",
    fix: [
      "Check your internet connection.",
      "Your project may be paused: open the Supabase dashboard and, if it says Paused, click \"Resume project\".",
      "If it isn't paused: in Settings → Cloud sync, check the Project URL ends in .supabase.co with nothing after it.",
    ],
    link: SUPABASE_DASH,
  };
  if (has(/Invalid login credentials/i)) return { title: "Email or password not accepted", fix: ["Check the email and password, then Sign in again.", "Forgot it? Reset it in Supabase → Authentication → Users."], link: SUPABASE_DASH };
  if (has(/session expired|refresh token|JWT expired|invalid JWT|\b401\b/i) && sync) return {
    title: "Your sign-in expired",
    fix: ["Go to Settings → Cloud sync and Sign in again. Nothing is lost: changes on this device sync after you sign in."],
  };
  if (has(/invalid api key|No API key|apikey/i)) return {
    title: "Supabase didn't accept the key",
    fix: ["In Supabase: Project Settings → API Keys → copy the Publishable key again.", "Paste it into Settings → Cloud sync (no spaces at either end), Save, and Sign in."],
    link: SUPABASE_DASH,
  };
  if (has(/42501|permission denied|PGRST205|does not exist|schema cache|Could not find the '\w+' column/i)) return {
    title: "Supabase needs the latest update",
    fix: [
      "On your PC, open App Code\\supabase\\schema.sql in Notepad and copy everything.",
      "In Supabase → SQL Editor → New query, paste it and click Run (the \"destructive operation\" warning is expected). It's safe to run again; your data stays.",
      "Then tap Sync.",
    ],
    link: SUPABASE_DASH,
  };
  if (has(/\b(544|503|502|504)\b|timeout|upstream/i)) return {
    title: "Supabase was busy or slow",
    fix: ["Wait a minute and tap Sync again. If it keeps happening, check status.supabase.com."],
    link: { label: "Supabase status", url: "https://status.supabase.com" },
  };
  if (has(/\b429\b|rate limit|too many requests/i)) return { title: "Too many requests at once", fix: ["Wait a minute, then try again."] };
  if (has(/credit balance|insufficient.*credit|billing|402/i)) return {
    title: "Your Claude API credits ran out",
    fix: ["Add credits in the Claude Console (Billing). The rest of the app keeps working without them."],
    link: ANTHROPIC_BILLING,
  };
  if (has(/x-api-key|invalid.*api.?key|authentication_error/i) || (/ai|claude/i.test(area) && has(/\b401\b/))) return {
    title: "Claude didn't accept your API key",
    fix: ["Make a new key in the Claude Console → API Keys and paste it into Settings → Claude."],
    link: ANTHROPIC_KEYS,
  };
  if (has(/Add your Claude API key/i)) return { title: "No Claude API key yet", fix: ["This button uses Claude credits. Add an API key in Settings → Claude, or skip it: everything else works without AI."], link: ANTHROPIC_KEYS };
  if (has(/AI requests for this month/i)) return { title: "Monthly AI limit reached", fix: ["You set this limit to control Claude credit spending. Raise it in Settings → Claude, or wait until next month."] };
  if (has(/invalid_grant|Token has been expired|google/i) && /google/i.test(area + m)) return {
    title: "Google Calendar needs reconnecting",
    fix: ["Settings → Google Calendar → Connect again. (Google makes personal test apps reconnect about weekly; the calendar link avoids this.)"],
  };
  if (has(/book catalogs/i)) return { title: "Couldn't reach the book catalogs", fix: ["Check your internet connection and try the search again, or type the details yourself."] };
  if (has(/22P02|invalid input syntax/i)) return {
    title: "The app sent Supabase a value it couldn't read",
    fix: ["This is a bug in the app, not something you did. Tap \"Copy details\" and send them to Claude to fix.", "Your data is still saved on this device."],
  };
  return {
    title: "Something went wrong",
    fix: ["Try again. If it keeps happening, tap \"Copy details\" and send them to Claude so it can be fixed."],
  };
}

// ── The history ──────────────────────────────────────────────────────────────
function read() { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } }
function write(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch {}
  try { window.dispatchEvent(new Event("ba-errors")); } catch {}
}

// Record an error. The same problem repeating (e.g. every sync while Supabase is paused)
// becomes one entry with a count, not a flood.
export function logError(area, err) {
  const d = diagnose(err, area);
  const details = String(err?.message || err || "").slice(0, 1500);
  const now = new Date().toISOString();
  const list = read();
  const last = list.find(e => !e.resolved && e.area === area && e.title === d.title);
  if (last) { last.count = (last.count || 1) + 1; last.lastAt = now; last.details = details; write(list); return d; }
  write([{ id: now + Math.random().toString(36).slice(2, 6), at: now, lastAt: now, count: 1, area, title: d.title, fix: d.fix, link: d.link || null, details, resolved: false }, ...list]);
  return d;
}

// After something works again (e.g. a sync succeeds), its earlier problems are marked fixed
export function resolveErrors(area) {
  const list = read();
  let changed = false;
  for (const e of list) if (!e.resolved && e.area === area) { e.resolved = true; e.resolvedAt = new Date().toISOString(); changed = true; }
  if (changed) write(list);
}

// You fixed it yourself (or it doesn't matter any more)
export function markFixed(id) {
  const list = read();
  const e = list.find(x => x.id === id);
  if (e && !e.resolved) { e.resolved = true; e.resolvedAt = new Date().toISOString(); write(list); }
}

export const readErrors = read;
export const clearErrors = () => write([]);
export const openProblems = () => read().filter(e => !e.resolved).length;
