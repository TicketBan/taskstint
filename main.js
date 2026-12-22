const { app, BrowserWindow, ipcMain, dialog, Menu, safeStorage, shell, clipboard, net: electronNet } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Net } = require('./net.js');
const { Google } = require('./google.js');

if (process.env.TASKSTINT_DATA) app.setPath('userData', process.env.TASKSTINT_DATA);

// Data of the app under its former name is copied once; the original stays where it is.
function adoptOldData() {
  if (process.env.TASKSTINT_DATA || fs.existsSync(dataFile())) return;
  const old = path.join(app.getPath('appData'), 'TaskHub', 'data.json');
  try {
    const data = JSON.parse(fs.readFileSync(old, 'utf8'));
    data.settings = { lang: 'ru', ...data.settings }; // that version was in Russian only
    fs.mkdirSync(path.dirname(dataFile()), { recursive: true });
    fs.writeFileSync(dataFile(), JSON.stringify(data), { flag: 'wx' });
  } catch { /* nothing to adopt */ }
}

const dataFile = () => path.join(app.getPath('userData'), 'data.json');
let win = null;

// Read the main file, or the backup if it is damaged. A damaged file is never deleted.
function loadData() {
  const file = dataFile();
  let broken = null;
  for (const f of [file, file + '.bak']) {
    if (!fs.existsSync(f)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (!Array.isArray(data.projects) || !Array.isArray(data.issues)) throw new Error('format');
      if (f === file) fs.copyFileSync(file, file + '.bak');
      return { data, broken };
    } catch (e) {
      const kept = `${f}.broken-${Date.now()}`;
      try { fs.copyFileSync(f, kept); } catch { /* a copy if possible */ }
      broken = kept;
    }
  }
  return { data: null, broken };
}

// Write through a temporary file: a crash halfway does not damage the data.
function saveData(text) {
  try {
    const tmp = dataFile() + '.tmp';
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, dataFile());
    return null;
  } catch (e) {
    return e.message;
  }
}

// Interface texts: the sandboxed page cannot read files itself.
const LOCALES = Object.fromEntries(fs.readdirSync(path.join(__dirname, 'locales')).map((f) => [path.basename(f, '.json'), JSON.parse(fs.readFileSync(path.join(__dirname, 'locales', f), 'utf8'))]));
ipcMain.on('locales', (e) => { e.returnValue = LOCALES; });
ipcMain.handle('load', () => ({ ...loadData(), locale: app.getPreferredSystemLanguages()[0] || app.getLocale() }));
ipcMain.handle('save', (_e, text) => saveData(text));
ipcMain.on('save-sync', (e, text) => { e.returnValue = saveData(text); });
ipcMain.on('theme', (_e, dark) => {
  if (win && win.setTitleBarOverlay) win.setTitleBarOverlay({ color: dark ? '#1d0a20' : '#3b1140', symbolColor: '#ffffff', height: 43 });
});
ipcMain.handle('open-json', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, { title, properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return null;
  try {
    return { name: path.basename(r.filePaths[0]), text: fs.readFileSync(r.filePaths[0], 'utf8') };
  } catch (e) {
    return { error: e.message };
  }
});
ipcMain.handle('save-json', async (_e, name, text) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return null;
  try {
    fs.writeFileSync(r.filePath, text, 'utf8');
    return { path: r.filePath };
  } catch (e) {
    return { error: e.message };
  }
});

