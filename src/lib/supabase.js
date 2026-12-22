import { diagnose } from "./errors.js";
// ── Supabase cloud sync ──────────────────────────────────────────────────────
// Same approach as the Trading Journal (plain fetch, no library), plus a real
// login (Supabase Auth) so every row is locked to your user by Row Level Security.
// Local data is the source of truth; the cloud copy is what your phone / Claude reads.

let cfg = { url: "", anonKey: "" };
let session = null; // { accessToken, refreshToken, expiresAt, email }
let onSessionChange = () => {};

export function configure({ url, anonKey, refreshToken, email }, onChange) {
  cfg = { url: projectUrl(url), anonKey: (anonKey || "").trim() };
  session = refreshToken ? { accessToken: null, refreshToken, expiresAt: 0, email } : null;
  if (onChange) onSessionChange = onChange;
}

// Just "https://xxxx.supabase.co": drops anything pasted after it (like /rest/v1/),
// and accepts the bare project ID too
export function projectUrl(v) {
  v = String(v || "").trim();
  if (/^[a-z0-9]{15,30}$/i.test(v)) return `https://${v.toLowerCase()}.supabase.co`;
  if (v && !/^https?:\/\//i.test(v)) v = "https://" + v;
  try { return v ? new URL(v).origin : ""; } catch { return v.replace(/\/+$/, ""); }
}

// A sync error in plain words, with Supabase's own message kept at the end
export function explainError(e) {
  const d = diagnose(e, "Sync");
  return `${d.title}. ${d.fix.join(" ")}\n\nDetails: ${String(e?.message || e || "").slice(0, 600)}`;
}

export const isConfigured = () => !!(cfg.url && cfg.anonKey);
export const isSignedIn = () => !!session?.refreshToken;
export const signedInEmail = () => session?.email || "";

async function authRequest(path, body) {
  const res = await fetch(`${cfg.url}/auth/v1/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: cfg.anonKey },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(`${data.error_description || data.msg || data.message || "Sign-in failed"} (HTTP ${res.status})`);
    e.status = res.status; e.code = data.error_code || data.error || "";
    throw e;
  }
  return data;
}

function setSession(data, email) {
  session = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    email: data.user?.email || email || session?.email || "",
  };
  onSessionChange({ refreshToken: session.refreshToken, email: session.email });
}

export async function signIn(email, password) {
  if (!isConfigured()) throw new Error("Enter your Supabase URL and anon key first.");
  setSession(await authRequest("token?grant_type=password", { email, password }), email);
}

export async function signUp(email, password) {
  if (!isConfigured()) throw new Error("Enter your Supabase URL and anon key first.");
  const data = await authRequest("signup", { email, password });
  if (data.access_token) { setSession(data, email); return { confirmed: true }; }
  return { confirmed: false }; // email confirmation is turned on in Supabase
}

// Set a new password while signed in (no email, no old password needed)
export async function changePassword(password) {
  const t = await token();
  if (!t) throw new Error("Sign in first.");
  const res = await fetch(`${cfg.url}/auth/v1/user`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", apikey: cfg.anonKey, Authorization: `Bearer ${t}` },
    body: JSON.stringify({ password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${data.error_description || data.msg || data.message || "Couldn't change the password"} (HTTP ${res.status})`);
}

// ── Recovery codes (forgot password without email) ──────────────────────────
// Replaces your codes: old ones stop working. Only scrambled copies are uploaded.
export async function saveRecoveryCodes(hashed) {
  if (!isSignedIn()) throw new Error("Sign in first.");
  await rest("recovery_codes?id=not.is.null", { method: "DELETE" });
  await rest("recovery_codes", { method: "POST", body: JSON.stringify(hashed.map(h => ({ salt: h.salt, hash: h.hash }))) });
}
// → { total, left } or null when signed out / the table isn't set up yet
export async function recoveryCodeCount() {
  const rows = await rest("recovery_codes?select=used_at");
  if (!Array.isArray(rows)) return null;
  return { total: rows.length, left: rows.filter(r => !r.used_at).length };
}
// Signed out: email + one code + new password, checked by your phone server
export async function recoverWithCode({ url, anonKey, email, code, password }) {
  const base = projectUrl(url);
  if (!base || !anonKey) throw new Error("Enter your Supabase Project URL and Publishable key above first.");
  let res;
  try {
    res = await fetch(`${base}/functions/v1/budget/recover`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: anonKey },
      body: JSON.stringify({ email: email.trim(), code, password }),
    });
  } catch (e) { throw new Error(`Couldn't reach your phone server (${e.message}). Check your internet connection.`); }
  const j = await res.json().catch(() => ({}));
  if (res.status === 404) throw new Error("Your phone server doesn't know about recovery codes yet: in Settings → Phone access, copy the server code and deploy it again in Supabase (HTTP 404).");
  if (!res.ok || !j.ok) throw new Error(`${j.error || j.message || "Couldn't reset the password"} (HTTP ${res.status})`);
  return j;
}

