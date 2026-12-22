// ── Local storage (JSON files in the desktop app, localStorage in a browser) ─
const api = typeof window !== "undefined" ? window.electronAPI : null;
export const IS_ELECTRON = !!api?.isElectron;

export const EMPTY_DATA = { transactions: [], budgets: [], debts: [], rules: [], categories: [], imports: [], readingBooks: [], readingPlans: [], readingLog: [], savingsGoals: [], billNotes: [] };
export const DEFAULT_SETTINGS = {
  anthropicKey: "", model: "", lightModel: "", aiMonthlyLimit: 30, aiUsage: null,
  supabaseUrl: "", supabaseAnonKey: "", supabaseRefreshToken: "", supabaseEmail: "",
  // Google Calendar: your own Google Cloud "Desktop app" client; the rest is filled in by the app
  googleClientId: "", googleClientSecret: "", googleRefreshToken: "", googleCalendarId: "",
  googleKinds: { due: true, closing: true, payday: true, bill: true }, googleAuto: true,
  googleSynced: {}, googleLastSync: null,
  // Calendar: which kinds to show, and whether paid due dates disappear (here and on Google)
  calendarShow: { due: true, closing: true, payday: true, bill: true }, hidePaid: false,
};

export async function loadData() {
  const raw = IS_ELECTRON ? await api.dataGet() : JSON.parse(localStorage.getItem("budget_data") || "null");
  return { ...EMPTY_DATA, ...(raw || {}) };
}
export async function saveData(data) {
  if (IS_ELECTRON) await api.dataSet(data);
  else localStorage.setItem("budget_data", JSON.stringify(data));
}
export async function loadSettings() {
  const raw = IS_ELECTRON ? await api.settingsGet() : JSON.parse(localStorage.getItem("budget_settings") || "null");
  return { ...DEFAULT_SETTINGS, ...(raw || {}) };
}
export async function saveSettings(s) {
  if (IS_ELECTRON) await api.settingsSet(s);
  else localStorage.setItem("budget_settings", JSON.stringify(s));
}

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
export const nowISO = () => new Date().toISOString();

// Opens a file picker. Returns [{ name, ext, text?, base64? }]
export async function pickStatementFiles() {
  if (IS_ELECTRON) return api.pickStatements();
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file"; input.multiple = true;
    input.accept = ".csv,.pdf,.png,.jpg,.jpeg,.webp";
    input.onchange = async () => {
      const out = [];
      for (const f of input.files) {
        const ext = f.name.split(".").pop().toLowerCase();
        if (ext === "csv") out.push({ name: f.name, ext, text: await f.text() });
        else {
          const buf = new Uint8Array(await f.arrayBuffer());
          let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
          out.push({ name: f.name, ext, base64: btoa(bin) });
        }
      }
      resolve(out);
    };
    input.click();
  });
}

export async function saveTextFile(defaultName, text) {
  if (IS_ELECTRON) return api.saveFile({ defaultName, text });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = defaultName; a.click();
  return true;
}

export async function openTextFile() {
  if (IS_ELECTRON) return api.openFile();
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".json";
    input.onchange = async () => resolve(input.files[0] ? await input.files[0].text() : null);
    input.click();
  });
}
