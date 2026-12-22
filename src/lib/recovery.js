// ── Recovery codes ───────────────────────────────────────────────────────────
// One-time codes that let you set a new password on any device, even a brand-new
// download, without email. Only a scrambled version (PBKDF2-SHA256, its own random
// salt per code, many rounds) is stored, so someone who saw your database couldn't
// use them. Shared by the app (making codes) and the phone server (checking them).

// No 0/O, 1/I/L or U, so codes are easy to read and type
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const ROUNDS = 150000;
export const CODE_COUNT = 8;

const subtle = () => globalThis.crypto.subtle;
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// "7KQ4M-2XP9R" style: 10 characters (about 49 bits each)
export function makeCodes(n = CODE_COUNT) {
  const out = new Set();
  while (out.size < n) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10));
    let s = "";
    for (const b of bytes) s += ALPHABET[b % ALPHABET.length]; // 256 % 30 bias is tiny and harmless here
    out.add(`${s.slice(0, 5)}-${s.slice(5)}`);
  }
  return [...out];
}

// What people type → the canonical form (spaces, dashes, lower case, look-alikes)
export function normalizeCode(code) {
  return String(code || "").toUpperCase().replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0").replace(/[IL]/g, "1");
}

async function derive(code, saltBytes) {
  const key = await subtle().importKey("raw", new TextEncoder().encode(normalizeCode(code)), "PBKDF2", false, ["deriveBits"]);
  return subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: ROUNDS }, key, 256);
}

// → { salt, hash } to store
export async function hashCode(code) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return { salt: b64(salt), hash: b64(await derive(code, salt)) };
}

// Does `code` match a stored { salt, hash }?
export async function codeMatches(code, row) {
  if (!row?.salt || !row?.hash) return false;
  const got = new Uint8Array(await derive(code, unb64(row.salt)));
  const want = unb64(row.hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
