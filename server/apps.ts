// The panel's Apps widget: what's running (to jump to), and the open tabs when you're in a browser (to switch).
// Read only when the panel asks (it's open), never in the background. Tab addresses stay here: the page gets
// each tab's title and site name only.
import { execFile, spawn } from 'node:child_process';

const MAC = process.platform === 'darwin';
// At most 3 scripts at once: a burst of requests waits its turn instead of starting a crowd of osascripts.
let running = 0;
const queue: (() => void)[] = [];
const jxa = async (script: string, ...args: string[]) => {
  if (!MAC) return '';
  while (running >= 3) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await new Promise<string>((resolve) => execFile('osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout: 8_000 }, (err, out) => resolve(err ? '' : out.trim())));
  } finally { running--; queue.shift()?.(); }
};

export interface App { id: string; name: string }
export interface Tab { index: number; title: string; site: string; active: boolean }
export interface Apps { front: string; apps: App[]; browser?: { id: string; name: string; total: number; readable: boolean; tabs: Tab[] } }

/** Browsers whose tabs Bob can list and switch: Chrome and its kin share one scripting dictionary, Safari has its own. */
export const BROWSERS: Record<string, 'chrome' | 'safari'> = {
  'com.google.Chrome': 'chrome', 'com.brave.Browser': 'chrome', 'com.microsoft.edgemac': 'chrome', 'com.apple.Safari': 'safari',
};

// Apps with a Dock icon (activation policy 0), the frontmost first; Bob himself has none, so he's never listed.
const RUNNING = `ObjC.import('AppKit');
function run() {
  const ws = $.NSWorkspace.sharedWorkspace, list = ws.runningApplications, out = [];
  for (let i = 0; i < list.count; i++) {
    const a = list.objectAtIndex(i);
    if (a.activationPolicy != 0 || a.bundleIdentifier.isNil()) continue;
    out.push({ id: a.bundleIdentifier.js, name: a.localizedName.isNil() ? '' : a.localizedName.js });
  }
  const f = ws.frontmostApplication;
  return JSON.stringify({ front: f.isNil() || f.bundleIdentifier.isNil() ? '' : f.bundleIdentifier.js, apps: out });
}`;

// The front window's tabs, only if that browser is already running (Application() on a closed one would launch it).
const TABS = `function run(argv) {
  const [id, kind] = argv;
  const app = Application(id);
  if (!app.running() || app.windows.length === 0) return '[]';
  const w = app.windows[0];
  const titles = kind === 'safari' ? w.tabs.name() : w.tabs.title(), urls = w.tabs.url();
  const active = kind === 'safari' ? w.currentTab.index() : w.activeTabIndex();
  return JSON.stringify(titles.map((t, i) => ({ index: i + 1, title: t || '', url: urls[i] || '', active: i + 1 === active })));
}`;

const SWITCH_TAB = `function run(argv) {
  const [id, kind, n] = argv, i = Number(n);
  const app = Application(id);
  if (!app.running() || app.windows.length === 0) return 'no';
  const w = app.windows[0];
  if (i < 1 || i > w.tabs.length) return 'no';
  if (kind === 'safari') w.currentTab = w.tabs[i - 1]; else w.activeTabIndex = i;
  app.activate();
  return 'ok';
}`;

// Close tab n (1-based) of the browser's front window; only if it's running (never launched to do it).
const CLOSE_TAB = `function run(argv) {
  const [id, n, kind, title] = argv, i = Number(n);
  const app = Application(id);
  if (!app.running() || app.windows.length === 0) return 'no';
  const w = app.windows[0];
  if (i < 1 || i > w.tabs.length) return 'no';
  // Compared as the panel shows titles (invisible marks dropped, 120 characters); an untitled tab shows a stand-in.
  const norm = (x) => String(x || '').replace(/[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]/g, '').trim().slice(0, 120).trim();
  const t = w.tabs[i - 1], now = norm(kind === 'safari' ? t.name() : t.title());
  if (title && now && now !== norm(title)) return 'moved';   // tabs moved since the panel read them: close nothing rather than the wrong one
  t.close();
  return 'ok';
}`;

// Hide a running app (Cmd-H), as the app widget's "Hide" does.
const HIDE = `ObjC.import('AppKit');
function run(argv) {
  const list = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(argv[0]);
  if (list.count === 0) return 'no';
  list.objectAtIndex(0).hide;
  return 'ok';
}`;

const ACTIVATE = `ObjC.import('AppKit');
function run(argv) {
  const list = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(argv[0]);
  if (list.count === 0) return 'no';
  list.objectAtIndex(0).activateWithOptions($.NSApplicationActivateAllWindows);
  return 'ok';
}`;

// The app's icon, drawn at 64 pt (128 px on Retina), as PNG.
const ICON = `ObjC.import('AppKit');
function run(argv) {
  const ws = $.NSWorkspace.sharedWorkspace, url = ws.URLForApplicationWithBundleIdentifier(argv[0]);
  if (url.isNil()) return '';
  const img = ws.iconForFile(url.path), S = 64, out = $.NSImage.alloc.initWithSize($.NSMakeSize(S, S));
  out.lockFocus;
  img.drawInRectFromRectOperationFraction($.NSMakeRect(0, 0, S, S), $.NSZeroRect, $.NSCompositingOperationSourceOver, 1);
  out.unlockFocus;
  const png = $.NSBitmapImageRep.imageRepWithData(out.TIFFRepresentation).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $());
  return png.base64EncodedStringWithOptions(0).js;
}`;

/** A bundle id as macOS writes them: anything else never reaches a script. Never a leading "-", which osascript
 * would take as one of its own options (-e adds script source). */
export const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)+$/;
/** Names as the Dock shows them, without the invisible direction marks some apps carry ("‎WhatsApp"). */
const clean = (s: string) => s.replace(/[‎‏‪-‮⁦-⁩]/g, '').trim();
/** "https://mail.google.com/mail/u/0/#inbox" -> "mail.google.com". Nothing else of the address leaves the server. */
export const siteOf = (url: string) => { try { const u = new URL(url); return u.protocol.startsWith('http') ? u.hostname.replace(/^www\./, '') : ''; } catch { return ''; } };

