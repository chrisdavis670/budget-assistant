import { useEffect, useState } from "react";
import { C, MONO, Modal, Button, Field, inputStyle, money, th, td } from "./ui.jsx";
import { csvToTransactions, looksSignFlipped } from "../lib/csv.js";
import { extractFromDocument, hashString } from "../lib/ai.js";
import { guessCategoryWithSource, merchantKey, categoryColor, findTransferPairs } from "../lib/categorize.js";
import { BANKS, guessAccountParts, joinAccount, splitAccount } from "../lib/accounts.js";
import { looksLikeLoan, analyzeLoan } from "../lib/loans.js";
import { missingInfo, cleanDebtFields, estimateTermMonths, DAY_FIELDS, validDay, cardMinimum } from "../lib/debtinfo.js";
import { logError } from "../lib/errors.js";

const ACCOUNT_TYPES = [["checking", "Checking"], ["savings", "Savings"], ["credit_card", "Credit card"], ["loan", "Loan (auto, personal, mortgage)"]];
const absKey = t => `${t.date}|${Math.abs(Number(t.amount)).toFixed(2)}|${String(t.originalDescription || t.description).toUpperCase().replace(/\s+/g, " ").trim()}`;

const dupKey = t => `${t.date}|${Number(t.amount).toFixed(2)}|${String(t.originalDescription || t.description).toUpperCase().replace(/\s+/g, " ").trim()}`;


