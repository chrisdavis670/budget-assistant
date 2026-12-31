// Shown once per device after an update: what changed since the version this device last saw.
// (Idea taken from the Trading Journal.)
import { useEffect, useState } from "react";
import { C, MONO, Button, APP_VERSION } from "./ui.jsx";
import { RELEASES, releasesSince, newer } from "../lib/whatsnew.js";

const KEY = "ba_seen_version";
const FIRST_TRACKED = "0.9.11"; // devices from before this card existed see notes from 0.9.12 on

export function WhatsNewCard() {
  const [notes, setNotes] = useState(null);
  useEffect(() => {
    if (APP_VERSION === "dev") return;
    let seen = null;
    try { seen = localStorage.getItem(KEY); } catch { return; }
    if (seen === APP_VERSION) return;
    const since = releasesSince(seen || FIRST_TRACKED);
    if (since.length && newer(RELEASES[0].v, seen || FIRST_TRACKED)) setNotes(since);
    else { try { localStorage.setItem(KEY, APP_VERSION); } catch {} }
  }, []);
  if (!notes) return null;
  const close = () => { try { localStorage.setItem(KEY, APP_VERSION); } catch {} setNotes(null); };
  return (
    <div className="modal-backdrop" onClick={close} style={{ position: "fixed", inset: 0, zIndex: 9000, background: C.backdrop, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="What's new"
        style={{ background: C.panel, color: C.text, border: `1px solid ${C.border}`, borderRadius: 14, maxWidth: 460, width: "100%", maxHeight: "84vh", overflowY: "auto", padding: 22 }}>
        <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 2 }}>🎉 What's new</div>
        <div style={{ fontSize: 12, color: C.muted, marginBottom: 14 }}>Budget Assistant <span style={{ fontFamily: MONO }}>{APP_VERSION}</span></div>
        <div style={{ display: "grid", gap: 14 }}>
          {notes.map(r => (
            <div key={r.v}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{r.title} <span style={{ color: C.muted, fontFamily: MONO, fontSize: 11, fontWeight: 400 }}>v{r.v}</span></div>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13, lineHeight: 1.55 }}>{r.items.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 14 }}>See every update any time: Settings → What's new.</div>
        <div style={{ marginTop: 14 }}><Button kind="primary" onClick={close} autoFocus>Got it</Button></div>
      </div>
    </div>
  );
}
