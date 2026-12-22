// How each money event reads on a phone calendar (Google Calendar and the private
// calendar link use the same words). Pure functions, no browser APIs.
import { STATUS_TEXT } from "./payments.js";

export const isPaid = e => ["paid", "late"].includes(e.status);

// "2027-01-04" + "09:00" in a time zone → the exact moment (Date), for timed events
export function zonedTime(date, hhmm, tz) {
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = String(hhmm || "09:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const offset = at => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(at)).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at;
  };
  let t = guess - offset(guess);
  t = guess - offset(t); // second pass handles the daylight-saving switch
  return new Date(t);
}
const money = n => `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

// → { summary, description, colorId, remind } ; remind = minutes before the day starts (all-day events)
export function eventText(e) {
  let summary, description = "", colorId, remind = [];
  if (e.kind === "due") {
    const done = isPaid(e);
    summary = `${done ? "✅" : e.status === "missed" ? "⚠️" : "💳"} ${e.title}${e.amount ? ` ${money(e.amount)}` : ""}${done ? " · paid" : e.status === "partial" ? " · partly paid" : ""}`;
    description = `Status: ${STATUS_TEXT[e.status] || e.status}${e.paidOn ? `\nPaid ${money(e.paid)} on ${e.paidOn}` : ""}${e.amount ? `\nPayment: ${money(e.amount)}` : ""}`;
    colorId = { paid: "10", late: "5", partial: "5", missed: "11", "due-today": "5", upcoming: "9", "no-data": "8", "nothing-due": "8" }[e.status] || "9";
    // Unpaid: reminders 3 days before and the day before, at 9 AM
    if (!done && e.status !== "nothing-due") remind = [3780, 900];
  } else if (e.kind === "reading") {
    colorId = e.done ? "10" : "7";
    if (e.review) {
      summary = `${e.done ? "✅" : "🗒️"} Reading review (10 min)`;
      description = `Re-read this week's recaps, then pick one idea to apply this week.${e.note ? `\nThis week: ${e.note}` : ""}`;
    } else {
      summary = `${e.done ? "✅" : "📖"} ${e.title}`;
      description = `Today: ${e.full || e.title}\n\n1. Skim the chapter headings (2 min)\n2. Read with a pen; mark 1–2 ideas (20 min)\n3. 3-line recap: the idea, why it matters, how you'll use it\n\nTell Claude "I finished today's reading" with your recap, or check it off in the app.${e.recap?.idea ? `\n\nYour recap: ${e.recap.idea}` : ""}`;
    }
    if (!e.done) remind = [0];
  } else if (e.kind === "week") {
    summary = `🗓️ ${e.title}`; colorId = "9";
    description = e.full || "";
    remind = [0];
  } else if (e.kind === "closing") {
    summary = `🧾 ${e.title}`; colorId = "3";
    description = "Purchases after today go on next month's statement. Paying the balance down before today lowers the balance that gets reported to credit bureaus.";
  } else if (e.kind === "payday") {
    summary = `💵 ${e.expected ? "Payday" : "Paid"}${e.amount ? ` ~${money(Math.round(e.amount))}` : ""}${e.title.includes(":") ? ` · ${e.title.split(": ")[1]}` : ""}`; colorId = "2";
    description = e.expected ? `Expected (${e.rhythm}), based on your past deposits${e.account ? ` into ${e.account}` : ""}.` : `Deposited${e.account ? ` into ${e.account}` : ""}.`;
  } else {
    summary = `🔁 ${e.title} ${money(e.amount)}`; colorId = "6";
    description = `Charged around this day (${e.category}). Amount is your most recent charge${e.previous != null ? ` (was ${money(e.previous)} before that)` : ""}.`;
  }
  return { summary, description: `${description}\n\n— from Budget Assistant`.trim(), colorId, remind };
}
