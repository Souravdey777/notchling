import { beforeEach, expect, it, vi } from 'vitest';
import { runMac } from '../server/mac';

// Nothing here may touch the real Mac: execFile only records, and `disks` is what Finder says it can eject.
const mac = vi.hoisted(() => ({ ran: [] as string[], disks: '' }));
vi.mock('node:child_process', async (real) => ({
  ...(await real<typeof import('node:child_process')>()),
  execFile: (cmd: string, args: string[], done: (e: null, out: { stdout: string }) => void) => {
    mac.ran.push([cmd, ...args].join(' '));
    done(null, { stdout: args.join(' ').includes('get disks') ? `${mac.disks}\n` : '' });
  },
}));

const asked: string[] = [];
const deps = (ok: boolean, meanwhile = () => {}) => ({ ask: async (q: string) => { asked.push(q); meanwhile(); return ok; }, music: async () => null });
const acted = () => mac.ran.filter((r) => /to eject \(|^killall|^defaults/.test(r));
beforeEach(() => { mac.ran.length = asked.length = 0; mac.disks = ''; });

it('asks before restarting Finder for the desktop icons', async () => {
  for (const cmd of ['hide_icons', 'show_icons'] as const) {
    expect(await runMac({ cmd }, deps(false))).toBe('Left your desktop as it was.');
    expect(acted()).toEqual([]);
  }
  expect(asked[0]).toMatch(/^Hide desktop icons\? This restarts Finder/);
  await runMac({ cmd: 'hide_icons' }, deps(true));
  expect(acted()).toEqual(['defaults write com.apple.finder CreateDesktop -bool false', 'killall Finder']);
});

it('names the disks and asks before ejecting them', async () => {
  expect(await runMac({ cmd: 'eject' }, deps(true))).toBe('Nothing to eject.');
  expect(asked).toEqual([]);
  mac.disks = 'Backup, USB';
  expect(await runMac({ cmd: 'eject' }, deps(false))).toBe('Left them connected.');
  expect(asked).toEqual(['Eject Backup, USB?']);
  // One plugged in while you decide is not one you said yes to.
  expect(await runMac({ cmd: 'eject' }, deps(true, () => { mac.disks = 'Backup, USB, Camera'; }))).toMatch(/disks changed/);
  expect(acted()).toEqual([]);
  expect(await runMac({ cmd: 'eject' }, deps(true))).toBe('Ejected Backup, USB, Camera.');
  expect(acted()).toHaveLength(1);
});
