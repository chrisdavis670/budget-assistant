// ── Book lookup ──────────────────────────────────────────────────────────────
// Finds a book's title, author, page count and cover from free public catalogs:
// Open Library first (a non-profit, no account or key), then Google Books when Open
// Library has no page count. Only the words you search for are sent. No Claude
// credits are used.
//
//   result { title, author, pages (number | null), year, cover (image URL | ""), source, id }

const OL = "https://openlibrary.org/search.json";
const GB = "https://www.googleapis.com/books/v1/volumes";
const OL_FIELDS = "key,title,author_name,number_of_pages_median,cover_i,first_publish_year,isbn";

const isbnOf = q => { const d = String(q).replace(/[\s-]/g, ""); return /^(97[89])?\d{9}[\dXx]$/.test(d) ? d.toUpperCase() : null; };
const clean = s => String(s || "").replace(/\s+/g, " ").trim();
const https = u => (u ? String(u).replace(/^http:/, "https:") : "");

async function getJSON(url, fetchImpl) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl && setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetchImpl(url, { signal: ctrl?.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`${res.status}`);
    return await res.json();
  } finally { if (timer) clearTimeout(timer); }
}

export async function searchOpenLibrary(q, { fetchImpl = fetch, limit = 8 } = {}) {
  const isbn = isbnOf(q);
  const url = `${OL}?${isbn ? `isbn=${isbn}` : `q=${encodeURIComponent(q)}`}&fields=${OL_FIELDS}&limit=${limit}`;
  const data = await getJSON(url, fetchImpl);
  return (data.docs || []).map(d => ({
    id: `ol:${d.key}`,
    title: clean(d.title),
    author: clean((d.author_name || []).slice(0, 2).join(", ")),
    pages: Number(d.number_of_pages_median) || null,
    year: d.first_publish_year || null,
    cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : "",
    source: "Open Library",
  })).filter(r => r.title);
}

export async function searchGoogleBooks(q, { fetchImpl = fetch, limit = 8 } = {}) {
  const isbn = isbnOf(q);
  const url = `${GB}?q=${isbn ? `isbn:${isbn}` : encodeURIComponent(q)}&maxResults=${limit}&printType=books`;
  const data = await getJSON(url, fetchImpl);
  return (data.items || []).map(it => {
    const v = it.volumeInfo || {};
    return {
      id: `gb:${it.id}`,
      title: clean([v.title, v.subtitle && v.title.length < 40 ? v.subtitle : ""].filter(Boolean).join(": ")),
      author: clean((v.authors || []).slice(0, 2).join(", ")),
      pages: Number(v.pageCount) || null,
      year: v.publishedDate ? Number(String(v.publishedDate).slice(0, 4)) || null : null,
      cover: https(v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail || ""),
      source: "Google Books",
    };
  }).filter(r => r.title);
}

const norm = s => clean(s).toLowerCase().replace(/^(the|a|an) /, "").replace(/[^a-z0-9 ]/g, "");

// Both catalogs: Open Library first; Google Books fills in when Open Library finds
// nothing or has no page counts. Either one failing is fine as long as the other answers.
export async function searchBooks(q, { fetchImpl = fetch } = {}) {
  q = clean(q);
  if (q.length < 2) return [];
  let ol = [], gb = [], errors = 0;
  try { ol = await searchOpenLibrary(q, { fetchImpl }); } catch { errors++; }
  if (!ol.length || !ol.slice(0, 3).some(r => r.pages)) {
    try { gb = await searchGoogleBooks(q, { fetchImpl }); } catch { errors++; }
  }
  if (errors === 2) throw new Error("Couldn't reach the book catalogs. Check your internet connection and try again.");
  // Open Library results that lack a page count borrow it from a matching Google Books result
  for (const r of ol) if (!r.pages) { const m = gb.find(g => norm(g.title) === norm(r.title) && g.pages); if (m) r.pages = m.pages; }
  const seen = new Set(ol.map(r => norm(r.title) + "|" + norm(r.author)));
  return [...ol, ...gb.filter(g => !seen.has(norm(g.title) + "|" + norm(g.author)))].slice(0, 10);
}

// The best cover for a book you already have (title + author match), or "" if unsure
export async function findCover(book, { fetchImpl = fetch } = {}) {
  const results = await searchBooks(`${book.title} ${book.author || ""}`, { fetchImpl });
  const want = norm(book.title), byWant = norm((book.author || "").split(/[,&]/)[0]).split(" ").pop();
  const match = results.find(r => r.cover && (norm(r.title) === want || norm(r.title).startsWith(want)) && (!byWant || norm(r.author).includes(byWant)));
  return match?.cover || "";
}
