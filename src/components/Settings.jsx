import { useEffect, useState } from "react";
import { useUpdate, updateText, CAN_UPDATE } from "../lib/update.js";
import { RELEASES } from "../lib/whatsnew.js";
import { makeCodes, hashCode, CODE_COUNT } from "../lib/recovery.js";
import { C, MONO, Card, Button, Field, inputStyle, ask, tell, APP_VERSION, THEMES, themeChoice, setThemeChoice, resolveTheme } from "./ui.jsx";
import { DEFAULT_MODEL, LIGHT_MODEL, DEFAULT_MONTHLY_LIMIT, usageThisMonth } from "../lib/ai.js";
import * as cloud from "../lib/supabase.js";
import { IS_ELECTRON, saveTextFile, openTextFile } from "../lib/store.js";
import { categoryList, categoryColor, CATEGORY_KINDS } from "../lib/categorize.js";
import { BANKS, splitAccount, joinAccount } from "../lib/accounts.js";
import { NewCategory } from "./Transactions.jsx";
import { mirroredDuplicates } from "../lib/cleanup.js";
import * as gcal from "../lib/google.js";
import serverCode from "../../supabase/functions/budget/index.ts?raw";
import setupSql from "../../supabase/schema.sql?raw";
const SERVER_VERSION = (serverCode.match(/VERSION = "([\d.]+)"/) || [])[1] || "";
import { IS_ELECTRON as DESKTOP } from "../lib/store.js";
import { logError, readErrors, clearErrors, openProblems, resolveErrors, markFixed } from "../lib/errors.js";

