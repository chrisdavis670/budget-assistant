// ── Calendar file (.ics) ─────────────────────────────────────────────────────
// The format iPhone / Google / Outlook use for subscribed calendars. Your iPhone
// checks the link on its own every so often and updates the events.
import { eventText, zonedTime } from "./eventtext.js";

const pad = n => String(n).padStart(2, "0");
const ymd = s => s.replace(/-/g, "");
const nextDay = s => { const [y, m, d] = s.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1, d + 1)); return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`; };
const stamp = d => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
// Text values: escape \ ; , and newlines (RFC 5545)
const esc = s => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// Lines longer than 75 bytes are folded onto continuation lines starting with a space
function fold(line) {
  const out = []; let cur = "", bytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function toICS(events, { name = "Budget Assistant", now = new Date(), timeZone = "America/New_York" } = {}) {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Budget Assistant//Money calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(name)}`, "X-WR-CALDESC:Due dates\\, paydays and bills from Budget Assistant",
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M", // as often as iPhones allow (Settings → Calendar → Fetch New Data)
  ];
  for (const e of events) {
    const t = eventText(e);
    lines.push("BEGIN:VEVENT",
      `UID:${esc(e.id)}@budget-assistant`, `DTSTAMP:${stamp(now)}`,
      ...(e.time
        ? (() => { const s = zonedTime(e.date, e.time, timeZone); return [`DTSTART:${stamp(s)}`, `DTEND:${stamp(new Date(s.getTime() + (e.minutes || 30) * 60000))}`]; })()
        : [`DTSTART;VALUE=DATE:${ymd(e.date)}`, `DTEND;VALUE=DATE:${nextDay(e.date)}`]),
      `SUMMARY:${esc(t.summary)}`, `DESCRIPTION:${esc(t.description)}`, "TRANSP:TRANSPARENT");
    for (const m of t.remind) {
      // all-day: "minutes before the day starts" → a trigger relative to start
      const h = Math.floor(m / 60), min = m % 60;
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(t.summary)}`, `TRIGGER:${m ? `-PT${h}H${min ? `${min}M` : ""}` : "PT0M"}`, "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
