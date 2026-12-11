import test from "node:test";
import assert from "node:assert/strict";
import { searchBooks, findCover } from "../src/lib/books.js";

// Sample answers in the shape Open Library and Google Books send
const OL = {
  "psychology of money": { docs: [
    { key: "/works/OL1W", title: "The Psychology of Money", author_name: ["Morgan Housel"], number_of_pages_median: 256, cover_i: 101, first_publish_year: 2020 },
    { key: "/works/OL2W", title: "The Psychology of Money Workbook", author_name: ["Someone Else"], cover_i: 102 },
  ] },
  "trading in the zone": { docs: [{ key: "/works/OL3W", title: "Trading in the Zone", author_name: ["Mark Douglas"], cover_i: 103, first_publish_year: 2000 }] },
  "nothing here": { docs: [] },
};
const GB = {
  "trading in the zone": { items: [{ id: "g1", volumeInfo: { title: "Trading in the Zone", authors: ["Mark Douglas"], pageCount: 240, publishedDate: "2001-01-01", imageLinks: { thumbnail: "http://books.google.com/x.jpg" } } }] },
  "nothing here": { items: [] },
};
const fake = (calls = []) => async url => {
  calls.push(url);
  const u = new URL(url), q = (u.searchParams.get("q") || u.searchParams.get("isbn") || "").toLowerCase().replace(/\s+mark douglas$/, "");
  const db = u.host.includes("openlibrary") ? OL : GB;
  return new Response(JSON.stringify(db[q] || (u.host.includes("openlibrary") ? { docs: [] } : { items: [] })), { status: 200 });
};

test("book lookup: Open Library first, with page count and cover", async () => {
  const calls = [];
  const r = await searchBooks("Psychology of Money", { fetchImpl: fake(calls) });
  assert.equal(r[0].title, "The Psychology of Money");
  assert.equal(r[0].author, "Morgan Housel");
  assert.equal(r[0].pages, 256);
  assert.equal(r[0].cover, "https://covers.openlibrary.org/b/id/101-M.jpg");
  assert.equal(calls.length, 1); // had page counts: Google Books not asked
});

test("book lookup: missing page count is filled from Google Books; covers use https", async () => {
  const r = await searchBooks("Trading in the Zone", { fetchImpl: fake() });
  assert.equal(r[0].pages, 240);
  assert.equal(r.length, 1); // the same book from both catalogs shows once
  assert.ok(r[0].cover.startsWith("https://"));
});

test("book lookup: nothing found, and both catalogs down", async () => {
  assert.deepEqual(await searchBooks("nothing here", { fetchImpl: fake() }), []);
  await assert.rejects(searchBooks("anything", { fetchImpl: async () => { throw new Error("offline"); } }), /Couldn't reach/);
});

test("book lookup: covers for books you already have only when title and author match", async () => {
  assert.equal(await findCover({ title: "Trading in the Zone", author: "Mark Douglas" }, { fetchImpl: fake() }), "https://covers.openlibrary.org/b/id/103-M.jpg");
  assert.equal(await findCover({ title: "Trading in the Zone", author: "Someone Else" }, { fetchImpl: fake() }), "");
});
