// ── Automatic backups (desktop app) ──────────────────────────────────────────
// When the app opens (and every few hours while it's open), if automatic backups are
// on for this computer and the newest weekly backup is 7+ days old, it saves a copy
// of all your data:
//   Backups\Weekly\Budget Assistant backup 2026-12-21.json   keeps the newest 5
//   Backups\Monthly\Budget Assistant backup 2026-12.json      first backup of each month, newest 12
//   Backups\Yearly\Budget Assistant backup 2026.json          one per year, forever
// When a monthly one gets too old it becomes that year's yearly backup (if there isn't
// one yet), otherwise it's deleted. Plain JSON, no password (Chris chose that).
const fs = require('fs');
const path = require('path');

const PREFIX = 'Budget Assistant backup ';
const KEEP_WEEKLY = 5, KEEP_MONTHLY = 12, EVERY_DAYS = 7;
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function list(dir) {
  try { return fs.readdirSync(dir).filter(f => f.startsWith(PREFIX) && f.endsWith('.json')).sort(); } catch { return []; }
}
const stamp = f => f.slice(PREFIX.length, -5); // "2026-12-21" | "2026-12" | "2026"

function folders(root) {
  return { weekly: path.join(root, 'Weekly'), monthly: path.join(root, 'Monthly'), yearly: path.join(root, 'Yearly') };
}

// → { made: bool, file?, reason? }
function runBackup({ root, dataFile, now = new Date(), force = false }) {
  const f = folders(root);
  const weekly = list(f.weekly);
  const newest = weekly.at(-1);
  if (!force && newest) {
    const [y, m, d] = stamp(newest).split('-').map(Number);
    const ageDays = (new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(y, m - 1, d)) / 86400000;
    if (ageDays < EVERY_DAYS) return { made: false, reason: 'recent', newest: path.join(f.weekly, newest) };
  }
  if (!fs.existsSync(dataFile)) return { made: false, reason: 'no-data' };
  const text = fs.readFileSync(dataFile, 'utf8');
  JSON.parse(text); // never back up a broken file
  for (const dir of Object.values(f)) fs.mkdirSync(dir, { recursive: true });

  const today = ymd(now);
  const file = path.join(f.weekly, `${PREFIX}${today}.json`);
  fs.writeFileSync(file + '.tmp', text); fs.renameSync(file + '.tmp', file);

  const month = today.slice(0, 7);
  if (!list(f.monthly).some(x => stamp(x) === month)) fs.copyFileSync(file, path.join(f.monthly, `${PREFIX}${month}.json`));

  // Keep the newest 5 weekly
  for (const old of list(f.weekly).slice(0, -KEEP_WEEKLY)) fs.unlinkSync(path.join(f.weekly, old));
  // Keep the newest 12 monthly; older ones become the year's backup (one per year)
  for (const old of list(f.monthly).slice(0, -KEEP_MONTHLY)) {
    const year = stamp(old).slice(0, 4);
    const yearly = path.join(f.yearly, `${PREFIX}${year}.json`);
    if (!fs.existsSync(yearly)) fs.renameSync(path.join(f.monthly, old), yearly);
    else fs.unlinkSync(path.join(f.monthly, old));
  }
  return { made: true, file };
}

// Every backup, newest first, with a short summary of what's inside
function listBackups(root) {
  const f = folders(root);
  const out = [];
  for (const [kind, dir] of Object.entries(f)) {
    for (const name of list(dir)) {
      const full = path.join(dir, name);
      let size = 0; try { size = fs.statSync(full).size; } catch {}
      out.push({ kind, name, path: full, stamp: stamp(name), size });
    }
  }
  return out.sort((a, b) => b.stamp.localeCompare(a.stamp) || a.kind.localeCompare(b.kind));
}

function readBackup(root, file) {
  // only files inside the backups folder
  const rel = path.relative(root, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Not a Budget Assistant backup.');
  return fs.readFileSync(file, 'utf8');
}

module.exports = { runBackup, listBackups, readBackup, folders, PREFIX };
