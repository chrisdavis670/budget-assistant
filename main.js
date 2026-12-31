const { app, BrowserWindow, ipcMain, dialog, shell, Menu, MenuItem } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');

let mainWindow;

// Windows groups the taskbar button by this ID; matching the installer's ID makes it use
// the app's own icon and pin correctly
if (process.platform === 'win32') app.setAppUserModelId('com.chris.budgetassistant');

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 400, // narrow windows switch to the phone layout (under 900px)
    minHeight: 560,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#0a0c10',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  const isDev = process.env.NODE_ENV === 'development' || !fs.existsSync(path.join(__dirname, 'dist', 'index.html'));
  if (isDev) mainWindow.loadURL('http://localhost:5173');
  else mainWindow.loadFile(path.join(__dirname, 'dist', 'index.html'));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('context-menu', (e, params) => {
    const menu = new Menu();
    if (params.misspelledWord) {
      for (const s of params.dictionarySuggestions) {
        menu.append(new MenuItem({ label: s, click: () => mainWindow.webContents.replaceMisspelling(s) }));
      }
      if (params.dictionarySuggestions.length) menu.append(new MenuItem({ type: 'separator' }));
    }
    if (params.isEditable) {
      menu.append(new MenuItem({ label: 'Cut', role: 'cut' }));
      menu.append(new MenuItem({ label: 'Copy', role: 'copy' }));
      menu.append(new MenuItem({ label: 'Paste', role: 'paste' }));
    } else if (params.selectionText) {
      menu.append(new MenuItem({ label: 'Copy', role: 'copy' }));
    }
    if (menu.items.length) menu.popup();
  });
}

// ── Self-updating ─────────────────────────────────────────────────────────
// On open (and every 6 hours) the installed app asks GitHub's Releases page for a newer
// version, downloads it in the background, and the app shows "Update ready → Restart".
// Only the app's code comes from there; your data folder is never touched.
let updater = null;
let updateState = { state: 'idle' };
function sendUpdate(next) {
  updateState = { ...updateState, ...next, at: new Date().toISOString() };
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update-state', updateState);
}
function setupUpdates() {
  if (!app.isPackaged) { updateState = { state: 'dev' }; return; }
  try { updater = require('electron-updater').autoUpdater; } catch { updateState = { state: 'unavailable' }; return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true; // if you don't restart now, it installs next time you close the app
  updater.on('checking-for-update', () => sendUpdate({ state: 'checking' }));
  updater.on('update-not-available', () => sendUpdate({ state: 'current' }));
  updater.on('update-available', i => sendUpdate({ state: 'downloading', version: i.version, percent: 0 }));
  updater.on('download-progress', p => sendUpdate({ state: 'downloading', percent: Math.round(p.percent || 0) }));
  updater.on('update-downloaded', i => sendUpdate({ state: 'ready', version: i.version }));
  updater.on('error', e => sendUpdate({ state: 'error', error: String((e && e.message) || e).split('\n')[0].slice(0, 300) }));
  const check = () => updater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 6 * 60 * 60 * 1000);
}
ipcMain.handle('update-get', () => updateState);
ipcMain.handle('update-check', () => { if (updater) updater.checkForUpdates().catch(() => {}); return updateState; });
ipcMain.handle('update-install', () => { if (updater && updateState.state === 'ready') setImmediate(() => updater.quitAndInstall(true, true)); return true; });

