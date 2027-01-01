// Plain-language notes shown in the app after an update ("What's new"), newest first.
// To add a release: put a new entry at the TOP with the new version and 1 to 4 short lines.
// (Idea taken from the Trading Journal.)

export const RELEASES = [
  { v: "0.9.13", title: "Daily books, side ideas, a fuller Sunday review", items: [
    "New Daily track for a book read one entry a day (e.g. a 365-day devotional): today's entry, a check box and one optional line. Missing a day doesn't pile up, and it doesn't count toward your pages per day.",
    "Side reading now has one optional line: one idea worth keeping.",
    "The Sunday review shows the week's side ideas and daily notes, with a spot for the best of each.",
  ] },
  { v: "0.9.12", title: "What's new and restore points", items: [
    "After each update, this card shows what changed. See every update any time in Settings (What's new, next to the version).",
    "Desktop: the first time a new version opens, the app saves a restore point of all your data. Settings → Your data → Restore points lets you go back, and your current data is saved first, so a restore can be undone.",
  ] },
  { v: "0.9.11", title: "Bottom bar stays put on iPhone", items: ["Tapping a day on the Calendar no longer leaves the bottom tab bar stuck in the middle of the screen."] },
  { v: "0.9.10", title: "Calendar link refreshes more often", items: ["The calendar link now asks phones to check for changes every 15 minutes. On iPhone, also set Settings → Apps → Calendar → Calendar Accounts → Fetch New Data → Every 15 Minutes."] },
  { v: "0.9.9", title: "Week ahead, bill alerts, savings goals, backups", items: [
    "Dashboard: a This week card (bills, paydays, budgets, reading), plus a Monday 8 AM Week ahead event in your phone calendar.",
    "Bill-change alerts when a bill goes up, a new one appears, or one doesn't show up.",
    "Savings goals with progress, and automatic weekly backups on your main computer (Settings → Your data).",
  ] },
  { v: "0.9.8", title: "Recovery codes", items: ["Make one-time recovery codes in Settings → Cloud sync. If you forget your password, one code lets you set a new one on any device. No email needed."] },
  { v: "0.9.7", title: "Fits narrower windows", items: ["The app fits side by side with other windows, and switches to the phone layout when it's narrow."] },
  { v: "0.9.5", title: "The desktop app updates itself", items: ["New versions download in the background. Click Update ready · Restart, or it installs next time you close the app."] },
  { v: "0.9.4", title: "Your iPhone can save your password", items: ["Signing in now works with iPhone Passwords, and Change password is in Settings → Cloud sync."] },
  { v: "0.9.2", title: "Phone keys work from any device", items: ["Phone keys made on one device now sync to the others."] },
  { v: "0.9.1", title: "Dark, Light or Match my device", items: ["Choose the look in Settings → View. The Reading page is shorter on phones."] },
];

const num = v => String(v || "0").split(".").map(n => parseInt(n, 10) || 0);
// is version a newer than b?
export function newer(a, b) {
  const x = num(a), y = num(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
  return false;
}

// The notes to show to someone who last saw version `seen`
export const releasesSince = (seen, max = 6) => RELEASES.filter(r => newer(r.v, seen)).slice(0, max);
