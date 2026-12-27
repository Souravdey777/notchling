import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs, no types
import { glyphs, menuItems, shortcut } from '../electron/menu.mjs';
import { diskFreeGb, memoryFree } from '../server/ambient';
import { QUIET_AFTER, Work } from '../server/awake';
import { STILL_BUSY } from '../server/agents';

const prefs = { sessions: true, meetings: true, music: true, water: true, bed: true, health: true, news: true, muted: true, speak: false, awake: true, provider: 'gemini' };
const base = { version: '0.0.3', listening: true, micMuted: false, visible: true, track: null, focusEnds: 0, prefs, perms: { microphone: true, accessibility: true, screen: false, camera: undefined } };
const calls: unknown[][] = [];
const a = new Proxy({}, { get: (_t, k) => (...args: unknown[]) => calls.push([k, ...args]) });
type Item = { label?: string; sublabel?: string; checked?: boolean; submenu?: Item[]; click?: () => void };
const find = (items: Item[], label: string): Item | undefined => {
  for (const i of items) { if (i.label?.startsWith(label)) return i; const s = i.submenu && find(i.submenu, label); if (s) return s; }
};

describe('menu', () => {
  it('shows the update and the song only when there is one', () => {
    expect(find(menuItems(base, a), 'Update')).toBeUndefined();
    expect(find(menuItems({ ...base, update: { version: '0.0.4', headline: 'x' } }, a), 'Update to v0.0.4')?.sublabel).toBe('x');
    expect(find(menuItems({ ...base, track: { name: 'Song', artist: 'Band', playing: false } }, a), 'Song · Band')?.submenu?.[0].label).toBe('Play');
  });
  it('merges every agent into one tick and names the brain', () => {
    const items = menuItems(base, a);
    expect(find(items, 'AI coding sessions')?.checked).toBe(true);
    expect(find(items, "Bob's brain: Gemini")).toBeDefined();
    expect(find(items, 'Sound effects')?.checked).toBe(false);   // muted
  });
  it('offers Sign out only while signed in to ChatGPT', () => {
    expect(find(menuItems(base, a), 'Sign out')).toBeUndefined();
    expect(find(menuItems(base, a), 'ChatGPT')?.sublabel).toMatch(/^Continue with ChatGPT/);
    const items = menuItems({ ...base, chatgpt: true }, a);
    expect(find(items, 'ChatGPT')?.sublabel).toMatch(/screenshots he takes go to OpenAI/);
    find(items, 'Sign out')!.click!();
    expect(calls.at(-1)![0]).toBe('signOut');
  });
  it("disables mic mute when this mic's level can't be set", () => {
    const row = find(menuItems({ ...base, micFixed: true }, a), 'Mute my mic') as Item & { enabled?: boolean };
    expect(row.enabled).toBe(false);
    expect(row.click).toBeUndefined();
  });
  it('counts only permissions it could check', () => {
    expect(find(menuItems(base, a), 'Permissions')?.sublabel).toBe('2 of 3 allowed');
  });
  it('shows the focus timer counting down', () => {
    const now = 1_000_000;
    expect(find(menuItems({ ...base, focusEnds: now + 12 * 60_000 }, a, now), 'Stop focus')?.sublabel).toBe('12 min left');
  });
  it('has no Demo mode (npm run demo does that)', () => {
    type Item = { label?: string; submenu?: Item[] };
    const labels = (items: Item[]): string[] => items.flatMap((i) => [i.label ?? '', ...labels(i.submenu ?? [])]);
    expect(labels(menuItems(base, a))).not.toContain('Demo mode');
  });
  it('offers a few shortcuts, and never binds one that is not on the list', () => {
    type Row = Item & { accelerator?: string; type?: string };
    const items = menuItems({ ...base, prefs: { ...prefs, talkKey: '', muteKey: 'Control+Shift+M' } }, a);
    expect((find(items, 'Bob is listening') as Row).accelerator).toBeUndefined();
    expect((find(items, 'Mute my mic') as Row).accelerator).toBe('Control+Shift+M');
    const rows = find(items, 'Shortcuts')!.submenu! as Row[];
    expect(rows.filter((r) => r.checked).map((r) => r.label)).toEqual(['Off', '⌃⇧M']);
    rows.find((r) => r.label === '⌥⇧Space')!.click!();
    expect(calls.at(-1)).toEqual(['shortcut', 'talkKey', 'Alt+Shift+Space']);
    expect(glyphs('CommandOrControl+Shift+Space')).toEqual(['⇧', '⌘', 'Space']);
    expect(shortcut({}, 'talkKey')).toBe('CommandOrControl+Shift+Space');
    expect(shortcut({ talkKey: 'Q' }, 'talkKey')).toBe('CommandOrControl+Shift+Space');   // would take Q from every app
  });
  it('shows Open at login only when installed, and says when macOS still has to allow it', () => {
    expect(find(menuItems(base, a), 'Open Bob at login')).toBeUndefined();
    const row = (status: string, openAtLogin: boolean) => find(menuItems({ ...base, login: { status, openAtLogin } }, a), 'Open Bob at login');
    expect(row('enabled', true)).toMatchObject({ checked: true, sublabel: undefined });
    expect(row('requires-approval', false)).toMatchObject({ checked: false, sublabel: 'Not allowed yet · click to allow' });
  });
  it('wires clicks to actions', () => {
    find(menuItems(base, a), 'Drink water')!.click!();
    expect(calls.at(-1)).toEqual(['toggle', 'water']);
  });
});

