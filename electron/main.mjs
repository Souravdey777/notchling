// Desktop shell: a frameless, transparent, always-on-top window at the top of the screen showing the page
// (the island), a tray menu, and the same menu on right-click.
import { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, screen, shell, systemPreferences } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { menuItems } from './menu.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LINUX = process.platform === 'linux';
// Linux on Wayland (Ubuntu 26.04 is Wayland only): a plain Wayland client can't stay on top or sit at a fixed spot,
// so run through XWayland, where always-on-top, positions and click-through work, with see-through windows.
if (LINUX) {
  app.commandLine.appendSwitch('ozone-platform', 'x11');
  app.commandLine.appendSwitch('enable-transparent-visuals');
  app.commandLine.appendSwitch('disable-gpu-compositing');   // transparent XWayland windows draw black on some GPUs otherwise
}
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
const MAC = process.platform === 'darwin';
// Windows: no API key needed, Bob thinks through your Claude subscription (Claude Code signed in). His sounds are on
// there from the start (they tell you he heard you, is working, is done); on a Mac they stay off until you tick them.
const prefs = { muted: MAC, speak: false, sessions: true, news: true, provider: !MAC && !process.env.ANTHROPIC_API_KEY ? 'claude-code' : 'claude', ...Object.fromEntries(SERVER_PREFS.map((k) => [k, true])), ...load() };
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
  if (LINUX) createOverlay();
}

// Linux: his glow round the screen, his drop where he clicks and his bubble, in a see-through window over
// everything that never takes a click (on Windows and macOS the hands helper draws these itself).
let overlay;
function createOverlay() {
  const { bounds } = screen.getPrimaryDisplay();
  overlay = new BrowserWindow({
    ...bounds, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, focusable: false,
    resizable: false, movable: false, skipTaskbar: true, alwaysOnTop: true, show: false, enableLargerThanScreen: true,
  });
  overlay.setIgnoreMouseEvents(true);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const fit = () => overlay.setBounds(screen.getPrimaryDisplay().bounds);
  screen.on('display-metrics-changed', fit);
  overlay.webContents.on('did-fail-load', () => setTimeout(() => overlay.loadURL(`${URL}overlay.html`), 1000));
  overlay.once('ready-to-show', () => overlay.showInactive());
  overlay.loadURL(`${URL}overlay.html`);
  win.on('show', () => win.moveTop());   // the island above the overlay
}

function applyPrefs() {
  win.setIgnoreMouseEvents(true, { forward: true });   // the page turns it off while the pointer is on the island
  // The page loads the model asynchronously; bob.shell() runs once it's ready.
  win.webContents.executeJavaScript(
    `(window.bobShell = ${JSON.stringify({ muted: prefs.muted, speak: prefs.speak, sessions: prefs.sessions })}, window.bob?.shell?.())`,
  ).catch(() => {});
}
/** The server's half of the ticks (it may still be starting, so retry a few times). */
function sendSettings(tries = 20) {
  post('settings', Object.fromEntries(SERVER_PREFS.map((k) => [k, prefs[k]])))
    .catch(() => { if (tries > 0) setTimeout(() => sendSettings(tries - 1), 1000); });
}

/** Tray › Bob's brain: tell the server (it may still be starting, so retry a few times). initial: the pick saved here,
 *  sent at startup, which the server uses only if you never chose in its setup chat (~/.bob/brain.json wins). */
function sendProvider(tries = 20, initial = false) {
  fetch(`${URL}model`, { method: 'POST', body: JSON.stringify({ provider: prefs.provider, initial }) })
    .catch(() => { if (tries > 0) setTimeout(() => sendProvider(tries - 1, initial), 1000); });
}
function toggle(key) { prefs[key] = !prefs[key]; save(); applyPrefs(); if (SERVER_PREFS.includes(key)) sendSettings(); if (key === 'news') checkNews(); }

/** ⇧⌘Space: hands-free listening on/off (web/main.ts). Tray: the same, or type instead. */
const TALK = 'CommandOrControl+Shift+Space';
function talk(how = 'talkKey') {
  if (how === 'talkKey') return void win.webContents.executeJavaScript('window.bob?.talkKey?.()').catch(() => {});   // a switch: stay in your app
  win.show();
  app.focus({ steal: true });   // no Dock icon, so macOS won't hand us focus otherwise
  win.focus();
  win.webContents.executeJavaScript(`window.bob?.${how}?.()`).catch(() => {});
}

// ⌥⇧M: mutes the Mac's microphone for every app (input volume 0), and gives the old level back after.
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

