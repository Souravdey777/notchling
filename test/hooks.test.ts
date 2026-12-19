import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EVENTS, addHooks, hookCommand, removeHooks, type Settings } from '../scripts/hooks';

const existing: Settings = {
  model: 'opus',
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude' }] }] },
};

describe('settings merge', () => {
  it('adds one async hook per event and keeps existing hooks and settings', () => {
    const s = addHooks(existing);
    expect(s.model).toBe('opus');
    expect(Object.keys(s.hooks!).sort()).toEqual([...EVENTS].sort());
    expect(s.hooks!.PreToolUse).toEqual([
      existing.hooks!.PreToolUse[0],
      { matcher: '*', hooks: [{ type: 'command', command: hookCommand(4848), async: true }] },
    ]);
    expect(s.hooks!.Stop).toEqual([{ hooks: [{ type: 'command', command: hookCommand(4848), async: true }] }]);
  });

  it('is idempotent and uninstall restores the original', () => {
    const twice = addHooks(addHooks(existing));
    expect(twice).toEqual(addHooks(existing));
    expect(removeHooks(twice)).toEqual(existing);
    expect(removeHooks(addHooks({}))).toEqual({});
  });

  it('leaves a foreign hook that shares a group with ours', () => {
    const s = addHooks({});
    s.hooks!.Stop[0].hooks.push({ type: 'command', command: 'say done' });
    expect(removeHooks(s).hooks).toEqual({ Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] });
  });
});

describe('cli', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-'));
  const file = path.join(home, '.claude', 'settings.json');
  // USERPROFILE too: on Windows os.homedir() reads it, not HOME, so HOME alone would write the real file.
  const cli = (cmd: string) =>
    execFileSync('node', ['scripts/cli.ts', cmd], { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' });

  it('backs up, installs, reinstalls as a no-op and uninstalls (temp HOME, never the real file)', () => {
    fs.mkdirSync(path.dirname(file));
    const original = JSON.stringify(existing, null, 2) + '\n';
    fs.writeFileSync(file, original);

    expect(cli('install')).toContain('backup:');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(addHooks(existing));
    expect(cli('install')).toContain('nothing to change');
    cli('uninstall');
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
    const backups = fs.readdirSync(path.dirname(file)).filter((f) => f.startsWith('settings.json.bak-'));
    expect(backups.length).toBe(2);
    expect(fs.readFileSync(path.join(path.dirname(file), backups[0]), 'utf8')).toBe(original);
  });
});