export function signOut() {
  session = null;
  onSessionChange({ refreshToken: "", email: "" });
}

async function token() {
  if (!session?.refreshToken) return null;
  if (session.accessToken && Date.now() < session.expiresAt - 60_000) return session.accessToken;
  try {
    setSession(await authRequest("token?grant_type=refresh_token", { refresh_token: session.refreshToken }));
  } catch (e) {
    // Only a sign-in Supabase actually rejects signs you out. No signal, a paused project or a
    // hiccup keeps you signed in: the app works on this device and syncs once Supabase answers.
    const rejected = [400, 401, 403].includes(e.status) && /refresh|invalid_grant|not found|session|token/i.test(`${e.code} ${e.message}`);
    if (rejected) {
      signOut();
      throw new Error("Your cloud session expired. Sign in again in Settings.");
    }
    throw e;
  }
  return session.accessToken;
}

async function rest(path, options = {}) {
  if (!isConfigured()) return null;
  const t = await token();
  if (!t) return null; // not signed in: silently stay local-only
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      apikey: cfg.anonKey,
      Authorization: `Bearer ${t}`,
      Prefer: "return=minimal",
      ...(options.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`Cloud ${options.method || "GET"} ${path.split("?")[0]} (HTTP ${res.status}): ${(await res.text()) || res.statusText}`);
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

// ── Local shape ↔ cloud columns ──────────────────────────────────────────────
// Empty stays empty (null); 0 stays 0
const num = v => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const int = v => (num(v) == null ? null : Math.round(num(v)));
export const TABLES = {
  transactions: {
    table: "transactions",
    toRow: t => ({ id: t.id, date: t.date, description: t.description, original_description: t.originalDescription || null, bank_category: t.bankCategory || null, category_source: t.categorySource || null, merchant: t.merchant || null, amount: num(t.amount) ?? 0, category: t.category, account: t.account || null, source: t.source || null, notes: t.notes || null, updated_at: t.updatedAt }),
    fromRow: r => ({ id: r.id, date: r.date, description: r.description, ...(r.original_description ? { originalDescription: r.original_description } : {}), ...(r.bank_category ? { bankCategory: r.bank_category } : {}), ...(r.category_source ? { categorySource: r.category_source } : {}), merchant: r.merchant || "", amount: Number(r.amount), category: r.category, account: r.account || "", source: r.source || "", notes: r.notes || "", updatedAt: r.updated_at }),
  },
  budgets: {
    table: "budgets",
    toRow: b => ({ id: b.id, category: b.category, monthly_limit: num(b.monthlyLimit) ?? 0, updated_at: b.updatedAt }),
    fromRow: r => ({ id: r.id, category: r.category, monthlyLimit: Number(r.monthly_limit), updatedAt: r.updated_at }),
  },
  debts: {
    table: "debts",
    toRow: d => ({ id: d.id, name: d.name, kind: d.kind || null, account: d.account || null, balance: num(d.balance), apr: num(d.apr), min_payment: num(d.minPayment), due_day: int(d.dueDay),
      closing_day: int(d.closingDay), credit_limit: num(d.creditLimit), original_amount: num(d.originalAmount), start_date: d.startDate || null, term_months: int(d.termMonths), balance_as_of: d.balanceAsOf || null, payee: d.payee || null, exclude_from_plan: !!d.excludeFromPlan,
      min_mode: d.minMode || null, min_pct: num(d.minPct), min_floor: num(d.minFloor), updated_at: d.updatedAt }),
    fromRow: r => ({ id: r.id, name: r.name, kind: r.kind || "", account: r.account || "", balance: r.balance == null ? "" : Number(r.balance), apr: r.apr == null ? "" : Number(r.apr), minPayment: r.min_payment == null ? "" : Number(r.min_payment), dueDay: r.due_day || "",
      closingDay: r.closing_day || "", creditLimit: r.credit_limit != null ? Number(r.credit_limit) : "", originalAmount: r.original_amount != null ? Number(r.original_amount) : "", startDate: r.start_date || "", termMonths: r.term_months || "", balanceAsOf: r.balance_as_of || "", payee: r.payee || "", excludeFromPlan: !!r.exclude_from_plan,
      minMode: r.min_mode || "", minPct: r.min_pct != null ? Number(r.min_pct) : "", minFloor: r.min_floor != null ? Number(r.min_floor) : "", updatedAt: r.updated_at }),
  },
  categories: {
    table: "custom_categories",
    toRow: c => ({ id: c.id, name: c.name, kind: c.kind || "spending", updated_at: c.updatedAt }),
    fromRow: r => ({ id: r.id, name: r.name, kind: r.kind || "spending", updatedAt: r.updated_at }),
  },
  // Reading plan (see src/lib/reading.js)
  readingBooks: {
    table: "reading_books",
    toRow: b => ({ id: b.id, title: b.title, author: b.author || null, pages: Math.round(Number(b.pages) || 1), first_page: int(b.firstPage) || 1, track: b.track || "main",
      unit_label: b.unitLabel || null, unit_count: int(b.unitCount), note: b.note || null, plan_year: int(b.planYear), position: int(b.position) ?? 0,
      summary: b.summary || null, finished_on: b.finishedOn || null, cover_url: b.cover || null, updated_at: b.updatedAt }),
    fromRow: r => ({ id: r.id, title: r.title, author: r.author || "", pages: Number(r.pages), firstPage: Number(r.first_page) || 1, track: r.track || "main",
      ...(r.unit_label ? { unitLabel: r.unit_label, unitCount: Number(r.unit_count) } : {}), note: r.note || "", planYear: r.plan_year ?? null, position: Number(r.position) || 0,
      summary: r.summary || "", finishedOn: r.finished_on || null, cover: r.cover_url || "", updatedAt: r.updated_at }),
  },
  readingPlans: {
    table: "reading_plans",
    toRow: p => ({ id: p.id, year: int(p.year), start_date: p.start, end_date: p.end, reminder_time: p.reminderTime || "09:00", catch_up_weeks: int(p.catchUpWeeks) || 0,
      daily_limit: Number(p.dailyLimit) || 12, minutes_per_page: Number(p.minutesPerPage) || 2.5, schedule: p.schedule || [], built_on: p.builtOn || null, updated_at: p.updatedAt }),
    fromRow: r => ({ id: r.id, year: Number(r.year), start: r.start_date, end: r.end_date, reminderTime: r.reminder_time || "09:00", catchUpWeeks: Number(r.catch_up_weeks) || 0,
      dailyLimit: Number(r.daily_limit) || 12, minutesPerPage: Number(r.minutes_per_page) || 2.5, schedule: r.schedule || [], builtOn: r.built_on || null, updatedAt: r.updated_at }),
  },
  readingLog: {
    table: "reading_log",
    toRow: e => ({ id: e.id, date: e.date, done: !!e.done, main: e.main || null, side: e.side || null, recap: e.recap || null, note: e.note || null, updated_at: e.updatedAt }),
    fromRow: r => ({ id: r.id, date: r.date, done: !!r.done, ...(r.main ? { main: r.main } : {}), ...(r.side ? { side: r.side } : {}), ...(r.recap ? { recap: r.recap } : {}), note: r.note || "", updatedAt: r.updated_at }),
  },
  savingsGoals: {
    table: "savings_goals",
    toRow: g => ({ id: g.id, name: g.name, target: num(g.target) ?? 0, target_date: g.targetDate || null, source_type: g.sourceType || "manual", source: g.source || null,
      start_date: g.startDate || null, starting_amount: num(g.startingAmount) ?? 0, position: int(g.position) ?? 0, done_at: g.doneAt || null, updated_at: g.updatedAt }),
    fromRow: r => ({ id: r.id, name: r.name, target: Number(r.target), targetDate: r.target_date || "", sourceType: r.source_type || "manual", source: r.source || "",
      startDate: r.start_date || "", startingAmount: Number(r.starting_amount) || 0, position: Number(r.position) || 0, doneAt: r.done_at || null, updatedAt: r.updated_at }),
  },
  billNotes: {
    table: "bill_notes",
    toRow: n => ({ id: n.id, merchant: n.merchant, status: n.status, amount: num(n.amount), checked_on: n.checkedOn || null, updated_at: n.updatedAt }),
    fromRow: r => ({ id: r.id, merchant: r.merchant, status: r.status, amount: r.amount == null ? null : Number(r.amount), checkedOn: r.checked_on || "", updatedAt: r.updated_at }),
  },
  rules: {
    table: "category_rules",
    toRow: r => ({ id: r.id, match_type: r.match, pattern: r.pattern, category: r.category, updated_at: r.updatedAt }),
    fromRow: r => ({ id: r.id, match: r.match_type, pattern: r.pattern, category: r.category, updatedAt: r.updated_at }),
  },
};
export const SYNCED_KINDS = Object.keys(TABLES);

// One row of app settings the phone server reads (see app_prefs in schema.sql)
export async function pushPrefs({ prefs, accessKey, calendarKey }) {
  // The two phone keys are only sent on purpose (Create / Make new keys / Send keys again).
  // Routine updates leave them out, so a device that doesn't have the keys can never
  // wipe or roll back the ones in the cloud.
  const row = { prefs, updated_at: new Date().toISOString() };
  if (accessKey !== undefined) row.access_key = accessKey || null;
  if (calendarKey !== undefined) row.calendar_key = calendarKey || null;
  await rest("app_prefs?on_conflict=user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([row]),
  });
}
// The phone keys saved in the cloud (made on any device), or null
export async function loadPhoneKeys() {
  const rows = await rest("app_prefs?select=access_key,calendar_key");
  const r = Array.isArray(rows) ? rows[0] : null;
  return r && r.access_key && r.calendar_key ? { accessKey: r.access_key, calendarKey: r.calendar_key } : null;
}
export const cloudUrl = () => cfg.url;