app.whenReady().then(() => {
  try { restorePoints.versionCheck(app.getPath('userData'), app.getVersion(), DATA_FILE); } catch (e) { console.error('restore point failed', e); }
  createWindow();
  setupUpdates();
  setTimeout(() => autoBackup(), 20000);
  setInterval(() => autoBackup(), 6 * 60 * 60 * 1000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ── Local data files (in your user data folder) ─────────────────────────────
const DATA_FILE     = path.join(app.getPath('userData'), 'budget_data.json');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'budget_settings.json');

function readJSON(file) {
  try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  return null;
}
// Write to a temp file first, then swap, so a crash mid-save can't corrupt your data
function writeJSON(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

// ── Automatic backups (see backups.cjs) ─────────────────────────────────────
// On only where you turn it on (Settings → Your data), so just your main PC makes them.
const backups = require('./backups.cjs');
const backupRoot = () => (readJSON(SETTINGS_FILE) || {}).backupFolder || path.join(app.getPath('home'), 'Budget Assistant', 'Backups');
let lastBackup = null;
function autoBackup(force = false) {
  const s = readJSON(SETTINGS_FILE) || {};
  if (!force && !s.autoBackup) return { made: false, reason: 'off' };
  try { lastBackup = { ...backups.runBackup({ root: backupRoot(), dataFile: DATA_FILE, force }), at: new Date().toISOString() }; }
  catch (e) { lastBackup = { made: false, error: e.message, at: new Date().toISOString() }; }
  return lastBackup;
}
// ── Restore points (see restorepoints.cjs): one before each new version, plus "Save now" ──
const restorePoints = require('./restorepoints.cjs');
ipcMain.handle('restore-points-list', () => { try { return restorePoints.list(app.getPath('userData')); } catch { return []; } });
ipcMain.handle('restore-points-create', (_, label) => { try { return restorePoints.createPoint(app.getPath('userData'), DATA_FILE, label || 'Saved by you', app.getVersion()); } catch { return null; } });
ipcMain.handle('restore-points-read', (_, id) => restorePoints.readPoint(app.getPath('userData'), id));
ipcMain.handle('backup-status', () => ({ root: backupRoot(), last: lastBackup, list: backups.listBackups(backupRoot()) }));
ipcMain.handle('backup-now', () => autoBackup(true));
ipcMain.handle('backup-read', (_, file) => backups.readBackup(backupRoot(), file));
ipcMain.handle('backup-open-folder', () => { fs.mkdirSync(backupRoot(), { recursive: true }); return shell.openPath(backupRoot()); });

ipcMain.handle('data-get', () => readJSON(DATA_FILE));
ipcMain.handle('data-set', (_, data) => { writeJSON(DATA_FILE, data); return true; });
ipcMain.handle('settings-get', () => readJSON(SETTINGS_FILE));
ipcMain.handle('settings-set', (_, s) => { writeJSON(SETTINGS_FILE, s); return true; });
ipcMain.handle('open-data-folder', () => shell.openPath(app.getPath('userData')));

// ── Statement picker: CSV as text, PDFs / images as base64 ──────────────────
ipcMain.handle('pick-statements', async () => {
  const { filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import statements or receipts',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Statements & receipts', extensions: ['csv', 'pdf', 'png', 'jpg', 'jpeg', 'webp'] },
    ],
  });
  return (filePaths || []).map(fp => {
    const ext = path.extname(fp).slice(1).toLowerCase();
    const name = path.basename(fp);
    if (ext === 'csv') return { name, ext, text: fs.readFileSync(fp, 'utf8') };
    return { name, ext, base64: fs.readFileSync(fp).toString('base64') };
  });
});

ipcMain.handle('save-file', async (_, { defaultName, text }) => {
  const { filePath } = await dialog.showSaveDialog(mainWindow, { defaultPath: defaultName });
  if (filePath) { fs.writeFileSync(filePath, text); return true; }
  return false;
});

ipcMain.handle('open-file', async () => {
  const { filePaths } = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: 'Backup', extensions: ['json'] }] });
  return filePaths && filePaths[0] ? fs.readFileSync(filePaths[0], 'utf8') : null;
});

// ── Claude API proxy (same pattern as the Trading Journal) ──────────────────
ipcMain.handle('ai-call', async (_, { apiKey, body }) => {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = https.request({
      hostname: 'api.anthropic.com',
      path: '/v1/messages',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
        'x-api-key': apiKey || process.env.ANTHROPIC_API_KEY || '',
        'Content-Length': Buffer.byteLength(payload),
      },
    }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error('Unexpected reply from Claude: ' + data.slice(0, 200))); }
      });
    });
    req.setTimeout(300000, () => req.destroy(new Error('Claude took too long to answer.')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
});

