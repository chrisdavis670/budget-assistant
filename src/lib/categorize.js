// ── Categories & auto-categorization ─────────────────────────────────────────

export const CATEGORIES = [
  "Income", "Housing", "Utilities", "Groceries", "Dining", "Transportation", "Gas",
  "Shopping", "Subscriptions", "Entertainment", "Health", "Insurance", "Personal Care",
  "Travel", "Education", "Kids & Family", "Gifts & Donations", "Debt Payments",
  "Fees & Interest", "Savings & Investing", "Transfer", "Uncategorized",
];

// What a category means for your totals:
//   spending (default) · income · saving (money you move to savings / investments:
//   not spending, shown as "saved & invested") · transfer (ignored)
const BUILTIN_KINDS = { Income: "income", Transfer: "transfer", "Savings & Investing": "saving" };
let customKinds = {}; // { "Webull investing": "saving", … } set by the app from your categories
export function setCustomCategoryKinds(categories = []) {
  customKinds = Object.fromEntries(categories.filter(c => c.kind && c.kind !== "spending").map(c => [c.name, c.kind]));
}
export const categoryKind = name => BUILTIN_KINDS[name] || customKinds[name] || "spending";
export const CATEGORY_KINDS = [["spending", "Spending"], ["saving", "Saving / investing"], ["income", "Income"]];

// Categories that are not "spending" in reports. Kept for older code: prefer categoryKind().
export const NON_SPENDING = { has: name => categoryKind(name) !== "spending" };

export const CATEGORY_COLORS = {
  Income: "#00e5a0", Housing: "#3b82f6", Utilities: "#06b6d4", Groceries: "#22c55e",
  Dining: "#f97316", Transportation: "#a855f7", Gas: "#eab308", Shopping: "#ec4899",
  Subscriptions: "#8b5cf6", Entertainment: "#f43f5e", Health: "#14b8a6", Insurance: "#0ea5e9",
  "Personal Care": "#d946ef", Travel: "#38bdf8", Education: "#84cc16", "Kids & Family": "#fb923c",
  "Gifts & Donations": "#f472b6", "Debt Payments": "#ff4d6d", "Fees & Interest": "#ef4444",
  "Savings & Investing": "#34d399", Transfer: "#64748b", Uncategorized: "#475569",
};

// Your own categories (made in the app) slot in before "Uncategorized"
export function categoryList(custom = []) {
  // A–Z (yours mixed in with the built-in ones), with Uncategorized always last
  const builtIn = CATEGORIES.filter(c => c !== "Uncategorized");
  const extra = custom.map(c => c.name).filter(n => n && !CATEGORIES.includes(n));
  return [...new Set([...builtIn, ...extra])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })).concat("Uncategorized");
}

const EXTRA_COLORS = ["#fbbf24", "#34d399", "#60a5fa", "#c084fc", "#f87171", "#2dd4bf", "#a3e635", "#fb7185", "#818cf8", "#facc15"];
export function categoryColor(name) {
  if (CATEGORY_COLORS[name]) return CATEGORY_COLORS[name];
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return EXTRA_COLORS[h % EXTRA_COLORS.length];
}

