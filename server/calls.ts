// Calls: when you're on one, the island shows the call app and a timer, and the panel a call card (mute, volume,
// music, camera check, link, open, leave where the app allows it). How a call is recognised:
//   The microphone itself says which apps are using it (native/micwatch.swift, macOS 14.2+; nothing recorded):
//   a call app using it is on a call (apps with voice notes after 8 s) (Zoom, FaceTime and iPhone calls, WhatsApp, Teams, Slack, Discord,
//   Webex, Skype); a browser using it with a Google Meet or Teams meeting tab open is in that meeting (tabs are
//   looked at only if Bob may already read your browser: the Apps widget or browser media is on).
//   Zoom also by its meeting process (CptHost), on any macOS.
// It ends 2 s after the app stops using the microphone (Zoom: when its meeting process is gone).
// A long voice note in a call app can still look like a call. Bob's own listening and dictation apps never do.
import { execFile, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Card } from './events.ts';
import { activate } from './apps.ts';

const MAC = process.platform === 'darwin';
const run = (cmd: string, args: string[], timeout = 8_000) => new Promise<string>((resolve) =>
  execFile(cmd, args, { timeout }, (err, out) => resolve(err ? '' : out.trim())));
const jxa = (script: string, ...args: string[]) => (MAC ? run('osascript', ['-l', 'JavaScript', '-e', script, ...args]) : Promise.resolve(''));

/** The call on now, kept across a restart of Bob (an update, a crash): its timer and a mute Bob put on carry over. */
const SAVED = path.join(os.tmpdir(), 'bob-notchling-call.json');
type Saved = { app?: string; at?: number; seen: number; savedLevel: number; mutedByBob: boolean };
const readSaved = (): Saved | null => { try { return JSON.parse(fs.readFileSync(SAVED, 'utf8')) as Saved; } catch { return null; } };

const SRC = path.join(import.meta.dirname, '../native/micwatch.swift');
const BIN = path.join(import.meta.dirname, '../native/.build/bob-micwatch');

let building: Promise<string | undefined> | undefined;
/** The watcher binary (also used for sound going out: server/ambient.ts), built once from its source when that's newer. */
export function micwatchBin(): Promise<string | undefined> {
  if (fs.existsSync(BIN) && fs.statSync(BIN).mtimeMs >= fs.statSync(SRC).mtimeMs) return Promise.resolve(BIN);
  building ??= (async () => {
    fs.mkdirSync(path.dirname(BIN), { recursive: true });
    await run('swiftc', ['-O', SRC, '-o', BIN], 180_000);
    return fs.existsSync(BIN) ? BIN : undefined;
  })().finally(() => { building = undefined; });
  return building;
}

/** Call apps, by bundle id, with the name shown. */
export const CALL_APPS: Record<string, string> = {
  'us.zoom.xos': 'Zoom', 'com.apple.FaceTime': 'FaceTime', 'net.whatsapp.WhatsApp': 'WhatsApp', 'com.microsoft.teams2': 'Microsoft Teams',
  'com.microsoft.teams': 'Microsoft Teams', 'com.tinyspeck.slackmacgap': 'Slack', 'com.hnc.Discord': 'Discord', 'Cisco-Systems.Spark': 'Webex',
  'com.skype.skype': 'Skype',
};
/** A meeting's address in a browser tab: Google Meet's room code, a Teams meeting. */
export function meetingIn(url: string): string | undefined {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return;
    if (u.hostname === 'meet.google.com' && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(u.pathname)) return 'Google Meet';
    if (/(^|\.)teams\.(microsoft|live)\.com$/.test(u.hostname) && /\/l\/meetup-join\/|\/meet\/\d/.test(u.pathname + u.hash)) return 'Microsoft Teams';   // a meeting link, not any Teams page
  } catch { /* not an address */ }
}

