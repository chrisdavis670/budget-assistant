// ── Restore points (desktop app) ─────────────────────────────────────────────
// A full copy of your data kept in the app's own data folder on this computer.
// One is made automatically the first time a new version opens, so an update can
// always be rolled back. You can also save one yourself. The newest 12 are kept.
// (Idea taken from the Trading Journal.)
const fs = require('fs');
const path = require('path');

const KEEP = 12;
const FILE = 'budget_data.json';
const dirOf = base => path.join(base, 'restore_points');
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

function summary(text) {
  try { const d = JSON.parse(text); return { transactions: (d.transactions || []).length, debts: (d.debts || []).length, books: (d.readingBooks || []).length }; }
  catch { return null; }
}

function createPoint(base, dataFile, label, version, now = new Date()) {
  if (!fs.existsSync(dataFile)) return null;
  const text = fs.readFileSync(dataFile, 'utf8');
  const counts = summary(text);
  if (!counts) return null; // never save a broken file
  const root = dirOf(base); fs.mkdirSync(root, { recursive: true });
  // time + a high-resolution counter, so two made in the same millisecond still sort newest-first
  const seq = (process.hrtime.bigint() % 10000000000000000n).toString().padStart(16, '0');
  let id = now.toISOString().replace(/[:.]/g, '-') + '_' + seq + '_' + (slug(label) || 'copy');
  while (fs.existsSync(path.join(root, id))) id += '-1';
  const d = path.join(root, id); fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, FILE), text);
  fs.writeFileSync(path.join(d, 'info.json'), JSON.stringify({ label, createdAt: now.toISOString(), version: version || '', ...counts }));
  prune(base);
  return id;
}

function list(base) {
  const root = dirOf(base);
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter(n => fs.existsSync(path.join(root, n, 'info.json'))).map(n => {
    let info = {}; try { info = JSON.parse(fs.readFileSync(path.join(root, n, 'info.json'), 'utf8')); } catch {}
    return { id: n, label: info.label || n, createdAt: info.createdAt || '', version: info.version || '', transactions: info.transactions || 0, debts: info.debts || 0, books: info.books || 0 };
  }).sort((a, b) => (a.id < b.id ? 1 : -1));
}

function prune(base) {
  for (const p of list(base).slice(KEEP)) { try { fs.rmSync(path.join(dirOf(base), p.id), { recursive: true, force: true }); } catch {} }
}

// At startup: if this version hasn't opened before, save a restore point first
function versionCheck(base, current, dataFile) {
  const vf = path.join(base, 'version.json');
  let last = ''; try { last = JSON.parse(fs.readFileSync(vf, 'utf8')).last || ''; } catch {}
  if (last === current) return null;
  const made = createPoint(base, dataFile, last ? `Before updating from ${last} to ${current}` : `First copy (${current})`, last || current);
  try { fs.writeFileSync(vf, JSON.stringify({ last: current })); } catch {}
  return made;
}

function readPoint(base, id) {
  if (!/^[A-Za-z0-9._-]+$/.test(String(id))) throw new Error('Not a restore point.');
  const f = path.join(dirOf(base), id, FILE);
  if (!fs.existsSync(f)) throw new Error('That restore point was not found.');
  return fs.readFileSync(f, 'utf8');
}

module.exports = { createPoint, list, versionCheck, readPoint, KEEP };