// Built-in keyword guesses. Your own corrections (rules) always win over these.
const KEYWORDS = [
  // Card files say "Payment Thank You"; bank bill-pay lines ("Online Payment … To HMG") are NOT transfers
  ["Transfer", ["PAYMENT THANK YOU", "PAYMENT - THANK", "PAYMENT, THANK", "PAYMENT THANK", "AUTOPAY PAYMENT", "ONLINE TRANSFER", "TRANSFER TO", "TRANSFER FROM", "ZELLE TO", "ZELLE FROM", "VENMO CASHOUT", "MOBILE PAYMENT - THANK YOU", "INTERNET PAYMENT", "CREDIT CARD PAYMENT"]],
  ["Income", ["PAYROLL", "DIRECT DEP", "DIR DEP", "SALARY", "INTEREST PAID", "TAX REFUND", "IRS TREAS"]],
  ["Fees & Interest", ["INTEREST CHARGE", "LATE FEE", "ANNUAL FEE", "OVERDRAFT", "SERVICE FEE", "FOREIGN TRANSACTION FEE", "ATM FEE", "PURCHASE INTEREST"]],
  ["Savings & Investing", ["WEBULL", "ROBINHOOD", "FIDELITY", "VANGUARD", "SCHWAB", "ETRADE", "E*TRADE", "COINBASE", "ACORNS", "STASH", "BETTERMENT", "WEALTHFRONT", "M1 FINANCE", "PUBLIC.COM", "TASTYTRADE", "INTERACTIVE BROKERS"]],
  ["Debt Payments", ["DEPT EDUCATION", "DEPT OF ED", "DEPT OF EDUCATION", "STUDENT LN", "STUDENT LOAN", "AIDVANTAGE", "EDFINANCIAL", "GREAT LAKES", "LOAN PAYMENT", "LOAN PMT", "LN PMT", "AUTO LOAN PMT", "PENFED", "LIGHTSTREAM", "UPSTART", "SOFI LOAN", "NAVIENT", "NELNET", "MOHELA", "SALLIE MAE", "AUTO LOAN", "CAR PAYMENT", "AFFIRM", "KLARNA", "AFTERPAY", "TESLA FINANCE", "PENTAGON FEDERAL", "PENTAGON FED CR"]],
  ["Subscriptions", ["NETFLIX", "SPOTIFY", "HULU", "DISNEY PLUS", "DISNEY+", "HBO MAX", "MAX.COM", "YOUTUBE PREMIUM", "APPLE.COM/BILL", "ICLOUD", "AMAZON PRIME", "PRIME VIDEO", "PARAMOUNT", "PEACOCK", "AUDIBLE", "PATREON", "CHATGPT", "OPENAI", "ANTHROPIC", "CLAUDE.AI", "ADOBE", "MICROSOFT 365", "GOOGLE STORAGE", "GOOGLE ONE", "DROPBOX", "TRADINGVIEW"]],
  ["Dining", ["DASHPASS", "DASH PASS", "UBER ONE", "UBER *ONE", "DOORDASH", "UBER EATS", "UBEREATS", "GRUBHUB", "MCDONALD", "STARBUCKS", "DUNKIN", "CHICK-FIL-A", "CHIPOTLE", "TACO BELL", "WENDY", "BURGER KING", "SUBWAY", "DOMINO", "PIZZA", "PANERA", "CAFE", "COFFEE", "RESTAURANT", "GRILL", "BAR & ", "KITCHEN", "TST*"]],
  ["Groceries", ["KROGER", "PUBLIX", "ALDI", "WHOLE FOODS", "TRADER JOE", "SAFEWAY", "WEGMANS", "H-E-B", "HEB ", "FOOD LION", "GIANT", "STOP & SHOP", "SHOPRITE", "SPROUTS", "INSTACART", "GROCERY", "MARKET BASKET", "LIDL", "COSTCO"]],
  ["Utilities", ["COMCAST", "XFINITY", "VERIZON", "AT&T", "ATT*", "T-MOBILE", "SPECTRUM", "DUKE ENERGY", "ELECTRIC", "WATER", "SEWER", "GAS CO", "NATIONAL GRID", "PSEG", "CON ED", "COX COMM", "OPTIMUM"]],
  ["Gas", ["SHELL", "EXXON", "MOBIL", "CHEVRON", "BP#", "BP ", "SUNOCO", "WAWA", "SPEEDWAY", "CIRCLE K", "MARATHON", "CITGO", "VALERO", "QT ", "QUIKTRIP", "SHEETZ", "RACETRAC"]],
  ["Transportation", ["UBER", "LYFT", "PARKING", "TOLL", "E-ZPASS", "EZPASS", "SUNPASS", "MTA", "METRO", "TRANSIT", "AMTRAK", "JIFFY LUBE", "AUTOZONE", "DMV"]],
  ["Housing", ["RENT ", "RENT PAYMENT", "MORTGAGE", "HOA", "PROPERTY MGMT", "APARTMENTS", "HOME DEPOT", "LOWE'S", "LOWES"]],
  ["Insurance", ["EQUITABLE", "NORTHWESTERN MUTUAL", "PRUDENTIAL", "METLIFE", "LIFE INS", "TRANSAMERICA", "NEW YORK LIFE", "GEICO", "PROGRESSIVE", "STATE FARM", "ALLSTATE", "LIBERTY MUTUAL", "USAA INS", "INSURANCE"]],
  ["Health", ["CVS", "WALGREENS", "PHARMACY", "RITE AID", "DOCTOR", "MEDICAL", "DENTAL", "HOSPITAL", "CLINIC", "PLANET FITNESS", "GYM", "LA FITNESS"]],
  ["Entertainment", ["STEAM", "PLAYSTATION", "XBOX", "NINTENDO", "TICKETMASTER", "AMC ", "REGAL", "CINEMA", "STUBHUB", "FANDANGO"]],
  ["Travel", ["AIRLINES", "AIRWAYS", "DELTA AIR", "UNITED AIR", "AMERICAN AIR", "SOUTHWEST", "JETBLUE", "SPIRIT AIR", "MARRIOTT", "HILTON", "HYATT", "AIRBNB", "EXPEDIA", "BOOKING.COM", "HOTEL"]],
  ["Personal Care", ["SALON", "BARBER", "SPA ", "ULTA", "SEPHORA", "NAIL"]],
  ["Shopping", ["AMAZON", "AMZN", "WALMART", "TARGET", "BEST BUY", "EBAY", "ETSY", "NIKE", "OLD NAVY", "TJ MAXX", "MARSHALLS", "ROSS", "KOHL", "MACY", "SHEIN", "TEMU", "APPLE STORE", "DOLLAR"]],
  ["Gifts & Donations", ["DONATION", "CHURCH", "TITHE", "GOFUNDME", "CHARITY"]],
  ["Education", ["TUITION", "UNIVERSITY", "COLLEGE", "UDEMY", "COURSERA", "BOOKSTORE"]],
];

