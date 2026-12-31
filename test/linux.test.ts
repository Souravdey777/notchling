// The Linux pieces that are plain logic, run on any OS: who listens on a port (ss), apps from .desktop files,
// where claude is, and the hands helper's syntax. The portals themselves need a real GNOME session.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ssListeners } from '../server/mac';
import { desktopApps, pickApp } from '../server/hands';
import { linuxClaude } from '../server/cli';
import { check, pastes } from '../server/risk';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bob-linux-'));
afterEach(() => vi.restoreAllMocks());

describe('linux', () => {
  it('reads who listens on a port from ss', () => {
    const out = [
      'LISTEN 0      511          0.0.0.0:3000       0.0.0.0:*    users:(("node",pid=4242,fd=21))',
      'LISTEN 0      511             [::]:3000          [::]:*    users:(("node",pid=4242,fd=22))',
      'LISTEN 0      4096       127.0.0.1:631        0.0.0.0:*',
      'LISTEN 0      128        127.0.0.1:30001      0.0.0.0:*    users:(("python3",pid=7,fd=3))',
    ].join('\n');
    expect(ssListeners(out, 3000)).toEqual([{ pid: 4242, name: 'node' }]);
    expect(ssListeners(out, 631)).toEqual([]);     // another user's: ss shows no process
    expect(ssListeners(out, 300)).toEqual([]);     // not a prefix match
  });

  it('finds apps from their .desktop files, leaving hidden ones out', () => {
    const home = tmp();
    const dir = path.join(home, '.local/share/applications');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'com.brave.Browser.desktop'), '[Desktop Entry]\nType=Application\nName=Brave Web Browser\nExec=brave %U\n\n[Desktop Action new-window]\nName=New Window\n');
    fs.writeFileSync(path.join(dir, 'hidden.desktop'), '[Desktop Entry]\nType=Application\nName=Secret Helper\nNoDisplay=true\n');
    fs.writeFileSync(path.join(dir, 'link.desktop'), '[Desktop Entry]\nType=Link\nName=A Link\n');
    vi.spyOn(os, 'homedir').mockReturnValue(home);
    const apps = desktopApps();
    expect(apps.get('Brave Web Browser')).toBe(path.join(dir, 'com.brave.Browser.desktop'));
    expect(apps.has('New Window')).toBe(false);    // an action, not the app
    expect(apps.has('Secret Helper')).toBe(false);
    expect(apps.has('A Link')).toBe(false);
    expect(pickApp('brave', apps)).toBe(path.join(dir, 'com.brave.Browser.desktop'));
  });

  it('finds claude where its installer, npm or nvm put it', () => {
    const home = tmp();
    expect(linuxClaude({ PATH: '' }, home)).toBe('claude');
    const nvm = path.join(home, '.nvm/versions/node/v24.1.0/bin');
    fs.mkdirSync(nvm, { recursive: true });
    fs.writeFileSync(path.join(nvm, 'claude'), '');
    expect(linuxClaude({ PATH: '' }, home)).toBe(path.join(nvm, 'claude'));
    const local = path.join(home, '.local/bin');
    fs.mkdirSync(local, { recursive: true });
    fs.writeFileSync(path.join(local, 'claude'), '');
    expect(linuxClaude({ PATH: '' }, home)).toBe(path.join(local, 'claude'));   // the native installer first
    const onPath = tmp();
    fs.writeFileSync(path.join(onPath, 'claude'), '');
    expect(linuxClaude({ PATH: onPath }, home)).toBe(path.join(onPath, 'claude'));
  });

  it.runIf(process.platform === 'linux')('asks before a command runs in a terminal or the Run a Command box', () => {
    const term = { app: 'Some Terminal App', appId: 'sometty (terminal)', role: 'AXTextArea' };
    expect(check('key', { text: 'cmd+m' }, term, 'rm x')).toMatchObject({ ask: expect.stringContaining('"rm x"') });
    expect(check('key', { text: 'Return' }, { app: 'ptyxis', role: 'AXTextArea' }, 'rm x')).toHaveProperty('ask');
    expect(check('key', { text: 'Return' }, { app: 'gnome-shell', appId: 'gnome-shell', role: 'AXTextField' }, 'rm x')).toHaveProperty('ask');
    expect(check('key', { text: 'shift+Delete' }, { app: 'Files' })).toHaveProperty('ask');
    expect(pastes('key', { text: 'shift+Insert' }, term)).toBe('clip');
    expect(pastes('right_click', {}, term)).toBeUndefined();   // a menu, not a paste
  });

  it('the hands helper is valid Python', () => {
    let py = '';
    for (const exe of ['python3', 'python', 'py']) { try { execFileSync(exe, ['--version'], { stdio: 'ignore' }); py = exe; break; } catch { /* next */ } }
    if (!py) return;   // no Python on this machine
    const src = path.join(import.meta.dirname, '../native/hands-linux.py');
    execFileSync(py, ['-c', 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())', src]);
  });
});