// ── Google Calendar ─────────────────────────────────────────────────────────
// Sign-in uses Google's desktop-app flow: your browser opens Google's sign-in page,
// and Google sends the answer back to a one-time address on this computer
// (http://127.0.0.1:<random port>). PKCE protects the exchange. Nothing is sent
// anywhere except Google.
const http = require('http');
const crypto = require('crypto');
const b64url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function postForm(hostname, pathName, form) {
  return new Promise((resolve, reject) => {
    const payload = new URLSearchParams(form).toString();
    const req = https.request({ hostname, path: pathName, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(payload) } }, res => {
      let data = ''; res.on('data', c => data += c);
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(data) }); } catch { resolve({ status: res.statusCode, body: { error: data.slice(0, 300) } }); } });
    });
    req.setTimeout(60000, () => req.destroy(new Error('Google took too long to answer.')));
    req.on('error', reject); req.write(payload); req.end();
  });
}

ipcMain.handle('google-sign-in', async (_, { clientId, clientSecret, scope }) => {
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  let server;
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { server?.close(); reject(new Error('Sign-in timed out. Try again.')); }, 5 * 60 * 1000);
    server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
      const ok = u.searchParams.get('state') === state && u.searchParams.get('code');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<html><body style="font-family:sans-serif;background:#0a0c10;color:#e2e8f0;display:grid;place-items:center;height:100vh"><div><h2>${ok ? 'Connected ✓' : 'Sign-in didn’t finish'}</h2><p>You can close this tab and go back to Budget Assistant.</p></div></body></html>`);
      clearTimeout(timer); server.close();
      if (ok) resolve(u.searchParams.get('code'));
      else reject(new Error(u.searchParams.get('error') === 'access_denied' ? 'You declined access in Google.' : 'Google sign-in failed.'));
    });
    server.listen(0, '127.0.0.1', () => {
      const redirect = `http://127.0.0.1:${server.address().port}/callback`;
      server.redirect = redirect;
      const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      auth.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: 'code', scope, code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent' }).toString();
      shell.openExternal(auth.toString());
    });
  });
  const r = await postForm('oauth2.googleapis.com', '/token', { client_id: clientId, client_secret: clientSecret || '', code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: server.redirect });
  if (r.status !== 200) throw new Error(r.body.error_description || r.body.error || `Google said ${r.status}`);
  return r.body; // { access_token, refresh_token, expires_in, scope }
});

ipcMain.handle('google-refresh', async (_, { clientId, clientSecret, refreshToken }) => {
  const r = await postForm('oauth2.googleapis.com', '/token', { client_id: clientId, client_secret: clientSecret || '', refresh_token: refreshToken, grant_type: 'refresh_token' });
  if (r.status !== 200) { const e = new Error(r.body.error_description || r.body.error || `Google said ${r.status}`); throw e; }
  return r.body;
});

// Calendar API calls (only to www.googleapis.com/calendar)
ipcMain.handle('google-api', async (_, { method, path: p, token, body }) => {
  if (!/^\/calendar\/v3\//.test(p)) throw new Error('Not a Calendar API path');
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = https.request({ hostname: 'www.googleapis.com', path: p, method, headers: { Authorization: `Bearer ${token}`, ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) } }, res => {
      let data = ''; res.on('data', c => data += c);
      res.on('end', () => { let json = null; try { json = data ? JSON.parse(data) : null; } catch { json = { raw: data.slice(0, 300) }; } resolve({ status: res.statusCode, body: json }); });
    });
    req.setTimeout(60000, () => req.destroy(new Error('Google took too long to answer.')));
    req.on('error', reject); if (payload) req.write(payload); req.end();
  });
});
