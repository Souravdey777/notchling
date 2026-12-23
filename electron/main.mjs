// Desktop shell: a frameless, transparent, always-on-top window at the top of the screen showing the page
// (the island), a tray menu, and the same menu on right-click.
import { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, screen, shell, systemPreferences } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { menuItems } from './menu.mjs';
import { createHash } from 'node:crypto';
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
const prefs = { muted: true, speak: false, sessions: true, provider: 'claude', ...Object.fromEntries(SERVER_PREFS.map((k) => [k, true])), ...load() };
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
  win.webContents.on('did-finish-load', () => { applyPrefs(); setTimeout(tellUpdate, 5000); });   // a reload missed the news
  // The server may still be starting (npm run dev launches both); retry until it answers.
  win.webContents.on('did-fail-load', () => setTimeout(() => win.loadURL(URL), 1000));
  win.once('ready-to-show', () => win.showInactive());
  win.loadURL(URL);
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

/** Tray › Thinks with: tell the server (it may still be starting, so retry a few times). */
function sendProvider(tries = 20) {
  fetch(`${URL}model`, { method: 'POST', body: JSON.stringify({ provider: prefs.provider }) })
    .catch(() => { if (tries > 0) setTimeout(() => sendProvider(tries - 1), 1000); });
}
function toggle(key) { prefs[key] = !prefs[key]; save(); applyPrefs(); if (SERVER_PREFS.includes(key)) sendSettings(); }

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

// Updates, with no Developer ID: Bob downloads the new DMG himself (Node's fetch adds no quarantine flag, so
// Gatekeeper never asks), checks it against GitHub's SHA-256 and copies the new app out of it, all in the
// background. Only then does the tile say "Restart to update", and the click is a swap and a relaunch.
const RELEASES = process.env.BOB_RELEASES ?? 'https://api.github.com/repos/Souravdey777/notchling/releases/latest';
const UPDATES = path.join(BOB_HOME, 'updates');
const DOCS = 'https://notchling.souravdey.space/docs/#whats-new';
const CASK = 'bob-the-notchling';
let update = null;   // { version, url, headline, dmg?, app? (the new .app, ready), brew? } once it can be installed
const newer = (a, b) => {   // is version a newer than b? ("v0.1.0" vs "0.0.1")
  const n = (v) => String(v).replace(/^v/, '').split('.').map((x) => parseInt(x) || 0);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};
