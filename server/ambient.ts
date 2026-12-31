// The world around Claude Code: meetings, the machine, music, a focus timer, water, the hour.
// Everything is read locally (osascript, pmset, ioreg, os.loadavg) and only turned into events for the page.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { act } from './hands.ts';
import { upcoming } from './ics.ts';
import type { BuddyEvent, Card } from './events.ts';

// The call link in a calendar event (its URL, location or notes): the meeting tile's click joins it.
const CALL = /https:\/\/(?:[\w-]+\.)?(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|around\.co)\/[^\s"'<>]*/;
export const callLink = (...texts: (string | undefined)[]) => texts.map((t) => CALL.exec(t ?? '')?.[0]).find(Boolean);

const MAC = process.platform === 'darwin', WIN = process.platform === 'win32', LINUX = process.platform === 'linux';
const MIN = 60_000;
export const AWAY_AFTER = 3 * MIN;     // no keyboard/mouse this long -> he sits down
export const WATER_EVERY = 45 * MIN;   // active (not away) time between water reminders
export const FOCUS = 25 * MIN, BREAK = 5 * MIN;
const MEETING_LEAD = 5 * MIN;          // remind this far ahead
const CAMERA_CHECK = 2.5 * MIN;        // show the camera this far ahead (checked once a minute)
const NIGHT_YAWN_EVERY = 20 * MIN;     // midnight to 5am

export interface Signals { away: boolean; lowBattery: boolean; hot: boolean; focus: boolean; music: string }

/** The tray's Show under the notch / Nudges and alerts ticks (POST /settings). All on by default. */
export interface AmbientPrefs { meetings: boolean; music: boolean; water: boolean; bed: boolean; health: boolean }
export const LOW_DISK_GB = 10, LOW_MEMORY_PCT = 10;
/** What's in the player: shown in the tray (with its controls) while playing or paused. */
export interface Track { app: 'Spotify' | 'Music'; name: string; artist: string; playing: boolean }

/** What he does when nothing else is going on. You being away wins; music is the least of it. */
export type Mood = 'idle' | 'away' | 'battery' | 'hot' | 'focus' | 'music';
/** What's going on around you, for Bob's brain (the most pressing first). */
export function mood(s: Signals): Mood {
  if (s.away) return 'away';
  if (s.lowBattery) return 'battery';
  if (s.hot) return 'hot';
  if (s.focus) return 'focus';
  if (s.music) return 'music';
  return 'idle';
}

const run = (cmd: string, args: string[]) => new Promise<string>((resolve) =>
  execFile(cmd, args, { timeout: 70_000 }, (err, out) => resolve(err ? '' : out.trim())));
const jxa = (script: string) => (MAC ? run('osascript', ['-l', 'JavaScript', '-e', script]) : Promise.resolve(''));

// Spotify or Apple Music, only if already running (so nothing gets launched). Asks once for Automation access.
// The playing one wins; else a paused one, so the tray can still resume it.
const MUSIC = `ObjC.import('AppKit');
function run() {
  const apps = $.NSWorkspace.sharedWorkspace.runningApplications, ids = new Set(), out = [];
  for (let i = 0; i < apps.count; i++) ids.add(apps.objectAtIndex(i).bundleIdentifier.js);
  for (const [id, app] of [['com.spotify.client', 'Spotify'], ['com.apple.Music', 'Music']]) {
    if (!ids.has(id)) continue;
    try { const a = Application(id), st = a.playerState(); if (st === 'stopped') continue; const t = a.currentTrack();
      out.push({ app, name: t.name(), artist: t.artist(), playing: st === 'playing' }); } catch (e) {}
  }
  return JSON.stringify(out.find((t) => t.playing) || out[0] || null);
}`;
export const trackLine = (t: Track | null) => (t ? `${t.name} — ${t.artist}` : '');
/** The song as a tile under the notch, while playing or paused; null when there's nothing in the player. */
export const musicCard = (t: Track | null): Card | null =>
  t ? { id: 'music', kind: 'music', title: t.name || t.app, note: t.artist, playing: t.playing, url: t.app } : null;
/** Play/pause, next or previous in that player. Never launches one. */
/** play and pause say which they mean (a spoken "pause" never starts the music); playpause toggles, like the tray button. */
export type MusicCmd = 'play' | 'pause' | 'playpause' | 'next' | 'previous';
const MEDIA_KEY: Record<MusicCmd, string> = { play: 'xf86audioplay', pause: 'xf86audioplay', playpause: 'xf86audioplay', next: 'xf86audionext', previous: 'xf86audioprev' };
export function control(t: Track | null, cmd: MusicCmd) {
  // Windows: the media keys, which the player that's playing takes. play and pause only toggle when needed.
  // Linux: MPRIS, the player's own play/pause/next over D-Bus.
  if (LINUX) return act('media', { cmd }).then(() => '', () => '');
  if (t && WIN && !(cmd === 'pause' && !t.playing) && !(cmd === 'play' && t.playing)) return act('key', { text: MEDIA_KEY[cmd] }).then(() => '', () => '');
  if (!t || !MAC) return Promise.resolve('');
  return run('osascript', ['-e', `tell application "${t.app}" to ${cmd === 'next' ? 'next track' : cmd === 'previous' ? 'previous track' : cmd}`]);
}

// Timed events starting in the next few minutes, via EventKit (so recurring ones like a standup show up).
// Asks for Calendar access the first time; denied = never anything.
const CALENDAR = `ObjC.import('EventKit');
function run() {
  const store = $.EKEventStore.alloc.init;
  if ($.EKEventStore.authorizationStatusForEntityType($.EKEntityTypeEvent) == 0) {
    let asked = true;
    store.requestFullAccessToEventsWithCompletion(() => { asked = false; });
    for (let i = 0; asked && i < 600; i++) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1));
  }
  const pred = store.predicateForEventsWithStartDateEndDateCalendars($.NSDate.date, $.NSDate.dateWithTimeIntervalSinceNow(${MEETING_LEAD / 1000}), $());
  const evs = store.eventsMatchingPredicate(pred), out = [];
  for (let i = 0; i < evs.count; i++) {
    const e = evs.objectAtIndex(i);
    const txt = (v) => (v && !v.isNil() ? v.js : '');
    if (!e.allDay) out.push({ title: e.title.js, start: e.startDate.timeIntervalSince1970 * 1000,
      url: txt(e.URL && e.URL.absoluteString), location: txt(e.location), notes: txt(e.notes) });
  }
  return JSON.stringify(out);
}`;

type Ev = { title: string; start: number; url?: string; location?: string; notes?: string };
const BOB_HOME = process.env.BOB_HOME ?? path.join(os.homedir(), '.bob');
/** Timed events starting in the next few minutes: the Mac's Calendar, or elsewhere any iCal address in
 *  ~/.bob/calendars.txt (Google Calendar, Outlook, iCloud). Same meeting in two calendars: shown once. */
async function meetingsSoon(): Promise<Ev[]> {
  const out: Ev[] = [];
  if (MAC) try { out.push(...JSON.parse((await jxa(CALENDAR)) || '[]') as Ev[]); } catch { /* no calendar access */ }
  if (MAC) return out;
  const now = Date.now();
  for (const e of await upcoming(BOB_HOME, now, now + MEETING_LEAD).catch(() => [])) {
    if (!e.allDay && !out.some((o) => o.title === e.title && Math.abs(o.start - e.start) < 60_000)) out.push(e);
  }
  return out;
}

async function battery() {
  const m = (await run('pmset', ['-g', 'batt'])).match(/(\d+)%;\s*discharging/);
  return m ? Number(m[1]) : 100;
}
async function idleMs() {
  const m = (await run('ioreg', ['-c', 'IOHIDSystem', '-d', '4'])).match(/"HIDIdleTime" = (\d+)/);
  return m ? Number(m[1]) / 1e6 : 0;   // ns -> ms
}
// ponytail: load average per core stands in for "hot"; real thermal state needs a native helper.
// Windows has no load average (always 0): the share of CPU time busy since the last look instead.
let lastCpu = os.cpus().map((c) => c.times);
const busy = () => {
  const now = os.cpus().map((c) => c.times);
  let idle = 0, total = 0;
  now.forEach((t, i) => {
    const was = lastCpu[i] ?? t;
    const sum = (x: os.CpuInfo['times']) => x.user + x.nice + x.sys + x.idle + x.irq;
    idle += t.idle - was.idle; total += sum(t) - sum(was);
  });
  lastCpu = now;
  return total > 0 ? 1 - idle / total : 0;
};
const hot = () => (MAC ? os.loadavg()[0] / os.cpus().length : busy()) > 0.9;
/** Windows and Linux: free memory and disk from Node itself. */
const memoryFreePct = () => Math.round(os.freemem() / os.totalmem() * 100);
const diskFreeGbHere = () => { try { const s = fs.statfsSync(WIN ? `${process.env.SystemDrive ?? 'C:'}\\` : '/'); return s.bavail * s.bsize / 1024 ** 3; } catch { return Infinity; } };
/** Windows: Spotify from its window title (the helper reads it). */
const readTrack = async (): Promise<Track | null> => {
  if (WIN || LINUX) return (await act<{ track: Track | null }>('music').catch(() => ({ track: null }))).track;
  try { return JSON.parse((await jxa(MUSIC)) || 'null'); } catch { return null; }
};
/** "System-wide memory free percentage: 23%" -> 23 (100 when unknown). */
export const memoryFree = (out: string) => Number(/free percentage:\s*(\d+)%/.exec(out)?.[1] ?? 100);
/** `df -k /` -> free GB on the startup disk (Infinity when unknown). */
export const diskFreeGb = (out: string) => { const n = Number(out.trim().split('\n').at(-1)?.split(/\s+/)[3]); return n ? n / 1024 / 1024 : Infinity; };

const short = (s: string, n = 26) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
export const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

export function startAmbient(send: (ev: BuddyEvent) => void) {
  const s: Signals = { away: false, lowBattery: false, hot: false, focus: false, music: '' };
  const prefs: AmbientPrefs = { meetings: true, music: true, water: true, bed: true, health: true };
  let track: Track | null = null, lowMemory = false, diskDay = '', shownTrack = '';
  /** Keeps the music tile in step with the player: sent only when the song or play/pause changes. */
  const showTrack = () => {
    const card = prefs.music ? musicCard(track) : null, key = JSON.stringify(card);
    if (key === shownTrack) return;
    shownTrack = key;
    send(card ? { card } : { uncard: 'music' });
  };
  let lastWater = Date.now(), lastYawn = 0, focusTimer: NodeJS.Timeout | undefined;
  const reminded = new Set<string>(), checked = new Set<string>();
  const session = 'ambient';
  // While focusing, only meetings get through: everything else is held and counted on the focus tile.
  let held: string[] = [], focusEnds = 0;
  const focusCard = () => send({ card: { id: 'focus', kind: 'focus', title: s.focus ? 'Focus' : 'Held back', at: s.focus ? focusEnds : undefined, held } });
  const say = (bubble: string, urgent = false, icon?: BuddyEvent['icon']) => {
    if (s.focus && !urgent) { held.push(bubble); focusCard(); return; }
    send({ bubble, session, icon });
  };

  async function system() {
    const [pct, idle] = MAC ? await Promise.all([battery(), idleMs()])
      : WIN || LINUX ? await act<{ battery: number; discharging: boolean; idleMs: number }>('sys').then((r) => [r.discharging ? r.battery : 100, r.idleMs], () => [100, 0])
      : [100, 0];
    const away = idle >= AWAY_AFTER;
    if (pct <= 10 && !s.lowBattery && prefs.health) say(`battery ${pct}%`, true);
    Object.assign(s, { away, lowBattery: prefs.health && pct <= 10, hot: prefs.health && hot() });
    if (prefs.health) {
      const [mem, disk] = MAC ? await Promise.all([run('memory_pressure', []), run('df', ['-k', '/'])]) : ['', ''];
      const free = MAC ? memoryFree(mem) : memoryFreePct(), gb = MAC ? diskFreeGb(disk) : diskFreeGbHere(), day = new Date().toDateString();
      if (free < LOW_MEMORY_PCT && !lowMemory) say("memory's tight", true);
      lowMemory = free < LOW_MEMORY_PCT;
      if (gb < LOW_DISK_GB && diskDay !== day) { diskDay = day; say(`disk almost full · ${Math.floor(gb)} GB left`, true); }
    }
    if (!away) {
      track = await readTrack();
      const music = track?.playing && prefs.music ? trackLine(track) : '';
      if (music && music !== s.music) say(`♪ ${short(music)}`);
      s.music = music;
      showTrack();
    }
  }

  async function clockwork() {
    const now = Date.now(), h = new Date(now).getHours();
    if (s.away) lastWater = now; // away time doesn't count
    else if (now - lastWater >= WATER_EVERY) { lastWater = now; if (prefs.water) say('water break', false, 'glass'); }
    if (!s.away && h < 5 && now - lastYawn >= NIGHT_YAWN_EVERY) { lastYawn = now; if (prefs.bed) say(`it's ${hourLabel(h)}… bed?`, false, 'moon'); }
    if (prefs.meetings) try {
      for (const e of await meetingsSoon()) {
        const key = `${e.title}@${e.start}`;
        // About 2 minutes out: a look at yourself before the call (the page shows the camera for a few seconds).
        if (!checked.has(key) && e.start - Date.now() <= CAMERA_CHECK) { checked.add(key); send({ mirror: true, bubble: 'camera check', session }); }
        if (reminded.has(key)) continue;
        reminded.add(key);
        send({ card: { id: `meeting:${key}`, kind: 'meeting', title: e.title || 'Meeting', at: e.start, url: callLink(e.url, e.location, e.notes) } });
        say(`${short(e.title || 'meeting', 20)} in ${Math.max(1, Math.round((e.start - Date.now()) / MIN))}`, true, 'clock');
      }
    } catch { /* no calendar access */ }
    if (reminded.size > 200) { reminded.clear(); checked.clear(); }
  }

  /** Pomodoro: FOCUS minutes working with you, a stretch, BREAK minutes off, repeat until stopped. */
  function focus(on: boolean) {
    clearTimeout(focusTimer);
    const work = () => {
      say(`focus · ${FOCUS / MIN} min`);
      s.focus = true; held = []; focusEnds = Date.now() + FOCUS; focusCard();
      focusTimer = setTimeout(rest, FOCUS);
    };
    // Focus over: what it held stays as a "Held back" tile until you look; nothing held, no tile.
    const settle = () => (held.length ? focusCard() : send({ uncard: 'focus' }));
    const rest = () => {
      s.focus = false; settle(); say(`break · ${BREAK / MIN} min`, false, 'figure');
      focusTimer = setTimeout(work, BREAK);
    };
    if (on) work();
    else if (s.focus) { s.focus = false; settle(); say('focus off'); }
  }

  const tick = (f: () => Promise<void>, ms: number) => { f(); setInterval(f, ms).unref(); };
  tick(system, 15_000);
  tick(clockwork, MIN);
  /** Tray settings: a tick turned off stops it now (the music mood, the battery worry) and from then on. */
  function configure(next: Partial<AmbientPrefs>) {
    for (const k of Object.keys(prefs) as (keyof AmbientPrefs)[]) if (typeof next[k] === 'boolean') prefs[k] = next[k];
    if (!prefs.music) s.music = '';
    showTrack();
    if (!prefs.health) Object.assign(s, { lowBattery: false, hot: false });
  }
  /** The tray's live rows: the song and the focus timer. */
  const now = () => ({ track: prefs.music ? track : null, focus: s.focus, focusEnds: s.focus ? focusEnds : 0 });
  async function music(cmd: MusicCmd) {
    await control(track, cmd);
    await new Promise((r) => setTimeout(r, 400));   // let the player settle, then read it back
    const heard = await readTrack();
    if (heard || MAC) track = heard;
    showTrack();
    return track;
  }

  /** The music tile as it is now, for a page that just connected. */
  const song = () => (prefs.music ? musicCard(track) : null);
  return { focus, mood: () => mood(s), configure, now, music, song };
}