let lastFront = '';
// Which apps you've used lately, most recent first, so the row leads with them. Kept in memory only, never saved
// or sent anywhere. It listens only while the panel's Apps widget is in use: it starts when the widget asks
// (readApps) and stops, forgetting the list, 2 minutes after it last asked (the widget asks every few seconds
// while it's on screen, so turning Apps off or not opening the panel ends it).
const recent: string[] = [];
const IDLE_STOP = 2 * 60_000;
let idleTimer: NodeJS.Timeout | undefined, stopWatching: (() => void) | undefined;
// The app in front, for the island (its icon beside the notch) and the panel's app widget: tracked all the time,
// but only while you have the Apps widget turned on (menu bar › Panel, which tells the server: setTracking).
let tracking = false, front: { id: string; name: string } | undefined, frontSink: ((f: { id: string; name: string } | null) => void) | undefined;
export const frontApp = () => front;
export function onFront(cb: (f: { id: string; name: string } | null) => void) { frontSink = cb; }
const setFront = (id: string, name: string) => {
  const clean = name.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim() || id;
  if (front?.id === id) return;
  front = { id, name: clean };
  frontSink?.(front);
};
/** Apps widget on: follow the front app continuously. Off: stop (after the usual idle wait) and forget. */
export async function setTracking(on: boolean) {
  if (on === tracking) return;
  tracking = on;
  if (on) {
    clearTimeout(idleTimer);
    if (!watching) watchActivations();
    try {   // who's in front right now, without waiting for the next switch
      const now = JSON.parse((await jxa(RUNNING)) || '{}') as { front?: string; apps?: App[] };
      const app = now.apps?.find((a) => a.id === now.front);
      if (tracking && now.front && app) setFront(now.front, app.name);   // still on (it may have been turned off meanwhile), and a Dock app
    } catch { /* the next switch will say */ }
  } else { front = undefined; frontSink?.(null); keepWatching(); }   // the page forgets it; the idle stop takes the listener
}
let generation = 0;   // bumped on every start and stop: a restart timer from an older watcher never spawns another
function keepWatching() {
  if (!watching) watchActivations();
  clearTimeout(idleTimer);
  if (tracking) return;   // the Apps widget is on: keep following until it's turned off
  idleTimer = setTimeout(() => { generation++; stopWatching?.(); recent.length = 0; }, IDLE_STOP);
  idleTimer.unref();
}
const ACTIVATIONS = `ObjC.import('AppKit');
ObjC.bindFunction('getppid', ['int', []]);
function run() {
  const out = $.NSFileHandle.fileHandleWithStandardOutput;
  $.NSWorkspace.sharedWorkspace.notificationCenter.addObserverForNameObjectQueueUsingBlock('NSWorkspaceDidActivateApplicationNotification', $(), $.NSOperationQueue.mainQueue, (n) => {
    const a = n.userInfo.objectForKey('NSWorkspaceApplicationKey');
    // Apps with a Dock icon only: Bob himself (no Dock icon) taking focus when you type to him isn't "the app you're in".
    if (!a.isNil() && a.activationPolicy == 0 && !a.bundleIdentifier.isNil()) out.writeData($(a.bundleIdentifier.js + '\\t' + (a.localizedName.isNil() ? '' : a.localizedName.js) + '\\n').dataUsingEncoding($.NSUTF8StringEncoding));
  });
  while ($.getppid() !== 1) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(5));
}`;
let watching = false;
/** Notes each app as it comes to the front. Restarts (after a pause) if the listener stops; quits with Bob. */
function watchActivations(wait = 5_000) {
  if (!MAC) return;
  watching = true;
  const mine = ++generation, started = Date.now();
  const child = spawn('osascript', ['-l', 'JavaScript', '-e', ACTIVATIONS], { stdio: ['ignore', 'pipe', 'ignore'] });
  let partial = '';   // a line can arrive in two pieces: only whole lines count
  child.stdout.on('data', (d: Buffer) => {
    const lines = (partial + String(d)).split('\n');
    partial = lines.pop() ?? '';
    for (const line of lines) {
      const [id = '', name = ''] = line.trim().split('\t');
      if (!BUNDLE_ID.test(id)) continue;
      noteFront(id);
      if (tracking) setFront(id, name);
    }
  });
  const kill = () => child.kill();
  process.once('exit', kill);
  let done = false, stopped = false;
  stopWatching = () => { stopped = true; watching = false; kill(); };
  const restart = () => {
    if (done) return;
    done = true;
    process.off('exit', kill);
    if (stopped) return;   // stopped on purpose (idle): no restart
    const next = Date.now() - started > 60_000 ? 5_000 : Math.min(wait * 2, 60_000);
    setTimeout(() => { if (watching && generation === mine) watchActivations(next); }, next).unref();   // still the current watcher
  };
  child.on('exit', restart);
  child.on('error', restart);
}
/** The app now in front goes to the head of the recent list (50 at most). */
/** Apps used lately, most recent first (only while the Apps widget is on; empty otherwise). */
export const recentApps = () => [...recent];
export function noteFront(id: string) {
  const i = recent.indexOf(id);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(id);
  if (recent.length > 50) recent.pop();
}
/** Front first, then the ones used most recently, then the rest in the order they were opened. */
export function byRecent<T extends { id: string }>(apps: T[], front: string) {
  const rank = (id: string) => id === front ? -1 : recent.includes(id) ? recent.indexOf(id) : 1_000;
  return apps.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a.id) - rank(y.a.id) || x.i - y.i).map((x) => x.a);
}

