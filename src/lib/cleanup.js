// Tidy-up helpers for data that was imported twice.

const key = t => `${t.account}|${t.date}|${Math.abs(Number(t.amount)).toFixed(2)}|${String(t.originalDescription || t.description).toUpperCase().replace(/\s+/g, " ").trim()}`;

// The same rows imported twice into one account with opposite signs (a file that needed
// "flip signs" the first time). Pairs each money-in row with a matching money-out row and
// keeps the newer copy of each pair. Returns { account: [ids to remove] }.
export function mirroredDuplicates(transactions) {
  const groups = new Map();
  for (const t of transactions) {
    if (!t.account || !Number(t.amount)) continue;
    const k = key(t);
    if (!groups.has(k)) groups.set(k, { pos: [], neg: [] });
    groups.get(k)[Number(t.amount) > 0 ? "pos" : "neg"].push(t);
  }
  const out = {};
  for (const { pos, neg } of groups.values()) {
    const n = Math.min(pos.length, neg.length);
    for (let i = 0; i < n; i++) {
      const [a, b] = [pos[i], neg[i]];
      const older = String(a.updatedAt || "") <= String(b.updatedAt || "") ? a : b;
      (out[older.account] ||= []).push(older.id);
    }
  }
  return out;
}
