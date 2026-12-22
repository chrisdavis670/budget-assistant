import { useMemo, useState } from "react";
import { C, MONO, Card, Button, ProgressBar, inputStyle, money, MultiSelect } from "./ui.jsx";
import { categoryList, categoryKind, categoryColor } from "../lib/categorize.js";
import { monthSummary, monthLabel, prevMonths, monthsWithData } from "../lib/report.js";

export default function Budgets({ data, month: startMonth, actions }) {
  const { budgets } = data;
  const BUDGETABLE = categoryList(data.categories).filter(c => categoryKind(c) === "spending" && c !== "Uncategorized");
  const [month, setMonth] = useState(startMonth);
  const [account, setAccount] = useState([]); // [] = all accounts
  const [cats, setCats] = useState([]); // [] = all categories
  const [onlyBudgeted, setOnlyBudgeted] = useState(false);
  const accounts = useMemo(() => [...new Set(data.transactions.map(t => t.account).filter(Boolean))].sort(), [data.transactions]);
  const months = useMemo(() => {
    const m = new Set(monthsWithData(data.transactions));
    m.add(new Date().toISOString().slice(0, 7));
    return [...m].sort().reverse();
  }, [data.transactions]);
  const transactions = useMemo(() => !account.length ? data.transactions : data.transactions.filter(t => account.includes(t.account)), [data.transactions, account]);
  const summary = useMemo(() => monthSummary(transactions, month), [transactions, month]);
  const history = useMemo(() => prevMonths(month, 3).map(m => monthSummary(transactions, m)).filter(s => s.count > 0), [transactions, month]);
  // Suggestions always use every account, since a budget covers all your spending
  const historyAll = useMemo(() => prevMonths(month, 3).map(m => monthSummary(data.transactions, m)).filter(s => s.count > 0), [data.transactions, month]);
  const [drafts, setDrafts] = useState({});

  const spentOf = cat => summary.categories.find(c => c.category === cat)?.spent || 0;
  const avgOf = cat => history.length ? history.reduce((s, h) => s + (h.categories.find(c => c.category === cat)?.spent || 0), 0) / history.length : 0;
  const limitOf = cat => budgets.find(b => b.category === cat)?.monthlyLimit;

  const commit = cat => {
    if (!(cat in drafts)) return;
    const v = parseFloat(drafts[cat]);
    actions.setBudget(cat, isNaN(v) || v <= 0 ? null : Math.round(v * 100) / 100);
    setDrafts(d => { const n = { ...d }; delete n[cat]; return n; });
  };

  // Plain math: average of the last 3 months, rounded up to the next $10
  const suggest = () => {
    for (const cat of BUDGETABLE) {
      const avg = historyAll.reduce((s, h) => s + (h.categories.find(c => c.category === cat)?.spent || 0), 0) / historyAll.length;
      if (avg >= 10 && !limitOf(cat)) actions.setBudget(cat, Math.ceil(avg / 10) * 10);
    }
  };

  const totalBudget = budgets.reduce((s, b) => s + (Number(b.monthlyLimit) || 0), 0);
  const totalSpentInBudgeted = budgets.reduce((s, b) => s + spentOf(b.category), 0);
  const rows = [...BUDGETABLE].filter(c => (!onlyBudgeted || limitOf(c)) && (!cats.length || cats.includes(c))).sort((a, b) => (limitOf(b) ? 1 : 0) - (limitOf(a) ? 1 : 0) || spentOf(b) + avgOf(b) - spentOf(a) - avgOf(a));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <select value={month} onChange={e => setMonth(e.target.value)} style={{ ...inputStyle, width: 190 }}>
          {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        {accounts.length > 1 && (
          <MultiSelect width={220} allLabel="All accounts" noun="accounts" value={account} onChange={setAccount} options={accounts} />
        )}
        <MultiSelect width={190} allLabel="All categories" noun="categories" value={cats} onChange={setCats} options={BUDGETABLE} />
        <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center", cursor: "pointer", marginLeft: 6 }}>
          <input type="checkbox" checked={onlyBudgeted} onChange={e => setOnlyBudgeted(e.target.checked)} />
          Only categories with a budget
        </label>
        {(month !== startMonth || account.length > 0 || cats.length > 0 || onlyBudgeted) && (
          <Button small kind="ghost" style={{ color: C.accent }} onClick={() => { setMonth(startMonth); setAccount([]); setCats([]); setOnlyBudgeted(false); }}>✕ Clear filters</Button>
        )}
        {account.length > 0 && <span style={{ fontSize: 12, color: C.yellow }}>Showing spending from {account.length === 1 ? account[0] : `${account.length} accounts`} only. Budgets still apply to all accounts combined.</span>}
      </div>
      <Card title={`Budgets for ${monthLabel(month)}`} right={
        <Button small onClick={suggest} disabled={historyAll.length === 0} title="Sets a budget for each category you haven't budgeted yet, based on your last 3 months">
          Suggest from my last 3 months
        </Button>}>
        <div style={{ display: "flex", gap: 30, fontSize: 13, marginBottom: 16 }}>
          <div>Budgeted <b style={{ fontFamily: MONO }}>{money(totalBudget, { cents: false })}</b>/mo</div>
          <div>Spent in budgeted categories <b style={{ fontFamily: MONO, color: totalSpentInBudgeted > totalBudget ? C.loss : C.text }}>{money(totalSpentInBudgeted, { cents: false })}</b></div>
          {summary.income > 0 && <div>Income this month <b style={{ fontFamily: MONO, color: C.accent }}>{money(summary.income, { cents: false })}</b></div>}
        </div>
        <div className="budget-grid" style={{ display: "grid", gridTemplateColumns: "minmax(110px, 200px) minmax(100px, 140px) minmax(0, 1fr) minmax(80px, 120px) minmax(80px, 120px)", gap: "10px 16px", alignItems: "center", fontSize: 13 }}>
          <div style={{ color: C.muted, fontSize: 11, fontWeight: 700 }}>CATEGORY</div>
          <div style={{ color: C.muted, fontSize: 11, fontWeight: 700 }}>MONTHLY BUDGET</div>
          <div style={{ color: C.muted, fontSize: 11, fontWeight: 700 }}>PROGRESS</div>
          <div style={{ color: C.muted, fontSize: 11, fontWeight: 700, textAlign: "right" }}>SPENT</div>
          <div style={{ color: C.muted, fontSize: 11, fontWeight: 700, textAlign: "right" }}>3-MO AVG</div>
          {rows.map(cat => {
            const limit = limitOf(cat), spent = spentOf(cat);
            return [
              <div key={cat + "n"}><span style={{ color: categoryColor(cat) }}>●</span> {cat}</div>,
              <input key={cat + "i"} type="number" min="0" step="10" placeholder="No budget"
                value={cat in drafts ? drafts[cat] : limit ?? ""}
                onChange={e => setDrafts(d => ({ ...d, [cat]: e.target.value }))}
                onBlur={() => commit(cat)} onKeyDown={e => e.key === "Enter" && e.currentTarget.blur()}
                style={{ ...inputStyle, padding: "5px 8px", fontFamily: MONO }} />,
              <div key={cat + "p"}>{limit ? <ProgressBar value={spent} max={limit} color={categoryColor(cat)} /> : <span style={{ color: C.muted, fontSize: 12 }}>–</span>}</div>,
              <div key={cat + "s"} style={{ textAlign: "right", fontFamily: MONO, color: limit && spent > limit ? C.loss : C.text }}>{money(spent)}</div>,
              <div key={cat + "a"} style={{ textAlign: "right", fontFamily: MONO, color: C.muted }}>{money(avgOf(cat), { cents: false })}</div>,
            ];
          })}
        </div>
      </Card>
    </div>
  );
}
