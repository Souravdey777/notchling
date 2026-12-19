// The world around Claude Code: meetings, the machine, music, a focus timer, water, the hour.
// Everything is read locally (osascript, pmset, ioreg, os.loadavg) and only turned into events for the page.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BuddyEvent, Card } from './events.ts';
import { browserOfSound, controlWebMedia, readWebMedia, windowOnlyMedia, WINDOW_ONLY, type WebMedia } from './webmedia.ts';
import { micwatchBin } from './calls.ts';
import { canPressMediaKeys, mediaKey } from './hands.ts';

// The call link in a calendar event (its URL, location or notes): the meeting tile's click joins it.
const CALL = /https:\/\/(?:[\w-]+\.)?(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|around\.co)\/[^\s"'<>]*/;
export const callLink = (...texts: (string | undefined)[]) => texts.map((t) => CALL.exec(t ?? '')?.[0]).find(Boolean);

const MAC = process.platform === 'darwin';
const MIN = 60_000;
export const AWAY_AFTER = 3 * MIN;     // no keyboard/mouse this long -> he sits down
export const WATER_EVERY = 45 * MIN;   // active (not away) time between water reminders
export const FOCUS = 25 * MIN, BREAK = 5 * MIN;
const MEETING_LEAD = 5 * MIN;          // remind this far ahead
const CAMERA_CHECK = 2.5 * MIN;        // show the camera this far ahead (checked once a minute)
const NIGHT_YAWN_EVERY = 20 * MIN;     // midnight to 5am

export interface Signals { away: boolean; lowBattery: boolean; hot: boolean; focus: boolean; music: string }

/** The tray's Show under the notch / Nudges and alerts ticks (POST /settings). All on by default. */
export interface AmbientPrefs { meetings: boolean; music: boolean; water: boolean; bed: boolean; health: boolean; webmedia: boolean }
export const LOW_DISK_GB = 10, LOW_MEMORY_PCT = 10;
/** What's in the player: shown in the tray (with its controls) while playing or paused. */
export interface Track {
  app: 'Spotify' | 'Music' | 'Web'; name: string; artist: string; playing: boolean;
  web?: WebMedia;                         // app 'Web': the browser tab it's playing in (server/webmedia.ts)
  duration?: number; position?: number;   // seconds; the panel's progress bar runs on between reads
  artworkUrl?: string;                    // Spotify's cover on its CDN; Apple Music's is copied to a file (ART_FILE)
}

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
      const opt = (f) => { try { return f(); } catch (e) { return undefined; } };
      out.push({ app, name: t.name(), artist: t.artist(), playing: st === 'playing',
        duration: opt(() => app === 'Spotify' ? t.duration() / 1000 : t.duration()), position: opt(() => a.playerPosition()),
        artworkUrl: app === 'Spotify' ? opt(() => t.artworkUrl()) : undefined }); } catch (e) {}
  }
  return JSON.stringify(out.find((t) => t.playing) || out[0] || null);
}`;
export const trackLine = (t: Track | null) => (t ? `${t.name} — ${t.artist}` : '');
/** The song under the notch, while playing or paused; null when there's nothing in the player.
 * art: the cover's address for the page; at: when position was read, so the page can run the progress bar on. */
export const musicCard = (t: Track | null, art?: string, at = Date.now()): Card | null => {
  if (!t) return null;
  const card: Card = { id: 'music', kind: 'music', title: t.name || t.app, note: t.artist, playing: t.playing, url: t.app };
  card.player = t.web ? t.web.browser : t.app === 'Spotify' ? 'com.spotify.client' : 'com.apple.Music';
  if (t.web) Object.assign(card, { source: t.web.site === t.web.browserName ? t.web.browserName : `${t.web.site} in ${t.web.browserName}`, controls: t.web.controls || !!t.web.keys, skips: t.web.controls });   // keys: play/pause by the Mac's media keys (next/previous don't reach a video)
  if (art) card.art = art;
  else if (t.web) card.art = `/appicon?id=${encodeURIComponent(t.web.browser)}`;   // no cover from the page: the browser's own icon
  if (t.duration && t.duration > 0) Object.assign(card, { duration: Math.round(t.duration), position: Math.max(0, t.position ?? 0), sampled: at });
  return card;
};
/** Spotify's covers go to the page as links only if they're on its CDN (a browser tab's cover is checked in webmedia.ts). */
export const SPOTIFY_ART = /^https:\/\/i\.scdn\.co\/image\/[\w-]+$/;

// Apple Music keeps covers inside the app: copied out once per song, then served by GET /art (server/index.ts).
export const ART_FILE = path.join(os.tmpdir(), `bob-cover-${process.getuid?.() ?? 0}`);
const ART_TMP = `${ART_FILE}.part`;   // written here, then renamed, so /art never serves half a picture
const MUSIC_ART = `if not (application "Music" is running) then return "none"
set f to POSIX file "${ART_TMP.replace(/["\\]/g, '\\$&')}"
tell application "Music"
  if not (exists artwork 1 of current track) then return "none"
  set d to raw data of artwork 1 of current track
