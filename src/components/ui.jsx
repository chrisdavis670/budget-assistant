import { useEffect, useRef, useState } from "react";

// Same palette as the Trading Journal so the two apps feel like a set
// ── View mode: Dark (pure black), Light, or Match my device ─────────────────
// Every screen reads its colors from C when it draws, so switching swaps C's values
// and redraws. Chosen per device (kept in this device's storage, not synced).
export const PALETTES = {
  dark: {
    bg: "#000000", panel: "#0c0c0c", panel2: "#151515", border: "#262626",
    accent: "#00e5a0", loss: "#ff4d6d", text: "#ededed", muted: "#8b8b8b",
    yellow: "#f5c518", blue: "#3b82f6", onAccent: "#04130d", tabBar: "#0c0c0cf2", backdrop: "#000000b3",
  },
  light: {
    bg: "#f3f5f8", panel: "#ffffff", panel2: "#f1f4f8", border: "#e1e6ed",
    accent: "#00a274", loss: "#e11d48", text: "#0f172a", muted: "#64748b",
    yellow: "#b7791f", blue: "#2563eb", onAccent: "#ffffff", tabBar: "#fffffff2", backdrop: "#0f172a66",
  },
};
const withDims = p => ({ ...p, accentDim: p.accent + "22", lossDim: p.loss + "22" });
export const C = withDims(PALETTES.dark);

const THEME_KEY = "ba_theme";
export const THEMES = [["system", "Match my device"], ["dark", "Dark"], ["light", "Light"]];
export function themeChoice() { try { return localStorage.getItem(THEME_KEY) || "system"; } catch { return "system"; } }
export function resolveTheme(choice = themeChoice()) {
  if (choice === "light" || choice === "dark") return choice;
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}
// Swaps every color in place (C and the shared styles below), then the page colors
export function applyTheme(choice = themeChoice()) {
  const name = resolveTheme(choice);
  Object.assign(C, withDims(PALETTES[name]));
  Object.assign(inputStyle, { background: C.bg, color: C.text, border: `1px solid ${C.border}` });
  Object.assign(th, { color: C.muted, borderBottom: `1px solid ${C.border}`, background: C.panel });
  Object.assign(td, { borderBottom: `1px solid ${C.border}` });
  if (typeof document !== "undefined") {
    const r = document.documentElement.style;
    r.setProperty("--bg", C.bg); r.setProperty("--panel", C.panel); r.setProperty("--border", C.border);
    r.setProperty("--muted", C.muted); r.setProperty("--accent", C.accent); r.setProperty("--tab-bar", C.tabBar);
    r.colorScheme = name;
    document.body && (document.body.style.background = C.bg);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", C.panel);
  }
  return name;
}
export function setThemeChoice(choice) {
  try { localStorage.setItem(THEME_KEY, choice); } catch {}
  const name = applyTheme(choice);
  try { window.dispatchEvent(new Event("ba-theme")); } catch {}
  return name;
}
export const FONT = "'DM Sans', system-ui, sans-serif";
export const MONO = "'DM Mono', ui-monospace, monospace";

// True on a phone-sized screen; updates when the window is resized or the phone is turned
// true while a CSS media query matches (e.g. a narrower desktop window)
export function useMedia(q) {
  const [on, setOn] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q); if (!m) return;
    const f = () => setOn(m.matches); f();
    m.addEventListener("change", f); return () => m.removeEventListener("change", f);
  }, [q]);
  return on;
}

export function useIsPhone() {
  const q = "(max-width: 900px)";
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q); if (!m) return;
    const on = () => setPhone(m.matches);
    m.addEventListener("change", on); return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

export function money(n, { sign = false, cents = true } = {}) {
  const v = Number(n || 0);
  const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
  if (v < 0) return `-$${s}`;
  return sign && v > 0 ? `+$${s}` : `$${s}`;
}

export const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev";

// Which folded sections are open, remembered on this device
const openKey = k => `ba_open_${k}`;
function rememberedOpen(k, fallback) {
  try { const v = localStorage.getItem(openKey(k)); return v == null ? fallback : v === "1"; } catch { return fallback; }
}