/** Running apps (one each, the frontmost first) and, when you're in a browser, its front window's tabs. */
export async function readApps(maxTabs = 12, tabs = true): Promise<Apps> {
  keepWatching();
  let run: { front: string; apps: App[] } = { front: '', apps: [] };
  try { run = JSON.parse((await jxa(RUNNING)) || '{"front":"","apps":[]}'); } catch { /* keep empty */ }
  const seen = new Set<string>(), apps: App[] = [];
  for (const a of run.apps) if (!seen.has(a.id)) { seen.add(a.id); apps.push({ id: a.id, name: clean(a.name) || a.id }); }
  // Clicking the panel can make Bob himself frontmost (he has no Dock icon, so he isn't listed): then the app
  // you were in before still counts as front, and its tabs stay.
  const front = apps.some((a) => a.id === run.front) ? (lastFront = run.front) : apps.some((a) => a.id === lastFront) ? lastFront : run.front;
  if (front && front !== recent[0]) noteFront(front);
  const out: Apps = { front, apps: byRecent(apps, front) };
  const kind = tabs ? BROWSERS[front] : undefined;   // tabs=false: the apps only (the panel preparing an off-screen page)
  if (kind) {
    let tabs: { index: number; title: string; url: string; active: boolean }[] = [], readable = false;
    const raw = await jxa(TABS, front, kind);   // '' = the script failed: not allowed yet (Automation), or it timed out
    try { tabs = JSON.parse(raw); readable = Array.isArray(tabs); if (!readable) tabs = []; } catch { tabs = []; }
    // The active tab and the ones around it, so a long row of tabs still shows where you are.
    const at = Math.max(0, tabs.findIndex((t) => t.active)), from = Math.max(0, Math.min(at - Math.floor(maxTabs / 2), tabs.length - maxTabs));
    out.browser = {
      id: front, name: apps.find((a) => a.id === front)?.name ?? front, total: tabs.length, readable,
      tabs: tabs.slice(from, from + maxTabs).map((t) => ({ index: t.index, title: clean(t.title).slice(0, 120).trim() || siteOf(t.url) || 'Tab', site: siteOf(t.url), active: t.active })),
    };
  }
  return out;
}