// argv: "id|kind" per browser. The tabs' addresses only (no titles, never private windows), to find a meeting.
const MEETING_TABS = `function run(argv) {
  const out = [];
  for (const b of argv) {
    const [id, kind] = b.split('|');
    let app;
    try { app = Application(id); if (!app.running()) continue; } catch (e) { continue; }
    const wins = app.windows;
    for (let w = 0; w < wins.length; w++) {
      try {
        if (!app.running()) break;
        if (kind !== 'safari' && wins[w].mode() === 'incognito') continue;
        for (const u of wins[w].tabs.url()) if (/^https:\\/\\/(meet\\.google\\.com\\/[a-z]{3}-[a-z]{4}-[a-z]{3}|teams\\.(microsoft|live)\\.com\\/(_#\\/)?(l\\/meetup-join|meet)\\/)/.test(u || '')) out.push({ id, kind, url: u });
      } catch (e) {}
    }
  }
  return JSON.stringify(out);
}`;
const CLOSE_URL = `function run(argv) {
  const [id, url] = argv;
  let app;
  try { app = Application(id); if (!app.running()) return 'no'; } catch (e) { return 'no'; }
  const wins = app.windows;
  for (let w = 0; w < wins.length; w++) {
    try { if (wins[w].mode() === 'incognito') continue; } catch (e) {}   // the meeting Bob saw is never in a private window
    const tabs = wins[w].tabs, urls = tabs.url(), i = urls.indexOf(url);
    if (i >= 0) { tabs[i].close(); return 'ok'; }
  }
  return 'no';
}`;
const SHOW_URL = `function run(argv) {
  const [id, kind, url] = argv;
  let app;
  try { app = Application(id); if (!app.running()) return 'no'; } catch (e) { return 'no'; }
  const wins = app.windows;
  for (let w = 0; w < wins.length; w++) {
    const tabs = wins[w].tabs, urls = tabs.url(), i = urls.indexOf(url);
    if (i < 0) continue;
    if (kind === 'safari') wins[w].currentTab = tabs[i]; else wins[w].activeTabIndex = i + 1;
    wins[w].index = 1; app.activate(); return 'ok';
  }
  return 'no';
}`;
const BROWSERS = [['com.google.Chrome', 'chrome'], ['com.brave.Browser', 'chrome'], ['com.microsoft.edgemac', 'chrome'], ['com.apple.Safari', 'safari']];

/** The Mac's microphone level, 0–100 (NaN: this mic's can't be set, e.g. AirPods). 0 = muted for every app. */
const inputLevel = async () => { const out = await run('osascript', ['-e', 'input volume of (get volume settings)']); return /^\d+$/.test(out) ? Number(out) : NaN; };

export interface CallsOptions {
  send: (card: Card | null) => void;     // the call card, or null when the call's over
  browsers: () => boolean;              // may Bob read the browsers' tabs (Apps widget or browser media on)?
  agenda: () => { title: string; start: number; end: number }[];   // today's events: a call during one takes its name
  started?: () => void;                 // a call began (the music pauses, if you've left that on)
  ended?: () => void;                   // it's over (the music Bob paused plays on)
}

/** Apps whose use of the mic is never a call: Bob himself. */
const MINE = /^(com\.github\.Electron|com\.notchling\.bob)/;
/** FaceTime's and iPhone calls' audio runs in these system services, not the FaceTime app. */
const FACETIME = /^(com\.apple\.(FaceTime|avconferenced|TelephonyUtilities|telephonyutilities))/;
/** Which call app (bundle id) a process using the mic belongs to (helpers carry their app's id as a prefix). */
export function callAppOf(user: string): string | undefined {
  if (FACETIME.test(user)) return 'com.apple.FaceTime';
  return Object.keys(CALL_APPS).find((id) => user === id || user.startsWith(`${id}.`));
}
/** Apps that also record voice notes: a call only after 8 s on the mic. FaceTime, iPhone calls, Webex, Skype: at once. */
const VOICE_NOTES = new Set(['net.whatsapp.WhatsApp', 'com.tinyspeck.slackmacgap', 'com.hnc.Discord', 'com.microsoft.teams2', 'com.microsoft.teams']);
const waitFor = (app: string) => (VOICE_NOTES.has(app) ? 8_000 : 0);
/** How long an app may let go of the mic before its call is over (a blink between devices or rooms). */
const GRACE = 2_000;
const browserOf = (user: string) => BROWSERS.find(([id]) => user === id || user.startsWith(`${id}.`))?.[0];

