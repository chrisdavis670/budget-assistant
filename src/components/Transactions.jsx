import { useEffect, useMemo, useState } from "react";
import { matchDrill } from "../lib/drill.js";
import { C, MONO, Card, Button, Modal, Field, Empty, inputStyle, money, th, td, ask, MultiSelect } from "./ui.jsx";
import { categoryList, categoryColor, merchantKey, categoryKind, CATEGORY_KINDS } from "../lib/categorize.js";
import { monthsWithData, monthLabel, monthOf } from "../lib/report.js";
import { suggestCategories } from "../lib/ai.js";
import { saveTextFile } from "../lib/store.js";
import { logError, resolveErrors } from "../lib/errors.js";

const PAGE = 200;

export default function Transactions({ data, settings, actions, onImport, drill, clearDrill, backToDashboard }) {
  const { transactions } = data;
  // Each filter is a list of picked values; an empty list means "all"
  const [month, setMonth] = useState([]);
  const [category, setCategory] = useState([]);
  const [account, setAccount] = useState([]);
  const [q, setQ] = useState("");
  const [onlyBank, setOnlyBank] = useState(false); // only rows categorized by the bank's guess
  const bankCount = transactions.filter(t => t.categorySource === "bank").length;
  const [selected, setSelected] = useState(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [toast, setToast] = useState(null);
  const [aiState, setAiState] = useState("");
  const [adding, setAdding] = useState(false);
  const [newCatFor, setNewCatFor] = useState(null); // transaction waiting for a new category
  const CATS = categoryList(data.categories);

  const months = monthsWithData(transactions);
  const accounts = [...new Set(transactions.map(t => t.account).filter(Boolean))].sort();

  // Coming from a Dashboard number: start from a clean slate, then show just those
  useEffect(() => { if (drill) { setMonth([]); setCategory([]); setAccount([]); setQ(""); setOnlyBank(false); setLimit(PAGE); setSelected(new Set()); } }, [drill?.at]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return transactions
      .filter(t => matchDrill(t, drill) && (!onlyBank || t.categorySource === "bank") && (!month.length || month.includes(monthOf(t.date)))
        && (!category.length || category.includes(t.category))
        && (!account.length || account.includes(t.account))
        && (!needle || t.description.toLowerCase().includes(needle) || String(t.originalDescription || "").toLowerCase().includes(needle) || String(t.notes || "").toLowerCase().includes(needle)))
      .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
  }, [transactions, month, category, account, q, drill, onlyBank]);

  // Transfers between your own accounts (incl. a loan's copy of a payment) aren't money in or out
  const counted = filtered.filter(t => categoryKind(t.category) !== "transfer");
  const totalIn = counted.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const totalOut = counted.filter(t => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  const transferCount = filtered.length - counted.length;
  // Stores worth asking the AI about: uncategorized, not asked before, and not money
  // from a person (Zelle / Venmo from someone is your call, not the AI's)
  const asked = new Set(data.aiCache?.askedMerchants || []);
  const aiCandidates = {};
  for (const t of transactions) {
    if (t.category !== "Uncategorized") continue;
    const k = t.merchant || merchantKey(t.description);
    if (!k || asked.has(k) || /^(ZELLE|VENMO|CASH ?APP|APPLE CASH|PAYPAL) FROM /.test(k)) continue;
    aiCandidates[k] = aiCandidates[k] || { key: k, example: t.description, amount: t.amount, count: 0 };
    aiCandidates[k].count++;
  }
  const aiCount = Object.values(aiCandidates).reduce((s, m) => s + m.count, 0);

  const changeCategory = (t, cat) => {
    const key = t.merchant || merchantKey(t.description);
    actions.setCategory([t.id], cat, key);
    const others = transactions.filter(x => x.id !== t.id && (x.merchant || merchantKey(x.description)) === key && x.category !== cat);
    if (key && others.length) setToast({ key, cat, ids: others.map(x => x.id) });
    else setToast(null);
  };

  const toggle = id => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allShownSelected = filtered.length > 0 && filtered.slice(0, limit).every(t => selected.has(t.id));

  const aiCategorize = async () => {
    // All stores go in one request (up to 150), rather than one request per store
    const list = Object.values(aiCandidates).slice(0, 150).map(({ count, ...m }) => m);
    if (!list.length) return;
    setAiState(`Asking Claude about ${list.length} stores (1 AI request)…`);
    try {
      const map = await suggestCategories(settings, list, data.categories);
      const n = actions.applyMerchantCategories(map);
      // Remember every store we asked about, so they're never sent again
      actions.saveAiCache(c => ({ ...c, askedMerchants: [...c.askedMerchants, ...list.map(m => m.key)] }));
      const unsure = list.length - Object.keys(map).length;
      resolveErrors("Claude AI (categorize)");
      setAiState(`Categorized ${n} transactions.${unsure ? ` Claude wasn't sure about ${unsure} store${unsure === 1 ? "" : "s"}; those are left for you and won't be sent again.` : ""} Fix any that look wrong; your fixes are remembered.`);
    } catch (e) { logError("Claude AI (categorize)", e); setAiState(e.message); }
  };

  const exportCSV = () => {
    const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = ["Date,Description,Amount,Category,Account,Notes", ...filtered.map(t => [t.date, t.description, t.amount, t.category, t.account, t.notes].map(esc).join(","))];
    saveTextFile(`transactions-${month.length === 1 ? month[0] : month.length ? "selected-months" : "all"}.csv`, lines.join("\n"));
  };

  if (transactions.length === 0) {
    return <Card><Empty title="No transactions yet"><Button kind="primary" onClick={onImport}>Import statements</Button></Empty></Card>;
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {drill && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: C.accentDim, border: `1px solid ${C.accent}55`, borderRadius: 10, padding: "10px 14px", fontSize: 13 }}>
          <Button small kind="ghost" onClick={backToDashboard}>← Dashboard</Button>
          <span>Showing <b>{drill.label}</b>{drill.periodLabel ? <> · {drill.periodLabel}</> : null}{drill.accounts?.length ? <> · {drill.accounts.length === 1 ? drill.accounts[0] : `${drill.accounts.length} accounts`}</> : null}
            <span style={{ color: C.muted }}> (from the Dashboard{drill.show === "flow" ? ", transfers left out" : ""})</span></span>
          <div style={{ flex: 1 }} />
          <Button small kind="ghost" style={{ color: C.accent }} onClick={clearDrill}>✕ Show all transactions</Button>
        </div>
      )}
      <Card pad={14}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <input placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} style={{ ...inputStyle, width: 200 }} />
          <MultiSelect width={170} allLabel="All months" noun="months" value={month} onChange={v => { setMonth(v); setLimit(PAGE); }}
            options={[...months].reverse().map(m => ({ value: m, label: monthLabel(m) }))} />
          <MultiSelect width={170} allLabel="All categories" noun="categories" value={category} onChange={v => { setCategory(v); setLimit(PAGE); }} options={CATS} />
          {accounts.length > 1 && (
            <MultiSelect width={190} allLabel="All accounts" noun="accounts" value={account} onChange={v => { setAccount(v); setLimit(PAGE); }} options={accounts} />
          )}
          {(bankCount > 0 || onlyBank) && (
            <label title="Rows the app categorized using your bank's own category. Check them, then accept or change." style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, cursor: "pointer", color: C.yellow }}>
              <input type="checkbox" checked={onlyBank} onChange={e => { setOnlyBank(e.target.checked); setLimit(PAGE); }} /> Bank's guesses ({bankCount})
            </label>
          )}
          {(month.length || category.length || account.length || q || onlyBank) ? (
            <Button small kind="ghost" onClick={() => { setMonth([]); setCategory([]); setAccount([]); setQ(""); setOnlyBank(false); setLimit(PAGE); }}
              style={{ color: C.accent }}>✕ Clear filters</Button>
          ) : null}
          <div style={{ flex: 1 }} />
          {aiCount > 0 && <Button onClick={aiCategorize} disabled={aiState.startsWith("Asking")} title="Sends only store names, in a single AI request">✨ AI-categorize {aiCount}</Button>}
          <Button onClick={() => setAdding(true)}>+ Add</Button>
          <Button onClick={exportCSV}>Export CSV</Button>
        </div>
        {aiState && <div style={{ fontSize: 12, color: C.muted, marginTop: 10 }}>{aiState}</div>}
      </Card>

      {toast && (
        <div style={{ background: C.accentDim, border: `1px solid ${C.accent}55`, borderRadius: 10, padding: "10px 14px", fontSize: 13, display: "flex", gap: 12, alignItems: "center" }}>
          <span style={{ flex: 1 }}>Saved. Future <b>{toast.key}</b> transactions will be <b>{toast.cat}</b>.</span>
          <Button small kind="primary" onClick={() => { actions.setCategory(toast.ids, toast.cat); setToast(null); }}>Also change {toast.ids.length} past ones</Button>
          <Button small kind="ghost" onClick={() => setToast(null)}>Dismiss</Button>
        </div>
      )}

      {selected.size > 0 && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13 }}>
          <b>{selected.size} selected</b>
          <select defaultValue="" onChange={e => { if (e.target.value) { actions.setCategory([...selected], e.target.value); setSelected(new Set()); } }} style={{ ...inputStyle, width: 190 }}>
            <option value="" disabled>Set category…</option>
            {CATS.map(c => <option key={c}>{c}</option>)}
          </select>
          <Button small kind="danger" onClick={async () => { if (await ask(`Delete ${selected.size} transaction${selected.size === 1 ? "" : "s"}?`, { ok: "Delete", danger: true })) { actions.deleteTransactions([...selected]); setSelected(new Set()); } }}>Delete</Button>
          <Button small kind="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      <Card pad={0}>
        <div style={{ padding: "10px 14px", fontSize: 12, color: C.muted, display: "flex", gap: 18 }}>
          {onlyBank && filtered.length > 0 && (
            <Button small kind="primary" onClick={async () => { if (await ask(`Accept the bank's category for all ${filtered.length} shown? You can still change any of them later.`, { ok: "Accept all" })) actions.acceptBankGuesses(filtered.map(t => t.id)); }}>✓ Accept all {filtered.length} shown</Button>
          )}
          <span>{filtered.length} transactions</span>
          <span>In <b style={{ color: C.accent, fontFamily: MONO }}>{money(totalIn)}</b></span>
          <span>Out <b style={{ color: C.text, fontFamily: MONO }}>{money(totalOut)}</b></span>
          {drill && (drill.show === "spending" || drill.show === "saving") && totalIn > 0 && (
            <span title="Refunds lower the total, same as on the Dashboard">Net <b style={{ color: C.text, fontFamily: MONO }}>{money(-(totalIn + totalOut))}</b> after refunds</span>
          )}
          {transferCount > 0 && <span title="Money moving between your own accounts isn't counted as in or out">{transferCount} transfer{transferCount === 1 ? "" : "s"} not counted</span>}
        </div>
        <div className="tx-scroll" style={{ maxHeight: "calc(100vh - 290px)", overflow: "auto" }}>
          <table className="tx-table" style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...th, width: 30 }}><input type="checkbox" checked={allShownSelected} onChange={() => setSelected(allShownSelected ? new Set() : new Set(filtered.slice(0, limit).map(t => t.id)))} /></th>
                <th style={th}>Date</th><th style={th}>Description</th><th style={th}>Account</th><th style={th}>Category</th><th style={{ ...th, textAlign: "right" }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, limit).map(t => (
                <tr key={t.id} style={{ background: selected.has(t.id) ? "#ffffff06" : undefined }}>
                  <td className="tx-chk" style={td}><input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} /></td>
                  <td className="tx-date" style={{ ...td, fontFamily: MONO, whiteSpace: "nowrap", color: C.muted }}>{t.date}</td>
                  <td className="tx-desc" style={td}><DescriptionCell t={t} onSave={text => actions.renameTransaction(t.id, text)} /></td>
                  <td className="tx-acct" style={{ ...td, color: C.muted, fontSize: 12 }}>{t.account}</td>
                  <td className="tx-cat" style={td}>
                    <select value={t.category} onChange={e => e.target.value === "__new__" ? setNewCatFor(t) : changeCategory(t, e.target.value)}
                      style={{ ...inputStyle, padding: "4px 6px", width: 160, borderColor: t.category === "Uncategorized" ? C.yellow + "88" : C.border, color: categoryColor(t.category) }}>
                      {CATS.map(c => <option key={c} style={{ color: C.text }}>{c}</option>)}
                      <option value="__new__" style={{ color: C.accent }}>+ New category…</option>
                    </select>
                    {t.categorySource === "bank" && (
                      <div style={{ fontSize: 11, color: C.yellow, marginTop: 3, display: "flex", gap: 6, alignItems: "center" }} title={t.bankCategory ? `Your bank calls it "${t.bankCategory}"` : "From your bank's category"}>
                        bank's guess{t.bankCategory ? `: ${t.bankCategory}` : ""}
                        <button onClick={() => actions.acceptBankGuesses([t.id])} title="Looks right: keep it"
                          style={{ background: "none", border: `1px solid ${C.accent}66`, borderRadius: 4, color: C.accent, cursor: "pointer", fontSize: 10, padding: "0 5px" }}>✓ OK</button>
                      </div>
                    )}
                  </td>
                  <td className="tx-amt" style={{ ...td, textAlign: "right", fontFamily: MONO, color: t.amount > 0 ? C.accent : C.text }}>{money(t.amount, { sign: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length > limit && <div style={{ padding: 12, textAlign: "center" }}><Button small onClick={() => setLimit(l => l + PAGE)}>Show more</Button></div>}
        </div>
      </Card>

      {adding && <AddTransaction cats={CATS} onClose={() => setAdding(false)} onSave={t => { actions.addTransactions([t]); setAdding(false); }} />}
      {newCatFor && (
        <NewCategory existing={CATS} onClose={() => setNewCatFor(null)}
          onSave={(name, kind) => { actions.addCategory(name, kind); changeCategory(newCatFor, name); setNewCatFor(null); }} />
      )}
    </div>
  );
}

function AddTransaction({ cats, onClose, onSave }) {
  const [f, setF] = useState({ date: new Date().toISOString().slice(0, 10), description: "", amount: "", type: "out", category: "Uncategorized", account: "Cash" });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const amt = Math.abs(parseFloat(f.amount));
  const ok = f.date && f.description.trim() && amt > 0;
  return (
    <Modal title="Add a transaction" onClose={onClose} width={480}
      footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok}
        onClick={() => onSave({ date: f.date, description: f.description.trim(), amount: f.type === "out" ? -amt : amt, category: f.category, account: f.account, source: "manual", merchant: merchantKey(f.description) })}>Save</Button></>}>
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Date"><input type="date" style={inputStyle} value={f.date} onChange={e => set("date", e.target.value)} /></Field>
          <Field label="Account"><input style={inputStyle} value={f.account} onChange={e => set("account", e.target.value)} /></Field>
        </div>
        <Field label="Description"><input style={inputStyle} value={f.description} onChange={e => set("description", e.target.value)} placeholder="e.g. Farmers market" /></Field>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          <Field label="Type">
            <select style={inputStyle} value={f.type} onChange={e => set("type", e.target.value)}><option value="out">Money out</option><option value="in">Money in</option></select>
          </Field>
          <Field label="Amount"><input type="number" step="0.01" min="0" style={inputStyle} value={f.amount} onChange={e => set("amount", e.target.value)} /></Field>
          <Field label="Category">
            <select style={inputStyle} value={f.category} onChange={e => set("category", e.target.value)}>{cats.map(c => <option key={c}>{c}</option>)}</select>
          </Field>
        </div>
      </div>
    </Modal>
  );
}

