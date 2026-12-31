import { useCallback, useEffect, useRef, useState } from "react";
import { C, FONT, MONO, Button, DialogHost, useIsPhone, useMedia, APP_VERSION, resolveTheme } from "./components/ui.jsx";
import { useUpdate } from "./lib/update.js";
import { WhatsNewCard } from "./components/WhatsNew.jsx";
import { cancelledBills } from "./lib/bills.js";
import Dashboard from "./components/Dashboard.jsx";
import Transactions from "./components/Transactions.jsx";
import Budgets from "./components/Budgets.jsx";
import Debts from "./components/Debts.jsx";
import Calendar from "./components/Calendar.jsx";
import Reading from "./components/Reading.jsx";
import * as google from "./lib/google.js";
import { liveDebt } from "./lib/debtinfo.js";
import Settings from "./components/Settings.jsx";
import ImportModal from "./components/ImportModal.jsx";
import { loadData, saveData, loadSettings, saveSettings as persistSettings, newId, nowISO, pickStatementFiles, EMPTY_DATA } from "./lib/store.js";
import { merchantKey, setCustomCategoryKinds, guessCategory } from "./lib/categorize.js";
import { monthsWithData } from "./lib/report.js";
import * as cloud from "./lib/supabase.js";
import * as R from "./lib/reading.js";
import { setUsageHooks } from "./lib/ai.js";
import { cleanDebtFields } from "./lib/debtinfo.js";
import { logError, resolveErrors, openProblems } from "./lib/errors.js";

// Store-name matching improved (Chase "ORIG CO NAME:" lines, bill pay, Zelle). Re-derive
// each transaction's store name with the current rules and drop learned rules that were
// keyed on the old, too-generic names (they'd otherwise relabel unrelated payments).
const DATA_VERSION = 4;
function upgradeData(d) {
  const v = d.version || 1;
  if (v >= DATA_VERSION) return d;
  let { transactions, rules } = d;
  if (v < 2) { // better store names (Zelle, ACH, bill pay); drop rules that no longer match anything
    transactions = transactions.map(t => ({ ...t, merchant: merchantKey(t.originalDescription || t.description) }));
    const keys = new Set(transactions.map(t => t.merchant));
    rules = rules.filter(r => r.match !== "merchant" || keys.has(r.pattern));
  }
  if (v < 3) { // credits on credit cards were guessed as Income: re-check them
    const cards = new Set((d.debts || []).filter(x => x.kind === "credit_card" && x.account).map(x => x.account));
    transactions = transactions.map(t => {
      if (!cards.has(t.account) || t.amount <= 0 || t.category !== "Income") return t;
      const cat = guessCategory(t.originalDescription || t.description, t.amount, rules, "credit_card");
      return cat === "Income" ? t : { ...t, category: cat, updatedAt: new Date().toISOString() };
    });
  }
  if (v < 4) { // memberships (DashPass, Uber One…) and Uber Eats / Uber trips got their own store names
    transactions = transactions.map(t => {
      const key = merchantKey(t.originalDescription || t.description);
      if (key === t.merchant) return t;
      const n = { ...t, merchant: key, updatedAt: new Date().toISOString() };
      // Uber One / Uber Eats were guessed as Transportation (from "UBER"): re-check those only
      if (/^UBER (ONE|EATS)$|DASHPASS/.test(key) && t.category === "Transportation") n.category = guessCategory(t.originalDescription || t.description, t.amount, rules);
      return n;
    });
  }
  return { ...d, transactions, rules, version: DATA_VERSION, upgradedAt: new Date().toISOString() };
}

const TABS = ["Dashboard", "Transactions", "Budgets", "Debts", "Calendar", "Reading", "Settings"];

// Phone tab bar: Settings sits behind the gear at the top instead
const PHONE_TABS = [
  ["Dashboard", "Home", "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"],
  ["Transactions", "Spending", "M4 6h16M4 12h16M4 18h10"],
  ["Budgets", "Budgets", "M12 3a9 9 0 1 0 9 9h-9z M14 3.3A9 9 0 0 1 20.7 10H14z"],
  ["Debts", "Debts", "M3 7h18v10H3z M3 11h18 M7 15h3"],
  ["Calendar", "Calendar", "M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4"],
  ["Reading", "Reading", "M4 5a2 2 0 0 1 2-2h6v17H6a2 2 0 0 0-2 2z M20 5a2 2 0 0 0-2-2h-6v17h6a2 2 0 0 1 2 2z"],
];
// Sync from any page: shows the last sync, tap to sync now
function SyncButton({ status, onSync, compact }) {
  const signedIn = cloud.isSignedIn();
  const busy = status.text === "Syncing…";
  if (!signedIn) return <span style={{ fontSize: compact ? 11 : 12, color: C.muted }}>Local only</span>;
  const label = busy ? "Syncing…" : status.error ? (compact ? "Sync failed" : status.text) : compact ? "Sync" : status.text;
  return (
    <button onClick={() => !busy && onSync()} title={status.detail || "Tap to sync now"} aria-label="Sync now"
      style={{ display: "flex", alignItems: "center", gap: 6, background: "transparent", border: `1px solid ${status.error ? C.loss + "66" : C.border}`, borderRadius: 8,
        padding: compact ? "5px 8px" : "5px 10px", fontSize: compact ? 11 : 12, fontFamily: FONT, color: status.error ? C.loss : C.muted, cursor: busy ? "default" : "pointer", whiteSpace: "nowrap", maxWidth: compact ? 110 : 340, overflow: "hidden", textOverflow: "ellipsis" }}>
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
        style={{ flexShrink: 0, animation: busy ? "spin 0.9s linear infinite" : "none" }}>
        <path d="M21 12a9 9 0 1 1-2.6-6.4" /><path d="M21 3v6h-6" />
      </svg>
      {label}
    </button>
  );
}