// ---------- Device key and Google sign-in ----------
// Secrets are encrypted by the system (DPAPI on Windows, the keyring on Linux): a copied file is useless on another computer.
const secretFile = (name) => path.join(app.getPath('userData'), name);
function readSecret(name) {
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(secretFile(name)))); } catch { return null; }
}
function writeSecret(name, value) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('safeStorage');
  fs.writeFileSync(secretFile(name) + '.tmp', safeStorage.encryptString(JSON.stringify(value)), { mode: 0o600 });
  fs.renameSync(secretFile(name) + '.tmp', secretFile(name));
}
let peers = null, google = null;
function network() {
  if (peers) return peers;
  const crypto = require('hypercore-crypto');
  let seed = readSecret('device.key');
  if (!seed) {
    const broken = fs.existsSync(secretFile('device.key'));
    if (broken) fs.renameSync(secretFile('device.key'), secretFile(`device.key.broken-${Date.now()}`));
    seed = crypto.randomBytes(32).toString('hex');
    writeSecret('device.key', seed);
  }
  // TASKSTINT_DHT: a private discovery network instead of the public one, as address:port, comma separated.
  const dht = process.env.TASKSTINT_DHT;
  peers = new Net(crypto.keyPair(Buffer.from(seed, 'hex')), dht ? dht.split(',').map((x) => ({ host: x.split(':')[0], port: +x.split(':')[1] })) : undefined);
  for (const e of ['open', 'close', 'message', 'status']) peers.on(e, (...a) => { if (win) win.webContents.send('net', e, ...a); });
  return peers;
}
function googleLogin() {
  if (google) return google;
  let config = null, endpoints;
  try { config = JSON.parse(fs.readFileSync(path.join(__dirname, 'google.json'), 'utf8')); } catch { /* sign-in is not set up */ }
  if (!app.isPackaged && process.env.TASKSTINT_GOOGLE) ({ config, endpoints } = JSON.parse(process.env.TASKSTINT_GOOGLE)); // mock Google for tests
  google = new Google({ config, endpoints, fetch: (...a) => electronNet.fetch(...a), openUrl: (u) => shell.openExternal(u) });
  return google;
}
const account = () => { const a = readSecret('account'); return a && { email: a.email, name: a.name }; };

ipcMain.handle('net-info', () => {
  try { return { key: network().key, google: googleLogin().ready, account: account() }; } catch (e) { return { error: e.message }; }
});
ipcMain.handle('net-peers', (_e, keys, door) => network().setPeers(keys, door));
ipcMain.on('net-send', (_e, peer, msg) => network().send(peer, msg));
ipcMain.handle('net-sign', (_e, text) => network().sign(text));
ipcMain.handle('net-verify', (_e, text, sig, key) => network().verify(text, sig, key));
ipcMain.handle('net-random', (_e, n) => network().random(n));
ipcMain.handle('google-token', () => (readSecret('account') || {}).token || null);
ipcMain.handle('google-verify', (_e, token, peer) => googleLogin().verify(token, peer).catch(() => null));
ipcMain.handle('google-in', async (_e, page) => {
  try {
    const a = await googleLogin().signIn(network().key, page);
    writeSecret('account', a);
    if (win) { win.show(); win.focus(); }
    return { email: a.email, name: a.name };
  } catch (e) { return { error: e.code || 'network' }; }
});
ipcMain.handle('google-cancel', () => { if (googleLogin().cancel) googleLogin().cancel(); });
ipcMain.handle('google-out', () => fs.rmSync(secretFile('account'), { force: true }));
ipcMain.handle('copy', (_e, text) => clipboard.writeText(text));

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 560,
    backgroundColor: '#3b1140', show: false, icon: path.join(__dirname, 'src', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#3b1140', symbolColor: '#ffffff', height: 43 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { 
    // Linux without a keyring: the key file is then protected only by its permissions.
    if (process.platform === 'linux' && !safeStorage.isEncryptionAvailable()) safeStorage.setUsePlainTextEncryption(true);
    adoptOldData();
    Menu.setApplicationMenu(null);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
  // Say goodbye so that the other members see at once that we left. Wait a second at most.
  let bye = false;
  app.on('will-quit', (e) => {
    if (bye || !peers || !peers.swarm) return;
    e.preventDefault();
    bye = true;
    Promise.race([peers.destroy(), new Promise((r) => setTimeout(r, 1000))]).catch(() => {}).finally(() => setTimeout(() => app.quit())); // not before the current event ends
  });
}
