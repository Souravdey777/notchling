// Call detection from the mic watcher's output: a fake watcher prints which apps use the mic.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const watcher = { out: new EventEmitter() as EventEmitter, proc: null as (EventEmitter & { kill(): void; stdout: EventEmitter }) | null };
vi.mock('node:child_process', () => ({
  // Every helper command (pgrep, osascript) answers nothing: no Zoom meeting process, no mic level.
  execFile: (_c: string, _a: string[], _o: unknown, cb: (e: Error | null, out: string) => void) => cb(null, ''),
  spawn: () => {
    const p = Object.assign(new EventEmitter(), { stdout: watcher.out, kill() {} });
    watcher.proc = p;
    return p;
  },
}));
vi.mock('node:fs', async (orig) => {
  const real = (await orig()) as typeof import('node:fs');
  const fake = { ...real, existsSync: () => true, statSync: () => ({ mtimeMs: 1 }), mkdirSync: () => undefined };
  return { ...fake, default: fake };
});
const tmp = vi.hoisted(() => `${process.env.TMPDIR ?? '/tmp'}/bob-calls-test-${process.pid}`);
vi.mock('node:os', async (orig) => {
  const real = (await orig()) as typeof import('node:os');
  const fake = { ...real, tmpdir: () => tmp };   // the saved call goes to a test folder, never Bob's own file
  return { ...fake, default: fake };
});
vi.mock('../server/apps.ts', () => ({ activate: async () => true }));

const say = (users: string[]) => watcher.out.emit('data', Buffer.from(`${JSON.stringify(users)}\n`));
const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };

