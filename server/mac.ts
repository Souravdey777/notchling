// Quick commands that need no model: "lock the screen", "dark mode", "what's on port 3000", "kill port 3000",
// "pause the music", "copy the text on screen", "read the QR code", "volume up". On macOS, Windows and Linux.
// Anything that can't be undone (emptying the trash, killing a process) asks first.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import { act } from './hands.ts';
import { readScreen } from './screen.ts';
import type { MusicCmd } from './ambient.ts';

const run = promisify(execFile);
const osa = (script: string) => run('osascript', ['-e', script]);
const WIN = process.platform === 'win32';
const LINUX = process.platform === 'linux';
const ps = (script: string) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
const PERSONALIZE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';

export type MacCommand =
  | { cmd: 'lock' | 'screen_text' | 'screen_qr' | 'sleep_display' | 'empty_trash' | 'eject' | 'dark' | 'light' | 'toggle_dark' | 'hide_icons' | 'show_icons' }
  | { cmd: 'music'; arg: MusicCmd }
  | { cmd: 'volume'; arg: 'up' | 'down' | 'mute' }
  | { cmd: 'port' | 'kill_port'; port: number };

const RULES: [RegExp, (m: RegExpExecArray) => MacCommand][] = [
  [/^lock (?:the |my )?(?:screen|mac|computer)$/, () => ({ cmd: 'lock' })],
  [/^(?:copy|grab) (?:the |all the |all )?text (?:on|from) (?:the |my )?screen$/, () => ({ cmd: 'screen_text' })],
  [/^(?:read|scan) (?:the |this )?(?:qr(?: code)?|barcode)(?: on (?:the |my )?screen)?$/, () => ({ cmd: 'screen_qr' })],
  [/^(?:sleep|turn off) (?:the |my )?(?:display|screen)$/, () => ({ cmd: 'sleep_display' })],
  [/^empty (?:the |my )?(?:trash|bin)$/, () => ({ cmd: 'empty_trash' })],
  [/^eject (?:all|everything|all (?:the )?(?:disks|drives))$/, () => ({ cmd: 'eject' })],
  [/^(?:turn on |switch to |use )?dark mode(?: on)?$/, () => ({ cmd: 'dark' })],
  [/^(?:turn on |switch to |use )?light mode(?: on)?$|^turn off dark mode$/, () => ({ cmd: 'light' })],
  [/^toggle dark mode$/, () => ({ cmd: 'toggle_dark' })],
  [/^(?:hide|clean up) (?:the |my )?desktop(?: icons)?$/, () => ({ cmd: 'hide_icons' })],
  [/^show (?:the |my )?desktop icons$/, () => ({ cmd: 'show_icons' })],
  // "stop" alone is left to Bob (it may mean him); "stop the music" pauses.
  [/^(?:pause(?: the)?(?: music| song| spotify)?|stop(?: the)? (?:music|song|spotify))$/, () => ({ cmd: 'music', arg: 'pause' })],
  [/^(?:play|resume)(?: the)?(?: music| song| spotify)?$/, () => ({ cmd: 'music', arg: 'play' })],
  [/^(?:next|skip)(?: (?:song|track))?$|^skip (?:this )?(?:song|track)$/, () => ({ cmd: 'music', arg: 'next' })],
  [/^previous(?: (?:song|track))?$|^(?:go )?back a (?:song|track)$/, () => ({ cmd: 'music', arg: 'previous' })],
  // Said to a PC. On a Mac these go to the model, as before.
  ...(process.platform === 'darwin' ? [] : [
  [/^lock (?:the |my )?(?:pc|laptop)$/, () => ({ cmd: 'lock' })],
  [/^empty (?:the |my )?recycle bin$/, () => ({ cmd: 'empty_trash' })],
  [/^(?:turn (?:the )?volume up|volume up|louder|turn it up)$/, () => ({ cmd: 'volume', arg: 'up' })],
  [/^(?:turn (?:the )?volume down|volume down|quieter|turn it down)$/, () => ({ cmd: 'volume', arg: 'down' })],
  [/^(?:mute|unmute)(?: (?:the )?(?:sound|volume|audio))?$/, () => ({ cmd: 'volume', arg: 'mute' })],
  ] as [RegExp, (m: RegExpExecArray) => MacCommand][]),
  [/^(?:what'?s|what is|who'?s) (?:running )?on port (\d{1,5})$/, (m) => ({ cmd: 'port', port: Number(m[1]) })],
  [/^(?:kill|stop|free) (?:whatever'?s on |the process on )?port (\d{1,5})$/, (m) => ({ cmd: 'kill_port', port: Number(m[1]) })],
];

export function macCommand(text: string): MacCommand | undefined {
  const t = text.trim().toLowerCase().replace(/^(?:hey bob,?\s*|please\s+|can you\s+|bob,?\s*)+/, '').replace(/[.!?]+$/, '').replace(/\s+please$/, '');
  for (const [re, make] of RULES) { const m = re.exec(t); if (m) { const c = make(m); return 'port' in c && (c.port < 1 || c.port > 65535) ? undefined : c; } }
}

/** `lsof -F pcuL` output -> the listening processes: [{pid, name, user}]. */
export function listeners(out: string) {
  const list: { pid: number; name: string; user: string }[] = [];
  for (const line of out.split('\n')) {
    if (line[0] === 'p') list.push({ pid: Number(line.slice(1)), name: '', user: '' });
    else if (line[0] === 'c' && list.length) list.at(-1)!.name = line.slice(1);
    else if (line[0] === 'L' && list.length) list.at(-1)!.user = line.slice(1);
  }
  return list;
}
const onPort = async (port: number) => WIN ? winListeners(port) : LINUX ? linuxListeners(port) : listeners((await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-FpcL']).catch(() => ({ stdout: '' }))).stdout);

/** `netstat -ano -p tcp` output (IPv4 and IPv6) -> the pids listening on port. */
export function netstatPids(out: string, port: number): number[] {
  const pids = new Set<number>();
  for (const line of out.split(/\r?\n/)) {
    const m = /^\s*TCP\s+\S*:(\d+)\s+\S+\s+LISTENING\s+(\d+)/i.exec(line);
    if (m && Number(m[1]) === port && Number(m[2]) > 0) pids.add(Number(m[2]));
  }
  return [...pids];
}
/** `ss -ltnpH` output -> the processes listening on port (ss names only your own processes without root). */
export function ssListeners(out: string, port: number): { pid: number; name: string }[] {
  const found = new Map<number, string>();
  for (const line of out.split('\n')) {
    const cols = line.trim().split(/\s+/);
    const local = cols[3] ?? '';
    if (Number(local.slice(local.lastIndexOf(':') + 1)) !== port) continue;
    for (const m of line.matchAll(/\("([^"]+)",pid=(\d+)/g)) found.set(Number(m[2]), m[1]);
  }
  return [...found].map(([pid, name]) => ({ pid, name }));
}
/** Linux: who listens on port, from ss, owned as /proc says. */
async function linuxListeners(port: number) {
  const out = (await run('ss', ['-ltnpH']).catch(() => ({ stdout: '' }))).stdout;
  const me = os.userInfo();
  return ssListeners(out, port).map((p) => {
    let mine = false;
    try { mine = fs.statSync(`/proc/${p.pid}`).uid === me.uid; } catch { /* gone */ }
    return { ...p, user: mine ? me.username : '' };
  });
}
/** Windows: who listens on port, from netstat, named and owned as tasklist says. */
async function winListeners(port: number) {
  const out = (await run('netstat', ['-ano'], { windowsHide: true }).catch(() => ({ stdout: '' }))).stdout;
  const list: { pid: number; name: string; user: string }[] = [];
  for (const pid of netstatPids(out, port)) {
    const row = (await run('tasklist', ['/V', '/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true }).catch(() => ({ stdout: '' }))).stdout;
    const cols = [...row.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    list.push({ pid, name: cols[0]?.replace(/\.exe$/i, '') || `pid ${pid}`, user: (cols[6] ?? '').split('\\').pop() ?? '' });
  }
  return list;
}

const copy = (text: string) => WIN || LINUX ? act('copy', { text }).then(() => {})
  : new Promise<void>((resolve) => { const p = spawn('pbcopy'); p.on('close', () => resolve()); p.stdin.end(text); });

export interface MacDeps { ask(question: string): Promise<boolean>; music(arg: MusicCmd): Promise<{ name: string; playing: boolean } | null> }

/** Runs it and says what happened, in a line. */
export async function runMac(c: MacCommand, deps: MacDeps): Promise<string> {
  switch (c.cmd) {
    case 'lock':
      if (WIN || LINUX) { await act('lock'); return 'Locked.'; }
      await act('key', { text: 'ctrl+cmd+q' });   // his hands helper holds Accessibility; osascript would need its own
      return 'Locked.';
    case 'screen_text': {
      const { text } = await readScreen();
      if (!text.trim()) return "I couldn't find any text on your screen.";
      await copy(text);
      return `Copied ${text.split('\n').length} lines from your screen.`;
    }
    case 'screen_qr': {
      const { codes } = await readScreen();
      if (!codes.length) return "I don't see a QR code on your screen.";
      await copy(codes[0]);
      return `Copied: ${codes[0].slice(0, 200)}${codes.length > 1 ? ` (and ${codes.length - 1} more)` : ''}`;
    }
    case 'sleep_display':
      if (WIN || LINUX) await act('display_off'); else await run('pmset', ['displaysleepnow']);
      return 'Display off.';
    case 'empty_trash':
      if (!(await deps.ask(WIN ? 'Empty the Recycle Bin? This can’t be undone.' : 'Empty the trash? This can’t be undone.'))) return WIN ? 'Left it alone.' : 'Left the trash alone.';
      if (WIN) { await ps('Clear-RecycleBin -Force -ErrorAction SilentlyContinue'); return 'Recycle Bin emptied.'; }
      if (LINUX) { await run('gio', ['trash', '--empty']); return 'Trash emptied.'; }
      await osa('tell application "Finder" to empty trash');
      return 'Trash emptied.';
    case 'eject': {
      if (WIN) return 'Use “Safely Remove Hardware” in the taskbar to eject on Windows.';
      if (LINUX) return 'Use the eject button next to the drive in Files to eject on Linux.';
      const { stdout } = await osa('tell application "Finder" to set d to every disk whose ejectable is true\nset n to count of d\ntell application "Finder" to eject d\nreturn n');
      return Number(stdout) ? `Ejected ${Number(stdout)} disk${Number(stdout) > 1 ? 's' : ''}.` : 'Nothing to eject.';
    }
    case 'dark': case 'light': case 'toggle_dark': {
      if (WIN) {
        let light = c.cmd === 'light';
        if (c.cmd === 'toggle_dark') {
          const q = (await run('reg', ['query', PERSONALIZE, '/v', 'AppsUseLightTheme'], { windowsHide: true }).catch(() => ({ stdout: '' }))).stdout;
          light = /0x0\b/.test(q);   // dark now: go light
        }
        for (const v of ['AppsUseLightTheme', 'SystemUsesLightTheme']) await run('reg', ['add', PERSONALIZE, '/v', v, '/t', 'REG_DWORD', '/d', light ? '1' : '0', '/f'], { windowsHide: true });
        return light ? 'Light mode.' : 'Dark mode.';
      }
      if (LINUX) {   // GNOME: the interface colour scheme (apps follow it)
        const KEY = ['org.gnome.desktop.interface', 'color-scheme'];
        let dark = c.cmd === 'dark';
        if (c.cmd === 'toggle_dark') dark = !/dark/.test((await run('gsettings', ['get', ...KEY]).catch(() => ({ stdout: '' }))).stdout);
        await run('gsettings', ['set', ...KEY, dark ? 'prefer-dark' : 'default']);
        return dark ? 'Dark mode.' : 'Light mode.';
      }
      const to = c.cmd === 'toggle_dark' ? 'not dark mode' : String(c.cmd === 'dark');
      await osa(`tell application "System Events" to tell appearance preferences to set dark mode to ${to}`);
      return c.cmd === 'light' ? 'Light mode.' : c.cmd === 'dark' ? 'Dark mode.' : 'Switched.';
    }
    case 'hide_icons': case 'show_icons':
      if (WIN) { await act('key', { text: 'super+d' }); return 'Showing the desktop. Press Win+D to go back.'; }
      if (LINUX) return 'GNOME has no desktop icons to hide unless an extension adds them.';
      await run('defaults', ['write', 'com.apple.finder', 'CreateDesktop', '-bool', String(c.cmd === 'show_icons')]);
      await run('killall', ['Finder']).catch(() => {});
      return c.cmd === 'hide_icons' ? 'Desktop icons hidden. Say "show desktop icons" to bring them back.' : 'Desktop icons are back.';
    case 'volume':
      if (LINUX) await run('wpctl', c.arg === 'mute' ? ['set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle'] : ['set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', c.arg === 'up' ? '10%+' : '10%-']);
      else if (WIN) await act('key', { text: c.arg === 'up' ? 'volumeup' : c.arg === 'down' ? 'volumedown' : 'volumemute', repeat: c.arg === 'mute' ? 1 : 5 });
      else if (c.arg === 'mute') await osa('set volume output muted not (output muted of (get volume settings))');
      else await osa(`set volume output volume ((output volume of (get volume settings)) ${c.arg === 'up' ? '+' : '-'} 10)`);
      return c.arg === 'up' ? 'Louder.' : c.arg === 'down' ? 'Quieter.' : 'Toggled mute.';
    case 'music': {
      const t = await deps.music(c.arg);
      if (!t && (WIN || LINUX)) return 'Sent the media key.';
      return t ? (c.arg === 'play' || c.arg === 'pause' || c.arg === 'playpause' ? `${t.playing ? 'Playing' : 'Paused'} ${t.name}.` : `Now: ${t.name}.`) : 'Nothing is playing in Spotify or Music.';
    }
    case 'port': {
      const l = await onPort(c.port);
      return l.length ? l.map((p) => `${p.name} (pid ${p.pid}) is on port ${c.port}`).join('; ') + '.' : `Nothing is listening on port ${c.port}.`;
    }
    case 'kill_port': {
      const me = os.userInfo().username, l = await onPort(c.port);
      if (!l.length) return `Nothing is listening on port ${c.port}.`;
      const mine = l.filter((p) => p.user === me && p.pid !== process.pid);   // never another user's process, never Bob
      if (!mine.length) return `${l[0].name} on port ${c.port} isn't yours to stop.`;
      if (!(await deps.ask(`Stop ${mine.map((p) => p.name).join(', ')} on port ${c.port}?`))) return 'Left it running.';
      for (const p of mine) {
        if (WIN) await run('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
        else try { process.kill(p.pid); } catch { /* already gone */ }
      }
      return `Stopped ${mine.map((p) => p.name).join(', ')}. Port ${c.port} is free.`;
    }
  }
}