export default function Settings({ settings, saveSettings, data, actions, syncStatus, syncNow, google, phone }) {
  const [local, setLocal] = useState(settings);
  const [email, setEmail] = useState(settings.supabaseEmail || "");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const [pwOpen, setPwOpen] = useState(false);
  const [newsOpen, setNewsOpen] = useState(false);
  const [newCat, setNewCat] = useState(false);
  const set = (k, v) => setLocal(s => ({ ...s, [k]: v }));
  const dirty = ["anthropicKey", "model", "lightModel", "aiMonthlyLimit", "supabaseUrl", "supabaseAnonKey"].some(k => String(local[k] ?? "") !== String(settings[k] ?? ""));

  const auth = async (mode, em = email, pw = password) => {
    setAuthMsg("");
    try {
      if (dirty) await saveSettings(local);
      if (mode === "in") { await cloud.signIn(em, pw); resolveErrors("Sign in"); setPwOpen(false); setAuthMsg("Signed in. Syncing…"); await syncNow(); setAuthMsg("Signed in."); }
      else {
        const r = await cloud.signUp(email, password);
        setAuthMsg(r.confirmed ? "Account created and signed in." : "Account created. Check your email to confirm it, then sign in here.");
        if (r.confirmed) await syncNow();
      }
      setPassword("");
    } catch (e) { logError("Sign in", e); setAuthMsg(e.message); }
  };

  const backup = () => saveTextFile(`budget-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
  const restore = async () => {
    const text = await openTextFile();
    if (!text) return;
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.transactions)) throw new Error("That isn't a Budget Assistant backup.");
      if (await ask(`Replace your current data with this backup (${parsed.transactions.length} transactions)?`, { ok: "Replace", danger: true })) actions.replaceAll(parsed);
    } catch (e) { tell(e.message); }
  };

  const SECTIONS = ["view", "problems", "claude", "sync", "phone", "accounts", "imports", "categories", "data", "google"];
  const [fold, setFold] = useState(0); // bumping it redraws the sections after Open all / Close all
  const setAll = open => { try { SECTIONS.forEach(k => localStorage.setItem(`ba_open_${k}`, open ? "1" : "0")); } catch {} setFold(f => f + 1); };

  return (
    <div key={fold} style={{ display: "grid", gap: 16, maxWidth: 760 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: C.muted }}>
        <span style={{ flex: 1 }}>Budget Assistant <b style={{ color: C.text, fontFamily: MONO }}>{APP_VERSION}</b> · {IS_ELECTRON ? "desktop app" : "phone / web app"}</span>
        <Button small kind="ghost" style={{ color: C.accent }} onClick={() => setNewsOpen(o => !o)}>What's new</Button>
        <Button small kind="ghost" onClick={() => setAll(true)}>Open all</Button>
        <Button small kind="ghost" onClick={() => setAll(false)}>Close all</Button>
      </div>
      {CAN_UPDATE && <UpdateRow />}
      {newsOpen && <ReleaseList onClose={() => setNewsOpen(false)} />}
      <ViewCard />
      <ProblemsCard />
      <Card collapse="claude" title="Claude (reads PDFs & receipts, AI suggestions)">
        <div style={{ display: "grid", gap: 12 }}>
          <Field label="Claude API key" hint="From console.anthropic.com → API Keys. Stored only on this computer.">
            <input type="password" style={inputStyle} value={local.anthropicKey} onChange={e => set("anthropicKey", e.target.value)} placeholder="sk-ant-…" />
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Model for reading statements" hint={`Blank = ${DEFAULT_MODEL}. Accuracy matters most here.`}>
              <input style={inputStyle} value={local.model} onChange={e => set("model", e.target.value)} placeholder={DEFAULT_MODEL} />
            </Field>
            <Field label="Model for small jobs" hint={`Categorizing and the coach. Blank = ${LIGHT_MODEL}, which is cheaper and plenty for these.`}>
              <input style={inputStyle} value={local.lightModel} onChange={e => set("lightModel", e.target.value)} placeholder={LIGHT_MODEL} />
            </Field>
          </div>
          <Field label="Monthly AI request limit" hint="The app stops making AI requests after this many in a calendar month. 0 = no limit.">
            <input type="number" min="0" step="5" style={{ ...inputStyle, width: 140 }} value={local.aiMonthlyLimit ?? DEFAULT_MONTHLY_LIMIT}
              onChange={e => set("aiMonthlyLimit", Math.max(0, parseInt(e.target.value || "0", 10)))} />
          </Field>
          <UsageLine usage={usageThisMonth(settings.aiUsage)} limit={Number(settings.aiMonthlyLimit ?? DEFAULT_MONTHLY_LIMIT)} />
          {dirty && <div><Button kind="primary" onClick={() => saveSettings(local)}>Save</Button></div>}
          <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
            Ways this app avoids paying twice: PDFs only go to Claude after you click "Read with Claude", and a file it has read before is reused for free.
            The AI coach's answer is saved and only refreshes when your numbers change. AI-categorize sends store names only, all in one request, and never re-sends a store.
            CSV imports, reports, budgets and the debt planner never use AI.
          </div>
        </div>
      </Card>

      {google && <GoogleCard settings={settings} google={google} />}

      <Card collapse="sync" title="Cloud sync (Supabase)" right={<span style={{ fontSize: 12, color: syncStatus.error ? C.loss : C.muted }}>{syncStatus.text}</span>}>
        <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.6, marginBottom: 14 }}>
          Your data always stays on this computer. Turning on sync also keeps a copy in your own Supabase project,
          which is what lets Claude on your iPhone and Apple Watch see it later.
          Use a <b style={{ color: C.text }}>new</b> Supabase project (not the Trading Journal one). In it: <b style={{ color: C.text }}>SQL Editor</b> → paste and run <code>supabase/schema.sql</code>;
          <b style={{ color: C.text }}> Authentication → Sign In / Providers → Email</b> → turn off "Confirm email" (so Create account works right away).
        </div>
        <div style={{ display: "grid", gap: 12 }}>
          <Field label="Project URL" hint="Supabase → Project Settings → Data API (or API) → Project URL, like https://abcd1234.supabase.co">
            <input style={inputStyle} value={local.supabaseUrl} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => set("supabaseUrl", e.target.value)}
              onBlur={e => { const v = cloud.projectUrl(e.target.value); if (v !== e.target.value) set("supabaseUrl", v); }}
              placeholder="https://xxxx.supabase.co (or just the xxxx part)" />
          </Field>
          <Field label="Publishable key (or anon key)" hint="Project Settings → API Keys → the Publishable key (sb_publishable_…), or the legacy 'anon public' key. Never the secret / service_role key.">
            <input style={{ ...inputStyle, fontFamily: MONO }} autoCapitalize="none" autoCorrect="off" spellCheck={false} value={local.supabaseAnonKey} onChange={e => set("supabaseAnonKey", e.target.value)} />
          </Field>
          {dirty && <div><Button kind="primary" onClick={() => saveSettings(local)}>Save</Button></div>}

          <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 14 }}>
            {cloud.isSignedIn() ? (
              <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13 }}>
                <span style={{ flex: 1 }}>Signed in as <b>{cloud.signedInEmail()}</b></span>
                <Button onClick={syncNow}>Sync now</Button>
                <Button kind="ghost" onClick={() => setPwOpen(o => !o)}>Change password</Button>
                <Button kind="ghost" onClick={() => { cloud.signOut(); setAuthMsg("Signed out. Data stays on this computer."); }}>Sign out</Button>
              </div>
            ) : (
              // A real <form> with username/current-password, so iPhone Passwords (and other password
              // managers) offer to save the password and fill it in next time
              <form onSubmit={e => { e.preventDefault(); if (email && password && local.supabaseUrl && local.supabaseAnonKey) auth("in"); }}
                style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto auto", gap: 10, alignItems: "end" }}>
                <Field label="Email"><input style={inputStyle} type="email" name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} /></Field>
                <Field label="Password"><input type="password" name="password" autoComplete="current-password" style={inputStyle} value={password} onChange={e => setPassword(e.target.value)} /></Field>
                <Button type="submit" kind="primary" disabled={!email || !password || !local.supabaseUrl || !local.supabaseAnonKey}>Sign in</Button>
                <Button disabled={!email || password.length < 6 || !local.supabaseUrl || !local.supabaseAnonKey} onClick={() => auth("up")}>Create account</Button>
              </form>
            )}
            {!cloud.isSignedIn() && <Button small kind="ghost" style={{ marginTop: 8, color: C.accent, padding: 0 }} onClick={() => setPwOpen(o => !o)}>Forgot password?</Button>}
            {pwOpen && <PasswordBox signedIn={cloud.isSignedIn()} email={cloud.isSignedIn() ? cloud.signedInEmail() : email}
              url={local.supabaseUrl} anonKey={local.supabaseAnonKey}
              onRecovered={(em, pw) => { setEmail(em); auth("in", em, pw); }} onDone={() => setPwOpen(false)} />}
            {cloud.isSignedIn() && <RecoveryCodes />}
            {authMsg && <div style={{ fontSize: 12, marginTop: 10, color: C.muted }}>{authMsg}</div>}
            {syncStatus.error && syncStatus.detail && (
              <div style={{ fontSize: 12, marginTop: 10, color: C.loss, background: C.lossDim, borderRadius: 8, padding: "10px 12px", whiteSpace: "pre-wrap", wordBreak: "break-word", userSelect: "text" }}>
                {syncStatus.detail}
              </div>
            )}
          </div>
        </div>
      </Card>

      {phone && <PhoneCard settings={settings} phone={phone} />}
      <Accounts data={data} actions={actions} />
      <RecentImports data={data} actions={actions} />

      <Card collapse="categories" title="Your categories" right={<Button small onClick={() => setNewCat(true)}>+ New category</Button>}>
        {(data.categories || []).length === 0 ? (
          <div style={{ fontSize: 13, color: C.muted }}>No custom categories yet. Add one here, or pick "+ New category…" from any transaction's category list.</div>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {[...data.categories].sort((a, b) => a.name.localeCompare(b.name)).map(c => {
              const used = data.transactions.filter(t => t.category === c.name).length;
              return (
                <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
                  <span style={{ color: categoryColor(c.name) }}>●</span>
                  <span style={{ flex: 1 }}>{c.name} <span style={{ color: C.muted }}>· {used} transaction{used === 1 ? "" : "s"}</span></span>
                  <select value={c.kind || "spending"} onChange={e => actions.setCategoryKind(c.id, e.target.value)} style={{ ...inputStyle, width: 170, padding: "4px 8px" }} title="How this category counts in your totals">
                    {CATEGORY_KINDS.map(([v, l]) => <option key={v} value={v}>Counts as {l.toLowerCase()}</option>)}
                  </select>
                  <Button small kind="ghost" onClick={async () => {
                    if (await ask(`Delete "${c.name}"?${used ? ` Its ${used} transaction${used === 1 ? "" : "s"} will go back to Uncategorized.` : ""}`, { ok: "Delete", danger: true })) actions.deleteCategory(c.id);
                  }}>Delete</Button>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      {newCat && <NewCategory existing={categoryList(data.categories)} onClose={() => setNewCat(false)} onSave={(n, k) => { actions.addCategory(n, k); setNewCat(false); }} />}

      <Card collapse="data" title="Your data">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Button onClick={backup}>Export backup</Button>
          <Button onClick={restore}>Restore from backup</Button>
          {IS_ELECTRON && <Button onClick={() => window.electronAPI.openDataFolder()}>Open data folder</Button>}
          <div style={{ flex: 1 }} />
          <Button kind="danger" onClick={async () => {
            if (await ask("Delete ALL transactions, budgets and debts from this computer (and the cloud, if signed in)? This can't be undone. Export a backup first if unsure.", { ok: "Delete everything", danger: true })) actions.clearAll();
          }}>Delete all data</Button>
        </div>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 10 }}>
          {data.transactions.length} transactions · {data.budgets.length} budgets · {data.debts.length} debts · {data.rules.length} learned category rules
        </div>
        {IS_ELECTRON && window.electronAPI?.restorePointsList && <RestorePoints onRestore={actions.replaceAll} />}
        {IS_ELECTRON && window.electronAPI?.backupStatus && <AutoBackups settings={settings} patchSettings={phone.patch} onRestore={actions.replaceAll} />}
      </Card>
    </div>
  );
}

// Rename an account everywhere (e.g. "chase" → "Chase Checking ...1234")
function Accounts({ data, actions }) {
  const counts = {};
  for (const t of data.transactions) if (t.account) counts[t.account] = (counts[t.account] || 0) + 1;
  const accounts = Object.keys(counts).sort();
  const [editing, setEditing] = useState(null); // { from, bank, nickname }
  if (accounts.length === 0) return null;
  const to = editing ? joinAccount(editing.bank, editing.nickname) : "";
  const merging = editing && to !== editing.from && accounts.includes(to);
  const mirrored = mirroredDuplicates(data.transactions);
  const fixMirrored = async a => {
    const ids = mirrored[a];
    if (await ask(`"${a}" has ${ids.length} transaction${ids.length === 1 ? "" : "s"} listed twice: once as money in and once as money out (from importing the file before and after "flip signs"). Remove the older copy of each?`, { ok: `Remove ${ids.length}`, danger: true })) actions.deleteTransactions(ids);
  };
  const deleteAccount = async a => {
    if (await ask(`Delete all ${counts[a]} transactions in "${a}"? Debts and budgets stay. You can import the file again afterwards.`, { ok: "Delete", danger: true }))
      actions.deleteTransactions(data.transactions.filter(t => t.account === a).map(t => t.id));
  };
  return (
    <Card collapse="accounts" title="Your accounts">
      <div style={{ display: "grid", gap: 8 }}>
        {accounts.map(a => editing?.from === a ? (
          <div key={a} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <select style={{ ...inputStyle, width: 170 }} value={BANKS.includes(editing.bank) ? editing.bank : "__other__"}
              onChange={e => setEditing({ ...editing, bank: e.target.value === "__other__" ? "" : e.target.value })}>
              {[...BANKS].sort().map(b => <option key={b}>{b}</option>)}
              <option value="__other__">Other…</option>
            </select>
            {!BANKS.includes(editing.bank) && <input style={{ ...inputStyle, width: 150 }} placeholder="Bank name" value={editing.bank} onChange={e => setEditing({ ...editing, bank: e.target.value })} />}
            <input style={{ ...inputStyle, width: 200 }} placeholder="e.g. Checking ...1234" value={editing.nickname} onChange={e => setEditing({ ...editing, nickname: e.target.value })} />
            <Button small kind="primary" disabled={!to} onClick={async () => {
              if (to !== a && (!merging || await ask(`"${to}" already exists. Combine "${a}" into it?`, { ok: "Combine" }))) actions.renameAccount(a, to);
              setEditing(null);
            }}>{merging ? "Combine" : "Save"}</Button>
            <Button small kind="ghost" onClick={() => setEditing(null)}>Cancel</Button>
          </div>
        ) : (
          <div key={a} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
            <span style={{ flex: 1 }}>{a} <span style={{ color: C.muted }}>· {counts[a]} transactions</span></span>
            {mirrored[a] && <Button small onClick={() => fixMirrored(a)}>Fix {mirrored[a].length} doubled</Button>}
            <Button small kind="ghost" onClick={() => setEditing({ from: a, ...splitAccount(a) })}>Rename</Button>
            <Button small kind="ghost" onClick={() => deleteAccount(a)}>Delete</Button>
          </div>
        ))}
      </div>
    </Card>
  );
}

// Undo a whole import (only imports made from version 0.2.6 on are remembered)
function RecentImports({ data, actions }) {
  const live = new Map();
  for (const t of data.transactions) if (t.importId) live.set(t.importId, (live.get(t.importId) || 0) + 1);
  const list = (data.imports || []).filter(i => live.has(i.id));
  if (list.length === 0) return null;
  const undo = async imp => {
    const n = live.get(imp.id);
    if (await ask(`Undo this import? This removes the ${n} transaction${n === 1 ? "" : "s"} it added. Corrections it made to earlier transactions and debt details stay.`, { ok: "Undo import", danger: true }))
      actions.deleteTransactions(data.transactions.filter(t => t.importId === imp.id).map(t => t.id));
  };
  return (
    <Card collapse="imports" title="Recent imports">
      <div style={{ display: "grid", gap: 8 }}>
        {list.map(imp => (
          <div key={imp.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
            <span style={{ flex: 1 }}>
              {new Date(imp.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              {" · "}{(imp.files || []).map(f => f.account || f.file).filter((x, i, arr) => arr.indexOf(x) === i).join(", ")}
              <span style={{ color: C.muted }}> · {live.get(imp.id)} transactions</span>
            </span>
            <Button small kind="ghost" onClick={() => undo(imp)}>Undo</Button>
          </div>
        ))}
      </div>
    </Card>
  );
}

function UsageLine({ usage, limit }) {
  const pct = limit > 0 ? Math.min(100, (usage.calls / limit) * 100) : 0;
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 12px", fontSize: 13 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: limit > 0 ? 6 : 0 }}>
        <span>This month: <b>{usage.calls}</b>{limit > 0 ? ` of ${limit}` : ""} AI requests</span>
        <span style={{ color: C.muted, fontSize: 12 }}>{usage.inputTokens.toLocaleString()} tokens in · {usage.outputTokens.toLocaleString()} out</span>
      </div>
      {limit > 0 && <div style={{ height: 5, background: C.panel2, borderRadius: 3 }}><div style={{ width: `${pct}%`, height: "100%", borderRadius: 3, background: pct >= 100 ? C.loss : pct >= 80 ? C.yellow : C.accent }} /></div>}
      <div style={{ fontSize: 11, color: C.muted, marginTop: 6 }}>For the exact dollar cost, see console.anthropic.com → Usage.</div>
    </div>
  );
}

// Google Calendar: your money dates on your iPhone
function GoogleCard({ settings, google }) {
  const [id, setId] = useState(settings.googleClientId || "");
  const [secret, setSecret] = useState(settings.googleClientSecret || "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState(!settings.googleClientId);
  const connected = !!settings.googleRefreshToken;
  const kinds = settings.googleKinds || {};
  const connect = async () => {
    setMsg(""); setBusy(true);
    try {
      await google.patch({ googleClientId: id.trim(), googleClientSecret: secret.trim() });
      setMsg("A Google sign-in page opened in your browser. Choose your account and allow access.");
      const refresh = await gcal.signIn({ ...settings, googleClientId: id.trim(), googleClientSecret: secret.trim() });
      await google.patch({ googleRefreshToken: refresh });
      resolveErrors("Google Calendar");
      setMsg("Connected. Adding your dates to Google Calendar…");
      await google.sync();
      setMsg("");
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  const disconnect = async () => {
    if (!await ask("Disconnect Google Calendar? The app will stop updating it.", { ok: "Disconnect" })) return;
    const removeCal = await ask("Also delete the \"Budget Assistant\" calendar (and its events) from your Google account? Your other calendars aren't touched.", { ok: "Delete it", cancel: "Keep it", danger: true });
    if (removeCal) { try { await gcal.deleteCalendar(settings); } catch (e) { tell(e.message); } }
    gcal.forgetToken();
    await google.patch({ googleRefreshToken: "", googleSynced: {}, googleLastSync: null, ...(removeCal ? { googleCalendarId: "" } : {}) });
  };
  const KIND_LABELS = { due: "Due dates (with paid / not paid)", closing: "Card statement closing dates", payday: "Paydays", bill: "Recurring bills", reading: "Reading plan (9 AM reminder)" };
  const st = google.status;
  if (!DESKTOP) return (
    <Card collapse="google" title="Google Calendar">
      <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
        Google Calendar sync runs from the app on your PC. Anything you change here, like checking off a day of reading, reaches your phone's calendar the next time the PC app syncs.
        The calendar link you add from your Supabase phone server updates on its own, even with the PC off.
      </div>
    </Card>
  );
  return (
    <Card collapse="google" title="Google Calendar (shows on your iPhone)" right={connected
      ? <span style={{ fontSize: 12, color: st.state === "error" ? C.loss : C.accent }}>{st.state === "syncing" || st.state === "error" ? st.text : "Connected"}</span>
      : <span style={{ fontSize: 12, color: C.muted }}>Not connected</span>}>
      {!DESKTOP && <div style={{ fontSize: 13, color: C.yellow, marginBottom: 12 }}>Google Calendar sync works in the installed desktop app.</div>}
      <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.6, marginBottom: 12 }}>
        Adds a separate <b style={{ color: C.text }}>Budget Assistant</b> calendar to your Google account with your due dates, statement dates, paydays and bills.
        Due dates turn ✅ when your imported payments show they're paid, and unpaid ones remind you 3 days and 1 day before.
        The app can only see and change the calendar it creates, not your other calendars.
      </div>
      {connected ? (
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            {Object.entries(KIND_LABELS).map(([k, label]) => (
              <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, cursor: "pointer" }}>
                <input type="checkbox" checked={kinds[k] !== false} onChange={e => google.patch({ googleKinds: { ...kinds, [k]: e.target.checked } })} /> {label}
              </label>
            ))}
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, cursor: "pointer" }}>
              <input type="checkbox" checked={settings.googleAuto !== false} onChange={e => google.patch({ googleAuto: e.target.checked })} /> Update automatically after imports and changes
            </label>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <Button kind="primary" onClick={google.sync} disabled={st.state === "syncing"}>{st.state === "syncing" ? "Syncing…" : "Sync now"}</Button>
            {st.expired && <Button onClick={connect} disabled={busy}>Reconnect</Button>}
            <Button kind="ghost" onClick={disconnect}>Disconnect</Button>
            <span style={{ fontSize: 12, color: st.state === "error" ? C.loss : C.muted }}>
              {st.state === "ok" ? st.text : settings.googleLastSync ? `Last synced ${new Date(settings.googleLastSync).toLocaleString()}` : ""}
            </span>
          </div>
          <div style={{ fontSize: 12, color: C.muted }}>On your iPhone: Settings → Calendar → Accounts → add your Google account (Calendars on). Then in the Calendar app → Calendars, make sure "Budget Assistant" is ticked.</div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          <Button small kind="ghost" style={{ justifySelf: "start", color: C.accent }} onClick={() => setSteps(!steps)}>{steps ? "Hide" : "Show"} one-time setup steps (about 10 minutes)</Button>
          {steps && <GoogleSteps />}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Client ID" hint="Ends in .apps.googleusercontent.com"><input style={inputStyle} value={id} onChange={e => setId(e.target.value)} placeholder="1234-abc.apps.googleusercontent.com" /></Field>
            <Field label="Client secret" hint="Starts with GOCSPX-. Stored only on this computer."><input style={inputStyle} type="password" value={secret} onChange={e => setSecret(e.target.value)} placeholder="GOCSPX-…" /></Field>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <Button kind="primary" onClick={connect} disabled={busy || !id.trim() || !DESKTOP}>{busy ? "Waiting for Google…" : "Connect Google Calendar"}</Button>
          </div>
        </div>
      )}
      {msg && <div style={{ fontSize: 13, marginTop: 10, color: /fail|declin|error|expired|couldn|didn|timed|invalid|not /i.test(msg) ? C.loss : C.muted }}>{msg}</div>}
    </Card>
  );
}

function GoogleSteps() {
  const step = { fontSize: 13, lineHeight: 1.6, color: C.text };
  return (
    <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 8, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "12px 12px 12px 32px" }}>
      <li style={step}>Go to <b>console.cloud.google.com</b> and sign in with the Google account whose calendar you use on your iPhone. Create a project (top bar → project picker → <b>New project</b>), name it "Budget Assistant".</li>
      <li style={step}>Search the top bar for <b>Google Calendar API</b> → open it → <b>Enable</b>.</li>
      <li style={step}>Go to <b>Google Auth Platform</b> (or APIs &amp; Services → OAuth consent screen) → <b>Get started</b>. App name "Budget Assistant", your email as support and contact email, Audience: <b>External</b>. Save.</li>
      <li style={step}>Under <b>Audience</b>, leave the status as <b>Testing</b>. In <b>Test users</b> click <b>Add users</b>, enter your own Gmail address and save. (While in Testing, Google asks you to reconnect about once a week. The app shows a <b>Reconnect</b> button when that happens; your calendar stays in place.)</li>
      <li style={step}>Under <b>Clients</b> → <b>Create client</b> → Application type: <b>Desktop app</b> → name "Budget Assistant" → Create. Copy the <b>Client ID</b> and <b>Client secret</b> into the boxes below.</li>
      <li style={step}>Click <b>Connect Google Calendar</b>. Your browser opens Google's sign-in. If you see "Google hasn't verified this app", click <b>Advanced</b> → <b>Go to Budget Assistant (unsafe)</b>. It's your own app. Then <b>Continue</b> to allow it to make its own calendar.</li>
    </ol>
  );
}

// ── Phone access: Claude on iPhone / Apple Watch + private calendar link ─────
const newKey = () => { const b = new Uint8Array(30); crypto.getRandomValues(b); return Array.from(b, x => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 56]).join(""); };
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select();
  const ok = document.execCommand("copy"); t.remove(); return ok;
}
function CopyRow({ label, value, secret, hint }) {
  const [shown, setShown] = useState(!secret);
  const [done, setDone] = useState(false);
  return (
    <Field label={label} hint={hint}>
      <div style={{ display: "flex", gap: 8 }}>
        <input readOnly style={{ ...inputStyle, fontFamily: "monospace", fontSize: 12 }} value={shown ? value : "•".repeat(Math.min(32, value.length))} onFocus={e => e.target.select()} />
        {secret && <Button small kind="ghost" onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</Button>}
        <Button small onClick={async () => { if (await copy(value)) { setDone(true); setTimeout(() => setDone(false), 1500); } }}>{done ? "Copied ✓" : "Copy"}</Button>
      </div>
    </Field>
  );
}
// Change password (signed in). Signed out, "Forgot password?" explains the easy way back
// in; recovery codes (no email needed, works on a brand-new device) come next.
function PasswordBox({ signedIn, email, url, anonKey, onRecovered, onDone }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const step = { fontSize: 13, lineHeight: 1.6 };
  if (!signedIn) return <ForgotBox email={email} url={url} anonKey={anonKey} onRecovered={onRecovered} onDone={onDone} />;
  const problem = pw.length < 6 ? "At least 6 characters." : pw !== pw2 ? "The two passwords don't match." : "";
  const go = async e => {
    e.preventDefault();
    if (problem) return;
    setBusy(true); setMsg(null);
    try { await cloud.changePassword(pw); setMsg({ ok: true, text: "Password changed. Use the new one when you sign in on another device." }); setPw(""); setPw2(""); }
    catch (err) { logError("Sign in", err); setMsg({ ok: false, text: err.message }); }
    setBusy(false);
  };
  return (
    <form onSubmit={go} style={{ marginTop: 12, display: "grid", gap: 10, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 600 }}>Change password</div>
      {/* tells iPhone Passwords which saved login to update */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field label="New password"><input type="password" name="new-password" autoComplete="new-password" style={inputStyle} value={pw} onChange={e => setPw(e.target.value)} /></Field>
      <Field label="New password again"><input type="password" name="new-password-again" autoComplete="new-password" style={inputStyle} value={pw2} onChange={e => setPw2(e.target.value)} /></Field>
      {pw && problem && <div style={{ fontSize: 12, color: C.yellow }}>{problem}</div>}
      <div style={{ display: "flex", gap: 10 }}>
        <Button type="submit" kind="primary" disabled={!!problem || busy}>{busy ? "Saving…" : "Save new password"}</Button>
        <Button kind="ghost" onClick={onDone}>Close</Button>
      </div>
      {msg && <div style={{ fontSize: 12, color: msg.ok ? C.accent : C.loss }}>{msg.text}</div>}
    </form>
  );
}

// Every update's plain-language notes (Settings → What's new)
function ReleaseList({ onClose }) {
  return (
    <Card title="What's new" right={<Button small kind="ghost" onClick={onClose}>Close</Button>}>
      <div style={{ display: "grid", gap: 12 }}>
        {RELEASES.map(r => (
          <div key={r.v}>
            <div style={{ fontSize: 13 }}><b>{r.title}</b> <span style={{ color: C.muted, fontFamily: MONO, fontSize: 11 }}>v{r.v}</span></div>
            <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13, lineHeight: 1.5, color: C.text }}>{r.items.map((t, i) => <li key={i}>{t}</li>)}</ul>
          </div>
        ))}
      </div>
    </Card>
  );
}

// Desktop: restore points (one is made automatically the first time a new version opens)
function RestorePoints({ onRestore }) {
  const api = window.electronAPI;
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState(null);
  const [all, setAll] = useState(false);
  const load = () => api.restorePointsList().then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const save = async () => { const id = await api.restorePointsCreate("Saved by you"); setMsg(id ? { ok: true, text: "Restore point saved." } : { ok: false, text: "Nothing to save yet." }); load(); };
  const restore = async p => {
    try {
      const d = JSON.parse(await api.restorePointsRead(p.id));
      if (!Array.isArray(d.transactions)) throw new Error("That restore point can't be read.");
      if (!await ask(`Go back to "${p.label}" (${new Date(p.createdAt).toLocaleString()})?\n\nIt has ${p.transactions} transactions, ${p.debts} debts and ${p.books} books.\n\nYour current data is saved as a new restore point first, so you can undo this. The change reaches every device.`, { ok: "Restore", danger: true })) return;
      await api.restorePointsCreate("Before restoring a copy");
      onRestore(d);
      setMsg({ ok: true, text: `Restored "${p.label}". To undo, restore "Before restoring a copy".` });
      load();
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  };
  const when = s => new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div style={{ marginTop: 14, display: "grid", gap: 8, borderTop: `1px solid ${C.border}`, paddingTop: 14 }}>
      <div className="no-wrap" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <b style={{ fontSize: 14, flex: 1, minWidth: 200 }}>Restore points</b>
        <Button small onClick={save}>Save a restore point now</Button>
      </div>
      <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.5 }}>The first time a new version opens, the app saves a copy of everything first, so an update can always be rolled back. The newest 12 are kept on this computer.</div>
      {msg && <div style={{ fontSize: 12, color: msg.ok ? C.accent : C.loss }}>{msg.text}</div>}
      {list && list.length === 0 && <div style={{ fontSize: 12, color: C.muted }}>None yet. One is made after your next update, or save one now.</div>}
      {(list || []).slice(0, all ? 99 : 4).map(p => (
        <div key={p.id} className="no-wrap" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <span style={{ flex: 1, minWidth: 0 }}>{p.label}<span style={{ color: C.muted, fontSize: 12 }}> · {when(p.createdAt)} · {p.transactions} transactions</span></span>
          <Button small kind="ghost" onClick={() => restore(p)}>Restore</Button>
        </div>
      ))}
      {list && list.length > 4 && <Button small kind="ghost" style={{ justifySelf: "start", color: C.accent }} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</Button>}
    </div>
  );
}

// Desktop: automatic weekly backups (on only where you turn them on, e.g. your main PC)
const summarize = d => `${(d.transactions || []).length} transactions · ${(d.debts || []).length} debts · ${(d.budgets || []).length} budgets · ${(d.readingBooks || []).length} books · ${(d.savingsGoals || []).length} goals`;
function AutoBackups({ settings, patchSettings, onRestore }) {
  const api = window.electronAPI;
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const refresh = () => api.backupStatus().then(setSt).catch(e => setMsg({ ok: false, text: e.message }));
  useEffect(() => { refresh(); }, []);
  const on = !!settings.autoBackup;
  const toggle = async () => {
    await patchSettings({ autoBackup: !on });
    if (!on) { setBusy(true); const r = await api.backupNow(); setBusy(false); setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: "Automatic backups are on. First backup saved." }); }
    refresh();
  };
  const now = async () => { setBusy(true); const r = await api.backupNow(); setBusy(false); setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: "Backup saved." }); refresh(); };
  const restore = async b => {
    try {
      const d = JSON.parse(await api.backupRead(b.path));
      if (!Array.isArray(d.transactions)) throw new Error("That isn't a Budget Assistant backup.");
      if (await ask(`Go back to your ${b.kind} backup from ${b.stamp}?\n\nIt has ${summarize(d)}.\n\nEverything changes back to exactly that, on every device (anything added since is removed). Tip: click "Back up now" first so you can undo this.`, { ok: "Restore this backup", danger: true })) {
        onRestore(d); setMsg({ ok: true, text: `Restored the backup from ${b.stamp}.` });
      }
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  };
  const list = st?.list || [];
  const when = s => s.length === 4 ? s : s.length === 7 ? new Date(`${s}-01T12:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" }) : new Date(`${s}T12:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  return (
    <div style={{ marginTop: 14, display: "grid", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 14 }}>
      <div className="no-wrap" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", flex: 1, minWidth: 220 }}>
          <input type="checkbox" checked={on} disabled={busy} onChange={toggle} /> Automatic weekly backups on this computer
        </label>
        <Button small disabled={busy} onClick={now}>{busy ? "Saving…" : "Back up now"}</Button>
        <Button small kind="ghost" onClick={() => api.backupOpenFolder()}>Open backups folder</Button>
      </div>
      <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
        {on ? "Once a week when the app opens, a copy of everything is saved. Keeps the last 5 weekly, 12 monthly, and one per year." : "Turn this on on your main computer only: every device has the same synced data, so one computer saving backups is enough."}
        {st?.root && <> Folder: <code style={{ fontFamily: MONO }}>{st.root}</code></>}
      </div>
      {msg && <div style={{ fontSize: 12, color: msg.ok ? C.accent : C.loss }}>{msg.text}</div>}
      {list.length > 0 && (
        <div style={{ display: "grid", gap: 4 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.muted }}>Your backups ({list.length})</div>
          {list.slice(0, showAll ? list.length : 4).map(b => (
            <div key={b.path} className="no-wrap" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <span style={{ width: 66, fontSize: 11, color: C.muted, textTransform: "uppercase" }}>{b.kind}</span>
              <span style={{ flex: 1, minWidth: 0 }}>{when(b.stamp)}</span>
              <span style={{ fontSize: 11, color: C.muted, fontFamily: MONO }}>{Math.max(1, Math.round(b.size / 1024))} KB</span>
              <Button small kind="ghost" onClick={() => restore(b)}>Restore</Button>
            </div>
          ))}
          {list.length > 4 && <Button small kind="ghost" style={{ justifySelf: "start", color: C.accent }} onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${list.length}`}</Button>}
        </div>
      )}
    </div>
  );
}

// Desktop: self-updating status (new versions come from GitHub's Releases page)
// Signed out and forgot the password: a recovery code (any device, no email), or the easy ways
function ForgotBox({ email: startEmail, url, anonKey, onRecovered, onDone }) {
  const [email, setEmail] = useState(startEmail || "");
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const step = { fontSize: 13, lineHeight: 1.6 };
  const problem = !/\S+@\S+/.test(email) ? "Enter your sign-in email." : code.replace(/[^0-9a-z]/gi, "").length < 10 ? "Enter one recovery code (like 7KQ4M-2XP9R)." : pw.length < 6 ? "New password: at least 6 characters." : pw !== pw2 ? "The two passwords don't match." : "";
  const go = async e => {
    e.preventDefault();
    if (problem) return;
    setBusy(true); setMsg(null);
    try {
      const r = await cloud.recoverWithCode({ url, anonKey, email, code, password: pw });
      setMsg({ ok: true, text: `Password changed. Signing you in… (${r.left} recovery code${r.left === 1 ? "" : "s"} left; make new ones in Settings if you're running low.)` });
      onRecovered?.(email.trim(), pw);
    } catch (err) { logError("Sign in", err); setMsg({ ok: false, text: err.message }); }
    setBusy(false);
  };
  return (
    <div style={{ marginTop: 12, display: "grid", gap: 10, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 600 }}>Forgot password</div>
      <div style={step}><b>Saved on your iPhone?</b> Tap the password box and pick it from the suggestions, or look in Settings → Passwords.</div>
      <div style={step}><b>Still signed in on another device?</b> Use <b>Change password</b> there (Settings → Cloud sync), then sign in here with the new one.</div>
      <form onSubmit={go} style={{ display: "grid", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
        <div style={step}><b>Use a recovery code</b>: works on any device, no email needed. Each code works once.</div>
        <input type="email" name="username" autoComplete="username" hidden readOnly value={email} />
        <Field label="Your sign-in email"><input style={inputStyle} type="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="Recovery code"><input style={{ ...inputStyle, fontFamily: MONO, letterSpacing: 1 }} autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="one-time-code" placeholder="7KQ4M-2XP9R" value={code} onChange={e => setCode(e.target.value)} /></Field>
        <Field label="New password"><input type="password" name="new-password" autoComplete="new-password" style={inputStyle} value={pw} onChange={e => setPw(e.target.value)} /></Field>
        <Field label="New password again"><input type="password" autoComplete="new-password" style={inputStyle} value={pw2} onChange={e => setPw2(e.target.value)} /></Field>
        {(code || pw) && problem && <div style={{ fontSize: 12, color: C.yellow }}>{problem}</div>}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Button type="submit" kind="primary" disabled={!!problem || busy}>{busy ? "Checking…" : "Set new password"}</Button>
          <Button kind="ghost" onClick={onDone}>Close</Button>
        </div>
        {msg && <div style={{ fontSize: 12, color: msg.ok ? C.accent : C.loss }}>{msg.text}</div>}
      </form>
      <div style={{ fontSize: 12, color: C.muted }}>Your data is safe either way: it stays in your Supabase and on your devices.</div>
    </div>
  );
}

// Signed in: make (or replace) your recovery codes, shown once
function RecoveryCodes() {
  const [count, setCount] = useState(undefined); // undefined = loading, null = not set up
  const [codes, setCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const refresh = () => cloud.recoveryCodeCount().then(setCount).catch(e => { setCount(null); if (!/recovery_codes|PGRST205|404/.test(e.message)) logError("Sign in", e); });
  useEffect(() => { refresh(); }, []);
  const make = async () => {
    if (count?.total && !await ask("Make new recovery codes? Your old ones stop working right away.", { ok: "Make new codes", danger: true })) return;
    setBusy(true); setMsg(null);
    try {
      const fresh = makeCodes();
      await cloud.saveRecoveryCodes(await Promise.all(fresh.map(hashCode)));
      setCodes(fresh); setSaved(false); refresh();
    } catch (e) {
      logError("Sign in", e);
      setMsg(/recovery_codes|PGRST205|42P01/.test(e.message)
        ? "Your Supabase needs the latest setup code first: Settings → Phone access → Copy setup code, then run it in Supabase → SQL Editor."
        : e.message);
    }
    setBusy(false);
  };
  const text = codes ? `Budget Assistant recovery codes (${cloud.signedInEmail()})\nMade ${new Date().toLocaleDateString()}. Each code works once. Keep these somewhere safe and private.\n\n${codes.join("\n")}\n` : "";
  const none = count && count.left === 0;
  return (
    <div style={{ marginTop: 12, display: "grid", gap: 8, background: C.bg, border: `1px solid ${none || count?.total === 0 ? C.yellow + "88" : C.border}`, borderRadius: 8, padding: 12 }}>
      <div className="no-wrap" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 200, fontSize: 13 }}>
          <b>Recovery codes</b>{" "}
          <span style={{ color: count?.left ? C.muted : C.yellow }}>
            {count === undefined ? "…" : count === null ? "· not set up yet" : count.total === 0 ? "· none yet: make them so you can always get back in" : `· ${count.left} of ${count.total} left`}
          </span>
        </div>
        {!codes && <Button small kind={count?.left ? "ghost" : "primary"} disabled={busy} onClick={make}>{busy ? "Making…" : count?.total ? "Make new codes" : "Make recovery codes"}</Button>}
      </div>
      {!codes && <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.5 }}>If you forget your password and aren't signed in anywhere, one of these codes lets you set a new one on any device. No email needed.</div>}
      {msg && <div style={{ fontSize: 12, color: C.loss }}>{msg}</div>}
      {codes && (
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ fontSize: 13, color: C.yellow, lineHeight: 1.5 }}><b>Save these now.</b> They're shown only this once. Keep them somewhere private and away from your devices: a photo in a hidden album, Notes, or a paper copy with your flash drive.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: 6, fontFamily: MONO, fontSize: 15, letterSpacing: 1 }} className="keep-cols">
            {codes.map(c => <div key={c} style={{ padding: "6px 8px", border: `1px solid ${C.border}`, borderRadius: 6, background: C.panel, textAlign: "center", userSelect: "all" }}>{c}</div>)}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button small onClick={async () => { if (await copy(text)) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }}>{copied ? "Copied ✓" : "Copy all"}</Button>
            <Button small onClick={() => saveTextFile("Budget Assistant recovery codes.txt", text)}>Save as a file</Button>
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, cursor: "pointer" }}>
            <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} /> I saved my codes somewhere safe
          </label>
          <div><Button small kind="primary" disabled={!saved} onClick={() => setCodes(null)}>Done</Button></div>
        </div>
      )}
    </div>
  );
}