// `collapse` = a short name: the card folds to its title bar, and remembers open/closed
export function Card({ title, right, children, style, pad = 18, collapse, defaultOpen = false }) {
  const [open, setOpen] = useState(() => (collapse ? rememberedOpen(collapse, defaultOpen) : true));
  const toggle = () => {
    if (!collapse) return;
    const next = !open; setOpen(next);
    try { localStorage.setItem(openKey(collapse), next ? "1" : "0"); } catch {}
  };
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: pad, minWidth: 0, ...style }}>
      {(title || right) && (
        <div className="no-wrap" onClick={toggle} role={collapse ? "button" : undefined} aria-expanded={collapse ? open : undefined}
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: open && pad ? 14 : 0, gap: 12, padding: pad ? 0 : "14px 16px 6px", cursor: collapse ? "pointer" : "default", userSelect: collapse ? "none" : undefined }}>
          <div className="no-wrap" style={{ fontSize: 13, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: C.muted, display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            {collapse && <span style={{ display: "inline-block", flexShrink: 0, transition: "transform 0.15s", transform: open ? "rotate(90deg)" : "none", fontSize: 11 }}>▶</span>}
            <span style={{ minWidth: 0 }}>{title}</span>
          </div>
          {right && <div onClick={e => e.stopPropagation()} style={{ flexShrink: 0 }}>{right}</div>}
        </div>
      )}
      {open && children}
    </div>
  );
}

export function Button({ children, onClick, kind = "default", disabled, small, style, title, type = "button", autoFocus }) {
  const kinds = {
    default: { background: C.panel2, color: C.text, border: `1px solid ${C.border}` },
    primary: { background: C.accent, color: C.onAccent, border: `1px solid ${C.accent}` },
    danger: { background: C.lossDim, color: C.loss, border: `1px solid ${C.loss}55` },
    ghost: { background: "transparent", color: C.muted, border: "1px solid transparent" },
  };
  return (
    <button type={type} title={title} onClick={onClick} disabled={disabled} autoFocus={autoFocus}
      style={{
        ...kinds[kind], borderRadius: 8, padding: small ? "5px 10px" : "8px 14px",
        fontSize: small ? 12 : 13, fontWeight: 600, fontFamily: FONT, whiteSpace: "nowrap",
        cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1, ...style,
      }}>
      {children}
    </button>
  );
}

export const inputStyle = {
  background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 8,
  padding: "8px 10px", fontSize: 13, fontFamily: FONT, outline: "none", width: "100%",
};

export function Field({ label, hint, children, style }) {
  return (
    <label style={{ display: "block", ...style }}>
      <div style={{ fontSize: 12, color: C.muted, marginBottom: 5, fontWeight: 600 }}>{label}</div>
      {children}
      {hint && <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>{hint}</div>}
    </label>
  );
}

