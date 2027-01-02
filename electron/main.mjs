// Desktop shell: a frameless, transparent, always-on-top window at the top of the screen showing the page
// (the island), a tray menu, and the same menu on right-click.
import { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, screen, shell, systemPreferences } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { BRAINS, glyphs, menuItems, shortcut } from './menu.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = process.env.BOB_PORT ?? '4848';
const URL = `http://127.0.0.1:${PORT}/`;
// The single-instance lock and window.json live in userData: give each extra port its own, so a
// second server (BOB_PORT=4791 npm run dev) gets its own window instead of being turned away.
if (PORT !== '4848') app.setPath('userData', `${app.getPath('userData')}-${PORT}`);
// The island lives at the top centre of the main screen, over the menu bar and the notch. The window is
// big enough for the island fully open; everything outside the island is click-through (see 'hover').
const WIN = { width: 460, height: 760 };   // tall enough for a long reply plus two rows of cards; click-through outside them
const stateFile = path.join(app.getPath('userData'), 'window.json');

// demo: the tray's old Demo mode tick, dropped so it isn't saved back forever.
const load = () => { try { const { demo: _, ...saved } = JSON.parse(fs.readFileSync(stateFile, 'utf8')); return saved; } catch { return {}; } };
// The ticks the server needs (Show under the notch, Nudges and alerts, Keep Mac awake): all on by default.
const SERVER_PREFS = ['meetings', 'music', 'water', 'bed', 'health', 'awake'];
const prefs = { muted: true, speak: false, sessions: true, news: true, provider: 'claude', ...Object.fromEntries(SERVER_PREFS.map((k) => [k, true])), ...load() };
const save = () => fs.writeFileSync(stateFile, JSON.stringify(prefs));
const BOB_HOME = process.env.BOB_HOME ?? path.join(os.homedir(), '.bob');
const post = (route, body) => fetch(`${URL}${route}`, { method: 'POST', body: JSON.stringify(body) });

function place() {
  const { bounds } = screen.getPrimaryDisplay();
  win.setBounds({ x: Math.round(bounds.x + (bounds.width - WIN.width) / 2), y: bounds.y, ...WIN });
}

let win, tray;

function createWindow() {
  win = new BrowserWindow({
    ...WIN, x: 0, y: 0,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, movable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    alwaysOnTop: true, show: false, enableLargerThanScreen: true, // may sit over the menu bar
    acceptFirstMouse: true, // one click on the island should act, not just focus this window
    webPreferences: { preload: path.join(import.meta.dirname, 'preload.cjs') },
  });
  win.setAlwaysOnTop(true, 'screen-saver');   // above the menu bar, like the notch it sits in
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  place();
  screen.on('display-metrics-changed', place);
  screen.on('display-added', place);
  screen.on('display-removed', place);
  win.webContents.on('context-menu', () => openMenu((m) => m.popup({ window: win })));
  win.webContents.on('did-finish-load', () => { applyPrefs(); setTimeout(tellUpdate, 5000); setTimeout(tellNews, 5000); });   // a reload missed the news
  // The server may still be starting (npm run dev launches both); retry until it answers.
  win.webContents.on('did-fail-load', () => setTimeout(() => win.loadURL(URL), 1000));
  win.once('ready-to-show', () => win.showInactive());
  win.loadURL(URL);
}

function applyPrefs() {
  win.setIgnoreMouseEvents(true, { forward: true });   // the page turns it off while the pointer is on the island
  // The page loads the model asynchronously; bob.shell() runs once it's ready.
  win.webContents.executeJavaScript(
    `(window.bobShell = ${JSON.stringify({ muted: prefs.muted, speak: prefs.speak, sessions: prefs.sessions, talk: glyphs(shortcut(prefs, 'talkKey')) })}, window.bob?.shell?.())`,
  ).catch(() => {});
}
/** The server's half of the ticks (it may still be starting, so retry a few times). */
function sendSettings(tries = 20) {
  post('settings', Object.fromEntries(SERVER_PREFS.map((k) => [k, prefs[k]])))
    .catch(() => { if (tries > 0) setTimeout(() => sendSettings(tries - 1), 1000); });
}