// Columns a newer app version sends but your Supabase doesn't have yet (schema.sql not
// re-run). They're left out so everything else still syncs; the app asks you to update.
export const missingColumns = new Set();
const missingColumn = e => String(e?.message || e).match(/Could not find the '(\w+)' column/)?.[1] || null;

export async function cloudUpsert(kind, items) {
  const t = TABLES[kind];
  if (!items.length) return;
  for (let i = 0; i < items.length; i += 500) {
    for (let tries = 0; ; tries++) {
      const rows = items.slice(i, i + 500).map(t.toRow).map(r => {
        for (const c of missingColumns) if (c.startsWith(t.table + ".")) delete r[c.slice(t.table.length + 1)];
        return r;
      });
      try {
        await rest(`${t.table}?on_conflict=id`, {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(rows),
        });
        break;
      } catch (e) {
        const col = missingColumn(e);
        if (!col || tries > 5 || missingColumns.has(`${t.table}.${col}`)) throw e;
        missingColumns.add(`${t.table}.${col}`);
      }
    }
  }
}

export async function cloudDelete(kind, ids) {
  const t = TABLES[kind];
  if (!ids.length) return;
  // Remember the delete first, so your other devices delete it too
  const at = new Date().toISOString();
  for (let i = 0; i < ids.length; i += 500) {
    try {
      await rest("deleted_items?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(ids.slice(i, i + 500).map(id => ({ id: `${t.table}:${id}`, table_name: t.table, item_id: String(id), deleted_at: at }))),
      });
    } catch (e) { if (!isMissingTable(e)) throw e; deletesNotShared = true; }
  }
  for (let i = 0; i < ids.length; i += 100) {
    const list = ids.slice(i, i + 100).map(id => `"${String(id).replace(/"/g, "")}"`).join(",");
    await rest(`${t.table}?id=in.(${encodeURIComponent(list)})`, { method: "DELETE" });
  }
}