export function NewCategory({ existing, onClose, onSave }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("spending");
  const clean = name.trim().replace(/\s+/g, " ");
  const dup = existing.some(c => c.toLowerCase() === clean.toLowerCase());
  const ok = clean.length > 0 && clean.length <= 40 && !dup;
  const hints = {
    spending: "Counts toward spending and budgets, like Dining or Shopping. e.g. Pets, Car Maintenance",
    saving: "Money you move to savings or investments (e.g. Webull, a 401k, an emergency fund). Shown as \"saved & invested\", not spending",
    income: "Counts as income, e.g. Side gig, Rental income",
  };
  return (
    <Modal title="New category" onClose={onClose} width={460}
      footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={() => onSave(clean, kind)}>Create</Button></>}>
      <div style={{ display: "grid", gap: 12 }}>
        <Field label="Name" hint={dup ? "You already have a category with that name." : null}>
          <input autoFocus style={inputStyle} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === "Enter" && ok && onSave(clean, kind)} />
        </Field>
        <Field label="Counts as" hint={hints[kind]}>
          <select style={inputStyle} value={kind} onChange={e => setKind(e.target.value)}>
            {CATEGORY_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

// Click a description to rename it. Enter saves, Esc cancels. The bank's original
// wording is shown underneath and is still used to spot duplicate imports.
function DescriptionCell({ t, onSave }) {
  const [edit, setEdit] = useState(null);
  if (edit != null) {
    const done = save => { if (save) onSave(edit); setEdit(null); };
    return (
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input autoFocus value={edit} onChange={e => setEdit(e.target.value)} onFocus={e => e.target.select()}
          onKeyDown={e => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); }}
          onBlur={() => done(true)} style={{ ...inputStyle, padding: "5px 8px" }} />
        {t.originalDescription && (
          <button type="button" title="Go back to the bank's wording" onMouseDown={e => { e.preventDefault(); onSave(t.originalDescription); setEdit(null); }}
            style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 12, whiteSpace: "nowrap" }}>Use bank's name</button>
        )}
      </div>
    );
  }
  return (
    <div onClick={() => setEdit(t.description)} title="Click to rename" style={{ cursor: "text" }} className="desc-cell">
      {t.description} <span className="desc-pencil" style={{ color: C.muted, fontSize: 11 }}>✎</span>
      {t.originalDescription && <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }} title="What your bank calls it">Bank: {t.originalDescription}</div>}
    </div>
  );
}