/** Tray › Thinks with: tell the server (it may still be starting, so retry a few times). */
function sendProvider(now = false, tries = 20) {   // now: you just picked it, so say what it still needs
  fetch(`${URL}model`, { method: 'POST', body: JSON.stringify({ provider: prefs.provider, now }) })
    .catch(() => { if (tries > 0) setTimeout(() => sendProvider(now, tries - 1), 1000); });
}
function toggle(key) { prefs[key] = !prefs[key]; save(); applyPrefs(); if (SERVER_PREFS.includes(key)) sendSettings(); if (key === 'news') checkNews(); }

/** The talk shortcut: hands-free listening on/off (web/main.ts). Tray: the same, or type instead. */
function talk(how = 'talkKey') {
  if (how === 'talkKey') return void win.webContents.executeJavaScript('window.bob?.talkKey?.()').catch(() => {});   // a switch: stay in your app
  win.show();
  app.focus({ steal: true });   // no Dock icon, so macOS won't hand us focus otherwise
  win.focus();
  win.webContents.executeJavaScript(`window.bob?.${how}?.()`).catch(() => {});
}

// The mute shortcut: mutes the Mac's microphone for every app (input volume 0), and gives the old level back after.
const osa = (script) => new Promise((resolve) => execFile('osascript', ['-e', script], (err, out) => resolve(err ? '' : out.trim())));
/** The mic's input level, 0 to 100; NaN when this mic has none macOS can set (AirPods, many USB mics). */
const inputVolume = async () => { const out = await osa('input volume of (get volume settings)'); return /^\d+$/.test(out) ? Number(out) : NaN; };
async function toggleMic() {
  const now = await inputVolume();
  if (Number.isNaN(now)) return void post('notice', { bubble: "can't mute this mic" }).catch(() => {});
  if (now > 0) { prefs.micLevel = now; save(); await osa('set volume input volume 0'); }
  else await osa(`set volume input volume ${prefs.micLevel || 75}`);
  post('notice', { bubble: now > 0 ? 'mic muted' : 'mic on' }).catch(() => {});
}

/** Takes the shortcuts picked in the menu and lets go of the last ones. */
let held = [];
function bindShortcuts() {
  for (const k of held) globalShortcut.unregister(k);
  held = [];
  for (const [key, run] of [['talkKey', () => talk()], ['muteKey', toggleMic]]) {
    const k = shortcut(prefs, key);
    if (!k) continue;
    if (globalShortcut.register(k, run)) held.push(k);
    else console.warn(`[bob] macOS refused ${k}`);   // never for one another app has: it doesn't tell
  }
}

/** Open at login, on or off. macOS has the last word and may refuse an app that isn't notarized, so read it back. */
function login() {
  const { openAtLogin, status } = app.getLoginItemSettings();
  if (status !== 'requires-approval') {
    app.setLoginItemSettings({ openAtLogin: !openAtLogin });
    if (app.getLoginItemSettings().openAtLogin !== openAtLogin) return;
  }
  const waiting = app.getLoginItemSettings().status === 'requires-approval';
  post('notice', { bubble: waiting ? 'switch me on in Login Items' : 'macOS said no: change it here' }).catch(() => {});
  shell.openExternal('x-apple.systempreferences:com.apple.LoginItems-Settings.extension');
}