describe.runIf(process.platform === 'darwin')('call detection', () => {
  let cards: ({ title: string; player?: string } | null)[];
  let started: number, ended: number;
  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date('2026-12-19T12:00:00Z') });
    watcher.out = new EventEmitter();
    cards = []; started = 0; ended = 0;
    const { startCalls } = await import('../server/calls.ts');
    startCalls({ send: (c) => cards.push(c as never), browsers: () => false, agenda: () => [], started: () => started++, ended: () => ended++ });
    await tick(0);
  });
  afterEach(() => { vi.useRealTimers(); vi.resetModules(); });

  it('a WhatsApp call shows after 8 s on the mic, even with a dictation app holding it open', async () => {
    say(['com.dictation.app']);
    await tick(1_000);
    say(['com.dictation.app', 'net.whatsapp.WhatsApp']);
    await tick(4_000);
    expect(cards.filter(Boolean)).toHaveLength(0);          // a voice note isn't a call yet
    await tick(6_000);
    expect(cards.at(-1)).toMatchObject({ kind: 'call', title: 'WhatsApp', player: 'net.whatsapp.WhatsApp' });
    expect(started).toBe(1);
  });

  it('ends 2 s after WhatsApp lets go of the mic, not before, and not a tick later', async () => {
    say(['net.whatsapp.WhatsApp']);
    await tick(10_000);
    expect(cards.at(-1)).toMatchObject({ title: 'WhatsApp' });
    say(['com.dictation.app']);
    await tick(1_500);
    expect(cards.at(-1)).not.toBeNull();
    await tick(700);   // 2.2 s: over (not waiting for the next 3 s tick)
    expect(cards.at(-1)).toBeNull();
    expect(ended).toBe(1);
  });

  it('a WhatsApp call shows right at 8 s, not at the next tick', async () => {
    say(['net.whatsapp.WhatsApp']);
    await tick(8_200);
    expect(cards.at(-1)).toMatchObject({ title: 'WhatsApp' });
  });

  it("Bob's own listening and other apps never make a call", async () => {
    say(['com.github.Electron', 'com.dictation.app']);
    await tick(20_000);
    expect(cards.filter(Boolean)).toHaveLength(0);
  });

  it('FaceTime and iPhone calls show at once (no voice notes to wait out)', async () => {
    say(['com.apple.avconferenced']);
    await tick(200);
    expect(cards.at(-1)).toMatchObject({ title: 'FaceTime' });
  });
  it("a restart mid-call keeps the call's timer (the start is carried over)", async () => {
    const real = await vi.importActual<typeof import('node:fs')>('node:fs');
    real.mkdirSync(tmp, { recursive: true });
    const start = Date.now() - 118_000;   // the call has been on for 1:58
    real.writeFileSync(`${tmp}/bob-notchling-call.json`, JSON.stringify({ app: 'com.apple.FaceTime', at: start, seen: Date.now() - 3_000, savedLevel: 60, mutedByBob: false }));
    vi.resetModules();
    const { startCalls } = await import('../server/calls.ts');
    const got: ({ at?: number } | null)[] = [];
    startCalls({ send: (c) => got.push(c as never), browsers: () => false, agenda: () => [] });
    await tick(0);   // the watcher starts (after its build check)
    await tick(3_100);   // a tick before the watcher speaks: the carried call isn't ended
    say(['com.apple.avconferenced']);
    await tick(200);
    expect(got.at(-1)).toMatchObject({ title: 'FaceTime', at: start });
    real.rmSync(tmp, { recursive: true, force: true });
  });

  it('a mute Bob put on before a restart is given back when no call is found', async () => {
    const real = await vi.importActual<typeof import('node:fs')>('node:fs');
    real.mkdirSync(tmp, { recursive: true });
    real.writeFileSync(`${tmp}/bob-notchling-call.json`, JSON.stringify({ app: 'com.apple.FaceTime', at: 1, seen: Date.now(), savedLevel: 60, mutedByBob: true }));
    vi.resetModules();
    const cp = await import('node:child_process');
    const spy = vi.spyOn(cp, 'execFile');
    const { startCalls } = await import('../server/calls.ts');
    startCalls({ send: () => {}, browsers: () => false, agenda: () => [] });
    await tick(0);   // the watcher starts (after its build check)
    say([]);
    await tick(200);
    expect(spy.mock.calls.some((c) => JSON.stringify(c[1]).includes('set volume input volume 60'))).toBe(true);
    expect(real.existsSync(`${tmp}/bob-notchling-call.json`)).toBe(false);
    real.rmSync(tmp, { recursive: true, force: true });
  });
  it('a muted Teams call carried over a restart stays on, keeps its timer and stays muted', async () => {
    const real = await vi.importActual<typeof import('node:fs')>('node:fs');
    real.mkdirSync(tmp, { recursive: true });
    const start = Date.now() - 300_000;
    real.writeFileSync(`${tmp}/bob-notchling-call.json`, JSON.stringify({ app: 'com.microsoft.teams2', at: start, seen: Date.now() - 2_000, savedLevel: 60, mutedByBob: true }));
    vi.resetModules();
    const cp = await import('node:child_process');
    const spy = vi.spyOn(cp, 'execFile');
    const { startCalls } = await import('../server/calls.ts');
    const got: ({ at?: number } | null)[] = [];
    startCalls({ send: (c) => got.push(c as never), browsers: () => false, agenda: () => [] });
    await tick(0);   // the watcher starts (after its build check)
    say(['com.microsoft.teams2']);
    await tick(20_000);   // well past the 8 s voice-note wait and several 3 s checks
    expect(got.at(-1)).toMatchObject({ title: 'Microsoft Teams', at: start });
    expect(got.includes(null)).toBe(false);
    expect(spy.mock.calls.some((c) => JSON.stringify(c[1]).includes('set volume input volume 60'))).toBe(false);   // not unmuted mid-call
    real.rmSync(tmp, { recursive: true, force: true });
  });
  it('a crashed mic watcher that never speaks again: the call ends within about 10 s', async () => {
    say(['com.apple.avconferenced']);
    await tick(200);
    expect(cards.at(-1)).toMatchObject({ title: 'FaceTime' });
    for (let i = 0; i < 6; i++) { watcher.proc!.emit('exit'); await tick(3_100); }   // dies, respawns silently, dies...
    expect(cards.at(-1)).toBeNull();
  });

  it('a carried call is not a new call: the music is not paused again', async () => {
    const real = await vi.importActual<typeof import('node:fs')>('node:fs');
    real.mkdirSync(tmp, { recursive: true });
    real.writeFileSync(`${tmp}/bob-notchling-call.json`, JSON.stringify({ app: 'com.apple.FaceTime', at: Date.now() - 60_000, seen: Date.now(), savedLevel: 60, mutedByBob: false }));
    vi.resetModules();
    const { startCalls } = await import('../server/calls.ts');
    let began = 0;
    startCalls({ send: () => {}, browsers: () => false, agenda: () => [], started: () => began++ });
    await tick(0);   // the watcher starts (after its build check)
    say(['com.apple.avconferenced']);
    await tick(300);
    expect(began).toBe(0);
    real.rmSync(tmp, { recursive: true, force: true });
  });
  it('an old mute given back once is never given back again on a later call', async () => {
    const real = await vi.importActual<typeof import('node:fs')>('node:fs');
    real.mkdirSync(tmp, { recursive: true });
    real.writeFileSync(`${tmp}/bob-notchling-call.json`, JSON.stringify({ app: 'com.apple.FaceTime', at: 1, seen: Date.now(), savedLevel: 60, mutedByBob: true }));
    vi.resetModules();
    const cp = await import('node:child_process');
    const spy = vi.spyOn(cp, 'execFile');
    const { startCalls } = await import('../server/calls.ts');
    startCalls({ send: () => {}, browsers: () => false, agenda: () => [] });
    await tick(0);   // the watcher starts (after its build check)
    say([]);
    await tick(200);   // no call: the mic is given back (once)
    say(['com.apple.avconferenced']);
    await tick(300);   // a new call later: the mic is left as you set it
    expect(spy.mock.calls.filter((c) => JSON.stringify(c[1]).includes('set volume input volume 60'))).toHaveLength(1);
    real.rmSync(tmp, { recursive: true, force: true });
  });
});