export function Stat({ label, value, color, sub, onClick, title }) {
  const [hover, setHover] = useState(false);
  return (
    <div onClick={onClick} title={title} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      style={{ background: C.panel, border: `1px solid ${onClick && hover ? C.accent + "88" : C.border}`, borderRadius: 12, padding: "14px 16px", minWidth: 0, cursor: onClick ? "pointer" : "default" }}>
      <div style={{ fontSize: 12, color: C.muted, fontWeight: 600, display: "flex", justifyContent: "space-between" }}>
        {label}{onClick && <span style={{ color: hover ? C.accent : C.muted, opacity: hover ? 1 : 0.5 }}>→</span>}
      </div>
      <div style={{ fontSize: 24, fontWeight: 700, fontFamily: MONO, color: color || C.text, marginTop: 6 }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, width = 760, footer }) {
  const box = useRef(null);
  // Put the cursor in the first text box (and make sure the window itself has focus)
  useEffect(() => {
    window.focus();
    const first = box.current?.querySelector("input:not([type=checkbox]):not([type=hidden]), textarea");
    if (first) setTimeout(() => first.focus(), 30);
  }, []);
  useEffect(() => {
    const onKey = e => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={e => e.target === e.currentTarget && onClose?.()}
      style={{ position: "fixed", inset: 0, background: C.backdrop, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 20 }}>
      <div ref={box} className="modal-box" style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, width, maxWidth: "100%", maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "16px 20px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{title}</div>
          {onClose && <Button kind="ghost" small onClick={onClose}>✕</Button>}
        </div>
        <div style={{ padding: 20, overflow: "auto" }}>{children}</div>
        {footer && <div style={{ padding: "14px 20px", borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "flex-end", gap: 10 }}>{footer}</div>}
      </div>
    </div>
  );
}

export function ProgressBar({ value, max, color }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const over = max > 0 && value > max;
  return (
    <div style={{ height: 6, background: C.bg, borderRadius: 4, overflow: "hidden" }}>
      <div style={{ width: `${pct}%`, height: "100%", background: over ? C.loss : color || C.accent, borderRadius: 4 }} />
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div style={{ textAlign: "center", padding: "50px 20px", color: C.muted }}>
      <div style={{ fontSize: 16, fontWeight: 700, color: C.text, marginBottom: 8 }}>{title}</div>
      <div style={{ fontSize: 13, lineHeight: 1.6 }}>{children}</div>
    </div>
  );
}

export const th = { textAlign: "left", fontSize: 11, color: C.muted, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, padding: "8px 10px", borderBottom: `1px solid ${C.border}`, position: "sticky", top: 0, background: C.panel };
export const td = { padding: "8px 10px", borderBottom: `1px solid ${C.border}`, fontSize: 13, verticalAlign: "middle" };

// ── In-app confirm / message dialogs ─────────────────────────────────────────
// Windows' built-in confirm() boxes can leave Electron unable to take typing
// afterwards, so the app uses its own. Usage: if (await ask("Delete?")) …
let showDialog = null;
export function ask(message, { ok = "OK", cancel = "Cancel", danger = false } = {}) {
  return new Promise(resolve => (showDialog ? showDialog({ message, ok, cancel, danger, resolve }) : resolve(window.confirm(message))));
}
export const tell = message => ask(message, { cancel: null });

export function DialogHost() {
  const [d, setD] = useState(null);
  useEffect(() => { showDialog = setD; return () => { showDialog = null; }; }, []);
  if (!d) return null;
  const done = v => { setD(null); d.resolve(v); };
  return (
    <Modal title={d.cancel ? "Please confirm" : "Note"} onClose={() => done(false)} width={460}
      footer={<>
        {d.cancel && <Button onClick={() => done(false)}>{d.cancel}</Button>}
        <Button kind={d.danger ? "danger" : "primary"} autoFocus onClick={() => done(true)}>{d.ok}</Button>
      </>}>
      <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{d.message}</div>
    </Modal>
  );
}

// Dropdown with checkboxes. value = array of picked options; [] means "all".
// options: strings or { value, label }.
export function MultiSelect({ options, value, onChange, allLabel = "All", noun = "items", width = 180 }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const opts = options.map(o => (typeof o === "string" ? { value: o, label: o } : o));
  const picked = new Set(value);
  const labelOf = v => opts.find(o => o.value === v)?.label ?? v;
  const text = value.length === 0 ? allLabel : value.length === 1 ? labelOf(value[0]) : `${value.length} ${noun}`;
  const toggle = v => onChange(picked.has(v) ? value.filter(x => x !== v) : [...value, v]);
  const shown = q ? opts.filter(o => String(o.label).toLowerCase().includes(q.toLowerCase())) : opts;
  return (
    <div ref={ref} style={{ position: "relative", width }}>
      <button type="button" onClick={() => setOpen(o => !o)}
        style={{ ...inputStyle, width: "100%", textAlign: "left", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center",
          borderColor: value.length ? C.accent + "88" : inputStyle.borderColor || C.border }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{text}</span>
        <span style={{ color: C.muted, fontSize: 10, marginLeft: 6 }}>▼</span>
      </button>
      {open && (
        <div style={{ position: "absolute", zIndex: 50, top: "calc(100% + 4px)", left: 0, minWidth: Math.max(width, 220), maxHeight: 340, overflowY: "auto",
          background: C.panel2, border: `1px solid ${C.border}`, borderRadius: 8, padding: 6, boxShadow: "0 8px 24px #0008" }}>
          {opts.length > 8 && <input autoFocus placeholder="Find…" value={q} onChange={e => setQ(e.target.value)} style={{ ...inputStyle, width: "100%", marginBottom: 6, boxSizing: "border-box" }} />}
          <label style={rowStyle}>
            <input type="checkbox" checked={value.length === 0} onChange={() => onChange([])} /> <b>{allLabel}</b>
          </label>
          {shown.map(o => (
            <label key={o.value} style={rowStyle}>
              <input type="checkbox" checked={picked.has(o.value)} onChange={() => toggle(o.value)} /> {o.label}
            </label>
          ))}
          {value.length > 0 && <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 4, paddingTop: 4 }}>
            <button type="button" onClick={() => onChange([])} style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 12, padding: "4px 6px" }}>Clear</button>
          </div>}
        </div>
      )}
    </div>
  );
}
const rowStyle = { display: "flex", gap: 8, alignItems: "center", padding: "5px 6px", fontSize: 13, cursor: "pointer", borderRadius: 4, whiteSpace: "nowrap" };

// Clickable table header: click to sort, click again to reverse. sort = { key, dir: 1 | -1 }
export function SortTh({ label, k, sort, setSort, align = "left", style }) {
  const on = sort.key === k;
  return (
    <th style={{ ...th, textAlign: align, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap", color: on ? C.text : th.color, ...style }}
      title="Click to sort" onClick={() => setSort(on ? { key: k, dir: -sort.dir } : { key: k, dir: 1 })}>
      {label} <span style={{ color: on ? C.accent : C.muted, opacity: on ? 1 : 0.5, fontSize: 10 }}>{on ? (sort.dir === 1 ? "▲" : "▼") : "↕"}</span>
    </th>
  );
}
