import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const { runBackup, listBackups, readBackup } = createRequire(import.meta.url)("../backups.cjs");

test("backups: weekly on schedule, 5 weekly / 12 monthly / one per year, restore reads only from the folder", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ba-bk-"));
  const root = path.join(dir, "Backups"), dataFile = path.join(dir, "budget_data.json");
  fs.writeFileSync(dataFile, JSON.stringify({ transactions: [{ id: "a" }] }));

  // Two years of opening the app every day
  let made = 0;
  for (let d = new Date(2025, 0, 6); d <= new Date(2026, 11, 21); d.setDate(d.getDate() + 1)) {
    if (runBackup({ root, dataFile, now: new Date(d) }).made) made++;
  }
  assert.ok(made >= 100 && made <= 106, `about one a week (${made})`);
  const all = listBackups(root);
  const kinds = k => all.filter(b => b.kind === k).map(b => b.stamp);
  assert.equal(kinds("weekly").length, 5);
  assert.ok(kinds("weekly")[0] >= "2026-12-15", "newest is from the last week");
  assert.deepEqual(kinds("monthly"), ["2026-12", "2026-11", "2026-10", "2026-09", "2026-08", "2026-07", "2026-06", "2026-05", "2026-04", "2026-03", "2026-02", "2026-01"]);
  assert.deepEqual(kinds("yearly"), ["2025"]);

  // Not again within 7 days, unless "Back up now"
  assert.equal(runBackup({ root, dataFile, now: new Date(2026, 11, 18) }).made, false);
  assert.equal(runBackup({ root, dataFile, now: new Date(2026, 11, 18), force: true }).made, true);

  assert.deepEqual(JSON.parse(readBackup(root, all[0].path)), { transactions: [{ id: "a" }] });
  assert.throws(() => readBackup(root, dataFile), /Not a Budget Assistant backup/);

  // A broken data file is never backed up
  fs.writeFileSync(dataFile, "{ broken");
  assert.throws(() => runBackup({ root, dataFile, now: new Date(2027, 0, 30) }));
  fs.rmSync(dir, { recursive: true, force: true });
});
