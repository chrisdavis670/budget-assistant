// ── Statement CSV parsing ────────────────────────────────────────────────────
// Turns a bank / credit-card CSV export into normalized transactions:
//   { date: "YYYY-MM-DD", description, amount }   (amount < 0 = money out)

export function parseCSVText(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some(c => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some(c => c.trim() !== "")) rows.push(row);
  return rows.map(r => r.map(c => c.trim()));
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = n => String(n).padStart(2, "0");

export function parseDate(raw) {
  if (!raw) return null;
  const v = String(raw).trim();
  let m;
  if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return valid(+m[1], +m[2], +m[3]);
  if ((m = v.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/))) {
    let y = +m[3]; if (y < 100) y += 2000;
    return valid(y, +m[1], +m[2]); // US order: month/day/year
  }
  if ((m = v.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/))) {
    const mo = MONTHS[m[1].toLowerCase().slice(0, 3)];
    return mo ? valid(+m[3], mo, +m[2]) : null;
  }
  if ((m = v.match(/^(\d{1,2}) ([A-Za-z]{3,9}) (\d{4})$/))) {
    const mo = MONTHS[m[2].toLowerCase().slice(0, 3)];
    return mo ? valid(+m[3], mo, +m[1]) : null;
  }
  return null;
}

function valid(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

export function parseAmount(raw) {
  if (raw == null) return null;
  let v = String(raw).trim();
  if (!v) return null;
  let neg = false;
  if (/^\(.*\)$/.test(v)) { neg = true; v = v.slice(1, -1); }
  if (/\bCR$/i.test(v)) v = v.replace(/\s*CR$/i, "");
  if (/\bDR$/i.test(v)) { neg = true; v = v.replace(/\s*DR$/i, ""); }
  v = v.replace(/[$£€,\s]/g, "");
  if (v.startsWith("-")) { neg = !neg; v = v.slice(1); }
  else if (v.startsWith("+")) v = v.slice(1);
  if (!/^\d*\.?\d+$/.test(v)) return null;
  const n = Math.round(parseFloat(v) * 100) / 100;
  return neg ? -n : n;
}

const COLS = {
  date: ["transaction date", "trans. date", "trans date", "date", "posted date", "posting date", "post date"],
  description: ["description", "payee", "merchant", "name", "transaction description", "details", "memo", "narrative"],
  amount: ["amount", "transaction amount", "amount (usd)"],
  debit: ["debit", "withdrawal", "withdrawals", "money out", "debit amount", "charges"],
  credit: ["credit", "deposit", "deposits", "money in", "credit amount", "payments"],
  // A separate column saying whether each (unsigned) amount is money in or out
  indicator: ["credit debit indicator", "debit credit indicator", "credit/debit indicator", "debit/credit indicator", "debit/credit", "credit/debit", "dr/cr", "cr/dr", "debit or credit", "credit or debit"],
  balance: ["balance", "running balance", "ledger balance", "principal balance", "loan balance"],
  // The bank's own category (Chase cards, many credit unions)
  bankCategory: ["category", "transaction category", "categories", "spending category"],
};

function findCol(header, names) {
  for (const n of names) {
    const i = header.indexOf(n);
    if (i !== -1) return i;
  }
  return -1;
}

// Finds the header row + which columns hold what. Returns null if it can't tell.
export function detectColumns(rows) {
  for (let h = 0; h < Math.min(rows.length, 15); h++) {
    const header = rows[h].map(c => c.toLowerCase().replace(/\s+/g, " ").trim());
    const map = {
      date: findCol(header, COLS.date),
      description: findCol(header, COLS.description),
      amount: findCol(header, COLS.amount),
      debit: findCol(header, COLS.debit),
      credit: findCol(header, COLS.credit),
      balance: findCol(header, COLS.balance),
      indicator: findCol(header, COLS.indicator),
      bankCategory: findCol(header, COLS.bankCategory),
    };
    if (map.date !== -1 && map.description !== -1 && (map.amount !== -1 || map.debit !== -1 || map.credit !== -1)) {
      return { headerRow: h, map, header: rows[h] };
    }
  }
  return null;
}

// Returns { transactions, skipped, columns } or throws with a readable message.
export function csvToTransactions(text) {
  const rows = parseCSVText(text);
  if (rows.length < 2) throw new Error("That file doesn't have any rows to import.");
  const cols = detectColumns(rows);
  if (!cols) throw new Error("Couldn't find Date, Description and Amount columns in this CSV.");
  const { map } = cols;
  const transactions = [];
  let skipped = 0;
  for (const r of rows.slice(cols.headerRow + 1)) {
    const date = parseDate(r[map.date]);
    const description = (r[map.description] || "").replace(/\s+/g, " ").trim();
    let amount = null;
    if (map.amount !== -1) amount = parseAmount(r[map.amount]);
    if (amount != null && map.indicator !== -1) { // "Debit"/"Credit" next to an unsigned amount
      const ind = String(r[map.indicator] || "").trim().toLowerCase();
      if (/^(debit|dr|d|withdrawal)$/.test(ind)) amount = -Math.abs(amount);
      else if (/^(credit|cr|c|deposit)$/.test(ind)) amount = Math.abs(amount);
    }
    if (amount == null && (map.debit !== -1 || map.credit !== -1)) {
      const d = map.debit !== -1 ? parseAmount(r[map.debit]) : null;
      const c = map.credit !== -1 ? parseAmount(r[map.credit]) : null;
      if (d != null && d !== 0) amount = -Math.abs(d);
      else if (c != null && c !== 0) amount = Math.abs(c);
      else if (d === 0 || c === 0) amount = 0;
    }
    if (!date || !description || amount == null) { skipped++; continue; }
    const balance = map.balance !== -1 ? parseAmount(r[map.balance]) : null;
    const bankCategory = map.bankCategory !== -1 ? String(r[map.bankCategory] || "").trim() : "";
    transactions.push({ date, description, amount, ...(balance == null ? {} : { balance }), ...(bankCategory ? { bankCategory } : {}) });
  }
  // With a Debit/Credit column the signs are known, so "flip signs" is never guessed
  return { transactions, skipped, columns: { ...cols, signed: map.indicator !== -1 } };
}

// Credit card exports often show purchases as positive numbers.
// If most rows are positive, the signs are probably flipped.
export function looksSignFlipped(transactions) {
  if (transactions.length < 3) return false;
  const pos = transactions.filter(t => t.amount > 0).length;
  return pos / transactions.length > 0.7;
}
