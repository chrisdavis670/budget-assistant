// Desktop app self-updating: state comes from main.js (electron-updater + GitHub Releases).
import { useEffect, useState } from "react";

const api = typeof window !== "undefined" ? window.electronAPI : null;
export const CAN_UPDATE = !!(api && api.updateGet);

export function useUpdate() {
  const [s, setS] = useState({ state: CAN_UPDATE ? "idle" : "none" });
  useEffect(() => {
    if (!CAN_UPDATE) return;
    let off = () => {};
    api.updateGet().then(v => v && setS(v)).catch(() => {});
    off = api.onUpdate(v => setS(v));
    return () => off();
  }, []);
  return {
    ...s,
    check: () => CAN_UPDATE && api.updateCheck().then(v => v && setS(v)),
    install: () => CAN_UPDATE && api.updateInstall(),
  };
}

// Plain-words status for Settings
export function updateText(u) {
  switch (u.state) {
    case "checking": return "Checking for updates…";
    case "current": return `You have the newest version${u.at ? ` (checked ${new Date(u.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})` : ""}.`;
    case "downloading": return `Downloading version ${u.version || "new"}… ${u.percent ? u.percent + "%" : ""}`;
    case "ready": return `Version ${u.version} is ready. Restart to install it (or it installs next time you close the app).`;
    case "error": return /ENOTFOUND|ETIMEDOUT|ECONNRE|net::|network/i.test(u.error || "")
      ? "Couldn't check for updates (no internet?). It tries again later."
      : `Couldn't check for updates: ${u.error}`;
    case "dev": return "Updates are off while testing.";
    case "unavailable": return "Self-updating isn't available in this copy. Install the latest version from the Releases page once.";
    default: return "Checks for updates each time the app opens.";
  }
}
