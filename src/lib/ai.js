// ── Claude API helpers ───────────────────────────────────────────────────────
// The AI reads documents and writes suggestions. All totals and payoff math are
// done in plain code (report.js / debt.js), never by the AI.
import { categoryList } from "./categorize.js";

// Reading statements needs the stronger model; categorizing and coaching are small
// jobs, so they default to the cheaper, faster one.
export const DEFAULT_MODEL = "claude-sonnet-5-5";
export const LIGHT_MODEL = "claude-haiku-5-5";
export const DEFAULT_MONTHLY_LIMIT = 30;

// The app plugs in how to read/save this month's usage (kept in local settings)
let usageHooks = { get: () => null, record: () => {} };
export function setUsageHooks(hooks) { usageHooks = hooks; }

const thisMonth = () => new Date().toISOString().slice(0, 7);
export function usageThisMonth(u) {
  return u && u.month === thisMonth() ? u : { month: thisMonth(), calls: 0, inputTokens: 0, outputTokens: 0 };
}

// Small fingerprint of text/files, so the same input never gets paid for twice
export function hashString(str) {
  let h1 = 0x811c9dc5, h2 = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = (Math.imul(h2, 31) + c) | 0;
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}${str.length.toString(36)}`;
}

async function callClaude(settings, body, task = "light") {
  if (!settings.anthropicKey) throw new Error("Add your Claude API key in Settings first.");
  const usage = usageThisMonth(usageHooks.get());
  const limit = Number(settings.aiMonthlyLimit ?? DEFAULT_MONTHLY_LIMIT);
  if (limit > 0 && usage.calls >= limit) {
    throw new Error(`You've used your ${limit} AI requests for this month. You can raise the limit in Settings.`);
  }
  const model = task === "document" ? (settings.model || DEFAULT_MODEL) : (settings.lightModel || LIGHT_MODEL);
  const payload = { model, max_tokens: 16000, ...body };
  let res;
  if (typeof window !== "undefined" && window.electronAPI?.aiCall) {
    res = await window.electronAPI.aiCall({ apiKey: settings.anthropicKey, body: payload });
  } else {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": settings.anthropicKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(payload),
    });
    res = await r.json();
  }
  if (res?.error) throw new Error(res.error.message || "Claude API error");
  usageHooks.record({
    month: usage.month,
    calls: usage.calls + 1,
    inputTokens: usage.inputTokens + (res.usage?.input_tokens || 0),
    outputTokens: usage.outputTokens + (res.usage?.output_tokens || 0),
  });
  const text = (res?.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  if (!text) throw new Error("Claude returned an empty answer.");
  return text;
}

export function extractJSON(text) {
  const cleaned = text.replace(/```(?:json)?/g, "").trim();
  const start = cleaned.search(/[[{]/);
  if (start === -1) throw new Error("Couldn't read the AI's answer.");
  const open = cleaned[start], close = open === "{" ? "}" : "]";
  const end = cleaned.lastIndexOf(close);
  return JSON.parse(cleaned.slice(start, end + 1));
}

const STATEMENT_PROMPT = `You are reading a financial document (bank statement, credit card statement, loan statement, or receipt).
Extract every individual transaction. Return ONLY JSON in this exact shape:
{
  "account_name": "short name like 'Chase Sapphire ...1234' or 'Wells Fargo Checking'",
  "account_type": "checking" | "savings" | "credit_card" | "loan" | "receipt" | "other",
  "transactions": [ { "date": "YYYY-MM-DD", "description": "merchant / description as printed", "amount": -12.34 } ],
  "summary": {
    "ending_balance": number or null,
    "apr": number or null,
    "minimum_payment": number or null,
    "payment_due_date": "YYYY-MM-DD" or null
  }
}
Rules:
- amount is NEGATIVE for money leaving the account holder (purchases, fees, interest, withdrawals) and POSITIVE for money coming in (deposits, refunds, credits, payments received on a credit card).
- For a credit card statement, purchases are negative and payments to the card are positive.
- For a receipt, return one transaction for the total.
- Use the statement year for dates that omit the year.
- For credit cards / loans, apr is the purchase APR as a percent (e.g. 24.99). ending_balance is the amount owed as a positive number.
- Do not invent transactions. Skip running balances, subtotals and summary lines.`;

// file: { name, ext, base64 }
export async function extractFromDocument(settings, file) {
  const isPdf = file.ext === "pdf";
  const mediaType = isPdf ? "application/pdf" : file.ext === "png" ? "image/png" : file.ext === "webp" ? "image/webp" : "image/jpeg";
  const block = isPdf
    ? { type: "document", source: { type: "base64", media_type: mediaType, data: file.base64 } }
    : { type: "image", source: { type: "base64", media_type: mediaType, data: file.base64 } };
  const text = await callClaude(settings, {
    messages: [{ role: "user", content: [block, { type: "text", text: STATEMENT_PROMPT }] }],
  }, "document");
  const data = extractJSON(text);
  const transactions = (data.transactions || [])
    .filter(t => t && t.date && t.description && typeof t.amount === "number")
    .map(t => ({ date: String(t.date).slice(0, 10), description: String(t.description).trim(), amount: Math.round(t.amount * 100) / 100 }));
  return { ...data, transactions };
}

// Suggest categories for merchants the built-in rules didn't know. Returns { "MERCHANT KEY": "Category" }
export async function suggestCategories(settings, merchants, custom = []) {
  if (merchants.length === 0) return {};
  const all = categoryList(custom);
  const list = all.filter(c => c !== "Uncategorized").join(", ");
  const text = await callClaude(settings, {
    max_tokens: 4000,
    messages: [{
      role: "user",
      content: `Assign each merchant to exactly one category from this list: ${list}.
Use "Transfer" only for moving money between the person's own accounts or paying their own credit card.
Return ONLY a JSON object mapping each merchant (exactly as given) to its category.
Merchants (with an example transaction):
${merchants.map(m => `- ${m.key}  (e.g. "${m.example}", ${m.amount})`).join("\n")}`,
    }],
  });
  const raw = extractJSON(text);
  const out = {};
  for (const [k, v] of Object.entries(raw)) if (all.includes(v) && v !== "Uncategorized") out[k] = v;
  return out;
}

// Habit suggestions from already-computed numbers (no raw transactions are sent)
export async function habitAdvice(settings, context) {
  return callClaude(settings, {
    max_tokens: 2000,
    system: "You are a practical, encouraging personal-finance coach. You are not a licensed financial advisor; give general, actionable suggestions based only on the numbers provided. Never recalculate totals; trust the numbers given.",
    messages: [{
      role: "user",
      content: `Here is my spending summary. Give me 4-6 specific, realistic suggestions to improve my habits and free up money (for savings or paying down debt). Reference actual categories and amounts. Use short bullet points, no intro paragraph.

${JSON.stringify(context, null, 2)}`,
    }],
  });
}