// Set when Supabase doesn't have the deleted_items table yet (older schema.sql)
export let deletesNotShared = false;
export const isMissingTable = e => /does not exist|PGRST205|schema cache|404/i.test(String(e?.message || e));

// Everything deleted on any device: { table → Map(item id → when) }
export async function cloudLoadDeleted() {
  const out = {};
  try {
    for (let from = 0; ; from += 1000) {
      const rows = await rest("deleted_items?select=table_name,item_id,deleted_at&order=id", { headers: { Range: `${from}-${from + 999}`, Prefer: "" } });
      if (!Array.isArray(rows)) break;
      for (const r of rows) (out[r.table_name] ||= new Map()).set(r.item_id, r.deleted_at);
      if (rows.length < 1000) break;
    }
    deletesNotShared = false;
  } catch (e) { if (!isMissingTable(e)) throw e; deletesNotShared = true; }
  return out;
}

export async function cloudLoad(kind) {
  const t = TABLES[kind];
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await rest(`${t.table}?select=*&order=id`, { headers: { Range: `${from}-${from + 999}`, Prefer: "" } });
    if (!Array.isArray(rows)) return null;
    out.push(...rows.map(t.fromRow));
    if (rows.length < 1000) break;
  }
  return out;
}

// Newest change wins for each id. Times are compared as moments, not text: the app writes
// "…T06:42:25.123Z" and Supabase sends back "…T06:42:25.123+00:00" for the same moment.
// `deleted` (id → when it was deleted) keeps a device from uploading again something you
// deleted on another device, unless it was changed after the delete.
const when = s => Date.parse(s || "") || 0;
export function mergeById(local, remote, deleted = new Map()) {
  const byId = new Map(local.map(x => [x.id, x]));
  const toPush = [];
  const remoteIds = new Set();
  const gone = x => deleted.has(x.id) && when(x.updatedAt) <= when(deleted.get(x.id));
  for (const r of remote) {
    remoteIds.add(r.id);
    const l = byId.get(r.id);
    if (!l || when(r.updatedAt) > when(l.updatedAt)) byId.set(r.id, r);
    else if (when(l.updatedAt) > when(r.updatedAt)) toPush.push(l);
  }
  for (const l of local) {
    if (remoteIds.has(l.id)) continue;
    if (gone(l)) byId.delete(l.id); // deleted on another device
    else toPush.push(l);
  }
  return { merged: [...byId.values()], toPush };
}