/** Bring a running app forward. Well-formed ids only; one that isn't running is left alone (never launched). */
export async function activate(id: string) {
  if (!BUNDLE_ID.test(id)) return false;
  return (await jxa(ACTIVATE, id)) === 'ok';
}

/** Close the browser's front-window tab n (1-based): the × on a tab row. Known browsers only, a sane number. */
export async function closeTab(id: string, n: number, title = '') {
  if (!BROWSERS[id] || !Number.isInteger(n) || n < 1 || n > 500) return false;
  return (await jxa(CLOSE_TAB, id, String(n), BROWSERS[id], title.slice(0, 300))) === 'ok';
}
/** Hide a running app. Well-formed ids only. */
export async function hideApp(id: string) {
  if (!BUNDLE_ID.test(id)) return false;
  return (await jxa(HIDE, id)) === 'ok';
}

/** Switch the browser's front window to tab n (1-based) and bring it forward. */
export async function switchTab(id: string, n: number) {
  const kind = BROWSERS[id];
  if (!kind || !Number.isInteger(n) || n < 1 || n > 500) return false;
  return (await jxa(SWITCH_TAB, id, kind, String(n))) === 'ok';
}

const icons = new Map<string, Buffer | null>();
/** An app's icon as PNG, made once per app and kept. */
export async function appIcon(id: string) {
  if (!BUNDLE_ID.test(id)) return null;
  if (!icons.has(id)) {
    const b64 = await jxa(ICON, id);
    if (!b64) return null;   // not kept: a slow moment shouldn't cost the icon for good
    icons.set(id, Buffer.from(b64, 'base64'));
    if (icons.size > 200) icons.delete(icons.keys().next().value!);
  }
  return icons.get(id) ?? null;
}
