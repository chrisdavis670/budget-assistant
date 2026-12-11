// ── Bank + account naming for imports ───────────────────────────────────────
// Every transaction keeps one "account" label like "Chase Checking ...1234".
// Using the same label for every import from an account matters: it's how the
// app tells your accounts apart (and spots transfers between them).

export const BANKS = [
  "Ally", "American Express", "Bank of America", "Capital One", "Chase", "Citi",
  "Discover", "Fifth Third", "Navy Federal", "PenFed", "PNC", "SoFi", "Synchrony", "TD Bank",
  "Truist", "US Bank", "USAA", "Wells Fargo", "Apple Card", "PayPal", "Venmo", "Cash App",
];

const PATTERNS = [
  ["Chase", /chase|jpmorgan/i], ["Ally", /\bally\b/i], ["American Express", /amex|american express/i],
  ["Bank of America", /bank ?of ?america|\bboa\b|bofa/i], ["Capital One", /capital ?one|capone/i],
  ["Citi", /\bciti/i], ["Discover", /discover/i], ["Wells Fargo", /wells ?fargo|\bwf\b/i],
  ["Navy Federal", /navy ?fed|\bnfcu\b/i], ["PenFed", /pen ?fed|pentagon federal/i], ["US Bank", /us ?bank|usbank/i], ["PNC", /\bpnc\b/i],
  ["TD Bank", /\btd ?bank\b/i], ["Truist", /truist/i], ["USAA", /usaa/i], ["SoFi", /sofi/i],
  ["Synchrony", /synchrony/i], ["Fifth Third", /fifth ?third|53 ?bank/i], ["Apple Card", /apple ?card/i],
  ["PayPal", /paypal/i], ["Venmo", /venmo/i], ["Cash App", /cash ?app/i],
];

// Guess { bank, nickname } from the file name, the CSV header row, or the AI's account name
export function guessAccountParts(fileName = "", headerCells = [], aiName = "") {
  const text = `${aiName} ${fileName}`;
  let bank = PATTERNS.find(([, re]) => re.test(text))?.[0] || "";
  const header = headerCells.map(h => String(h).toLowerCase().trim()).join(",");

  // Recognize exports by their column layout when the file name doesn't say
  let kind = "";
  if (header.startsWith("details,posting date,description,amount,type,balance")) { bank = bank || "Chase"; kind = "Checking"; }
  else if (header.startsWith("transaction date,post date,description,category,type,amount")) { bank = bank || "Chase"; kind = "Credit Card"; }
  else if (header.startsWith("date,time,amount,type,description")) { bank = bank || "Ally"; }
  else if (header.includes("card no.") || header.includes("card number")) kind = "Credit Card";

  if (!kind) {
    if (/credit|card|visa|mastercard|freedom|sapphire|quicksilver|venture/i.test(text)) kind = "Credit Card";
    else if (/saving/i.test(text)) kind = "Savings";
    else if (/checking|chk/i.test(text)) kind = "Checking";
  }
  const last4 = (fileName.match(/(?:^|[^\d])(\d{4})_?(?:activity|transactions|stmt|statement)/i) || fileName.match(/[x*.](\d{4})\b/i) || aiName.match(/(\d{4})\s*$/) || [])[1];
  let nickname = [kind, last4 ? `...${last4}` : ""].filter(Boolean).join(" ");
  if (!nickname && aiName && bank) nickname = aiName.replace(PATTERNS.find(([b]) => b === bank)[1], "").replace(/\s+/g, " ").trim();
  return { bank, nickname };
}

export const joinAccount = (bank, nickname) => [bank, nickname].map(s => String(s || "").trim()).filter(Boolean).join(" ");

// Split an existing label back into { bank, nickname } (for the "use an existing account" list)
export function splitAccount(account, extraBanks = []) {
  const all = [...new Set([...extraBanks, ...BANKS])].sort((a, b) => b.length - a.length);
  const bank = all.find(b => account.toLowerCase().startsWith(b.toLowerCase() + " ") || account.toLowerCase() === b.toLowerCase());
  return bank ? { bank, nickname: account.slice(bank.length).trim() } : { bank: "", nickname: account };
}