const Icon = ({ d }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const thisMonth = () => new Date().toISOString().slice(0, 7);

export default function App() {
  const update = useUpdate();
  const compact = useMedia("(max-width: 1180px)"); // narrower desktop window: tighter header
  const tight = useMedia("(max-width: 980px)"); // narrower still: version number only in Settings
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [tab, setTab] = useState("Dashboard");
  const phone = useIsPhone();
  // View mode: redraw everything when it changes (Settings → View, or the device switching)
  const [theme, setTheme] = useState(() => resolveTheme());
  useEffect(() => {
    const on = () => setTheme(resolveTheme());
    window.addEventListener("ba-theme", on);
    return () => window.removeEventListener("ba-theme", on);
  }, []);
  const [problems, setProblems] = useState(() => openProblems()); // unfixed problems → red dot on Settings
  useEffect(() => {
    const on = () => setProblems(openProblems());
    window.addEventListener("ba-errors", on);
    return () => window.removeEventListener("ba-errors", on);
  }, []);
  const go = t => { setTab(t); setDrill(null); window.scrollTo(0, 0); };
  const [drill, setDrill] = useState(null); // Dashboard → Transactions "show me these"
  const [month, setMonth] = useState(thisMonth());
  const [period, setPeriod] = useState(null); // Dashboard range; null = the current month selection
  const [importFiles, setImportFiles] = useState(null);
  const [syncStatus, setSyncStatus] = useState({ text: "Local only" });
  const dataRef = useRef(null);
  const settingsRef = useRef(null);

  // ── Settings ──────────────────────────────────────────────────────────────
  const saveSettings = useCallback(async edited => {
    // Keep values the app updates on its own (sign-in, AI usage) from going stale
    const cur = settingsRef.current || {};
    const s = { ...edited, aiUsage: cur.aiUsage, supabaseRefreshToken: cur.supabaseRefreshToken, supabaseEmail: cur.supabaseEmail,
      ...Object.fromEntries(Object.entries(cur).filter(([k]) => k.startsWith("google") || k.startsWith("calendar") || k.startsWith("phone") || k === "hidePaid" || k === "autoBackup" || k === "backupFolder")) }; // saved by their own screens
    settingsRef.current = s; setSettings(s); await persistSettings(s);
    configureCloud(s);
  }, []);

  // Values the app sets on its own (Google sign-in, last sync), saved straight away
  const patchSettings = useCallback(patch => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next; setSettings(next); return persistSettings(next);
  }, []);

  // ── Google Calendar ───────────────────────────────────────────────────────
  const [gStatus, setGStatus] = useState({ state: "idle" });
  const gBusy = useRef(false);
  const syncGoogle = useCallback(async ({ quiet = false } = {}) => {
    const s = settingsRef.current, d = dataRef.current;
    if (!s?.googleRefreshToken || gBusy.current) return;
    gBusy.current = true;
    setGStatus({ state: "syncing", text: "Syncing to Google Calendar…" });
    try {
      const debts = d.debts.map(x => liveDebt(x, d.transactions));
      const r = await google.syncToGoogle({ settings: s, debts, transactions: d.transactions, kinds: s.googleKinds || {}, ignorePayers: d.paydayIgnore || [], ignoreBills: [...(d.billIgnore || []), ...cancelledBills(d.transactions, d.billNotes || [])], hidePaid: !!s.hidePaid,
        reading: { plans: d.readingPlans || [], books: d.readingBooks || [], log: d.readingLog || [] },
        onProgress: (n, total) => !quiet && setGStatus({ state: "syncing", text: `Syncing to Google Calendar… ${n}/${total}` }) });
      await patchSettings({ googleCalendarId: r.calendarId, googleSynced: r.state, googleLastSync: r.at });
      const changed = r.created + r.updated + r.removed;
      if (!r.errors.length) resolveErrors("Google Calendar"); // reconnected / working again
      setGStatus(r.errors.length
        ? { state: "error", text: `Synced with ${r.errors.length} problem${r.errors.length === 1 ? "" : "s"}: ${r.errors[0]}` }
        : { state: "ok", text: changed ? `Google Calendar updated: ${r.created} added, ${r.updated} changed, ${r.removed} removed` : "Google Calendar is up to date" });
    } catch (e) {
      logError("Google Calendar", e);
      setGStatus({ state: "error", text: e.message, expired: !!e.expired });
    } finally { gBusy.current = false; }
  }, [patchSettings]);
  // Keep Google up to date on its own: shortly after your data changes, and when the app opens
  useEffect(() => {
    if (!data || !settings?.googleRefreshToken || settings.googleAuto === false) return;
    const t = setTimeout(() => syncGoogle({ quiet: true }), 8000);
    return () => clearTimeout(t);
  }, [data, settings?.googleRefreshToken, settings?.googleAuto, settings?.googleKinds, settings?.hidePaid, syncGoogle]);

  const configureCloud = s => cloud.configure(
    { url: s.supabaseUrl, anonKey: s.supabaseAnonKey, refreshToken: s.supabaseRefreshToken, email: s.supabaseEmail },
    ({ refreshToken, email }) => {
      const next = { ...settingsRef.current, supabaseRefreshToken: refreshToken, supabaseEmail: email || settingsRef.current.supabaseEmail };
      settingsRef.current = next; setSettings(next); persistSettings(next);
      if (!refreshToken) setSyncStatus({ text: "Local only" });
    },
  );

  // ── Saving: local first, then push the changed rows to the cloud ─────────
  const commit = useCallback(async (next, ops = {}) => {
    dataRef.current = next; setData(next);
    await saveData(next);
    if (!cloud.isSignedIn()) {
      if (ops.del) queueDeletes(ops.del);
      return;
    }
    setSyncStatus({ text: "Syncing…" });
    try {
      for (const [kind, items] of Object.entries(ops.upsert || {})) await cloud.cloudUpsert(kind, items);
      for (const [kind, ids] of Object.entries(ops.del || {})) await cloud.cloudDelete(kind, ids);
      lastSync.current = Date.now();
      setSyncStatus({ text: `Synced ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` });
      resolveErrors("Sync");
    } catch (e) {
      logError("Sync", e);
      // Offline or a hiccup: it's saved on this device, and the next sync sends it
      // (newer changes always win), so nothing is lost
      if (ops.del) queueDeletes(ops.del);
      setSyncStatus({ text: "Sync failed – will retry", error: true, detail: cloud.explainError(e) });
      console.error(e);
    }
  }, []);

  // Deletes made while offline are remembered so the next sync doesn't bring them back
  function queueDeletes(del) {
    const d = dataRef.current;
    const pending = { ...(d.pendingDeletes || {}) };
    for (const [kind, ids] of Object.entries(del)) pending[kind] = [...new Set([...(pending[kind] || []), ...ids])];
    const next = { ...d, pendingDeletes: pending };
    dataRef.current = next; setData(next); saveData(next);
  }

  const lastSync = useRef(0);
  const syncNow = useCallback(async () => {
    if (!cloud.isSignedIn()) return;
    setSyncStatus({ text: "Syncing…" });
    try {
      let d = dataRef.current;
      const pending = d.pendingDeletes || {};
      for (const [kind, ids] of Object.entries(pending)) if (ids.length) await cloud.cloudDelete(kind, ids);
      const next = { ...d, pendingDeletes: {} };
      const missing = [];
      const deleted = await cloud.cloudLoadDeleted(); // what was deleted on any device
      cloud.missingColumns.clear(); // re-check each sync, in case Supabase was updated
      for (const kind of cloud.SYNCED_KINDS) {
        let remote;
        try { remote = (await cloud.cloudLoad(kind)) || []; }
        catch (e) { // a table that isn't in Supabase yet (older schema.sql): skip it, keep the rest syncing
          if (/does not exist|PGRST205|schema cache|404/i.test(e.message)) { missing.push(kind); next[kind] = d[kind] || []; continue; }
          throw e;
        }
        const { merged, toPush } = cloud.mergeById(d[kind] || [], remote.filter(r => !(pending[kind] || []).includes(r.id)), deleted[cloud.TABLES[kind].table]);
        next[kind] = merged;
        if (toPush.length) await cloud.cloudUpsert(kind, toPush);
      }
      dataRef.current = next; setData(next); await saveData(next);
      // Phone keys made on another device (e.g. on the phone): use the same ones here
      try {
        const keys = await cloud.loadPhoneKeys();
        const s = settingsRef.current || {};
        if (keys && (keys.accessKey !== s.phoneAccessKey || keys.calendarKey !== s.phoneCalendarKey))
          await patchSettings({ phoneAccessKey: keys.accessKey, phoneCalendarKey: keys.calendarKey });
      } catch { /* older Supabase without app_prefs: nothing to pick up */ }
      lastSync.current = Date.now();
      const behind = missing.length || cloud.deletesNotShared || cloud.missingColumns.size;
      setSyncStatus(behind
        ? { text: "Synced, but Supabase needs an update", error: true,
            detail: `Run the latest supabase/schema.sql again in Supabase's SQL Editor (it's safe to run again).${cloud.deletesNotShared ? " Until then, things you delete on one device come back from the other." : ""}${missing.length ? ` Not syncing yet: ${missing.join(", ")}.` : ""}${cloud.missingColumns.size ? " Until then, book covers stay on this device." : ""}` }
        : { text: `Synced ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` });
      if (behind) logError("Sync", new Error(`Supabase needs an update: schema cache / missing ${[...missing, ...cloud.missingColumns, cloud.deletesNotShared ? "deleted_items" : ""].filter(Boolean).join(", ")}`));
      else resolveErrors("Sync");
    } catch (e) {
      logError("Sync", e);
      setSyncStatus({ text: "Sync failed", error: true, detail: cloud.explainError(e) });
      console.error(e);
    }
  }, [patchSettings]);

  // Pick up what you did on your phone (e.g. reading checked off with Claude) when you
  // come back to the app: sync on focus, at most every 2 minutes
  useEffect(() => {
    // Phones: opening the app from the home screen fires "visibilitychange", not "focus",
    // and you switch devices more often, so check every 20 seconds there
    const wait = phone ? 20000 : 120000;
    const onFocus = () => { if (document.visibilityState !== "hidden" && cloud.isSignedIn() && Date.now() - lastSync.current > wait) syncNow(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const onOnline = () => cloud.isSignedIn() && syncNow(); // signal's back: send what you did offline
    window.addEventListener("online", onOnline);
    return () => { window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus); window.removeEventListener("online", onOnline); };
  }, [syncNow, phone]);

  // Read ahead (in the app, through Claude, or on another device)? Spread the rest of the
  // reading plan again so it still ends on time with fewer pages a day
  useEffect(() => {
    if (!data) return;
    const today = R.iso(new Date());
    const plans = (data.readingPlans || []).slice().sort((a, b) => a.start.localeCompare(b.start));
    const plan = plans.find(p => p.start <= today && today <= p.end) || plans.find(p => p.start > today);
    const next = R.autoRespread(plan, data.readingBooks || [], data.readingLog || [], today);
    if (next) actions.saveReading({ plans: [next] });
  }, [data?.readingLog, data?.readingBooks, data?.readingPlans]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Phone access: settings the phone server needs, kept in the cloud ──────
  // (which deposits aren't paychecks, which charges aren't bills, Hide paid, which
  //  kinds go on your phone, your time zone, extra payment, and the two access keys)
  const prefsSent = useRef("");
  const [prefsStatus, setPrefsStatus] = useState({ state: "idle" });
  const pushPrefs = useCallback(async (force = false) => {
    const s = settingsRef.current, d = dataRef.current;
    if (!s || !d || !cloud.isSignedIn()) return;
    const prefs = {
      paydayIgnore: d.paydayIgnore || [], billIgnore: d.billIgnore || [], hidePaid: !!s.hidePaid,
      kinds: { due: true, closing: true, payday: true, bill: true, reading: true, ...(s.calendarShow || {}) }, // same boxes as the Calendar tab
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York",
      extraPayment: Number(d.extraPayment ?? 100) || 0,
    };
    // keys only when sent on purpose (force), so this device can't overwrite keys made on another
    const body = force ? { prefs, accessKey: s.phoneAccessKey || null, calendarKey: s.phoneCalendarKey || null } : { prefs };
    const fp = JSON.stringify(body);
    if (!force && fp === prefsSent.current) return;
    try { await cloud.pushPrefs(body); prefsSent.current = fp; setPrefsStatus({ state: "ok" }); }
    catch (e) { setPrefsStatus({ state: "error", text: /app_prefs/.test(e.message) ? "Run the updated supabase/schema.sql in Supabase first (it adds the app_prefs table)." : e.message }); }
  }, []);
  useEffect(() => { const t = setTimeout(() => pushPrefs(), 3000); return () => clearTimeout(t); },
    [data?.paydayIgnore, data?.billIgnore, data?.extraPayment, settings?.hidePaid, settings?.calendarShow, settings?.phoneAccessKey, settings?.phoneCalendarKey, syncStatus.text, pushPrefs]);

  // ── Startup ───────────────────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      let [d, s] = await Promise.all([loadData(), loadSettings()]);
      const before = d.version;
      d = upgradeData(d);
      dataRef.current = d; settingsRef.current = s;
      if (d.version !== before) saveData(d);
      setData(d); setSettings(s);
      const months = monthsWithData(d.transactions);
      if (months.length && !months.includes(thisMonth())) setMonth(months.at(-1));
      configureCloud(s);
      setUsageHooks({
        get: () => settingsRef.current?.aiUsage,
        record: aiUsage => {
          const next = { ...settingsRef.current, aiUsage };
          settingsRef.current = next; setSettings(next); persistSettings(next);
        },
      });
      if (cloud.isSignedIn()) syncNow();
    })();
  }, []);

  // ── Actions used by the screens ──────────────────────────────────────────
  const stamp = x => ({ ...x, updatedAt: nowISO() });
  const actions = {
    // updates: { [existing transaction id]: { category?, amount? } } — e.g. transfers just
    // matched up, or loan rows that were imported earlier as the wrong account type
    addTransactions(txs, debts = [], updates = {}, meta = null) {
      const d = dataRef.current;
      // Imports are remembered (last 20) so a batch can be undone from Settings
      const importId = meta ? newId() : null;
      const retagged = [];
      const existingTx = d.transactions.map(t => {
        const u = updates[t.id];
        if (!u || Object.entries(u).every(([k, v]) => t[k] === v)) return t;
        const n = stamp({ ...t, ...u }); retagged.push(n); return n;
      });
      const newTx = txs.map(t => stamp({ ...t, id: newId(), merchant: t.merchant ?? merchantKey(t.description), ...(importId ? { importId } : {}) }));
      const imports = importId && newTx.length
        ? [{ id: importId, at: nowISO(), count: newTx.length, files: meta.filter(f => f.count > 0) }, ...(d.imports || [])].slice(0, 20)
        : d.imports || [];
      const debtList = [...d.debts];
      const changedDebts = [];
      for (const nd of debts) {
        let i = nd.account ? debtList.findIndex(x => x.account === nd.account) : -1;
        if (i < 0) i = debtList.findIndex(x => x.name.toLowerCase() === nd.name.toLowerCase());
        const { add, ...rest } = nd;
        const fields = cleanDebtFields(rest); // blanks never erase what's saved
        const merged = stamp(i >= 0 ? { ...debtList[i], ...fields } : { ...fields, id: newId() });
        if (i >= 0) debtList[i] = merged; else debtList.push(merged);
        changedDebts.push(merged);
      }
      commit({ ...d, transactions: [...existingTx, ...newTx], debts: debtList, imports }, { upsert: { transactions: [...newTx, ...retagged], debts: changedDebts } });
      const months = monthsWithData(newTx);
      if (months.length) setMonth(months.at(-1));
    },
    setCategory(ids, category, ruleKey) {
      const d = dataRef.current;
      const idSet = new Set(ids);
      const changed = [];
      const transactions = d.transactions.map(t => {
        if (!idSet.has(t.id) || (t.category === category && !t.categorySource)) return t;
        const { categorySource, ...rest } = t; // your choice replaces the bank's guess
        const n = stamp({ ...rest, category }); changed.push(n); return n;
      });
      const ops = { upsert: { transactions: changed } };
      let rules = d.rules;
      if (ruleKey) {
        const existing = rules.find(r => r.match === "merchant" && r.pattern === ruleKey);
        const rule = stamp(existing ? { ...existing, category } : { id: newId(), match: "merchant", pattern: ruleKey, category });
        rules = existing ? rules.map(r => (r.id === rule.id ? rule : r)) : [...rules, rule];
        ops.upsert.rules = [rule];
      }
      commit({ ...d, transactions, rules }, ops);
    },
    applyMerchantCategories(map) {
      const d = dataRef.current;
      const newRules = [];
      let rules = [...d.rules];
      for (const [pattern, category] of Object.entries(map)) {
        if (rules.some(r => r.match === "merchant" && r.pattern === pattern)) continue;
        const r = stamp({ id: newId(), match: "merchant", pattern, category });
        rules.push(r); newRules.push(r);
      }
      const changed = [];
      const transactions = d.transactions.map(t => {
        const cat = map[t.merchant || merchantKey(t.description)];
        if (t.category !== "Uncategorized" || !cat) return t;
        const n = stamp({ ...t, category: cat }); changed.push(n); return n;
      });
      commit({ ...d, transactions, rules }, { upsert: { transactions: changed, rules: newRules } });
      return changed.length;
    },
    addCategory(name, kind = "spending") {
      const d = dataRef.current;
      if ((d.categories || []).some(c => c.name.toLowerCase() === name.toLowerCase())) return;
      const c = stamp({ id: newId(), name, kind });
      commit({ ...d, categories: [...(d.categories || []), c] }, { upsert: { categories: [c] } });
    },
    setCategoryKind(id, kind) {
      const d = dataRef.current;
      const c = (d.categories || []).find(x => x.id === id);
      if (!c) return;
      const n = stamp({ ...c, kind });
      commit({ ...d, categories: d.categories.map(x => (x.id === id ? n : x)) }, { upsert: { categories: [n] } });
    },
    deleteCategory(id) {
      const d = dataRef.current;
      const cat = (d.categories || []).find(c => c.id === id);
      if (!cat) return;
      // Anything filed under it goes back to Uncategorized; its budget and rules are removed
      const changed = [];
      const transactions = d.transactions.map(t => {
        if (t.category !== cat.name) return t;
        const n = stamp({ ...t, category: "Uncategorized" }); changed.push(n); return n;
      });
      const goneBudgets = d.budgets.filter(b => b.category === cat.name).map(b => b.id);
      const goneRules = d.rules.filter(r => r.category === cat.name).map(r => r.id);
      commit({
        ...d, transactions,
        categories: d.categories.filter(c => c.id !== id),
        budgets: d.budgets.filter(b => !goneBudgets.includes(b.id)),
        rules: d.rules.filter(r => !goneRules.includes(r.id)),
      }, { upsert: { transactions: changed }, del: { categories: [id], budgets: goneBudgets, rules: goneRules } });
    },
    renameAccount(from, to) {
      const d = dataRef.current;
      const changed = [];
      const transactions = d.transactions.map(t => {
        if (t.account !== from) return t;
        const n = stamp({ ...t, account: to }); changed.push(n); return n;
      });
      commit({ ...d, transactions }, { upsert: { transactions: changed } });
    },
    // Rename a transaction. The bank's wording is kept (originalDescription) so
    // re-importing the same file still spots it as a duplicate.
    renameTransaction(id, text) {
      const d = dataRef.current;
      const t = d.transactions.find(x => x.id === id);
      const name = String(text || "").replace(/\s+/g, " ").trim();
      if (!t || !name || name === t.description) return;
      const original = t.originalDescription || t.description;
      const { originalDescription, ...rest } = t;
      const n = stamp(name === original ? rest : { ...rest, description: name, originalDescription: original });
      commit({ ...d, transactions: d.transactions.map(x => (x.id === id ? n : x)) }, { upsert: { transactions: [n] } });
    },
    // Deposits you said aren't paychecks (Calendar → Paydays found)
    setPaydayIgnore(list) {
      const d = dataRef.current;
      commit({ ...d, paydayIgnore: [...new Set(list)] });
    },
    // "Looks right": keep the bank's category as your own
    acceptBankGuesses(ids) {
      const d = dataRef.current, set = new Set(ids), changed = [];
      const transactions = d.transactions.map(t => {
        if (!set.has(t.id) || t.categorySource !== "bank") return t;
        const { categorySource, ...rest } = t; const n = stamp(rest); changed.push(n); return n;
      });
      if (changed.length) commit({ ...d, transactions }, { upsert: { transactions: changed } });
    },
    // Charges you said aren't recurring bills (Calendar / Dashboard)
    setBillIgnore(list) {
      const d = dataRef.current;
      commit({ ...d, billIgnore: [...new Set(list)] });
    },
    deleteTransactions(ids) {
      const d = dataRef.current, s = new Set(ids);
      commit({ ...d, transactions: d.transactions.filter(t => !s.has(t.id)) }, { del: { transactions: ids } });
    },
    setBudget(category, limit) {
      const d = dataRef.current;
      const existing = d.budgets.find(b => b.category === category);
      if (limit == null) {
        if (existing) commit({ ...d, budgets: d.budgets.filter(b => b.id !== existing.id) }, { del: { budgets: [existing.id] } });
        return;
      }
      const b = stamp(existing ? { ...existing, monthlyLimit: limit } : { id: newId(), category, monthlyLimit: limit });
      commit({ ...d, budgets: existing ? d.budgets.map(x => (x.id === b.id ? b : x)) : [...d.budgets, b] }, { upsert: { budgets: [b] } });
    },
    saveDebt(debt) {
      const d = dataRef.current;
      const item = stamp(debt.id ? debt : { ...debt, id: newId() });
      const debts = debt.id ? d.debts.map(x => (x.id === item.id ? item : x)) : [...d.debts, item];
      commit({ ...d, debts }, { upsert: { debts: [item] } });
    },
    deleteDebt(id) {
      const d = dataRef.current;
      commit({ ...d, debts: d.debts.filter(x => x.id !== id) }, { del: { debts: [id] } });
    },
    // ── Reading plan ─────────────────────────────────────────────────────
    // Save books / plans / log entries (each list replaces items with the same id)
    saveReading({ books = [], plans = [], log = [], deleteBooks = [], deletePlans = [] }) {
      const d = dataRef.current;
      const put = (list, items, gone = []) => {
        const byId = new Map((list || []).filter(x => !gone.includes(x.id)).map(x => [x.id, x]));
        for (const x of items) byId.set(x.id, x);
        return [...byId.values()];
      };
      const b = books.map(stamp), p = plans.map(stamp), l = log.map(e => stamp(e.id ? e : { ...e, id: newId() }));
      commit({ ...d, readingBooks: put(d.readingBooks, b, deleteBooks), readingPlans: put(d.readingPlans, p, deletePlans), readingLog: put(d.readingLog, l) },
        { upsert: { readingBooks: b, readingPlans: p, readingLog: l }, del: { readingBooks: deleteBooks, readingPlans: deletePlans } });
    },
    setExtraPayment(v) {
      const d = dataRef.current;
      commit({ ...d, extraPayment: v });
    },
    // Saved AI answers (local only, never synced) so the same question isn't paid for twice
    saveAiCache(update) {
      const d = dataRef.current;
      const cache = update({ coach: {}, docs: {}, askedMerchants: [], ...(d.aiCache || {}) });
      const trim = (obj, max) => Object.fromEntries(Object.entries(obj).sort((a, b) => (b[1].at || "").localeCompare(a[1].at || "")).slice(0, max));
      commit({ ...d, aiCache: { ...cache, coach: trim(cache.coach, 40), docs: trim(cache.docs, 150), askedMerchants: cache.askedMerchants.slice(-3000) } });
    },
    // ── Savings goals & bill notes ───────────────────────────────────────
    saveGoal(goal) {
      const d = dataRef.current;
      const item = stamp(goal.id ? goal : { ...goal, id: newId(), position: (d.savingsGoals || []).length });
      const list = d.savingsGoals || [];
      commit({ ...d, savingsGoals: goal.id ? list.map(x => (x.id === item.id ? item : x)) : [...list, item] }, { upsert: { savingsGoals: [item] } });
    },
    deleteGoal(id) {
      const d = dataRef.current;
      commit({ ...d, savingsGoals: (d.savingsGoals || []).filter(x => x.id !== id) }, { del: { savingsGoals: [id] } });
    },
    saveBillNote(note) {
      const d = dataRef.current;
      const item = stamp(note);
      commit({ ...d, billNotes: [...(d.billNotes || []).filter(x => x.id !== item.id), item] }, { upsert: { billNotes: [item] } });
    },
    // Restore = go back to exactly what the backup had, on every device: its items get a
    // fresh timestamp (so they win the next sync) and anything added since is deleted.
    replaceAll(imported) {
      const d = dataRef.current;
      const now = new Date().toISOString();
      const next = { ...EMPTY_DATA, ...imported, pendingDeletes: {} };
      for (const k of cloud.SYNCED_KINDS) next[k] = (next[k] || []).map(x => ({ ...x, updatedAt: now }));
      const del = Object.fromEntries(cloud.SYNCED_KINDS.map(k => { const keep = new Set(next[k].map(x => x.id)); return [k, (d[k] || []).filter(x => !keep.has(x.id)).map(x => x.id)]; }));
      commit(next, { upsert: Object.fromEntries(cloud.SYNCED_KINDS.map(k => [k, next[k]])), del });
    },
    clearAll() {
      const d = dataRef.current;
      commit({ ...EMPTY_DATA }, { del: Object.fromEntries(cloud.SYNCED_KINDS.map(k => [k, (d[k] || []).map(x => x.id)])) });
    },
  };

  const startImport = async () => {
    const files = await pickStatementFiles();
    if (files?.length) setImportFiles(files);
  };

  if (!data || !settings) return <div style={{ background: C.bg, minHeight: "100vh" }} />;
  setCustomCategoryKinds(data.categories); // which of your categories are saving / income

  return (
    <div key={theme} style={{ background: C.bg, color: C.text, fontFamily: FONT, minHeight: "100vh" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;600;700&display=swap');
        select option { background: ${C.panel}; }
        input[type=number]::-webkit-inner-spin-button { opacity: .4; }
        ::-webkit-scrollbar { width: 10px; height: 10px; } ::-webkit-scrollbar-thumb { background: ${C.border}; border-radius: 5px; }
        .desc-cell .desc-pencil { opacity: 0; } .desc-cell:hover .desc-pencil { opacity: 1; }
        .drill-row { border-radius: 6px; } .drill-row:hover { background: #ffffff0a; outline: 1px solid ${C.accent}44; }
        code { background: ${C.bg}; padding: 1px 5px; border-radius: 4px; color: ${C.text}; }
      `}</style>
      {phone ? (
        <header className="no-wrap" style={{ display: "flex", alignItems: "center", gap: 10, padding: "calc(10px + env(safe-area-inset-top)) 14px 10px", borderBottom: `1px solid ${C.border}`,
          // iPhone draws white status-bar text over the app: in Light mode keep a dark strip behind the clock
          background: theme === "light" ? `linear-gradient(to bottom, #0f172a env(safe-area-inset-top), ${C.panel} env(safe-area-inset-top))` : C.panel, position: "sticky", top: 0, zIndex: 10 }}>
          <div style={{ fontWeight: 800, fontSize: 16 }}><span style={{ color: C.accent }}>●</span> {tab === "Dashboard" ? "Budget Assistant" : tab}</div>
          <div style={{ flex: 1 }} />
          <SyncButton status={syncStatus} onSync={syncNow} compact />
          <Button small kind="primary" onClick={startImport} title="Import statements">↑ Import</Button>
          <button aria-label="Settings" onClick={() => go("Settings")} style={{ position: "relative", background: "none", border: "none", color: tab === "Settings" ? C.accent : C.muted, padding: 4, width: 32, height: 32 }}>
            {problems > 0 && <span style={{ position: "absolute", marginLeft: 14, marginTop: -4, width: 8, height: 8, borderRadius: 4, background: C.loss }} />}
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
          </button>
        </header>
      ) : (
      <header style={{ display: "flex", alignItems: "center", gap: compact ? 10 : 18, padding: compact ? "12px 16px" : "14px 24px", borderBottom: `1px solid ${C.border}`, background: C.panel, position: "sticky", top: 0, zIndex: 10 }}>
        <div style={{ fontWeight: 800, fontSize: 16, letterSpacing: 0.2, display: "flex", alignItems: "baseline", gap: 6, whiteSpace: "nowrap", flexShrink: 0 }}>
          <span><span style={{ color: C.accent }}>●</span> Budget Assistant</span>
          {!tight && <span title="Version of the app that's open" style={{ fontSize: 10, fontWeight: 600, color: C.muted, fontFamily: MONO }}>v{APP_VERSION}</span>}
          {update.state === "ready" && <Button small kind="primary" style={{ marginLeft: 6 }} title="Installs the new version and reopens the app. Your data isn't touched." onClick={update.install}>Update {update.version} ready · Restart</Button>}
        </div>
        <nav style={{ display: "flex", gap: compact ? 0 : 4, minWidth: 0, overflowX: "auto", scrollbarWidth: "none" }}>
          {TABS.map(t => (
            <button key={t} onClick={() => go(t)}
              style={{ background: tab === t ? C.accentDim : "transparent", color: tab === t ? C.accent : C.muted, border: "none", borderRadius: 8, padding: compact ? "7px 8px" : "7px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap", flexShrink: 0 }}>
              {t}{t === "Settings" && problems > 0 && <span title="Something needs fixing: see Problems & fixes" style={{ display: "inline-block", width: 7, height: 7, borderRadius: 4, background: C.loss, marginLeft: 5, verticalAlign: "middle" }} />}
            </button>
          ))}
        </nav>
        <div style={{ flex: 1 }} />
        <SyncButton status={syncStatus} onSync={syncNow} compact={compact} />
        <Button kind="primary" onClick={startImport} title="Import statements" style={{ whiteSpace: "nowrap", flexShrink: 0 }}>{compact ? "↑ Import" : "↑ Import statements"}</Button>
      </header>
      )}
      {phone && (
        <nav className="tabbar no-wrap">
          {PHONE_TABS.map(([t, label, d]) => (
            <button key={t} className={tab === t ? "on" : ""} onClick={() => go(t)}><Icon d={d} />{label}</button>
          ))}
        </nav>
      )}

      <main className="app-main" style={{ padding: 24, maxWidth: 1400, margin: "0 auto" }}>
        {tab === "Dashboard" && <Dashboard data={data} settings={settings} actions={actions} sel={period || { key: "month", ym: month }} setSel={setPeriod} setMonth={setMonth} onImport={startImport} goToDebts={() => setTab("Debts")} goToCalendar={() => setTab("Calendar")} goToReading={() => setTab("Reading")}
          onDrill={d => { setDrill({ ...d, at: Date.now() }); setTab("Transactions"); window.scrollTo({ top: 0 }); }} />}
        {tab === "Transactions" && <Transactions data={data} settings={settings} actions={actions} onImport={startImport}
          drill={drill} clearDrill={() => setDrill(null)} backToDashboard={() => { setDrill(null); setTab("Dashboard"); }} />}
        {tab === "Budgets" && <Budgets data={data} month={month} actions={actions} />}
        {tab === "Debts" && <Debts data={data} month={month} actions={actions} />}
        {tab === "Reading" && <Reading data={data} actions={actions} />}
        {tab === "Calendar" && <Calendar data={data} actions={actions} settings={settings} patchSettings={patchSettings} goToDebts={() => setTab("Debts")} goToReading={() => setTab("Reading")}
          google={<GoogleBadge settings={settings} status={gStatus} onSync={() => syncGoogle()} onSetup={() => setTab("Settings")} />}
          onDrill={d => { setDrill({ ...d, at: Date.now() }); setTab("Transactions"); window.scrollTo({ top: 0 }); }} />}
        {tab === "Settings" && <Settings settings={settings} saveSettings={saveSettings} data={data} actions={actions} syncStatus={syncStatus} syncNow={syncNow}
          google={{ status: gStatus, sync: () => syncGoogle(), patch: patchSettings }}
          phone={{ status: prefsStatus, push: () => pushPrefs(true), patch: patchSettings }} />}
      </main>

      <DialogHost />
      <WhatsNewCard />
      {importFiles && (
        <ImportModal files={importFiles} existing={data.transactions} debts={data.debts} rules={data.rules} settings={settings}
          aiCache={data.aiCache} onCacheDoc={(hash, result) => actions.saveAiCache(c => ({ ...c, docs: { ...c.docs, [hash]: { result, at: new Date().toISOString() } } }))}
          onClose={() => setImportFiles(null)}
          onImport={(txs, debts, updates, meta) => { actions.addTransactions(txs, debts, updates, meta); setImportFiles(null); setTab("Dashboard"); }} />
      )}
    </div>
  );
}

// Small "synced with Google" line on the Calendar tab
function GoogleBadge({ settings, status, onSync, onSetup }) {
  if (!settings.googleRefreshToken) return <Button small onClick={onSetup}>Show on my phone (Google Calendar) →</Button>;
  const ago = settings.googleLastSync ? timeAgo(settings.googleLastSync) : "never";
  const color = status.state === "error" ? C.loss : C.muted;
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color }}>
      {status.state === "syncing" || status.state === "error" ? status.text : `Google Calendar · synced ${ago}`}
      <Button small onClick={status.expired ? onSetup : onSync} disabled={status.state === "syncing"}>{status.expired ? "Reconnect" : "Sync now"}</Button>
    </span>
  );
}
function timeAgo(isoStr) {
  const m = Math.round((Date.now() - new Date(isoStr)) / 60000);
  if (m < 1) return "just now"; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