end tell
set h to open for access f with write permission
try
  set eof h to 0
  write d to h
end try
close access h
return "ok"`;
export type Agenda = NonNullable<BuddyEvent['agenda']>;
type CalendarEvent = { title: string; start: number; end?: number; url?: string; location?: string; notes?: string };
/** Today's events for the panel: not yet over, soonest first, at most 6, titles kept short. */
export const agendaOf = (evs: { title?: string; start: number; end?: number }[], now: number): Agenda => evs
  .filter((e) => Number.isFinite(e.start) && (e.end ?? e.start) > now)
  .sort((a, b) => a.start - b.start).slice(0, 6)
  .map((e) => ({ title: (e.title || 'Event').slice(0, 80), start: e.start, end: e.end ?? e.start }));
// Spotify and Music announce every change (song, play, pause) to the whole Mac. A small script listens for those
// announcements and prints a line each time; it quits by itself once Bob's server is gone.
const LISTEN = `ObjC.import('Foundation');
ObjC.bindFunction('getppid', ['int', []]);
function run() {
  const out = $.NSFileHandle.fileHandleWithStandardOutput, c = $.NSDistributedNotificationCenter.defaultCenter;
  // One line per change: the player's state ("Playing", "Paused", "Stopped"), so a player that's quitting isn't asked anything.
  for (const name of ['com.spotify.client.PlaybackStateChanged', 'com.apple.Music.playerInfo'])
    c.addObserverForNameObjectQueueUsingBlock(name, $(), $.NSOperationQueue.mainQueue, (n) => {
      let state = '';
      try { state = ObjC.unwrap(n.userInfo.objectForKey('Player State')) || ''; } catch (e) {}
      out.writeData($(String(state) + '\\n').dataUsingEncoding($.NSUTF8StringEncoding));
    });
  while ($.getppid() !== 1) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(5));
}`;
/** Calls `changed` (at most every 150 ms) whenever a player says something changed; restarts the listener if it stops.
 * "Stopped" is what a player says as it quits: read it only after 2 s, once it's gone, or asking it would relaunch it. */
function watchPlayers(changed: () => void, wait = 2_000) {
  if (!MAC) return;
  const started = Date.now();
  const child = spawn('osascript', ['-l', 'JavaScript', '-e', LISTEN], { stdio: ['ignore', 'pipe', 'ignore'] });
  let timer: NodeJS.Timeout | undefined, restarted = false, quietUntil = 0;
  child.stdout.on('data', (d: Buffer) => {
    // After a "Stopped", nothing reads the players until 2 s have passed, whatever else arrives meanwhile.
    if (/stopped/i.test(String(d))) quietUntil = Date.now() + 2_000;
    clearTimeout(timer);
    timer = setTimeout(changed, Math.max(150, quietUntil - Date.now()));
  });
  const stop = () => child.kill();
  process.once('exit', stop);
  const again = () => {
    if (restarted) return;
    restarted = true;
    process.off('exit', stop);
    // A listener that ran a good while was fine: start again soon. One that keeps dying waits longer each time (to 60 s).
    const next = Date.now() - started > 60_000 ? 2_000 : Math.min(wait * 2, 60_000);
    setTimeout(() => watchPlayers(changed, next), next).unref();
  };
  child.on('exit', again);
  child.on('error', again);   // couldn't start (out of processes...): try again later, never crash the server
}
/** A cover file's type from its first bytes: only JPEG and PNG are served. */
export const imageType = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : undefined;
/** Play/pause, next or previous in that player. Never launches one. */
/** play and pause say which they mean (a spoken "pause" never starts the music); playpause toggles, like the tray button. */
export type MusicCmd = 'play' | 'pause' | 'playpause' | 'next' | 'previous' | 'seek' | 'show';
/** Jump to `seconds` into the song (the panel's progress bar). Only a sane number reaches the script. */
export function seek(t: Track | null, seconds: number) {
  if (!t || !MAC || !Number.isFinite(seconds) || seconds < 0 || seconds > 24 * 3600) return Promise.resolve('');
  return run('osascript', ['-e', `tell application "${t.app}" to set player position to ${Math.round(seconds * 10) / 10}`]);
}
/** The Mac's output volume, 0–100 (NaN when it can't be read, e.g. some external devices). */
export async function volume(level?: number) {
  if (!MAC) return NaN;
  if (typeof level === 'number' && Number.isFinite(level)) await run('osascript', ['-e', `set volume output volume ${Math.max(0, Math.min(100, Math.round(level)))}`]);
  const out = await run('osascript', ['-e', 'output volume of (get volume settings)']);
  return /^\d+$/.test(out) ? Number(out) : NaN;
}
export function control(t: Track | null, cmd: MusicCmd) {
  if (!t || !MAC) return Promise.resolve('');
  return run('osascript', ['-e', `tell application "${t.app}" to ${cmd === 'next' ? 'next track' : cmd === 'previous' ? 'previous track' : cmd}`]);
}

// Timed events starting in the next few minutes, via EventKit (so recurring ones like a standup show up).
// Asks for Calendar access the first time; denied = never anything.
/** Timed events from now to `ahead` seconds on: the reminders look 5 minutes ahead, the panel's Calendar to midnight. */
const calendar = (ahead: number) => `ObjC.import('EventKit');
function run() {
  const store = $.EKEventStore.alloc.init;
  if ($.EKEventStore.authorizationStatusForEntityType($.EKEntityTypeEvent) == 0) {
    let asked = true;
    store.requestFullAccessToEventsWithCompletion(() => { asked = false; });
    for (let i = 0; asked && i < 600; i++) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1));
  }
  const pred = store.predicateForEventsWithStartDateEndDateCalendars($.NSDate.date, $.NSDate.dateWithTimeIntervalSinceNow(${Math.round(ahead)}), $());
  const evs = store.eventsMatchingPredicate(pred), out = [];
  for (let i = 0; i < evs.count; i++) {
    const e = evs.objectAtIndex(i);
    const txt = (v) => (v && !v.isNil() ? v.js : '');
    if (!e.allDay) out.push({ title: e.title.js, start: e.startDate.timeIntervalSince1970 * 1000, end: e.endDate.timeIntervalSince1970 * 1000,
      url: txt(e.URL && e.URL.absoluteString), location: txt(e.location), notes: txt(e.notes) });
  }
  return JSON.stringify(out);
}`;

async function battery() {
  const m = (await run('pmset', ['-g', 'batt'])).match(/(\d+)%;\s*discharging/);
  return m ? Number(m[1]) : 100;
}
async function idleMs() {
  const m = (await run('ioreg', ['-c', 'IOHIDSystem', '-d', '4'])).match(/"HIDIdleTime" = (\d+)/);
  return m ? Number(m[1]) / 1e6 : 0;   // ns -> ms
}
// ponytail: load average per core stands in for "hot"; real thermal state needs a native helper.
const hot = () => os.loadavg()[0] / os.cpus().length > 0.9;
/** "System-wide memory free percentage: 23%" -> 23 (100 when unknown). */
export const memoryFree = (out: string) => Number(/free percentage:\s*(\d+)%/.exec(out)?.[1] ?? 100);
/** `df -k /` -> free GB on the startup disk (Infinity when unknown). */
export const diskFreeGb = (out: string) => { const n = Number(out.trim().split('\n').at(-1)?.split(/\s+/)[3]); return n ? n / 1024 / 1024 : Infinity; };

const short = (s: string, n = 26) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
export const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

export function startAmbient(send: (ev: BuddyEvent) => void) {
  const s: Signals = { away: false, lowBattery: false, hot: false, focus: false, music: '' };
  const prefs: AmbientPrefs = { meetings: true, music: true, water: true, bed: true, health: true, webmedia: false };   // webmedia: browser tabs, once the app's settings say so (on by default there; untick to keep Bob out)
  let track: Track | null = null, lowMemory = false, diskDay = '', shownTrack = '';
  let art = '', artFor = '', artTries = 0, artCount = 0, sentPos = 0, sentAt = 0, trackAt = Date.now();
  let covering: Promise<void> = Promise.resolve();
  /** One cover copy at a time (the 15 s read and a click can overlap; two would write the same file). */
  const cover = (t: Track | null) => (covering = covering.then(() => copyCover(t)).catch(() => {}));   // one failure never stops later covers
  /** The cover for this song: Spotify's link, or Apple Music's copied to ART_FILE. Up to 3 tries a song when a read
   * fails (Spotify's link can be missing at first); a song Music says has no cover isn't asked again. */
  async function copyCover(t: Track | null) {
    const id = t ? `${t.app}|${t.name}|${t.artist}` : '';
    if (id !== artFor) { artFor = id; art = ''; artTries = 0; }
    if (!t || art || artTries >= 3) return;
    artTries++;
    if (t.app === 'Spotify') {
      const url = t.artworkUrl?.replace(/^http:/, 'https:');
      if (url && SPOTIFY_ART.test(url)) art = url;
      return;
    }
    if (t.app === 'Web') { if (t.artworkUrl) art = t.artworkUrl; return; }   // the site's own cover (webmedia.ts checks it's https)
    if (!MAC) return;
    const out = await run('osascript', ['-e', MUSIC_ART]);
    if (out === 'none') { artTries = 3; return; }   // this song has no cover
    if (out !== 'ok' || artFor !== id) return;
    try { fs.renameSync(ART_TMP, ART_FILE); art = `/art?v=${++artCount}`; } catch { /* try again on the next read */ }
  }
  /** Keeps the music tile in step with the player: sent when the song, play/pause or cover changes, or you skipped within it. */
  const showTrack = () => {
    const now = Date.now(), card = prefs.music ? musicCard(track, art, trackAt) : null;
    const { position = 0, sampled: _, ...same } = card ?? {}, key = JSON.stringify(card && same);
    const expected = sentPos + (track?.playing ? (now - sentAt) / 1000 : 0);
    const skipped = !!card?.duration && Math.abs(position - expected) >= 4;   // you moved within the song
    if (key === shownTrack && !skipped) return;
    shownTrack = key; sentPos = position; sentAt = trackAt;
    send(card ? { card } : { uncard: 'music' });
  };
  /** Reads the player (and the cover, when the song changed). keep: a failed read (osascript gives nothing) leaves the old track. */
  // Sound going out, by app (micwatch.swift out): which browser is really playing. Only while browser media is on.
  let sound: { out: string[]; titles: Record<string, string> } = { out: [], titles: {} };
  let soundChild: ReturnType<typeof spawn> | undefined, soundTimer: NodeJS.Timeout | undefined;
  let heardAt = 0, lastLoud = '', keyedUntil = 0;   // when a browser Bob can't ask (Firefox) was last heard playing
  const heardFrom = new Map<string, number>();   // browser -> when it started making sound
  /** Browsers making sound, the one that started last first (what you just pressed play on). WebKit's sound is Safari's
   * only if no other browser is playing (other apps play through WebKit too). */
  const soundingBrowsers = () => {
    const now = Date.now(), loud = new Map<string, boolean>();   // browser -> heard only through WebKit
    for (const x of sound.out) { const b = browserOfSound(x); if (b) loud.set(b, (loud.get(b) ?? true) && x.startsWith('com.apple.WebKit')); }
    for (const b of [...heardFrom.keys()]) if (!loud.has(b)) heardFrom.delete(b);
    for (const b of loud.keys()) if (!heardFrom.has(b)) heardFrom.set(b, now);
    return [...loud.keys()].sort((a, b) => Number(loud.get(a)) - Number(loud.get(b)) || heardFrom.get(b)! - heardFrom.get(a)!);
  };
  const hearing = () => MAC && prefs.music && prefs.webmedia;
  async function watchSound(wait = 3_000) {
    if (!hearing() || soundChild) return;
    const bin = await micwatchBin();
    if (!bin || !hearing() || soundChild) return;
    const c = spawn(bin, ['out'], { stdio: ['ignore', 'pipe', 'ignore'] });
    soundChild = c;
    const born = Date.now();
    let partial = '';
    c.stdout!.on('data', (d: Buffer) => {
      const lines = (partial + String(d)).split('\n'); partial = lines.pop() ?? '';
      for (const l of lines) {
        try {
          const v = JSON.parse(l) as { out?: unknown; titles?: unknown };
          if (!Array.isArray(v.out)) continue;
          const titles = v.titles && typeof v.titles === 'object' ? Object.fromEntries(Object.entries(v.titles).filter(([, t]) => typeof t === 'string')) as Record<string, string> : {};   // ("id#url": its page's address)
          sound = { out: v.out.filter((x): x is string => typeof x === 'string'), titles };
          // The media app heard last: the Mac's media keys go to it.
          const media = sound.out.map((x) => (x.startsWith('com.spotify.client') ? 'com.spotify.client' : x.startsWith('com.apple.Music') ? 'com.apple.Music' : browserOfSound(x))).find(Boolean);
          if (media) lastLoud = media;
          // Something started or stopped playing: look again now (a moment later, so a burst of changes is one read).
          clearTimeout(soundTimer);
          soundTimer = setTimeout(async () => { await readPlayer(true, true); s.music = track?.playing && prefs.music ? trackLine(track) : ''; showTrack(); }, 300);
        } catch { /* half a line */ }
      }
    });
    const kill = () => c.kill();
    process.once('exit', kill);
    let done = false;
    const again = () => {
      if (done) return;
      done = true; process.off('exit', kill);
      if (soundChild === c) { soundChild = undefined; sound = { out: [], titles: {} }; }   // (a replaced watcher's late exit leaves the new one's word alone)
      const healthy = Date.now() - born > 60_000;
      if (hearing()) setTimeout(() => void watchSound(healthy ? 3_000 : Math.min(wait * 2, 60_000)), healthy ? 3_000 : wait).unref();
    };
    c.on('exit', again);
    c.on('error', again);
  }
  function soundOnOff() {
    if (hearing()) void watchSound();
    else { soundChild?.kill(); soundChild = undefined; sound = { out: [], titles: {} }; }
  }

  async function readPlayer(keep = false, web = false) {
    const was = track?.web;   // a browser tab was the one on show: a pause there doesn't hand the widget to a paused player
    // Worked out on the side and set once at the end: a click while the (slow) browser scan runs still goes to the
    // player that's on show, never to one half-read.
    let next = track, at = trackAt;
    const out = await jxa(MUSIC);
    if (out || !keep) {
      try { next = JSON.parse(out || 'null'); } catch { if (!keep) next = null; }
      at = Date.now();   // when position was true: the page runs the progress bar on from here
    }
    // No song playing in Spotify or Music: what's playing in a browser tab, if you've turned that on. It wins over a
    // paused song: you're watching it.
    if (web && prefs.music && prefs.webmedia && !next?.playing) {
      // Which browser is playing sound (Bob hears it: micwatch.swift out): that one's tab wins, even one he can't look into.
      const loud = soundingBrowsers()[0];
      const only = loud ? WINDOW_ONLY.find(([re]) => re.test(loud)) : undefined;
      let w: WebMedia | null | undefined;
      if (only) heardAt = Date.now();
      const titled = only ? Object.entries(sound.titles).find(([id]) => only[0].test(id) && !id.endsWith('#url')) : undefined;   // [its real app id (Nightly...), its window's title]
      if (only) w = windowOnlyMedia(titled?.[0] ?? loud!, titled?.[1], titled ? sound.titles[`${titled[0]}#url`] : undefined);   // Firefox: its window's title (and address)
      else if (!loud && was?.kind === 'app' && Date.now() - heardAt < 10 * 60_000) w = { ...was, playing: false };   // Firefox paused: on show, paused, for a while
      else w = await readWebMedia(was?.kind === 'app' ? undefined : was?.url, loud);
      // No page access: the Mac's media keys play and pause it, but they go to whatever played last. Only if that's this browser.
      if (w && !w.controls) w.keys = lastLoud === w.browser && (await canPressMediaKeys());
      // Just pressed play/pause by media key: what it was set to stands for a moment (the sound starts and stops late).
      if (w && !w.controls && Date.now() < keyedUntil && was?.browser === w.browser && track) w.playing = track.playing;
      if (w === undefined) { if (was) next = track; }   // the scan failed (a slow tab): keep what was on show
      else if (w) { next = { app: 'Web', name: w.title, artist: w.artist, playing: w.playing, duration: w.duration, position: w.position, artworkUrl: w.art, web: w }; at = Date.now(); }
    }
    track = next; trackAt = at;
    await cover(track);
  }
  /** The rest of today's timed events, for the panel's Calendar: sent when they change. */
  let today: Agenda = [], sentAgenda = '[]';
  function showAgenda(evs: CalendarEvent[]) {
    const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
    today = prefs.meetings ? agendaOf(evs.filter((e) => e.start < midnight.getTime()), Date.now()) : [];   // today's only
    const key = JSON.stringify(today);
    if (key !== sentAgenda) { sentAgenda = key; send({ agenda: today }); }
  }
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
    const [pct, idle] = MAC ? await Promise.all([battery(), idleMs()]) : [100, 0];
    const away = idle >= AWAY_AFTER;
    if (pct <= 10 && !s.lowBattery && prefs.health) say(`battery ${pct}%`, true);
    Object.assign(s, { away, lowBattery: prefs.health && pct <= 10, hot: prefs.health && hot() });
    if (MAC && prefs.health) {
      const [mem, disk] = await Promise.all([run('memory_pressure', []), run('df', ['-k', '/'])]);
      const free = memoryFree(mem), gb = diskFreeGb(disk), day = new Date().toDateString();
      if (free < LOW_MEMORY_PCT && !lowMemory) say("memory's tight", true);
      lowMemory = free < LOW_MEMORY_PCT;
      if (gb < LOW_DISK_GB && diskDay !== day) { diskDay = day; say(`disk almost full · ${Math.floor(gb)} GB left`, true); }
    }
    if (!away || track?.web) {   // watching a video without touching anything isn't away from it
      await readPlayer(false, true);
      const music = track?.playing && prefs.music ? trackLine(track) : '';
      // No "♪ song" line: the cover beside the notch says it, without words running into the menu bar.
      s.music = music;
      showTrack();
    }
  }

  async function clockwork() {
    const now = Date.now(), h = new Date(now).getHours();
    if (s.away) lastWater = now; // away time doesn't count
    else if (now - lastWater >= WATER_EVERY) { lastWater = now; if (prefs.water) say('water break', false, 'glass'); }
    if (!s.away && h < 5 && now - lastYawn >= NIGHT_YAWN_EVERY) { lastYawn = now; if (prefs.bed) say(`it's ${hourLabel(h)}… bed?`, false, 'moon'); }
    let evs: CalendarEvent[] = [];
    if (prefs.meetings) try {
      // One read to midnight: the panel's Calendar gets it all, the reminders take what starts within MEETING_LEAD.
      const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
      const ahead = Math.max(midnight.getTime() - Date.now(), MEETING_LEAD);   // at 23:57, still a meeting at 00:00
      evs = JSON.parse((await jxa(calendar(ahead / 1000))) || '[]') as CalendarEvent[];
      for (const e of evs.filter((x) => x.start - Date.now() <= MEETING_LEAD)) {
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
    showAgenda(evs);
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
  watchPlayers(async () => {   // a new song shows at once, not on the next 15 s read
    await readPlayer(true, !!track?.web);   // music in a browser tab: read that again too
    s.music = track?.playing && prefs.music ? trackLine(track) : '';   // his mood follows too
    showTrack();
  });
  tick(clockwork, MIN);
  /** Tray settings: a tick turned off stops it now (the music mood, the battery worry) and from then on. */
  function configure(next: Partial<AmbientPrefs>) {
    for (const k of Object.keys(prefs) as (keyof AmbientPrefs)[]) if (typeof next[k] === 'boolean') prefs[k] = next[k];
    if (!prefs.music) s.music = '';
    if (!prefs.webmedia && track?.web) track = null;   // browser tabs turned off: forget the one on show
    soundOnOff();
    showTrack();
    if (!prefs.meetings) showAgenda([]);   // the panel's Calendar empties now
    if (!prefs.health) Object.assign(s, { lowBattery: false, hot: false });
  }
  /** The tray's live rows: the song and the focus timer. */
  const now = () => ({ track: prefs.music ? track : null, focus: s.focus, focusEnds: s.focus ? focusEnds : 0 });
  async function music(cmd: MusicCmd, position?: number) {
    const w = track?.web;
    if (w && !w.controls && w.keys && cmd !== 'show' && cmd !== 'seek') {
      // Media keys toggle: only press play/pause when it changes something.
      const toggle = cmd === 'playpause' || (cmd === 'play' && !track!.playing) || (cmd === 'pause' && track!.playing);
      if (cmd === 'next' || cmd === 'previous') await mediaKey(cmd);
      else if (toggle && (await mediaKey('playpause'))) { track = { ...track!, playing: !track!.playing }; keyedUntil = Date.now() + 2_500; }   // shown at once: the sound takes a moment to stop
    } else if (w) await controlWebMedia(w, cmd, position);   // a browser tab: its page's player
    else if (cmd === 'show') { if (track && MAC) await run('osascript', ['-e', `tell application "${track.app}" to activate`]); }
    else if (cmd === 'seek') await seek(track, position ?? -1);
    else await control(track, cmd);
    await new Promise((r) => setTimeout(r, 400));   // let the player settle, then read it back
    await readPlayer(true, !!track?.web);   // music in a browser tab: read that again too
    showTrack();
    return track;
  }

  /** Play this one again (the player Bob paused for a call), whatever's on show now. */
  async function resume(t: Track) {
    if (track?.playing) return;   // you've something playing already: leave it
    if (t.web && !t.web.controls && t.web.keys) await mediaKey('playpause');   // nothing's playing (checked above): play it
    else if (t.web) await controlWebMedia(t.web, 'play');   // a closed tab: nothing happens
    else {
      // Quit during the call: stays quit ("tell application" would open it again).
      if (!MAC || (await run('osascript', ['-e', `application "${t.app}" is running`])) !== 'true') return;
      await control(t, 'play');
    }
    await new Promise((r) => setTimeout(r, 400));
    await readPlayer(true, !!t.web);
    showTrack();
  }

  /** The music tile as it is now, for a page that just connected. */
  const song = () => (prefs.music ? musicCard(track, art, trackAt) : null);
  return { focus, mood: () => mood(s), configure, now, music, resume, song, agenda: () => today, webmedia: () => prefs.webmedia };
}