/** The release notes' first real line, as plain text: "Bob can now watch Codex and Cursor". */
const headline = (body = '') => (body.split('\n').map((l) => l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[\s#>*-]+|[*_`]/g, '').trim())
  .find((l) => l && !/^(what'?s (new|changed)|changes|changelog|release notes)\b:?$/i.test(l)) ?? '').split(/(?<=[.!?])\s/)[0].slice(0, 90);
const run = (cmd, args, opts = {}) => new Promise((ok, no) => execFile(cmd, args, opts, (e, out, err) => (e ? no(new Error(`${cmd}: ${String(err || e.message).trim()}`)) : ok(out))));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
/** The running .app (BOB_APP: a stand-in, for testing from source). */
const appPath = () => process.env.BOB_APP ?? app.getPath('exe').replace(/\/Contents\/MacOS\/[^/]+$/, '');
const BREW = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].find((b) => fs.existsSync(b));
/** Installed with Homebrew: brew upgrades him, so it keeps track of the version. */
const brewed = () => !!BREW && (appPath().includes('/Caskroom/') || fs.existsSync(`/opt/homebrew/Caskroom/${CASK}`) || fs.existsSync(`/usr/local/Caskroom/${CASK}`));
const logUpdate = (msg) => { try { fs.appendFileSync(path.join(BOB_HOME, 'app.log'), `[bob] update: ${msg}\n`); } catch {} };
/** A line from Bob; a page that isn't listening yet (just launched) gets it a few seconds later. */
/** wait: not during a meeting, focus or an AI session; the server holds it and Bob asks again each minute.
 *  Resolves true once a page heard it. */
async function say(bubble, wait = false) {
  for (let misses = 0; misses < 10;) {
    const r = await post('notice', { bubble, wait }).then((res) => res.json()).catch(() => ({}));
    if (r.heard) return true;
    if (!r.held) misses++;
    await new Promise((ok) => setTimeout(ok, r.held ? 60_000 : 3000));
  }
  return false;
}
function failed(why, wait = false) { logUpdate(`didn't finish: ${why}`); say("Update didn't finish, try again", wait); }
/** The version the Homebrew tap offers: brew can only upgrade to that, and the tap is bumped after the release. */
const caskVersion = async () => (await (await fetch('https://raw.githubusercontent.com/Souravdey777/homebrew-tap/HEAD/Casks/bob-the-notchling.rb')).text()).match(/^\s*version "([^"]+)"/m)?.[1];

/** The release's DMG for this Mac, in ~/.bob/updates, only if its SHA-256 matches GitHub's. */
async function download(asset) {
  const [algo, want] = String(asset.digest ?? '').split(':');
  if (algo !== 'sha256' || !want) throw new Error('the release has no SHA-256 for the DMG');
  const file = path.join(UPDATES, path.basename(asset.name));
  if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === want) return file;
  const res = await fetch(asset.browser_download_url);
  if (!res.ok) throw new Error(`download: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());   // ponytail: the whole DMG in memory (~150 MB) for a moment; stream it if that bites
  if (sha256(buf) !== want) throw new Error('the DMG failed its SHA-256 check');
  fs.writeFileSync(file, buf);
  return file;
}
/** Copy the new app out of the DMG now, so the restart is only a swap. */
async function unpack(dmg, version) {
  const mnt = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-update-'));
  await run('hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mnt, dmg]);
  try {
    const name = fs.readdirSync(mnt).find((f) => f.endsWith('.app'));
    if (!name) throw new Error('no app in the DMG');
    const to = path.join(UPDATES, version, name);
    fs.rmSync(path.dirname(to), { recursive: true, force: true });
    await run('ditto', [path.join(mnt, name), to]);
    return to;
  } finally { run('hdiutil', ['detach', mnt, '-quiet']).catch(() => {}); }
}

let latest = null, whatsNew = false;   // whatsNew: this is the first launch of a newer version
async function checkUpdate() {
  try {
    const r = await (await fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json' } })).json();
    latest = r;
    greet();
    if (!app.isPackaged && !process.env.BOB_APP) return;   // from source: there's no installed app to replace
    if (!r.tag_name || !newer(r.tag_name, app.getVersion())) return;
    const version = r.tag_name.replace(/^v/, '');
    if (update?.version === version) return tellUpdate();
    const next = { version, url: r.html_url, headline: headline(r.body) };
    if (brewed()) {
      if (await caskVersion() !== version) return logUpdate(`v${version} isn't in the Homebrew tap yet`);
      next.brew = true;
    } else {
      const asset = r.assets?.find((a) => a.name.endsWith('.dmg') && a.name.includes(process.arch)) ?? r.assets?.find((a) => a.name.endsWith('.dmg'));
      if (!asset) throw new Error('no DMG in the release');
      fs.mkdirSync(UPDATES, { recursive: true });
      for (const f of fs.readdirSync(UPDATES)) if (!f.includes(version)) fs.rmSync(path.join(UPDATES, f), { recursive: true, force: true });   // older downloads
      next.dmg = await download(asset);
      next.app = await unpack(next.dmg, version);
    }
    update = next;
    fetch(`${URL}now`).catch(() => {});   // starts the permission check that install() reads
    tellUpdate();
  } catch (e) { logUpdate(`check: ${e.message}`); }   // offline: the next check tries again
}
/** Hand the news to the server: the tile always, the bubble only the first time a page actually heard it.
 *  While you're busy (a meeting, focus, an AI session working) the server holds it: ask again in a minute. */
let tellTimer;
async function tellUpdate(tries = 20) {
  clearTimeout(tellTimer);
  if (!update) return;
  const say = prefs.updateSaid !== update.version;
  try {
    const r = await (await fetch(`${URL}update`, { method: 'POST', body: JSON.stringify({ version: update.version, url: update.url, headline: update.headline, say }) })).json();
    if (say && r.heard) { prefs.updateSaid = update.version; save(); }
    if (!r.shown) tellTimer = setTimeout(tellUpdate, 60_000);
  } catch { if (tries > 0) tellTimer = setTimeout(() => tellUpdate(tries - 1), 3000); }   // the server is still starting
}

/** Restart to update: swap in the new app once this one has quit, then open it. Anything wrong before the
 *  quit keeps this Bob running. Homebrew installs upgrade through brew instead. */
const SWAP = `APP="$1"; NEW="$2"
for p in $3; do while kill -0 "$p" 2>/dev/null; do sleep 0.1; done; done
if [ -z "$NEW" ]; then open -b com.notchling.bob || open "$APP"; exit; fi   # brew: wherever it put the new app
if mv "$APP" "$APP.old" && mv "$NEW" "$APP"; then rm -rf "$APP.old"; echo "[bob] update: installed"
else [ -d "$APP" ] || mv "$APP.old" "$APP"; echo "[bob] update: didn't finish: the swap failed, kept the old app"; fi
open "$APP"`;
let installing = false;
async function install() {
  if (!update || installing) return;
  installing = true;
  try {
    const target = appPath();
    if (update.brew) {
      say('updating…');
      // HOMEBREW_AUTO_UPDATE_SECS=0: refresh the tap first, so brew sees the new version. A password prompt or a
      // stuck download gives up after 5 minutes instead of hanging the update for good.
      await run(BREW, ['upgrade', '--cask', CASK], { timeout: 300_000, env: { ...process.env, HOMEBREW_AUTO_UPDATE_SECS: '0', PATH: `${path.dirname(BREW)}:/usr/bin:/bin` } });
    } else {
      try { fs.accessSync(path.dirname(target), fs.constants.W_OK); } catch {
        failed(`${path.dirname(target)} isn't writable; opened the DMG instead`);
        return void shell.openPath(update.dmg);
      }
      if (!fs.existsSync(update.app)) throw new Error('the unpacked app is gone');
    }
    // What was allowed before, so the new version can tell you if macOS forgot it (unsigned builds can).
    const now = await Promise.race([fetch(`${URL}now`).then((r) => r.json()), new Promise((r) => setTimeout(() => r({}), 800))]).catch(() => ({}));
    Object.assign(prefs, { permsBefore: now.perms ?? {}, updating: update.version, lastVersion: app.getVersion() });
    save();
    const log = fs.openSync(path.join(BOB_HOME, 'app.log'), 'a');
    const pids = [process.pid, server?.exitCode === null && server.pid].filter(Boolean).join(' ');   // an exited server's pid may be someone else's now
    spawn('/bin/sh', ['-c', SWAP, 'bob-update', target, update.brew ? '' : update.app, pids], { detached: true, stdio: ['ignore', log, log] }).unref();
    app.quit();
  } catch (e) { failed(e.message); } finally { installing = false; }
}

/** First launch of a newer version: one line from the release, and the menu's What's new row. Also says
 *  if a permission macOS had granted went missing with the update (it opens that pane). */
function afterUpdate() {
  const cur = app.getVersion();
  whatsNew = prefs.lastVersion ? newer(cur, prefs.lastVersion) : prefs.updateSaid === cur;
  if (prefs.updating && prefs.updating !== cur) failed(`still v${cur} after updating to v${prefs.updating}`, true);
  if (whatsNew && prefs.permsBefore) permsLost(prefs.permsBefore);
  Object.assign(prefs, { lastVersion: cur, updating: undefined, permsBefore: undefined });
  save();
}
function greet() {
  if (!whatsNew || greeted || latest?.tag_name?.replace(/^v/, '') !== app.getVersion()) return;
  greeted = true;
  const line = headline(latest.body);
  say(line ? `new me · ${line}` : `I'm v${app.getVersion()} now`, true);
}
let greeted = false;
async function permsLost(before, tries = 20) {
  const perms = await fetch(`${URL}now`).then((r) => r.json()).then((n) => n.perms ?? {}).catch(() => ({}));
  if (perms.accessibility === undefined) return void (tries > 0 && setTimeout(() => permsLost(before, tries - 1), 3000));   // the helper is still checking
  const lost = ['accessibility', 'screen'].find((k) => before[k] && !perms[k]);
  if (!lost) return;
  logUpdate(`${lost} was lost with the update`);
  if (await say(`the update lost ${lost === 'screen' ? 'Screen Recording' : 'Accessibility'} · allow it again`, true)) allow(lost);
}

const ACTIONS = {
  update: install,
  whatsNew: () => shell.openExternal(DOCS),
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
    version: app.getVersion(), update, whatsNew, listening, micMuted: mic === 0, micFixed: Number.isNaN(mic), visible: win.isVisible(),
    track: now.track ?? null, focusEnds: now.focusEnds ?? 0, prefs, perms: permissions(now.perms),
  }, ACTIONS)));
}
const trayMenu = () => openMenu((m) => tray.popUpContextMenu(m));

// Click-through everywhere but the island: the page says when the pointer is over it.
ipcMain.on('hover', (_e, over) => win.setIgnoreMouseEvents(!over, { forward: true }));
ipcMain.on('update', () => install());
ipcMain.on('focus', () => { app.focus({ steal: true }); win.focus(); });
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
  if (!globalShortcut.register('Alt+Shift+M', toggleMic)) console.warn('[bob] ⌥⇧M is taken by another app');
  afterUpdate();
  checkUpdate();
  setInterval(checkUpdate, 6 * 60 * 60 * 1000).unref();
  // Another app may own ⇧⌘Space already; macOS then refuses it without an error, so say so.
  if (!globalShortcut.register(TALK, () => talk())) console.warn(`[bob] ${TALK} is taken by another app; use the tray's Talk to me or click the island`);
  else console.log(`[bob] talk shortcut: ${TALK}`);
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
