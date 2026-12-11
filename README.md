# Budget Assistant: Desktop App

Budgeting, spending reports, habit suggestions and a debt payoff planner.
Built the same way as the Trading Journal (Electron + React + Vite) and styled to match it.

---

## Requirements

- **Node.js** (free): https://nodejs.org. Download the LTS version and install it. (You already have it from the Trading Journal.)

## Build

### Windows
1. Unzip this folder somewhere, e.g. `C:\Users\chris\Budget Assistant`
2. Double-click **BUILD_WINDOWS.bat**
3. Wait a few minutes
4. Run `release/Budget Assistant Setup.exe`

### Mac
`chmod +x BUILD_MAC.sh && ./BUILD_MAC.sh`, then open `release/Budget Assistant.dmg`

---

## What it does (v0.1)

- **Import statements:** bank / card **CSV** exports are read instantly on your computer.
  **PDF statements and receipt photos** are read by Claude (needs your API key in Settings).
  Duplicates from overlapping statements are skipped automatically.
- **Auto-categorize:** built-in rules for common stores, plus **it learns from you**: change a
  category once and every future transaction from that store follows. "AI-categorize" handles
  stores it doesn't know.
- **Dashboard:** income, spending, what's left over, savings rate, spending by category vs. budget,
  6-month trend, top merchants, recurring bills and subscriptions, and a "What stands out" list.
- **AI coach:** Claude reads your monthly *totals* (not individual transactions) and suggests habit changes.
- **Budgets:** set a monthly limit per category, or one click to suggest them from your last 3 months.
- **Debts:** avalanche vs. snowball vs. minimums-only, with payoff dates, total interest and a chart.
  Importing a credit card / loan PDF statement can fill in the balance, APR and minimum for you.
- **Cloud sync (optional):** keeps a copy in your own Supabase project so Claude on your iPhone /
  Apple Watch can read it in the next phase.

All the math (totals, budgets, interest, payoff dates) is plain code. The AI only reads documents
and writes suggestions.

## Getting statements

Most banks have **Download / Export** on the transactions page. Pick **CSV** if offered (fastest, no AI
needed); otherwise use the monthly PDF statement.
If a card's CSV shows purchases as positive numbers, tick "flip signs" in the import window
(the app usually detects this for you).

## Turning on cloud sync

1. Create a **new** project at https://supabase.com (keep it separate from the Trading Journal).
2. In that project: **SQL Editor → New query**, paste everything from `supabase/schema.sql`, click **Run**.
3. **Project Settings → API**: copy the **Project URL** and the **anon public** key into the app's Settings.
   (Never use the `service_role` key in the app.)
4. In the app's Settings, **Create account** with your email and a password, then sign in.
   If Supabase asks you to confirm your email, click the link it sends, then sign in.

5. Once your account works, lock the door: **Authentication → Sign In / Providers → turn off "Allow new users to sign up"**.
   Your account keeps working; nobody else can make one on your project.

Every table uses Row Level Security, so only your signed-in account can read or change your rows.

## The phone app (iPhone home screen)

The same app runs on your phone and syncs with the PC through Supabase. The code lives on GitHub,
and every change to it automatically rebuilds the phone app (`.github/workflows/phone-app.yml`).
Before publishing, GitHub runs `scripts/check-no-secrets.mjs` and the tests, so a key, a bank file
or a broken build never goes out.

**One-time setup**
1. On github.com: create a repository named `budget-assistant` (Public is fine: only the code is in it,
   never your data or keys). Put this folder's code in it.
2. In the repository: **Settings → Pages → Source: GitHub Actions**.
3. After the first build (Actions tab, about 2 minutes) your app is at
   `https://YOUR-GITHUB-NAME.github.io/budget-assistant/`.
4. On the iPhone: open that link in **Safari** → **Share** → **Add to Home Screen**.
5. Open it **from the home screen icon** (the home screen app keeps its own storage, separate from
   Safari), tap the gear → enter the Supabase Project URL (or just its ID) and publishable key → **Sign in**.

What stays on the PC: Google Calendar sync and the "Open data folder" button. Everything else
works on the phone, including CSV import from the Files app, and the app opens without a connection
(changes sync when you're back online).

## Where your data lives

- **Windows:** `%APPDATA%\budget-assistant\budget_data.json` (plus `budget_settings.json`)
- **Mac:** `~/Library/Application Support/budget-assistant/`

Use **Settings → Export backup** now and then.

## For development

```
npm install
npm run dev     # live-reloading app
npm test        # checks parsing, report math and payoff math
```

## Next phases

1. Optional Plaid bank connection