// Updates. Windows (the NSIS installer) and Linux (the AppImage, or the .deb in /opt) update in the app: the new version
// downloads in the background from the GitHub releases of package.json's "bob.updateRepo" (BOB_UPDATE_REPO overrides),
// then the update tile and the tray say "Restart to update", and it installs by itself the next time you quit anyway.
// The Mac has no auto-install without a Developer ID: Bob tells you (a bubble once per version and an update tile until
// you install it) and the tile downloads the DMG.
const PKG = (() => { try { return JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')); } catch { return {}; } })();
const [OWNER, REPO] = String(process.env.BOB_UPDATE_REPO ?? PKG.bob?.updateRepo ?? 'Souravdey777/notchling').split('/');
const RELEASES = `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`;
const updater = !MAC ? (await import('electron-updater')).default : null;
/** The updater for how this copy was installed, or null (the Mac, npm run dev, a plain unpacked folder). */
function inAppUpdater() {
  if (!app.isPackaged || process.env.BOB_NO_UPDATE) return null;
  const feed = { provider: 'github', owner: OWNER, repo: REPO };
  if (process.platform === 'win32') return new updater.NsisUpdater(feed);
  if (process.platform === 'linux' && process.env.APPIMAGE) return new updater.AppImageUpdater(feed);
  // The .deb installs into /opt and updates through dpkg (Ubuntu asks for your password once per update).
  if (process.platform === 'linux' && process.execPath.startsWith('/opt/') && fs.existsSync('/usr/bin/dpkg')) return new updater.DebUpdater(feed);
  return null;
}
const inApp = inAppUpdater();
let update = null;   // { version, url, dmg, headline, ready } when GitHub has a newer release
const newer = (a, b) => {   // is version a newer than b? ("v0.1.0" vs "0.0.1")
  const n = (v) => String(v).replace(/^v/, '').split('.').map((x) => parseInt(x) || 0);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};
/** The release notes' first real line, as plain text: "Bob can now watch Codex and Cursor". */
const headline = (body = '') => (body.split('\n').map((l) => l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[\s#>*-]+|[*_`]/g, '').trim())
  .find((l) => l && !/^(what'?s (new|changed)|changes|changelog|release notes)\b:?$/i.test(l)) ?? '').split(/(?<=[.!?])\s/)[0].slice(0, 90);
if (inApp) {
  inApp.autoDownload = true;
  inApp.autoInstallOnAppQuit = true;   // downloaded but not restarted: it goes in when you quit
  inApp.logger = { info: (m) => console.log('[bob] update:', m), warn: (m) => console.warn('[bob] update:', m), error: (e) => console.warn('[bob] update failed:', e?.message ?? e), debug: () => {} };
  inApp.on('update-downloaded', (info) => {
    const notes = Array.isArray(info.releaseNotes) ? info.releaseNotes.map((n) => n.note ?? '').join('\n') : info.releaseNotes ?? '';
    update = { version: info.version, url: 'bob:install', dmg: 'bob:install', headline: headline(String(notes).replace(/<[^>]+>/g, '\n')), ready: true };
    tellUpdate();
  });
}
async function checkUpdate() {
  if (inApp) return void inApp.checkForUpdates().catch(() => {});   // offline: try again later
  try {
    const r = await (await fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json' } })).json();
    if (r.tag_name && newer(r.tag_name, app.getVersion())) {
      const dmg = r.assets?.find((a) => a.name.endsWith('.dmg') && a.name.includes(process.arch))?.browser_download_url
        ?? r.assets?.find((a) => a.name.endsWith('.dmg'))?.browser_download_url;
      update = { version: r.tag_name.replace(/^v/, ''), url: r.html_url, dmg: (process.platform === 'darwin' && dmg) || r.html_url, headline: headline(r.body) };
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
/** Restart into the downloaded version. The server and his hands helper let go of their files first (the installer
 *  replaces them), then the installer runs silently and starts the new Bob. */
async function installUpdate() {
  if (!inApp || !update?.ready) return;
  await Promise.race([post('shutdown', {}).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
  server?.kill();
  setTimeout(() => inApp.quitAndInstall(true, true), 800);
}
ipcMain.on('install-update', installUpdate);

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
  update: () => (update?.ready ? installUpdate() : shell.openExternal(update.dmg)),
  listen: () => talk(),
  type: () => talk('openChat'),
  ask: (text) => { talk('openChat'); post('chat', { text }).catch(() => {}); },
  music: (cmd) => post('music', { cmd }).catch(() => {}),
  mic: toggleMic,
  focus: (on) => post('pomodoro', { on }).catch(() => {}),
  toggle,
  brain: (id) => { prefs.provider = id; save(); sendProvider(); },
  keys: () => { const env = path.join(BOB_HOME, '.env'); fs.mkdirSync(BOB_HOME, { recursive: true }); if (!fs.existsSync(env)) fs.writeFileSync(env, '# Paste your key after the = of the brain you use. Bob reads it on your next message.\nANTHROPIC_API_KEY=\nGEMINI_API_KEY=\n'); shell.openPath(env); },
  allow,
  // Meetings from Google Calendar (or Outlook, iCloud): its private iCal address, one per line in ~/.bob/calendars.txt.
  calendar: () => {
    const file = path.join(BOB_HOME, 'calendars.txt');
    fs.mkdirSync(BOB_HOME, { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, [
      '# Bob reminds you before meetings in these calendars. Paste one address per line, then save. (Or paste it into Bob\'s chat.)',
      '#',
      '# Google Calendar: Settings > (your calendar, left) > Integrate calendar > "Secret address in iCal format".',
      '# Outlook.com / Microsoft 365: Settings > Calendar > Shared calendars > Publish a calendar > ICS link.',
      '# The address works like a password: it only lives in this file on this computer.',
      '',
    ].join(process.platform === 'win32' ? '\r\n' : '\n'));
    shell.openPath(file);
    shell.openExternal('https://calendar.google.com/calendar/r/settings');
  },
  elevate: () => post('elevate', {}).catch(() => {}),
  // Linux: forget GNOME's "Allow remote interaction" answer, so it asks again (another screen, or it was refused).
  resetPortal: () => fs.rmSync(path.join(BOB_HOME, 'portal-token'), { force: true }),
  rename: () => { talk('openChat'); post('intro', {}).catch(() => {}); },
  brainSetup: () => { talk('openChat'); post('intro', { brain: true }).catch(() => {}); },
  dance: () => post('event', { hook_event_name: 'BobDance' }).catch(() => {}),
  open: (url) => shell.openExternal(url),
  report: () => shell.openExternal(`https://github.com/Souravdey777/notchling/issues/new?${new URLSearchParams({
    template: 'bug_report.yml', version: app.getVersion(),
    // The form's "macOS version" box: the real macOS version (not the Darwin kernel's), or the Windows or Linux one.
    macos: process.platform === 'darwin' ? `macOS ${process.getSystemVersion()}`
      : `${process.platform === 'win32' ? 'Windows' : 'Linux'} ${process.platform === 'win32' ? process.getSystemVersion() : os.release()} · ${process.arch}`,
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
  if (!MAC && now.thinking?.chosen && now.thinking.chosen !== prefs.provider) { prefs.provider = now.thinking.chosen; save(); }   // chosen in his setup chat
  show(Menu.buildFromTemplate(menuItems({
    version: app.getVersion(), platform: process.platform, elevated: now.elevated === true, name: now.name, user: now.user, update, listening, micMuted: mic === 0, micFixed: Number.isNaN(mic), visible: win.isVisible(),
    thinking: now.thinking, track: now.track ?? null, focusEnds: now.focusEnds ?? 0, prefs, perms: permissions(now.perms),
  }, ACTIONS)));
}
const trayMenu = () => openMenu((m) => tray.popUpContextMenu(m));

// Click-through everywhere but the island: the page says when the pointer is over it.
ipcMain.on('hover', (_e, over) => win.setIgnoreMouseEvents(!over, { forward: true }));
ipcMain.on('focus', () => { app.focus({ steal: true }); win.focus(); });
// While his hands work on Windows the island is left out of screen capture (WDA_EXCLUDEFROMCAPTURE), so his
// screenshots show what's under it instead of his own status card. Only then: your recordings show it otherwise.
ipcMain.on('working', (_e, on) => { if (process.platform === 'win32') win.setContentProtection(!!on); });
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
    // Opened from Finder, PATH is bare: add Homebrew's, for whisper-cli, and where the coding CLIs install
    // themselves (claude, opencode), for the subscription brains.
    // Linux: started from the dock, the same; plus npm's and snap's, and how GNOME should start Bob (its .desktop file).
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', BOB_APP_EXEC: process.env.APPIMAGE ?? process.execPath, PATH: [
      '/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.opencode', 'bin'),
      path.join(os.homedir(), '.claude', 'local'), path.join(os.homedir(), '.npm-global', 'bin'), '/snap/bin', process.env.PATH ?? '/usr/bin:/bin',
    ].join(path.delimiter) },
  });
}
app.on('will-quit', () => server?.kill());

app.whenReady().then(() => {
  app.dock?.hide(); // lives in the island, not the Dock
  // macOS: a black template image the menu bar tints. Elsewhere it would vanish on a dark taskbar: his face instead.
  tray = new Tray(process.platform === 'darwin' ? nativeImage.createFromPath(path.join(import.meta.dirname, 'trayTemplate.png'))
    : nativeImage.createFromPath(path.join(import.meta.dirname, '../assets/icon/bob.png')).resize({ width: 32, height: 32 }));
  tray.setToolTip('Bob');
  tray.on('click', trayMenu);
  tray.on('right-click', trayMenu);
  createWindow();
  sendProvider(20, true);
  sendSettings();
  if (!globalShortcut.register('Alt+Shift+M', toggleMic)) console.warn('[bob] ⌥⇧M is taken by another app');
  checkUpdate();
  setInterval(checkUpdate, (inApp ? 4 : 24) * 60 * 60 * 1000).unref();
  checkNews();
  setInterval(checkNews, 4 * 60 * 60 * 1000).unref();   // a launch lasts a day: daily would miss it
  // Another app may own ⇧⌘Space already; macOS then refuses it without an error, so say so.
  if (!globalShortcut.register(TALK, () => talk())) console.warn(`[bob] ${TALK} is taken by another app; use the tray's Talk to me or click the island`);
  else console.log(`[bob] talk shortcut: ${TALK}`);
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