describe('alerts', () => {
  it('reads memory and disk', () => {
    expect(memoryFree('System-wide memory free percentage: 7%')).toBe(7);
    expect(memoryFree('')).toBe(100);
    expect(diskFreeGb('Filesystem 1024-blocks Used Available Capacity\n/dev/disk3s1 976490576 900000000 8388608 92% /')).toBe(8);
  });
});

describe('keep awake', () => {
  it('is busy while a session works, and lets go when it ends or goes quiet', () => {
    const w = new Work();
    w.note('s1', 'working', 0);
    expect(w.busy(1000)).toBe(true);
    w.note('s1', 'done', 2000);
    expect(w.busy(2000)).toBe(false);
    w.note('s2', 'working', 0);
    expect(w.busy(QUIET_AFTER + 1)).toBe(false);
    expect(STILL_BUSY).toBeLessThan(QUIET_AFTER);   // a busy agent re-reports before keep-awake forgets it
  });
});

import { listeners, macCommand } from '../server/mac';
describe('quick mac commands', () => {
  it('understands plain requests and leaves the rest to the model', () => {
    expect(macCommand('Lock the screen')).toEqual({ cmd: 'lock' });
    expect(macCommand('Hey Bob, turn on dark mode please')).toEqual({ cmd: 'dark' });
    expect(macCommand("What's on port 3000?")).toEqual({ cmd: 'port', port: 3000 });
    expect(macCommand('kill port 5173')).toEqual({ cmd: 'kill_port', port: 5173 });
    expect(macCommand('next song')).toEqual({ cmd: 'music', arg: 'next' });
    expect(macCommand('pause')).toEqual({ cmd: 'music', arg: 'pause' });   // never a toggle: "pause" can't start the music
    expect(macCommand('stop the music')).toEqual({ cmd: 'music', arg: 'pause' });
    expect(macCommand('Play the song')).toEqual({ cmd: 'music', arg: 'play' });
    expect(macCommand('stop')).toBeUndefined();   // may mean Bob, not the player
    expect(macCommand('empty the trash')).toEqual({ cmd: 'empty_trash' });
    expect(macCommand('Copy the text on screen')).toEqual({ cmd: 'screen_text' });
    expect(macCommand('read the QR code on screen')).toEqual({ cmd: 'screen_qr' });
    expect(macCommand('kill port 1')).toEqual({ cmd: 'kill_port', port: 1 });
    expect(macCommand('kill port 99999')).toBeUndefined();
    expect(macCommand('lock the screen and open mail')).toBeUndefined();
  });
  it('reads who is listening on a port', () => {
    expect(listeners('p123\ncnode\nLsourav\np9\ncpostgres\nL_postgres\n')).toEqual([
      { pid: 123, name: 'node', user: 'sourav' }, { pid: 9, name: 'postgres', user: '_postgres' }]);
  });
});

import { cwds, findAgents } from '../server/agents';
describe('other agents', () => {
  it('finds CLI agents but not apps or lookalikes', () => {
    const ps = [
      '  101  12.5 /opt/homebrew/bin/codex --model gpt-5',
      '  102   0.0 node /usr/local/bin/opencode',
      '  103   0.1 /Users/me/.local/bin/cursor-agent',
      '  104   3.0 /Applications/Codex.app/Contents/MacOS/Codex',
      '  105   0.0 vim codex-notes.md',
      '  106   0.0 copilot',
    ].join('\n');
    expect(findAgents(ps).map((a) => [a.agent, a.pid])).toEqual([['Codex', 101], ['OpenCode', 102], ['Cursor', 103], ['Copilot', 106]]);
  });
  it('reads working folders', () => {
    expect(cwds('p101\nfcwd\nn/Users/me/app\np103\nfcwd\nn/Users/me/site\n')).toEqual(new Map([[101, '/Users/me/app'], [103, '/Users/me/site']]));
  });
});