function UpdateRow() {
  const u = useUpdate();
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 12, color: u.state === "ready" ? C.accent : C.muted, marginTop: -8 }}>
      <span style={{ flex: 1, minWidth: 200 }}>Updates: {updateText(u)}</span>
      {u.state === "ready"
        ? <Button small kind="primary" onClick={u.install}>Restart & update</Button>
        : <Button small kind="ghost" disabled={u.state === "checking" || u.state === "downloading" || u.state === "dev"} onClick={u.check}>Check for updates</Button>}
    </div>
  );
}

function PhoneCard({ settings, phone }) {
  const base = cloud.projectUrl(settings.supabaseUrl);
  const signedIn = !!settings.supabaseRefreshToken;
  const hasKeys = !!(settings.phoneAccessKey && settings.phoneCalendarKey);
  const [check, setCheck] = useState(null);
  const [copied, setCopied] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [open, setOpen] = useState(!hasKeys);
  const mcpUrl = `${base}/functions/v1/budget/mcp`;
  const calUrl = `${base.replace(/^https?:/, "webcal:")}/functions/v1/budget/calendar/${settings.phoneCalendarKey}.ics`;
  const makeKeys = async () => {
    if (hasKeys && !await ask("Make new keys? The old connector key and calendar link stop working. You'd update the key in Claude and re-add the calendar on your iPhone.", { ok: "Make new keys", danger: true })) return;
    await phone.patch({ phoneAccessKey: newKey(), phoneCalendarKey: newKey() });
    setTimeout(() => phone.push(), 50);
  };
  const runCheck = async () => {
    setCheck({ state: "checking" });
    try {
      const r = await fetch(`${base}/functions/v1/budget/health`);
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        const cal = await fetch(calUrl.replace(/^webcal:/, "https:"));
        const old = SERVER_VERSION && j.version !== SERVER_VERSION;
        if (cal.ok && old) setCheck({ state: "warn", text: `Server is running (v${j.version}), but there's a newer one (v${SERVER_VERSION}) with new features. Do steps 1 and 2 again: copy the setup code and the server code, and paste each in Supabase.` });
        else setCheck(cal.ok ? { state: "ok", text: `Server is running (v${j.version}) and your calendar link works.` }
          : { state: "warn", text: `Server is running, but it doesn't know your keys yet (${cal.status}). Click "Send keys again", wait a few seconds and check again.` });
      } else if (r.status === 401) setCheck({ state: "bad", text: "Supabase blocked it: turn OFF \"Verify JWT\" (JWT verification) on the budget function (step 3)." });
      else if (r.status === 404) setCheck({ state: "bad", text: "No function named \"budget\" found. Do step 2, and make sure the name is exactly budget." });
      else setCheck({ state: "bad", text: `Server answered ${r.status}. ${j.error || j.message || ""}` });
    } catch (e) { logError("Phone access", e); setCheck({ state: "bad", text: `Couldn't reach it: ${e.message}` }); }
  };
  const step = { fontSize: 13, lineHeight: 1.6 };
  return (
    <Card collapse="phone" title="Phone access (Claude on iPhone & Apple Watch, calendar link)" right={<span style={{ fontSize: 12, color: hasKeys ? C.accent : C.muted }}>{hasKeys ? "Keys made" : "Not set up"}</span>}>
      <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.6, marginBottom: 12 }}>
        A small read-only server in <b style={{ color: C.text }}>your own Supabase project</b> lets Claude answer things like "what's due this week?" or "how much did I spend on dining?",
        and gives your iPhone a private calendar link that updates on its own (no weekly Google sign-in). It reads the copy that Cloud sync keeps, so import as usual and it stays current, even when this PC is off.
      </div>
      {!signedIn ? (
        <div style={{ fontSize: 13, color: C.yellow }}>Set up <b>Cloud sync (Supabase)</b> below first and sign in. Then come back here.</div>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {!hasKeys && <Button kind="primary" style={{ justifySelf: "start" }} onClick={makeKeys}>Create my phone keys</Button>}
          {phone.status.state === "error" && <div style={{ fontSize: 13, color: C.loss }}>{phone.status.text}</div>}
          <Button small kind="ghost" style={{ justifySelf: "start", color: C.accent }} onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"} setup steps</Button>
          {open && (
            <ol style={{ margin: 0, display: "grid", gap: 10, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "12px 12px 12px 32px" }}>
              <li style={step}>In Supabase → <b>SQL Editor</b> → <b>New query</b>, paste the setup code and click <b>Run</b>. It's safe to run again any time (it only adds what's missing).
                <div style={{ marginTop: 6 }}><Button small onClick={async () => { if (await copy(setupSql)) { setCopiedSql(true); setTimeout(() => setCopiedSql(false), 2000); } }}>{copiedSql ? "Copied ✓" : "Copy setup code"}</Button></div></li>
              <li style={step}>
                In Supabase → <b>Edge Functions</b> → <b>Deploy a new function</b> → <b>Via Editor</b>. Name it exactly <b>budget</b>. Delete the sample code, paste the server code, and click <b>Deploy</b>.
                <div style={{ marginTop: 6 }}><Button small onClick={async () => { if (await copy(serverCode)) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }}>{copied ? "Copied ✓" : "Copy server code"}</Button>
                  <span style={{ fontSize: 11, color: C.muted, marginLeft: 8 }}>{Math.round(serverCode.length / 1024)} KB, already built from this app's own math</span></div>
              </li>
              <li style={step}>Open the <b>budget</b> function → <b>Details</b> (settings) → turn <b>off</b> "Verify JWT" / "Enforce JWT verification" → Save. (The server checks your own key instead.)</li>
              <li style={step}>Back here, click <b>Check server</b>. It should say it's running and your calendar link works.</li>
              <li style={step}><b>Claude:</b> on claude.ai (computer is easiest) → <b>Customize → Connectors</b> → <b>+ Add</b> → <b>Add custom connector</b>. Paste the <b>Connector URL</b> → Continue. For sign-in choose <b>API key</b>, paste the <b>Connector key</b>, "Send as" <b>Authorization: Bearer</b> → <b>Add</b>. It then works in the Claude app on your iPhone (and Apple Watch, where Claude is available).</li>
              <li style={step}><b>iPhone calendar:</b> Settings → Apps → Calendar → Calendar Accounts → Add Account → <b>Other</b> → <b>Add Subscribed Calendar</b> → paste the <b>Calendar link</b> → Next → Save. If you also use Google Calendar sync, disconnect it there so events don't show twice.</li>
            </ol>
          )}
          {hasKeys && (
            <>
              <CopyRow label="Connector URL (for Claude)" value={mcpUrl} />
              <CopyRow label="Connector key (Claude → API key, Authorization: Bearer)" value={settings.phoneAccessKey} secret hint="Anyone with this key can read your budget through Claude. Keep it private." />
              <CopyRow label="Calendar link (iPhone → Add Subscribed Calendar)" value={calUrl} secret hint="Private link: anyone with it can see your due dates and paydays. Uses the same items and Hide paid as your Calendar settings." />
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <Button kind="primary" onClick={runCheck} disabled={check?.state === "checking"}>{check?.state === "checking" ? "Checking…" : "Check server"}</Button>
                <Button onClick={phone.push}>Send keys again</Button>
                <Button kind="ghost" onClick={makeKeys}>Make new keys</Button>
                {check && check.state !== "checking" && <span style={{ fontSize: 13, color: check.state === "ok" ? C.accent : check.state === "warn" ? C.yellow : C.loss }}>{check.text}</span>}
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  );
}


// ── Problems & fixes: what went wrong, in plain words, and how to fix it ─────
function ProblemsCard() {
  const [list, setList] = useState(readErrors());
  const [shown, setShown] = useState(null); // id whose details are open
  const [copied, setCopied] = useState(null);
  useEffect(() => {
    const on = () => setList(readErrors());
    window.addEventListener("ba-errors", on);
    return () => window.removeEventListener("ba-errors", on);
  }, []);
  const open = list.filter(e => !e.resolved).length;
  const when = iso => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const copy = async e => {
    const text = `Budget Assistant ${APP_VERSION} (${IS_ELECTRON ? "desktop" : "phone/web"})\n${e.area} · ${when(e.at)}${e.count > 1 ? ` · ${e.count} times` : ""}\n${e.title}\n\n${e.details}`;
    try { await navigator.clipboard.writeText(text); setCopied(e.id); setTimeout(() => setCopied(null), 2000); } catch { setShown(e.id); }
  };
  return (
    <Card collapse="problems" title="Problems & fixes" right={open
      ? <span style={{ fontSize: 12, fontWeight: 700, color: C.loss }}>{open} to fix</span>
      : <span style={{ fontSize: 12, color: C.muted }}>{list.length ? "All fixed" : "None"}</span>}>
      {!list.length ? <div style={{ fontSize: 13, color: C.muted }}>No problems so far. If something ever goes wrong (sync, sign-in, Claude, book lookup…), it shows up here with what it means and how to fix it.</div> : (
        <div style={{ display: "grid", gap: 10 }}>
          {list.map(e => (
            <div key={e.id} style={{ border: `1px solid ${e.resolved ? C.border : C.loss + "66"}`, borderRadius: 10, padding: "10px 12px", background: e.resolved ? "transparent" : C.lossDim }}>
              <div className="no-wrap" style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                <b style={{ fontSize: 14, flex: 1, minWidth: 0, color: e.resolved ? C.muted : C.text }}>{e.title}</b>
                <span style={{ fontSize: 11, fontWeight: 700, color: e.resolved ? C.accent : C.loss, flexShrink: 0 }}>{e.resolved ? "✓ Fixed" : "Open"}</span>
              </div>
              <div style={{ fontSize: 11, color: C.muted, margin: "2px 0 8px" }}>{e.area} · {when(e.lastAt || e.at)}{e.count > 1 ? ` · happened ${e.count} times since ${when(e.at)}` : ""}</div>
              {!e.resolved && (
                <ol style={{ margin: "0 0 8px", paddingLeft: 20, fontSize: 13, lineHeight: 1.5 }}>
                  {e.fix.map((f, i) => <li key={i}>{f}</li>)}
                </ol>
              )}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {!e.resolved && e.link && <a href={e.link.url} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}><Button small kind="primary">{e.link.label} ↗</Button></a>}
                {!e.resolved && <Button small kind="ghost" onClick={() => markFixed(e.id)} title="You fixed it, or it doesn't matter any more">✓ Mark fixed</Button>}
                <Button small kind="ghost" onClick={() => setShown(shown === e.id ? null : e.id)}>{shown === e.id ? "Hide details" : "Details"}</Button>
                <Button small kind="ghost" onClick={() => copy(e)}>{copied === e.id ? "Copied ✓" : "Copy details"}</Button>
              </div>
              {shown === e.id && <pre style={{ fontSize: 11, fontFamily: MONO, whiteSpace: "pre-wrap", wordBreak: "break-word", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 10, marginTop: 8, userSelect: "text" }}>{e.details}</pre>}
            </div>
          ))}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, color: C.muted }}>
            <span>Kept on this device only. Problems mark themselves fixed when things work again.</span>
            <Button small kind="ghost" onClick={async () => { if (await ask("Clear the problem history on this device?", { ok: "Clear" })) clearErrors(); }}>Clear history</Button>
          </div>
        </div>
      )}
    </Card>
  );
}


// ── View: Dark, Light, or Match my device (this device only) ─────────────────
function ViewCard() {
  const [choice, setChoice] = useState(themeChoice());
  const pick = c => { setChoice(c); setThemeChoice(c); };
  return (
    <Card collapse="view" defaultOpen title="View" right={<span style={{ fontSize: 12, color: C.muted }}>{THEMES.find(t => t[0] === choice)?.[1]}</span>}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {THEMES.map(([k, label]) => <Button key={k} small kind={choice === k ? "primary" : "default"} onClick={() => pick(k)}>{label}</Button>)}
      </div>
      <div style={{ fontSize: 12, color: C.muted, marginTop: 8 }}>
        {choice === "system" ? `Follows your ${IS_ELECTRON ? "Windows" : "phone's"} light/dark setting (now ${resolveTheme()}).` : "Just this device; your other devices keep their own choice."}
      </div>
    </Card>
  );
}
