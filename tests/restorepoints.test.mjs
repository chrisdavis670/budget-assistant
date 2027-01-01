import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { newer, releasesSince, RELEASES } from "../src/lib/whatsnew.js";
const RP = createRequire(import.meta.url)("../restorepoints.cjs");
const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url)));

test("what's new: version order and notes since a version", () => {
  assert.equal(newer("0.9.12", "0.9.9"), true);
  assert.equal(newer("0.9.9", "0.9.12"), false);
  assert.equal(newer("1.0.0", "0.9.99"), true);
  assert.equal(newer("0.9.12", "0.9.12"), false);
  const since = releasesSince("0.9.10", 99).map(r => r.v);
  assert.ok(since.includes("0.9.12") && since.includes("0.9.11") && !since.includes("0.9.10") && !since.includes("0.9.9"));
  assert.equal(RELEASES[0].v, pkg.version, "every release adds its notes at the top");
  for (let i = 1; i < RELEASES.length; i++) assert.ok(newer(RELEASES[i - 1].v, RELEASES[i].v), "newest first");
});

test("restore points: one per new version, newest 12 kept, read back exactly", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "ba-rp-"));
  const dataFile = path.join(base, "budget_data.json");
  fs.writeFileSync(dataFile, JSON.stringify({ transactions: [{ id: "a" }, { id: "b" }], debts: [{ id: "d" }], readingBooks: [] }));

  assert.ok(RP.versionCheck(base, "0.9.12", dataFile), "first run makes one");
  assert.equal(RP.versionCheck(base, "0.9.12", dataFile), null, "same version: no new one");
  const id = RP.versionCheck(base, "0.9.13", dataFile);
  const list = RP.list(base);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, id);
  assert.equal(list[0].label, "Before updating from 0.9.12 to 0.9.13");
  assert.equal(list[0].transactions, 2); assert.equal(list[0].debts, 1);
  assert.deepEqual(JSON.parse(RP.readPoint(base, id)).transactions.map(t => t.id), ["a", "b"]);

  for (let i = 0; i < 15; i++) RP.createPoint(base, dataFile, `Saved ${i}`, "0.9.13", new Date(2027, 0, 1, 0, i));
  assert.equal(RP.list(base).length, RP.KEEP);
  assert.throws(() => RP.readPoint(base, "../budget_data.json"), /Not a restore point/);

  fs.writeFileSync(dataFile, "{ broken");
  assert.equal(RP.createPoint(base, dataFile, "x", "1"), null, "a broken file is never saved");
  fs.rmSync(base, { recursive: true, force: true });
});