export function startCalls(o: CallsOptions) {
  let on = true, call: Card | null = null, sent = '', checking = false, child: ReturnType<typeof spawn> | undefined;
  let users: string[] | null = [];   // apps using the mic now (null: this macOS can't say)
  const since = new Map<string, number>(), gone = new Map<string, number>();   // when each started using it, when it stopped
  let source: 'zoom' | 'tab' | 'app' | undefined, who = '', misses = 0;
  let savedLevel = 75, mutedByBob = false;
  let meetTab: { id: string; kind: string; url: string } | undefined;
  let reported = false;   // the mic watcher has said who's on the mic at least once
  const bornAt = Date.now();
  let deadAt = 0;   // when the mic watcher stopped (0: running): its last list goes stale
  // A call that was on when Bob last ran: if the same app is still on it, the timer runs on from its start.
  let before = MAC ? readSaved() : null;
  let mutedFromBefore = !!before?.mutedByBob;
  if (before?.mutedByBob) { mutedByBob = true; savedLevel = before.savedLevel || 75; }   // given back when the call ends
  const save = () => {
    try { fs.writeFileSync(SAVED, JSON.stringify({ app: call?.player, at: call?.at, seen: Date.now(), savedLevel, mutedByBob } satisfies Saved)); } catch { /* a temp file */ }
  };
  // Bob quitting mid-call with the mic muted from his card: give it back now (nothing async runs at exit).
  if (MAC) process.on('exit', () => {
    if (!mutedByBob) return;
    try { execFileSync('osascript', ['-e', `set volume input volume ${savedLevel || 75}`], { timeout: 3_000 }); mutedByBob = false; save(); } catch { /* kept in the file: restored next start */ }
  });

  /** The mic watcher: built once (like Bob's hands helper), restarted if it stops; quits with the server. */
  async function watchMic(wait = 3_000) {
    if (!MAC || !on || child) return;
    if (!(await micwatchBin())) return;   // no Swift compiler: calls are recognised by Zoom's process alone
    if (!on || child) return;
    const c = spawn(BIN, [], { stdio: ['ignore', 'pipe', 'ignore'] });
    child = c;
    const born = Date.now();
    let partial = '';
    c.stdout!.on('data', (d: Buffer) => {
      const lines = (partial + String(d)).split('\n'); partial = lines.pop() ?? '';
      for (const l of lines) {
        let v: unknown;
        try { v = JSON.parse(l); } catch { continue; }
        const now = Date.now();
        reported = true; deadAt = 0;   // alive: it has spoken
        if (!Array.isArray(v)) { users = null; continue; }   // older macOS: can't tell who; Zoom's process still works
        const next = v.filter((x): x is string => typeof x === 'string' && !MINE.test(x));
        for (const u of next) if (!users?.includes(u)) { since.set(u, gone.has(u) && now - gone.get(u)! < GRACE ? since.get(u) ?? now : now); gone.delete(u); }
        for (const u of users ?? []) if (!next.includes(u)) gone.set(u, now);
        users = next;
        void check();
      }
    });
    const kill = () => c.kill();
    process.once('exit', kill);
    let done = false;
    const again = () => {
      if (done) return;
      done = true; process.off('exit', kill);
      if (child === c) { child = undefined; if (!deadAt) deadAt = Date.now(); }   // from the first death until it speaks again
      const healthy = Date.now() - born > 60_000;   // a long run: it was fine, start over quickly
      const delay = healthy ? 3_000 : wait;
      if (on) setTimeout(() => void watchMic(healthy ? 3_000 : Math.min(wait * 2, 60_000)), delay).unref();
    };
    c.on('exit', again);
    c.on('error', again);
  }

  let soon: NodeJS.Timeout | undefined, soonAt = 0, again = false;
  /** Look again in ms (the earliest asked for wins). */
  function recheck(ms: number) {
    const at = Date.now() + Math.max(50, ms + 50);
    if (soon && soonAt <= at) return;
    clearTimeout(soon);
    soonAt = at;
    soon = setTimeout(() => { soon = undefined; void check(); }, at - Date.now());
    soon.unref?.();
  }
  /** Who's on a call now, if anyone. Run every few seconds and whenever the mic's users change. */
  async function check() {
    if (!MAC || !on) return end();
    if (checking) { again = true; return; }   // one at a time: a slow read never piles up; asked meanwhile, it runs once more after
    checking = true;
    try { await look(); } finally { checking = false; }
    if (again) { again = false; void check(); }
  }
  async function look() {
    // A call carried over from before a restart: wait for the watcher's first word (15 s at most) before ending it.
    if (before && !reported && Date.now() - bornAt < 60_000) return;   // (a minute: the watcher may be rebuilding after an update)
    const now = Date.now();
    if (deadAt && now - deadAt > 10_000 && users?.length) { users = []; since.clear(); gone.clear(); }   // a watcher gone (or crashing) for 10 s: its list is stale
    const using = users ?? [];
    let app: string | undefined, name: string | undefined, url: string | undefined, kind: string | undefined;
    let how: typeof source, user = '';
    const zoomUser = using.find((u) => callAppOf(u) === 'us.zoom.xos');
    if (zoomUser || (await run('pgrep', ['-x', 'CptHost'])) !== '') { app = 'us.zoom.xos'; name = 'Zoom'; how = 'zoom'; user = zoomUser ?? 'us.zoom.xos'; }
    if (!app && o.browsers()) {
      const b = using.find((u) => browserOf(u));
      if (b) {
        let tabs: { id: string; kind: string; url: string }[] = [];
        try { tabs = JSON.parse((await jxa(MEETING_TABS, ...BROWSERS.filter(([id]) => id === browserOf(b)).map(([id, k]) => `${id}|${k}`))) || '[]'); } catch { /* none */ }
        const t = tabs.find((x) => meetingIn(x.url));
        if (t) { app = t.id; name = meetingIn(t.url); url = t.url; kind = t.kind; how = 'tab'; user = b; }
      }
    }
    if (!app) {
      // A call app using the mic (for 8 s if it has voice notes: a quick one isn't a call); the longest-running one if several.
      const wait = (u: string) => { const id = callAppOf(u)!; return id === before?.app || id === call?.player ? 0 : waitFor(id); };   // the call on now (or carried over a restart): no wait
      const apps = using.filter((u) => callAppOf(u) && now - (since.get(u) ?? now) >= wait(u)).sort((x, y) => (since.get(x) ?? 0) - (since.get(y) ?? 0));
      if (apps[0]) { app = callAppOf(apps[0]); name = CALL_APPS[app!]; how = 'app'; user = apps[0]; }
      // One still waiting out its 8 s: look again the moment they're up, not at the next tick.
      for (const u of using) { const id = callAppOf(u); if (id && !apps.includes(u)) recheck(wait(u) - (now - (since.get(u) ?? now))); }
    }
    if (!app) {
      // Over? A short grace for the app letting go of the mic (or Zoom's process blinking between rooms).
      if (call && who && now - (gone.get(who) ?? 0) < GRACE) { recheck(GRACE - (now - gone.get(who)!)); return; }
      if (call && source === 'zoom' && ++misses < 2) return;
      return end();
    }
    misses = 0;
    const same = call?.player === app;
    const carryOn = !call && before?.app === app && typeof before.at === 'number' && now - before.seen < 30_000;
    if (!call && !carryOn) o.started?.();   // a call carried over a restart already began (and paused the music then)
    if (!call && !carryOn && mutedFromBefore && before?.app !== app) { mutedFromBefore = false; mutedByBob = false; await run('osascript', ['-e', `set volume input volume ${savedLevel || 75}`]); }   // that mute was for another call
    source = how; who = user;
    meetTab = url && kind ? { id: app, kind, url } : undefined;
    const carried = carryOn ? before!.at : undefined;
    before = null; mutedFromBefore = false;
    const at = same && call?.at ? call.at : carried ?? since.get(user) ?? now;
    // The meeting it is: an event on your calendar starting within 15 minutes of the call (not any block it falls in).
    const during = o.agenda().find((e) => Math.abs(e.start - at) <= 15 * 60_000 && at < e.end);
    const level = await inputLevel();
    if (!on) return;   // Calls turned off while this look was under way
    set({
      id: 'call', kind: 'call', title: name ?? 'Call', note: during?.title ?? (url ? 'In your browser' : undefined),
      at, player: app, url: url ? 'tab' : undefined, link: url,
      muted: level === 0, controls: !Number.isNaN(level),   // controls: the mic can be muted from Bob
      leave: !!meetTab,
    });
    save();
  }

  /** The call's over: forget it, give the mic back if Bob muted it, and let the music play on if Bob paused it. */
  async function end() {
    const was = !!call;
    meetTab = undefined; source = undefined; who = ''; misses = 0; before = null; mutedFromBefore = false;
    if (mutedByBob) { mutedByBob = false; await run('osascript', ['-e', `set volume input volume ${savedLevel || 75}`]); }
    set(null);
    try { fs.rmSync(SAVED, { force: true }); } catch { /* gone */ }
    if (was) o.ended?.();
  }

  function set(card: Card | null) {
    call = card;
    const key = JSON.stringify(card);
    if (key === sent) return;
    sent = key;
    o.send(card);
  }

  if (MAC) { void watchMic(); setInterval(() => { void check(); }, 3_000).unref(); }

  return {
    /** Menu bar › Show under the notch › Calls. Off: the watcher stops too. */
    configure(next: { calls?: boolean }) {
      if (typeof next.calls !== 'boolean' || next.calls === on) return;
      on = next.calls;
      if (on) void watchMic();
      else { child?.kill(); child = undefined; users = []; since.clear(); gone.clear(); void end(); }
    },
    /** Bob's own recordings: his app's id is never a call (MINE), so these are only kept for the API. */
    listening(_id: string, _busy: boolean) { /* the mic watcher names Bob's process: nothing to do */ },
    pageConnected() { /* nothing to reset: Bob's own mic use is told apart by app id */ },
    /** The call card's buttons. */
    async act(what: 'mute' | 'unmute' | 'open' | 'leave') {
      if (!call) return false;
      if (what === 'mute' || what === 'unmute') {
        const level = await inputLevel();
        if (Number.isNaN(level)) return false;
        if (what === 'mute' && level > 0) { savedLevel = level; mutedByBob = true; await run('osascript', ['-e', 'set volume input volume 0']); }
        if (what === 'unmute' && level === 0) { mutedByBob = false; await run('osascript', ['-e', `set volume input volume ${savedLevel || 75}`]); }
        save();
        await check();
        return true;
      }
      if (!call.player) return false;
      if (what === 'open') return meetTab ? (await jxa(SHOW_URL, meetTab.id, meetTab.kind, meetTab.url)) === 'ok' : activate(call.player);
      if (what === 'leave' && meetTab) { const ok = (await jxa(CLOSE_URL, meetTab.id, meetTab.url)) === 'ok'; await check(); return ok; }
      return false;
    },
    now: () => call,
  };
}