/** Microphone and camera from macOS itself; Accessibility and screen from the server's helper (they belong to it). */
function permissions(server = {}) {
  const media = (kind) => systemPreferences.getMediaAccessStatus(kind) === 'granted';
  return { microphone: media('microphone'), accessibility: server.accessibility, screen: server.screen, camera: media('camera') };
}
const PANES = { microphone: 'Privacy_Microphone', accessibility: 'Privacy_Accessibility', screen: 'Privacy_ScreenCapture', camera: 'Privacy_Camera' };
async function allow(kind) {
  // Never asked: macOS's own prompt. Asked and refused: only System Settings can change it.
  if ((kind === 'microphone' || kind === 'camera') && systemPreferences.getMediaAccessStatus(kind) === 'not-determined') return void systemPreferences.askForMediaAccess(kind);
  shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${PANES[kind]}`);
}

// Updates: no auto-install without a Developer ID. Bob tells you himself (a bubble once per version and an
// update tile until you install it), with the release's headline, and the tile downloads the DMG directly.
const RELEASES = 'https://api.github.com/repos/Souravdey777/notchling/releases/latest';
let update = null;   // { version, url, dmg, headline } when GitHub has a newer release
const newer = (a, b) => {   // is version a newer than b? ("v0.1.0" vs "0.0.1")
  const n = (v) => String(v).replace(/^v/, '').split('.').map((x) => parseInt(x) || 0);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};
/** The release notes' first real line, as plain text: "Bob can now watch Codex and Cursor". */
const headline = (body = '') => (body.split('\n').map((l) => l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[\s#>*-]+|[*_`]/g, '').trim())
  .find((l) => l && !/^(what'?s (new|changed)|changes|changelog|release notes)\b:?$/i.test(l)) ?? '').split(/(?<=[.!?])\s/)[0].slice(0, 90);
async function checkUpdate() {
  try {
    const r = await (await fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json' } })).json();
    if (r.tag_name && newer(r.tag_name, app.getVersion())) {
      const dmg = r.assets?.find((a) => a.name.endsWith('.dmg') && a.name.includes(process.arch))?.browser_download_url
        ?? r.assets?.find((a) => a.name.endsWith('.dmg'))?.browser_download_url;
      update = { version: r.tag_name.replace(/^v/, ''), url: r.html_url, dmg: dmg ?? r.html_url, headline: headline(r.body) };
      tellUpdate();
    }
  } catch {}   // offline: try again tomorrow
}
/** Hand the news to the server: the tile always, the bubble only the first time a page actually heard it. */
async function tellUpdate(tries = 20) {
  if (!update) return;
  const say = prefs.updateSaid !== update.version;
  try {
    const r = await (await fetch(`${URL}update`, { method: 'POST', body: JSON.stringify({ ...update, url: update.dmg, say }) })).json();
    if (say && r.heard) { prefs.updateSaid = update.version; save(); }
  } catch { if (tries > 0) setTimeout(() => tellUpdate(tries - 1), 3000); }   // the server is still starting
}

// News from Bob's maker ("Bob is up on Peerlist"): one small file on the website, read a few times a day while the
// menu's News about Bob is ticked. Nothing is sent. BOB_NEWS points it at another file, to try one before it's live.
const NEWS = process.env.BOB_NEWS ?? 'https://notchling.souravdey.space/news.json';
let news = {};
async function checkNews() {
  if (!prefs.news) news = {};
  else try {
    const r = await fetch(NEWS, { cache: 'no-store' });
    if (r.ok) news = await r.json() ?? {};
    else if (r.status === 404) news = {};   // taken down: so is the tile
  } catch {}   // offline: keep what we had
  tellNews();
}
/** Hand it to the server, which checks it: the tile always, the bubble once per id. */
async function tellNews(tries = 20) {
  const { id } = news, say = !!id && prefs.newsSaid !== id;
  try {
    const r = await (await post('news', { ...news, say })).json();
    if (say && r.heard) { prefs.newsSaid = id; save(); }
  } catch { if (tries > 0) setTimeout(() => tellNews(tries - 1), 3000); }   // the server is still starting
}

const ACTIONS = {
  update: () => shell.openExternal(update.dmg),
  listen: () => talk(),
  type: () => talk('openChat'),
  ask: (text) => { talk('openChat'); post('chat', { text }).catch(() => {}); },
  music: (cmd) => post('music', { cmd }).catch(() => {}),
  mic: toggleMic,
  login,
  shortcut: (key, k) => { prefs[key] = k; save(); bindShortcuts(); applyPrefs(); },
  focus: (on) => post('pomodoro', { on }).catch(() => {}),
  toggle,
  signOut: () => post('signout', {}).catch(() => {}),
  brain: (id) => { prefs.provider = id; save(); sendProvider(true); },
  keys: () => { const env = path.join(BOB_HOME, '.env'); fs.mkdirSync(BOB_HOME, { recursive: true, mode: 0o700 }); if (!fs.existsSync(env)) fs.writeFileSync(env, '# Paste your key after the = of the brain you use. Bob reads it on your next message.\nANTHROPIC_API_KEY=\nGEMINI_API_KEY=\n\n# Another AI service, if it speaks the OpenAI chat format:\nAI_URL=\nAI_API_KEY=\nAI_MODEL=\n', { mode: 0o600 }); fs.chmodSync(env, 0o600); shell.openPath(env); },
  allow,
  dance: () => post('event', { hook_event_name: 'BobDance' }).catch(() => {}),
  open: (url) => shell.openExternal(url),
  report: () => shell.openExternal(`https://github.com/Souravdey777/notchling/issues/new?${new URLSearchParams({
    template: 'bug_report.yml', version: app.getVersion(),
    macos: `macOS ${process.getSystemVersion()}`,   // the real macOS version, not the Darwin kernel's
  })}`),
  log: () => shell.openPath(path.join(BOB_HOME, 'app.log')),
  lab: () => shell.openExternal(`${URL}?lab`),
  hide: () => (win.isVisible() ? win.hide() : win.showInactive()),
};
/** Tray click and right-click: read what's live (listening, the song, the timer, permissions), then show the menu. */
async function openMenu(show) {
  // Each lookup gets 400 ms: a slow page, osascript or server never keeps the menu (and Quit) from opening.
  const within = (p, fallback) => Promise.race([p.catch(() => fallback), new Promise((r) => setTimeout(() => r(fallback), 400))]);
  const [listening, mic, now] = await Promise.all([
    within(win.webContents.executeJavaScript('window.bob?.handsFree === true'), false),
    within(inputVolume(), NaN),
    within(fetch(`${URL}now`).then((r) => r.json()), {}),
  ]);
  show(Menu.buildFromTemplate(menuItems({
    version: app.getVersion(), update, listening, micMuted: mic === 0, micFixed: Number.isNaN(mic), visible: win.isVisible(),
    track: now.track ?? null, focusEnds: now.focusEnds ?? 0, prefs, chatgpt: now.chatgpt === true, login: app.isPackaged ? app.getLoginItemSettings() : undefined, perms: permissions(now.perms),
  }, ACTIONS)));
}
const trayMenu = () => openMenu((m) => tray.popUpContextMenu(m));

// Click-through everywhere but the island: the page says when the pointer is over it.
ipcMain.on('hover', (_e, over) => win.setIgnoreMouseEvents(!over, { forward: true }));
ipcMain.on('focus', () => { app.focus({ steal: true }); win.focus(); });
ipcMain.on('brain', (_e, id) => { if (BRAINS.some(([b]) => b === id)) { prefs.provider = id; save(); } });
ipcMain.on('keys', (_e, on) => {
  for (const k of ['Return', 'Escape']) {
    if (on && !globalShortcut.isRegistered(k)) globalShortcut.register(k, () => win.webContents.send('key', k));
    if (!on) globalShortcut.unregister(k);
  }
});

// One Bob per port: a second launch (npm run dev twice, say) just shows the one already running.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => win?.showInactive());

// Installed as Bob the Notchling.app: start the server ourselves, on Electron's own Node, logging to
// ~/.bob/app.log. (`npm run dev` starts it the other way round.) If one is already running it just exits.
let server;
if (app.isPackaged) {
  const home = process.env.BOB_HOME ?? path.join(os.homedir(), '.bob');
  fs.mkdirSync(home, { recursive: true });
  const log = fs.openSync(path.join(home, 'app.log'), 'a');
  server = spawn(process.execPath, [path.join(app.getAppPath(), 'server/index.ts')], {
    cwd: app.getAppPath(), stdio: ['ignore', log, log],
    // Opened from Finder, PATH is bare: add Homebrew's, for whisper-cli.
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? '/usr/bin:/bin'}` },
  });
}
app.on('will-quit', () => server?.kill());

app.whenReady().then(() => {
  app.dock?.hide(); // lives in the island, not the Dock
  tray = new Tray(nativeImage.createFromPath(path.join(import.meta.dirname, 'trayTemplate.png')));
  tray.setToolTip('Bob');
  tray.on('click', trayMenu);
  tray.on('right-click', trayMenu);
  createWindow();
  sendProvider();
  sendSettings();
  bindShortcuts();
  checkUpdate();
  setInterval(checkUpdate, 24 * 60 * 60 * 1000).unref();
  checkNews();
  setInterval(checkNews, 4 * 60 * 60 * 1000).unref();   // a launch lasts a day: daily would miss it
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
