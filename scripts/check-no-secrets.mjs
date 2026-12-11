// Safety check before the code goes to GitHub (it also runs on GitHub before
// every publish). Fails if it finds a real-looking key or a personal file.
// Run it yourself with:  node scripts/check-no-secrets.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const SKIP = new Set(["node_modules", "dist", "release", ".git"]);
const CODE = new Set([".js", ".jsx", ".mjs", ".ts", ".json", ".sql", ".md", ".html", ".css", ".yml", ".bat", ".sh", ".txt", ".webmanifest"]);
const PERSONAL = new Set([".csv", ".pdf", ".ofx", ".qfx", ".xlsx", ".xls", ".env", ".pem", ".key"]);

// Real keys, not the "xxxx" examples shown in Settings
const KEYS = [
  [/sk-ant-[A-Za-z0-9_-]{20,}/, "Claude API key"],
  [/GOCSPX-[A-Za-z0-9_-]{20,}/, "Google client secret"],
  [/sb_(secret|publishable)_[A-Za-z0-9_-]{20,}/, "Supabase key"],
  [/eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}\./, "Supabase/JWT key"],
  [/https:\/\/(?!xxxx|abcd1234)[a-z0-9]{20}\.supabase\.co/, "your Supabase project address"],
  [/[0-9]{8,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com/, "Google client ID"],
  [/ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/, "GitHub token"],
];

const problems = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name), rel = relative(ROOT, full);
    if (statSync(full).isDirectory()) { walk(full); continue; }
    const ext = extname(name).toLowerCase();
    if (PERSONAL.has(ext) || name.startsWith(".env")) { problems.push(`${rel}: personal or private file type, keep it out of the code folder`); continue; }
    if (!CODE.has(ext) || name === "package-lock.json") continue;
    const text = readFileSync(full, "utf8");
    for (const [re, what] of KEYS) if (re.test(text)) problems.push(`${rel}: looks like it contains ${what}`);
  }
})(ROOT);

if (problems.length) {
  console.error("Stopped: found something that shouldn't be published:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log("OK: no keys or personal files found.");