// files: [{ name, ext, text?, base64? }]
export default function ImportModal({ files, existing, debts = [], rules, settings, aiCache, onCacheDoc, onClose, onImport }) {
  const [items, setItems] = useState(() => files.map(f => ({ file: f, status: "pending" })));
  const knownAccounts = [...new Set(existing.map(t => t.account).filter(Boolean))].sort();
  const knownBanks = [...new Set(knownAccounts.map(a => splitAccount(a).bank).filter(Boolean))];
  const bankOptions = [...new Set([...BANKS, ...knownBanks])].sort((a, b) => a.localeCompare(b));

  // Prefer an account you've already used, so repeat imports land in the same place
  // Card / loan accounts you've set up before keep their type on every import
  const knownType = account => (debts.find(d => d.account === account && ["credit_card", "loan"].includes(d.kind)) || {}).kind || null;

  const pickAccount = guess => {
    const exact = knownAccounts.find(a => a.toLowerCase() === joinAccount(guess.bank, guess.nickname).toLowerCase());
    if (exact) return splitAccount(exact, knownBanks);
    if (guess.bank && !guess.nickname) {
      const same = knownAccounts.filter(a => splitAccount(a, knownBanks).bank === guess.bank);
      if (same.length === 1) return splitAccount(same[0], knownBanks);
    }
    return guess;
  };

  const setItem = (i, patch) => setItems(list => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const applyDoc = (i, f, res, fromCache) => {
    const s = res.summary || {};
    const isDebt = ["credit_card", "loan"].includes(res.account_type) && Number(s.ending_balance) > 0;
    setItem(i, {
      status: "ready", raw: res.transactions, skipped: 0, flip: false, kind: "ai", fromCache,
      ...pickAccount(guessAccountParts(f.name, [], res.account_name || "")),
      accountType: (() => { const pk = pickAccount(guessAccountParts(f.name, [], res.account_name || "")); return knownType(joinAccount(pk.bank, pk.nickname)); })()
        || (["checking", "savings", "credit_card", "loan"].includes(res.account_type) ? res.account_type : "checking"),
      docDebt: isDebt ? { balance: Number(s.ending_balance), apr: Number(s.apr) || 0, minPayment: Number(s.minimum_payment) || 0, dueDay: s.payment_due_date ? Number(String(s.payment_due_date).slice(8, 10)) : "" } : null,
    });
  };

  // CSVs are read right away (free). PDFs/photos wait for you to say go, unless
  // this exact file was read before, in which case the saved result is reused for free.
  useEffect(() => {
    let firstLoan = null; // several files from the same loan usually come together
    files.forEach((f, i) => {
      try {
        if (f.ext === "csv") {
          const { transactions, skipped, columns } = csvToTransactions(f.text);
          const isLoan = looksLikeLoan(transactions, f.name);
          const flip = !isLoan && !columns.signed && looksSignFlipped(transactions);
          const parts = guessAccountParts(f.name, columns.header);
          if (isLoan && !parts.nickname) parts.nickname = /AUTO|VEHICLE|GAP INSURANCE|DEALER/i.test(transactions.map(t => t.description).join(" ")) ? "Auto Loan" : "Loan";
          if (isLoan && !parts.bank && firstLoan) Object.assign(parts, firstLoan);
          if (isLoan && !firstLoan) firstLoan = { ...parts };
          const accountType = isLoan ? "loan" : /credit card/i.test(parts.nickname) ? "credit_card" : "checking";
          const picked = pickAccount(parts);
          const remembered = knownType(joinAccount(picked.bank, picked.nickname));
          setItem(i, { status: "ready", raw: transactions, skipped, flip: remembered === "loan" ? false : flip, ...picked, accountType: remembered || accountType, kind: "csv",
            // Files only move together when the file itself said which account it is (same card
            // ending, the same loan…). Two generic "transactions.csv" files stay separate.
            linkKey: parts.nickname ? joinAccount(picked.bank, picked.nickname) : null });
        } else {
          const hash = hashString(f.base64);
          const cached = aiCache?.docs?.[hash];
          if (cached) applyDoc(i, f, cached.result, true);
          else setItem(i, { status: "confirm", hash });
        }
      } catch (e) {
        logError("Import", e);
        setItem(i, { status: "error", error: e.message });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  const [reading, setReading] = useState(false);
  const readDocs = async () => {
    setReading(true);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.status !== "confirm") continue;
      setItem(i, { status: "working" });
      try {
        const res = await extractFromDocument(settings, it.file);
        onCacheDoc(it.hash, res);
        applyDoc(i, it.file, res, false);
      } catch (e) {
        logError("Import", e);
        setItem(i, { status: "error", error: e.message });
        if (/AI requests for this month|API key/.test(e.message)) break; // no point trying the rest
      }
    }
    setReading(false);
  };
  const toRead = items.filter(i => i.status === "confirm").length;

  const existingKeys = new Set(existing.map(dupKey));
  const prepared = items.map(it => {
    if (it.status !== "ready") return { ...it, rows: [], dupes: 0, fixes: {} };
    it = { ...it, account: joinAccount(it.bank, it.nickname) };
    const isLoan = it.accountType === "loan";
    let source = it.raw, loan = null;
    if (isLoan && it.raw.some(r => r.balance != null)) { loan = analyzeLoan(it.raw); source = loan.rows; }
    // Rows already in the app from this account, possibly imported before as the wrong type
    const sameAccount = new Map(existing.filter(t => t.account === it.account).map(t => [absKey(t), t]));
    let dupes = 0;
    const rows = [], fixes = {};
    for (const r of source) {
      const t = { ...r, amount: !loan && it.flip ? -r.amount : r.amount };
      const guess = isLoan ? { category: "Transfer", source: "store" } : guessCategoryWithSource(t.description, t.amount, rules, it.accountType, t.bankCategory);
      const category = guess.category;
      // Loans: the same row imported earlier as the wrong type. Any account: the same row
      // imported earlier with the opposite sign (the file needed "flip signs"). Fix it in place.
      const match = sameAccount.get(absKey(t));
      const old = match && (isLoan || (Number(match.amount) === -Number(t.amount) && Number(t.amount) !== 0)) ? match : null;
      if (!old && existingKeys.has(dupKey(t))) { dupes++; continue; }
      if (old) {
        dupes++;
        // Keep a category you picked yourself; replace one that was only guessed from the wrong sign
        const keep = !isLoan && old.category && !["Income", "Uncategorized"].includes(old.category);
        const cat = keep ? old.category : category;
        if (old.amount !== t.amount || old.category !== cat) fixes[old.id] = { amount: t.amount, category: cat };
        continue;
      }
      const { balance, ...clean } = t;
      rows.push({ ...clean, category, merchant: merchantKey(t.description), ...(guess.source === "bank" ? { categorySource: "bank" } : {}) });
    }
    // What this file can tell us about the debt itself, on top of what's already saved
    const isDebtAccount = isLoan || it.accountType === "credit_card";
    const saved = isDebtAccount ? debts.find(d => d.account === it.account) || debts.find(d => d.name.toLowerCase() === it.account.toLowerCase()) : null;
    const fromFile = loan
      ? cleanDebtFields({ balance: loan.balance, apr: loan.apr, minPayment: loan.payment, dueDay: loan.dueDay, originalAmount: loan.originalAmount, startDate: loan.startDate, asOf: loan.asOf })
      : cleanDebtFields(it.docDebt || {});
    let debt = null;
    if (isDebtAccount) {
      const blank = { balance: "", apr: "", minPayment: "", dueDay: "", closingDay: "", creditLimit: "", originalAmount: "", startDate: "", termMonths: "" };
      const merged = { ...blank, ...cleanDebtFields(saved || {}), ...fromFile };
      const est = isLoan && !merged.termMonths ? estimateTermMonths(merged.originalAmount, merged.apr, merged.minPayment) : null;
      if (est) merged.termMonths = est;
      const edited = { ...merged, ...(it.debtEdit || {}) };
      const needsInfo = missingInfo({ ...edited, kind: it.accountType }).some(m => m.required);
      debt = {
        add: !saved || needsInfo || Object.keys(fromFile).some(k => k !== "asOf" && String(fromFile[k]) !== String(saved[k] ?? "")),
        ...edited,
        name: it.debtEdit?.name || saved?.name || it.account, account: it.account, kind: it.accountType,
        aprEstimated: loan?.apr != null && !(it.debtEdit && "apr" in it.debtEdit),
        termEstimated: !!est && !(it.debtEdit && "termMonths" in it.debtEdit),
        exists: !!saved,
        ...(it.debtEdit && "add" in it.debtEdit ? { add: it.debtEdit.add } : {}),
      };
    }
    return { ...it, rows, dupes, fixes, loan, debt };
  });

  // Spot money moving between your own accounts (Ally → Chase by Zelle, Chase → your car loan…)
  const loanAccounts = new Set([
    ...prepared.filter(p => p.accountType === "loan" && p.account).map(p => p.account),
    ...debts.filter(d => d.kind === "loan" && d.account).map(d => d.account),
  ]);
  const flat = prepared.flatMap((p, fi) => p.rows.map((r, ri) => ({ ...r, account: p.account, fi, ri })));
  // Rows being corrected (wrong sign before) are matched using their corrected amount
  const allFixes = Object.assign({}, ...prepared.map(p => p.fixes));
  const existingNow = existing.map(t => (allFixes[t.id] ? { ...t, ...allFixes[t.id] } : t));
  const pairs = findTransferPairs(flat, existingNow, 4, loanAccounts);
  for (const [i, cat] of pairs.newCats) {
    const f = flat[i];
    prepared[f.fi].rows[f.ri] = { ...prepared[f.fi].rows[f.ri], category: cat, pairedTransfer: true };
  }
  const transferCount = pairs.newIdx.size + pairs.existingIds.size;
  const updates = {};
  for (const p of prepared) Object.assign(updates, p.fixes);
  for (const [id, cat] of pairs.existingCats) updates[id] = { ...(updates[id] || {}), category: cat };
  const fixCount = prepared.reduce((s, p) => s + Object.keys(p.fixes).length, 0);

  // Files from the same account (per the file itself) stay together when you rename one of them
  const update = (i, patch) => {
    if (!("bank" in patch || "nickname" in patch)) return setItem(i, patch);
    setItems(list => {
      const me = list[i];
      const linked = x => me.linkKey && x.linkKey === me.linkKey && x.status === "ready" && x.accountType === me.accountType;
      return list.map((x, j) => (j === i || linked(x) ? { ...x, ...patch, linkKey: me.linkKey } : x));
    });
  };
  const total = prepared.reduce((s, p) => s + p.rows.length, 0);
  const busy = items.some(i => i.status === "pending" || i.status === "working" || i.status === "confirm");
  const debtUpdates = prepared.filter(p => p.debt?.add).length;
  const missingAccount = prepared.some(p => p.status === "ready" && !p.account);

  const confirm = () => {
    const txs = [], debts = [];
    for (const p of prepared) {
      for (const { pairedTransfer, loanKind, categorySource, ...r } of p.rows) txs.push({ ...r, account: p.account, source: p.file.name, ...(categorySource && !pairedTransfer ? { categorySource } : {}) });
      if (p.debt?.add) {
        const { add, aprEstimated, termEstimated, exists, ...d } = p.debt;
        // A balance you typed in is "as of today", so later card transactions keep it current
        if (p.debtEdit && "balance" in p.debtEdit && !d.asOf) d.asOf = new Date().toISOString().slice(0, 10);
        const nums = ["balance", "apr", "minPayment", "dueDay", "closingDay", "creditLimit", "originalAmount", "termMonths"];
        for (const k of nums) if (d[k] !== "" && d[k] != null) d[k] = Number(d[k]);
        debts.push(cleanDebtFields(d));
      }
    }
    // Several files for the same loan/card: combine them, newest file wins (current balance)
    const byAccount = new Map();
    for (const d of [...debts].sort((a, b) => (a.asOf || "").localeCompare(b.asOf || ""))) {
      const k = d.account || d.name;
      byAccount.set(k, { ...(byAccount.get(k) || {}), ...d });
    }
    debts.length = 0;
    for (const { asOf, ...d } of byAccount.values()) debts.push(asOf && d.balance != null ? { ...d, balanceAsOf: asOf } : d);
    onImport(txs, debts, updates, prepared.filter(p => p.status === "ready").map(p => ({ file: p.file.name, account: p.account, count: p.rows.length })));
  };

  return (
    <Modal title="Import statements" onClose={onClose} width={900}
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        {toRead > 0 && !reading && (
          <Button kind="primary" onClick={readDocs}>Read {toRead} document{toRead === 1 ? "" : "s"} with Claude ({toRead} AI request{toRead === 1 ? "" : "s"})</Button>
        )}
        <Button kind="primary" disabled={busy || (total === 0 && !debtUpdates && !fixCount) || missingAccount} onClick={confirm}>
          {toRead > 0 && !reading ? "Import" : busy ? "Reading files…" : total === 0 && (debtUpdates || fixCount) ? "Save updates" : missingAccount ? "Choose a bank for each file" : `Import ${total} transaction${total === 1 ? "" : "s"}`}
        </Button>
      </>}>
      <div style={{ display: "grid", gap: 16 }}>
        {prepared.map((p, i) => (
          <div key={i} style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: 14, background: C.bg }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{p.file.name}</div>
              <div style={{ fontSize: 12, color: p.status === "error" ? C.loss : C.muted }}>
                {p.status === "pending" && "Waiting…"}
                {p.status === "confirm" && "Needs Claude to read it (1 AI request). Click the button below when ready."}
                {p.status === "working" && (p.file.ext === "csv" ? "Reading…" : "Claude is reading this document… (can take a minute)")}
                {p.status === "ready" && p.fromCache && "Read before, so no charge · "}
                {p.status === "ready" && `${p.rows.length} new · ${p.dupes} already imported${p.skipped ? ` · ${p.skipped} unreadable rows skipped` : ""}`}
                {p.status === "error" && p.error}
              </div>
            </div>

            {p.status === "ready" && (
              <>
                {p.account && <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>Saved as <b style={{ color: C.text }}>{p.account}</b>{knownAccounts.includes(p.account) ? " (existing account)" : " (new account)"}</div>}
                <div style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 10 }}>
                  {knownAccounts.length > 0 && (
                    <Field label="Account you've used before" style={{ width: 230 }}>
                      <select style={inputStyle} value={knownAccounts.includes(p.account) ? p.account : ""}
                        onChange={e => e.target.value && update(i, { ...splitAccount(e.target.value, knownBanks), otherBank: false, ...(knownType(e.target.value) ? { accountType: knownType(e.target.value), debtEdit: null } : {}) })}>
                        <option value="">New account…</option>
                        {knownAccounts.map(a => <option key={a}>{a}</option>)}
                      </select>
                    </Field>
                  )}
                  <Field label="Bank" style={{ width: 190 }}>
                    {p.otherBank || (p.bank && !bankOptions.includes(p.bank)) ? (
                      <input autoFocus style={inputStyle} value={p.bank} placeholder="Bank name" onChange={e => update(i, { bank: e.target.value, otherBank: true })} />
                    ) : (
                      <select style={{ ...inputStyle, borderColor: p.bank ? C.border : C.yellow + "aa" }} value={p.bank}
                        onChange={e => update(i, e.target.value === "__other__" ? { bank: "", otherBank: true } : { bank: e.target.value })}>
                        <option value="">Choose bank…</option>
                        {bankOptions.map(b => <option key={b}>{b}</option>)}
                        <option value="__other__">Other…</option>
                      </select>
                    )}
                  </Field>
                  <Field label="Account" style={{ width: 200 }}>
                    <input style={inputStyle} value={p.nickname} placeholder="e.g. Checking, Freedom card ...1234"
                      onChange={e => update(i, { nickname: e.target.value })} />
                  </Field>
                  <Field label="Type" style={{ width: 210 }}>
                    <select style={inputStyle} value={p.accountType} onChange={e => update(i, { accountType: e.target.value, debtEdit: null })}>
                      {ACCOUNT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </Field>
                  {p.kind === "csv" && p.accountType !== "loan" && (
                    <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center", paddingBottom: 8, cursor: "pointer", flexBasis: "100%" }}>
                      <input type="checkbox" checked={p.flip} onChange={e => update(i, { flip: e.target.checked })} />
                      Purchases show as positive numbers in this file (flip signs)
                    </label>
                  )}
                </div>

                {p.accountType === "loan" && (
                  <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.5, marginBottom: 10 }}>
                    Loan file: payments here are the same money that left your checking, so they're saved as <b style={{ color: C.text }}>Transfer</b> and
                    don't count twice. When the matching payment from your bank account is in the app, that side is marked <b style={{ color: C.text }}>Debt Payments</b>.
                    The original loan amount and fees aren't counted as spending.
                    {p.loan && p.loan.payments === 0 && <span style={{ color: C.yellow }}> No payments found. Check that this is the right file.</span>}
                  </div>
                )}

                {p.debt && <DebtBox p={p} onEdit={patch => update(i, { debtEdit: { ...(p.debtEdit || {}), ...patch } })} />}

                {p.rows.length > 0 && (
                  <div style={{ maxHeight: 220, overflow: "auto", border: `1px solid ${C.border}`, borderRadius: 8 }}>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead><tr><th style={th}>Date</th><th style={th}>Description</th><th style={th}>Category</th><th style={{ ...th, textAlign: "right" }}>Amount</th></tr></thead>
                      <tbody>
                        {p.rows.slice(0, 50).map((r, k) => (
                          <tr key={k}>
                            <td style={{ ...td, fontFamily: MONO, whiteSpace: "nowrap" }}>{r.date}</td>
                            <td style={td}>{r.description}</td>
                            <td style={td}><span style={{ color: categoryColor(r.category) }}>●</span> {r.category}
                              {r.loanKind === "payment" && <span style={{ color: C.muted, fontSize: 11 }}> (loan payment received)</span>}
                              {r.loanKind === "advance" && <span style={{ color: C.muted, fontSize: 11 }}> (added to loan, not spending)</span>}
                              {!r.loanKind && r.pairedTransfer && <span style={{ color: C.muted, fontSize: 11 }}> (between your accounts)</span>}
                              {!r.pairedTransfer && r.categorySource === "bank" && <span style={{ color: C.yellow, fontSize: 11 }} title={`Your bank calls it "${r.bankCategory}"`}> (bank's guess)</span>}</td>
                            <td style={{ ...td, textAlign: "right", fontFamily: MONO, color: r.amount < 0 ? C.text : C.accent }}>{money(r.amount, { sign: true })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {p.rows.length > 50 && <div style={{ padding: 8, fontSize: 12, color: C.muted }}>…and {p.rows.length - 50} more</div>}
                  </div>
                )}
              </>
            )}
          </div>
        ))}
        {fixCount > 0 && (
          <div style={{ fontSize: 13, background: "#3b82f611", border: `1px solid ${C.blue}55`, borderRadius: 8, padding: 10 }}>
            {fixCount} transaction{fixCount === 1 ? " was" : "s were"} already imported from this file with the wrong sign or account type. They'll be corrected (not added again).
          </div>
        )}
        {transferCount > 0 && (
          <div style={{ fontSize: 13, background: C.accentDim, border: `1px solid ${C.accent}55`, borderRadius: 8, padding: 10 }}>
            Found {transferCount} transactions that are money moving between your own accounts (same amount out of one, into another, within a few days).
            They'll be marked <b>Transfer</b> so they don't count twice{loanAccounts.size ? <>, except payments into a loan, which count once as <b>Debt Payments</b></> : null}.
          </div>
        )}
        <div style={{ fontSize: 12, color: C.muted }}>
          Categories are first guesses. You can fix any of them on the Transactions tab, and the app will remember your choice for that store.
        </div>
      </div>
    </Modal>
  );
}

// The yellow "Debts tab" box: everything we know about this card/loan, editable,
// with anything still missing outlined so you can fill it in right here.
function DebtBox({ p, onEdit }) {
  const d = p.debt;
  const missing = new Set(missingInfo(d).filter(m => m.required).map(m => m.field));
  const badDay = f => DAY_FIELDS.includes(f) && d[f] !== "" && d[f] != null && !validDay(d[f]);
  const num = (field, label, opts = {}) => (
    <Field label={label} hint={badDay(field) ? <span style={{ color: C.loss }}>Must be a day of the month, 1–31</span> : opts.hint}>
      <input type={opts.type || "number"} step={opts.step || "any"} min={opts.min} max={opts.max}
        style={{ ...inputStyle, fontFamily: MONO, borderColor: badDay(field) ? C.loss : missing.has(field) ? C.yellow + "cc" : C.border }}
        value={d[field] ?? ""} placeholder={opts.placeholder || (missing.has(field) ? "needed" : "")}
        onChange={e => onEdit({ [field]: opts.type === "date" ? e.target.value : e.target.value === "" ? "" : +e.target.value })} />
    </Field>
  );
  const isLoan = d.kind === "loan";
  return (
    <div style={{ border: `1px solid ${C.yellow}55`, background: "#f5c51811", borderRadius: 8, padding: 12, marginBottom: 10, fontSize: 13 }}>
      <label style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer", marginBottom: d.add ? 10 : 0 }}>
        <input type="checkbox" checked={d.add} onChange={e => onEdit({ add: e.target.checked })} />
        <span><b>{d.exists ? "Update" : "Add to"} your Debts tab</b>
          {p.loan?.lastPayment && <span style={{ color: C.muted }}> · last payment {p.loan.lastPayment}</span>}
          {d.add && missing.size > 0 && <span style={{ color: C.yellow }}> · {missing.size} detail{missing.size === 1 ? "" : "s"} still needed (outlined). Fill in now or later from the Debts tab</span>}
        </span>
      </label>
      {d.add && (
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr 1fr 0.8fr", gap: 10 }}>
            <Field label="Name"><input style={inputStyle} value={d.name} onChange={e => onEdit({ name: e.target.value })} /></Field>
            {num("balance", "Balance owed", { hint: !isLoan && !p.docDebt ? "From your card's app or statement" : null })}
            {num("apr", "APR %", { step: "0.01", hint: d.aprEstimated ? "Worked out from your balance history" : null })}
            {isLoan || d.minMode === "fixed" ? num("minPayment", isLoan ? "Monthly payment" : "Minimum payment")
              : <Field label="Minimum payment" hint="1% of balance + interest, at least $35. Adjust on the Debts tab"><div style={{ ...inputStyle, fontFamily: MONO, color: C.muted }}>{money(cardMinimum(d.balance, d.apr, d.minPct ?? 1, d.minFloor ?? 35))}</div></Field>}
            {num("dueDay", "Due day", { min: 1, max: 31, hint: isLoan && missing.has("dueDay") && p.loan ? "Payments vary: check your statement" : null })}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1.6fr", gap: 10 }}>
            {isLoan ? (
              <>
                {num("originalAmount", "Original amount", { hint: p.loan?.originalAmount ? "Amount financed + add-ons, from the file" : null })}
                {num("startDate", "Loan start date", { type: "date" })}
                {num("termMonths", "Term (months)", { min: 1, hint: d.termEstimated ? "Estimated from amount, APR & payment. Check your contract" : null })}
              </>
            ) : (
              <>
                {num("closingDay", "Statement closing day", { min: 1, max: 31, hint: "Printed on your statement" })}
                {num("creditLimit", "Credit limit")}
                <div />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