// Strips card-processor noise so the same store always gets the same key.
//   "SQ *JOE'S COFFEE #123 NEW YORK NY" → "JOES COFFEE"
const MEMBERSHIP = /\b(DASHPASS|DASH PASS|PRIME|MEMBERSHIP|SUBSCRIPTION|SUBSCRIP)\b/;
function serviceKey(d) {
  const first = d.replace(/^[^A-Z]+/, "").split(/[\s*#.]+/)[0];
  if (!first || first.length < 3) return null;
  if (first === "UBER" || first === "UBERTRIP" || first === "UBEREATS") {
    if (/\bONE\b/.test(d) || /UBER ?ONE/.test(d)) return "UBER ONE";
    if (/EATS/.test(d)) return "UBER EATS";
    return "UBER TRIP";
  }
  if (first === "LYFT" && /\bPINK\b/.test(d)) return "LYFT PINK";
  if (first === "GRUBHUB" && /\bPLUS\b/.test(d)) return "GRUBHUB PLUS";
  const m = d.match(MEMBERSHIP);
  if (m) return `${first.replace(/[^A-Z&+]/g, "")} ${m[1] === "DASH PASS" ? "DASHPASS" : m[1] === "SUBSCRIP" ? "SUBSCRIPTION" : m[1]}`;
  return null;
}

export function merchantKey(description) {
  let d = String(description || "").toUpperCase();
  // Chase ACH lines: "ORIG CO NAME:EQUITABLE CO ENTRY DESCR:INS. SEC:PPD …" → the company is what matters.
  // For PayPal / Square style processors, the real merchant is in "IND ID:" (e.g. LYFT).
  const ach = d.match(/ORIG CO NAME:\s*(.+?)\s+CO ENTRY DESCR:\s*(.*?)(?:\s+SEC:|$)(?:.*?IND ID:\s*([A-Z][A-Z .&'-]*))?/);
  if (ach) {
    const clean = s => (s || "").replace(/[^A-Z&' ]/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(w => w.length > 1 || w === "&").slice(0, 3).join(" ");
    const co = clean(ach[1]);
    if (/^(PAYPAL|SQUARE|STRIPE|VENMO|CASH APP|APPLE CASH|GOOGLE)/.test(co) && ach[3]) return `${co.split(" ")[0]} ${clean(ach[3]).split(" ").filter(w => !["STANDARD", "INST", "XFER"].includes(w)).slice(0, 2).join(" ")}`.trim();
    return co || clean(ach[2]);
  }
  // Person-to-person payments: keep who it went to / came from, so a rule for
  // "Zelle to your landlord" doesn't apply to every Zelle.
  const p2p = d.match(/^(ZELLE|VENMO|CASH ?APP|APPLE CASH|PAYPAL)\b(?:\s+(?:PAYMENT|TRANSFER|SENT|RECEIVED|INST XFER|DEBIT|CREDIT))*\s+(TO|FROM)\s+([A-Z][A-Z'.-]*(?:\s+[A-Z][A-Z'.-]*)?)/);
  if (p2p) {
    const app = p2p[1].replace(/\s+/g, " ");
    const name = p2p[3].split(" ").filter(w => !/\d/.test(w)).join(" ");
    return `${app} ${p2p[2]} ${name}`.replace(/'/g, "").trim();
  }
  // Bank bill pay / transfers: "Online Payment 31734133681 To HMG 9627 11/23" → "PAYMENT TO HMG"
  const bill = d.match(/^(?:ONLINE |MOBILE |BILL |RECURRING )?(PAYMENT|TRANSFER|PMT)\b[^A-Z]*(?:[A-Z]*\d[A-Z\d]*\s+)*(TO|FROM)\s+(.+)$/);
  if (bill) {
    const name = bill[3].replace(/\d+\/\d+/g, " ").split(/\s+/).filter(w => /^[A-Z][A-Z&.'-]*$/.test(w)).slice(0, 3).join(" ");
    if (name) return `${bill[1] === "PMT" ? "PAYMENT" : bill[1]} ${bill[2]} ${name}`.replace(/'/g, "");
  }
  d = d.replace(/^(POS |DEBIT CARD PURCHASE |DEBIT PURCHASE |PURCHASE AUTHORIZED ON \d\d\/\d\d |CHECKCARD \d+ |RECURRING PAYMENT |ACH DEBIT |ACH CREDIT )/, "");
  d = d.replace(/^(SQ ?\*|TST ?\*|SP ?\*|PP ?\*|PAYPAL ?\*|IN ?\*|DD ?\*|PY ?\*)/, "");
  // Memberships and a platform's separate services get their own name, so the monthly
  // DashPass / Uber One isn't lumped in with one-off orders and rides:
  // "DOORDASH*DASHPASS" → "DOORDASH DASHPASS", "UBER *ONE" → "UBER ONE", "UBER *EATS" → "UBER EATS"
  const service = serviceKey(d);
  if (service) return service;
  d = d.replace(/[#*]\s*\S*/g, " ");
  d = d.replace(/\d+/g, " ");
  d = d.replace(/[^A-Z&+.' ]/g, " ").replace(/'/g, "");
  d = d.replace(/\.(COM|NET|ORG)\b/g, "");
  d = d.replace(/\b[A-Z]{2}\s*$/, ""); // trailing state code
  d = d.replace(/\s+/g, " ").trim();
  const words = d.split(" ").filter(Boolean);
  while (words.length > 1 && words.at(-1).length === 1) words.pop(); // "MCDONALDS F1234" → "MCDONALDS"
  return words.slice(0, 3).join(" ");
}

// Keyword must start at a word boundary ("RENT" shouldn't match "CURRENT")
function hasWord(text, word) {
  let i = text.indexOf(word);
  while (i !== -1) {
    if (i === 0 || !/[A-Z0-9]/.test(text[i - 1]) || !/[A-Z0-9]/.test(word[0])) return true;
    i = text.indexOf(word, i + 1);
  }
  return false;
}

// ── The bank's own category ─────────────────────────────────────────────────
// Many CSVs (Chase cards, credit unions) include the bank's category, which comes from
// the card network's merchant code. Translated to ours. Used only when your own choices
// and the app's store list don't recognize the store.
const BANK_MAP = [
  [/payroll|paycheck|salary|direct dep|wages/, "Income"],
  [/investment income|dividend|interest income|interest earned|rewards?|cash ?back/, "Income"],
  [/credit card payment|card payment|transfer|payment\b/, "Transfer"],
  [/loan|student|mortgage payment|auto payment/, "Debt Payments"],
  [/food ?& ?drink|restaurant|dining|fast food|coffee|bar\b/, "Dining"],
  [/grocer|supermarket/, "Groceries"],
  [/\bgas\b|fuel|gas station/, "Gas"],
  [/automotive|auto & transport|transport|rideshare|parking|tolls?|taxi/, "Transportation"],
  [/travel|airline|hotel|lodging|vacation/, "Travel"],
  [/bills? ?& ?utilities|utilit|phone|internet|cable|electric|water/, "Utilities"],
  [/subscription|streaming/, "Subscriptions"],
  [/entertainment|recreation|movies|music|games|sports/, "Entertainment"],
  [/health|medical|pharmacy|doctor|dental|fitness|gym/, "Health"],
  [/insurance/, "Insurance"],
  [/personal care|personal\b|beauty|hair|spa/, "Personal Care"],
  [/education|tuition|books/, "Education"],
  [/gift|donation|charity/, "Gifts & Donations"],
  [/kids|child|baby/, "Kids & Family"],
  [/rent|mortgage|home\b|housing|home improvement/, "Housing"],
  [/fee|service charge|adjustment|interest charge|finance charge/, "Fees & Interest"],
  [/savings|investment|brokerage/, "Savings & Investing"],
  [/shopping|merchandise|department|clothing|electronics|general/, "Shopping"],
];
export function mapBankCategory(bankCategory, amount) {
  const c = String(bankCategory || "").toLowerCase().trim();
  if (!c || /^(other|misc|miscellaneous|uncategorized|none|professional services|refunds?\/adjustments)$/.test(c)) return null;
  for (const [re, cat] of BANK_MAP) {
    if (!re.test(c)) continue;
    if (cat === "Income" && amount < 0) return null; // money out is never income
    return cat;
  }
  return null;
}

// Same as guessCategory, plus where the answer came from:
// "rule" (yours) | "store" (the app's list) | "bank" (the bank's category) | "default"
export function guessCategoryWithSource(description, amount, rules = [], accountType = null, bankCategory = null) {
  const key = merchantKey(description);
  const upper = String(description || "").toUpperCase();
  const exact = rules.find(r => r.match === "merchant" && r.pattern === key);
  if (exact) return { category: exact.category, source: "rule" };
  const contains = rules.find(r => r.match === "contains" && upper.includes(r.pattern.toUpperCase()));
  if (contains) return { category: contains.category, source: "rule" };
  const fromStores = guessCategory(description, amount, [], accountType, true);
  if (fromStores) return { category: fromStores, source: "store" };
  const fromBank = mapBankCategory(bankCategory, amount);
  if (fromBank && !(accountType === "credit_card" && amount > 0 && fromBank === "Income" && !/reward|cash ?back/i.test(bankCategory))) return { category: fromBank, source: "bank" };
  return { category: guessCategory(description, amount, [], accountType), source: "default" };
}

// accountType: "credit_card" changes how money *in* is read. On a card, a credit is a
// payment, a refund or a reward, never a paycheck.
// storesOnly: return null instead of a fallback when no store keyword matches
export function guessCategory(description, amount, rules = [], accountType = null, storesOnly = false) {
  const key = merchantKey(description);
  const upper = String(description || "").toUpperCase();
  // 1. Your learned rules (exact merchant key, then "contains" patterns)
  const exact = rules.find(r => r.match === "merchant" && r.pattern === key);
  if (exact) return exact.category;
  const contains = rules.find(r => r.match === "contains" && upper.includes(r.pattern.toUpperCase()));
  if (contains) return contains.category;
  // 2. Built-in keywords (checked against the full text and the short store name,
  //    so "UBER *EATS" is found as UBER EATS)
  const text = /^(UBER|LYFT|GRUBHUB) |DASHPASS|PRIME|MEMBERSHIP|SUBSCRIPTION/.test(key) ? `${upper} | ${key}` : upper;
  for (const [cat, words] of KEYWORDS) {
    if (words.some(w => hasWord(text, w))) {
      if (cat === "Income" && amount < 0) continue;
      return cat;
    }
  }
  if (storesOnly) {
    if (accountType === "credit_card" && amount > 0 && /PAYMENT|PYMT|AUTOPAY|AUTO PAY/.test(upper)) return "Transfer";
    return null;
  }
  // 3. Credits on a credit card: payments are transfers, rewards count as income, and
  //    anything else is a refund you should place (store refunds were caught above)
  if (accountType === "credit_card" && amount > 0) {
    if (/PAYMENT|PYMT|AUTOPAY|AUTO PAY/.test(upper)) return "Transfer";
    if (/REWARD|CASH ?BACK|REDEMPTION|REDEEM/.test(upper)) return "Income";
    return "Uncategorized";
  }
  // 4. Money in from a person-to-person app could be a transfer, a friend paying you back,
  //    or income, so ask instead of guessing. Other unknown money in is usually income.
  if (amount > 0 && /ZELLE|VENMO|CASH ?APP|PAYPAL|APPLE CASH/.test(upper)) return "Uncategorized";
  return amount > 0 ? "Income" : "Uncategorized";
}

// ── Transfers between your own accounts ─────────────────────────────────────
// Money that leaves one of your accounts and arrives in another (Ally → Chase by
// Zelle, checking → savings, paying your own card) shows up twice: once going out,
// once coming in. Neither is income or spending. We pair them up by: same amount,
// opposite direction, different accounts, within a few days of each other.
// Returns { newIdx: Set of indexes into newTxs, existingIds: Set of existing ids }.
const isPaycheck = d => /PAYROLL|DIR DEP|DIRECT DEP|SALARY/.test(String(d).toUpperCase());

// loanAccounts: accounts that are loans. Paying a loan from checking isn't a plain
// transfer: the checking side is a real "Debt Payments" outflow; only the loan's
// own copy of it is left out of your numbers.
// Returns newIdx / existingIds (all paired rows) plus newCats / existingCats with
// the category each one should get.
export function findTransferPairs(newTxs, existing = [], maxDays = 4, loanAccounts = new Set()) {
  const day = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;
  const pool = [
    ...newTxs.map((t, i) => ({ t, key: `n${i}`, isNew: true })),
    ...existing.map(t => ({ t, key: `e${t.id}`, isNew: false })),
  ].filter(x => x.t.account && Math.abs(x.t.amount) >= 1 && !isPaycheck(x.t.description));
  const outs = pool.filter(x => x.t.amount < 0);
  const used = new Set();
  const newIdx = new Set(), existingIds = new Set();
  const newCats = new Map(), existingCats = new Map();
  const ins = pool.filter(x => x.t.amount > 0).sort((a, b) => (a.t.date < b.t.date ? -1 : 1));
  for (const inn of ins) {
    let best = null, bestGap = Infinity;
    for (const out of outs) {
      if (used.has(out.key) || (!inn.isNew && !out.isNew)) continue;
      if (out.t.account === inn.t.account) continue;
      if (Math.abs(out.t.amount + inn.t.amount) > 0.005) continue;
      const gap = Math.abs(day(out.t.date) - day(inn.t.date));
      if (gap <= maxDays && gap < bestGap) { best = out; bestGap = gap; }
    }
    if (!best) continue;
    used.add(best.key); used.add(inn.key);
    for (const [x, other] of [[inn, best], [best, inn]]) {
      const cat = loanAccounts.has(other.t.account) && !loanAccounts.has(x.t.account) ? "Debt Payments" : "Transfer";
      if (x.isNew) { newIdx.add(+x.key.slice(1)); newCats.set(+x.key.slice(1), cat); }
      else { existingIds.add(x.t.id); existingCats.set(x.t.id, cat); }
    }
  }
  return { newIdx, existingIds, newCats, existingCats };
}
