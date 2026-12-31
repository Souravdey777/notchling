import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type Anthropic from '@anthropic-ai/sdk';
import { check, decide, normKey, openTarget, typedAfter, type Target } from '../server/risk';

describe('risk check', () => {
  it('asks before clicking anything that sends, deletes or pays', () => {
    expect(check('press_element', { element: 3 }, { role: 'AXButton', name: 'Send' })).toMatchObject({ ask: 'Click "Send"?' });
    expect(check('left_click', { coordinate: [1, 2] }, { role: 'AXButton', name: 'Place order' })).toMatchObject({ ask: expect.any(String) });
    expect(check('left_click', {}, { role: 'AXButton', name: 'Move to Trash' })).toMatchObject({ ask: expect.any(String) });
    expect(check('press_element', { element: 1 }, { role: 'AXButton', name: 'Search' })).toEqual({ allow: true });
    expect(check('left_click', {}, { role: 'AXLink', name: 'Sender details' })).toEqual({ allow: true });   // whole words only
    expect(check('scroll', {}, undefined)).toEqual({ allow: true });
  });

  it('never types into password or code fields', () => {
    expect(check('type', { text: 'hunter2' }, { role: 'AXTextField', subrole: 'AXSecureTextField' })).toMatchObject({ refuse: expect.any(String) });
    expect(check('type_into', { element: 2, text: '123456' }, { role: 'AXTextField', name: 'Verification code' })).toMatchObject({ refuse: expect.any(String) });
    expect(check('type_into', { element: 2, text: 'Jev' }, { role: 'AXTextField', name: 'Search' })).toEqual({ allow: true });
  });

  it('judges keys: dangerous ones ask, Return goes to the quick check', () => {
    expect(normKey('super+BackSpace')).toBe('cmd+delete');
    expect(normKey('shift+Command+q')).toBe('cmd+shift+q');
    expect(normKey('KP_Enter')).toBe('return');
    // As the helper reads them: empty parts skipped, fn a modifier, the last key pressed.
    for (const k of ['Return+', '+Return', 'fn+Return', 'Return+fn', 'a+Return', 'enter+Return']) expect(normKey(k), k).toBe('return');
    expect(normKey('ctrl++j')).toBe('ctrl+j');
    expect(check('key', { text: 'KP_Enter' }, { name: 'Message' })).toEqual({ decide: 'press KP_Enter in "Message"' });
    expect(check('key', { text: 'super+q' })).toMatchObject({ ask: expect.stringContaining('quits') });
    expect(check('key', { text: 'cmd+BackSpace' })).toMatchObject({ ask: expect.stringContaining('Trash') });
    expect(check('key', { text: 'Return' }, { name: 'Message' })).toEqual({ decide: 'press Return in "Message"' });
    expect(check('key', { text: 'cmd+Return' })).toMatchObject({ decide: expect.any(String) });
    expect(check('key', { text: 'shift+Return' })).toEqual({ allow: true });
    expect(check('type', { text: 'hello\n' }, { name: 'Message' })).toMatchObject({ decide: expect.any(String) });
    expect(check('key', { text: 'cmd+t' })).toEqual({ allow: true });
    expect(check('key', { text: 'Return' }, { role: 'AXTextField', subrole: 'AXSearchField' })).toEqual({ allow: true });
    expect(check('key', { text: 'Return' }, { role: 'AXTextField', name: 'Search Mail' })).toEqual({ allow: true });
    expect(check('key', { text: 'cmd+Return' }, { name: 'Search' })).toMatchObject({ decide: expect.any(String) });
  });

  it('asks before Return runs what he typed in a terminal or code editor', () => {
    const term = { app: 'Terminal', appId: 'com.apple.Terminal', role: 'AXTextArea', name: 'shell' };
    const asks = (name: string, text: string, target: Target, typed = '') => 'ask' in check(name, { text }, target, typed);
    expect(check('key', { text: 'Return' }, term, 'rm -rf ~')).toEqual({ ask: 'Press Return in Terminal? I typed "rm -rf ~".' });
    // Every way to press it, including the ones that skip the quick check elsewhere.
    for (const k of ['KP_Enter', 'shift+Return', 'cmd+Return', 'ctrl+j', 'ctrl+m']) expect(asks('key', k, term, 'ls')).toBe(true);
    expect(asks('hold_key', 'Return', term, 'ls')).toBe(true);
    // A line break inside the text presses Return too, for what came before it.
    expect(check('type', { text: 'rf ~\necho' }, term, 'rm -')).toEqual({ ask: 'Press Return in Terminal? I typed "rm -rf ~".' });
    expect(asks('type', '\r', term, 'ls')).toBe(true);
    expect(asks('type_into', 'ls\n', term)).toBe(true);
    // Known by bundle id when the name is translated; a terminal that shares no accessibility info still counts.
    expect(asks('key', 'Return', { app: '终端', appId: 'com.apple.Terminal' }, 'ls')).toBe(true);
    expect(asks('key', 'Return', { app: 'Code', appId: 'com.microsoft.VSCode', role: 'AXTextArea' }, 'ls')).toBe(true);
    // The name can be the terminal's own text, so it can't pass for a search field.
    expect(asks('key', 'Return', { ...term, name: 'search results' }, 'ls')).toBe(true);
    // Never cut: the end, or the middle, is where a second command hides.
    const long = `echo ${'x'.repeat(250)}; rm -rf ~; echo ${'y'.repeat(300)}`;
    expect(check('key', { text: 'Return' }, term, long)).toEqual({ ask: `Press Return in Terminal? I typed "${long}".` });
  });

  it('leaves Return to the quick check, or alone, everywhere else', () => {
    const term = { app: 'Terminal', role: 'AXTextArea' };
    // Nothing typed: the line could still hold a recalled or pasted command.
    for (const [name, text] of [['key', 'Return'], ['type', '\n']]) expect(check(name, { text }, term)).toEqual({ ask: "Press Return in Terminal? I can't tell what is on the line." });
    expect(check('type', { text: 'ls' }, term)).toEqual({ allow: true });
    expect(check('key', { text: 'Tab' }, term, 'ls')).toEqual({ allow: true });
    // A one-line box in an editor (find, go to file), and text areas in other apps.
    expect(check('key', { text: 'Return' }, { app: 'Code', role: 'AXTextField', name: 'Search files' }, 'x')).toEqual({ allow: true });
    expect(check('key', { text: 'Return' }, { app: 'Notes', role: 'AXTextArea' }, 'x')).toMatchObject({ decide: expect.any(String) });
    expect(check('key', { text: 'shift+Return' }, { app: 'Slack', role: 'AXTextArea' }, 'x')).toEqual({ allow: true });
    expect(check('key', { text: 'Return' }, undefined, 'x')).toMatchObject({ decide: expect.any(String) });
  });

  it('knows what is typed and not yet run', () => {
    const term = { app: 'Terminal', role: 'AXTextArea' };
    const after = (typed: string, name: string, text: string, target: Target = term) => typedAfter(typed, name, { text }, target);
    expect(after(after('', 'type', 'rm '), 'type', '-rf ~')).toBe('rm -rf ~');   // over several calls
    expect(after('ls', 'type', ' -l\ncd x')).toBe('cd x');
    expect(after('ls', 'key', 'Return')).toBe('');
    expect(after('ls', 'key', 'ctrl+c')).toBe('');
    expect(typedAfter('ls ', 'press_element', {}, { ...term, role: 'AXMenuItem', name: 'Paste' })).toBe('ls [clicked Paste]');
    for (const n of ['middle_click', 'right_click', 'left_click_drag', 'left_mouse_up']) expect(typedAfter('ls ', n, {}, term), n).toBe('ls [clicked]');
    expect(typedAfter('ls', 'mouse_move', {}, term)).toBe('ls');
    expect(after('ls', 'key', 'ctrl+u')).toBe('ls[ctrl+u]');   // ctrl+y brings it back
    expect(after('rm -rf ~/Doc', 'key', 'Tab')).toBe('rm -rf ~/Doc[tab]');   // the shell completes it
    expect(typedAfter('ls', 'key', { text: 'Left', repeat: 3 }, term)).toBe('ls[left ×3]');
    expect(after('', 'key', 'Up')).toBe('[up]');
    expect(after('ls', 'left_click', '')).toBe('ls[clicked]');
    // What happens in another app says nothing about the line waiting in the terminal.
    expect(after('ls', 'type', 'hi', { app: 'Notes', role: 'AXTextArea' })).toBe('ls');
    expect(after('ls', 'key', 'Return', { app: 'Safari', role: 'AXTextField' })).toBe('ls');
  });

  it('asks when the quick check fails', async () => {
    const broken = { messages: { create: async () => { throw new Error('offline'); } } } as unknown as Anthropic;
    expect(await decide(() => broken, 'press Return', '', new AbortController().signal))
      .toEqual({ consequential: true, question: 'Go ahead and press Return?' });
  });
});

// These are the Mac's rules: its folders, .app bundles, executable bits and links. Windows has none of its own yet.
describe.skipIf(process.platform === 'win32')('opening things', () => {
  // A home folder of its own, so the test never depends on yours.
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'bob-open-')));
  const home = path.join(tmp, 'home');
  afterAll(() => { vi.restoreAllMocks(); fs.rmSync(tmp, { recursive: true }); });
  const put = (file: string, mode = 0o644) => { const f = path.join(tmp, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '', { mode }); return f; };
  beforeAll(() => {   // not in the describe body, which runs even when the tests are skipped
    vi.spyOn(os, 'homedir').mockReturnValue(home);
    for (const f of ['home/Documents/cv.pdf', 'home/Downloads/a b.pdf', 'home/Downloads/run.command', 'home/.ssh/config', 'home/Documents Old/x.pdf', 'else/x.pdf', 'else/x.command']) put(f);
    put('home/Downloads/setup', 0o755);
    put('home/Downloads/tool-1.2', 0o755);
    put('home/Downloads/usb.pdf', 0o755);   // everything on a USB stick looks executable
    fs.mkdirSync(path.join(home, 'Downloads/Evil.app'));
    fs.symlinkSync(path.join(tmp, 'else/x.command'), path.join(home, 'Documents/notes.pdf'));
    fs.symlinkSync(path.join(tmp, 'else'), path.join(home, 'Documents/link'));
    fs.symlinkSync(path.join(home, 'Documents/cv.pdf'), path.join(home, 'Documents/latest.pdf'));
  });
  const verdict = (target: string) => check('open', { target });

  it.each([
    'Safari', 'Google Chrome', 'Safari.app', 'Downloads', 'documents', 'https://example.com/setup.pkg', 'www.example.com/a.sh', 'mailto:ana@x.com',
    '~/Documents', '~/Documents/', '~/documents/cv.pdf', '"~/Downloads/a b.pdf"', '~/Downloads/usb.pdf', '~/Downloads/not-there.pdf', '~/', '~',
    '~/Documents/latest.pdf', '~/Downloads/../Documents/cv.pdf', '/Applications', '/Applications/Safari.app', '/System/Applications/Calculator.app/',
    pathToFileURL(path.join(home, 'Downloads/a b.pdf')).href,
  ])('opens %s without a question', (target) => expect(verdict(target)).toEqual({ allow: true }));

  it.each([
    '~/Downloads/run.command', '~/Downloads/RUN.COMMAND', '~/Downloads/run.command/', '~/Downloads/Evil.app', '~/Downloads/not-there.PKG', '~/Downloads/x.dmg', '~/Documents/x.sh',
    '~/Downloads/setup', '~/Downloads/tool-1.2', '~/Documents/notes.pdf', '~/Documents/link/x.command', '/tmp/x.terminal',
    pathToFileURL(path.join(home, 'Downloads/run.command')).href, 'FILE:///tmp/a%2Esh',
  ])('asks before %s, which can run something', (target) => expect(verdict(target)).toEqual({ ask: expect.stringMatching(/^Open .+\? It can run or install something\.$/) }));

  it.each([
    '~/.ssh/config', '~/Documents Old/x.pdf', '~/Downloads/../.ssh/config', '~/Documents/link/x.pdf', '/etc/hosts', '/', '/Applications/../etc/hosts', 'file:///etc/hosts',
    'file://server/share/x.pdf', '../x.pdf', 'Documents/../../x',
  ])('asks before %s, outside the usual folders', (target) => expect(verdict(target)).toEqual({ ask: expect.stringMatching(/^Open .+\? It's outside your usual folders\.$/) }));

  it('sees through other ways to name a program', () => {
    fs.writeFileSync(path.join(home, 'Downloads/a.out'), Buffer.from('cffaedfe07000001', 'hex'), { mode: 0o755 });
    fs.writeFileSync(path.join(home, 'Downloads/run.txt'), '#!/bin/sh\n', { mode: 0o755 });
    fs.writeFileSync(path.join(home, 'Documents/Report'), 'book\0\0\0\0mark\0\0\0\0');   // a Finder alias
    for (const f of ['a.out', 'run.txt']) expect(verdict(`~/Downloads/${f}`)).toEqual({ ask: `Open ~/Downloads/${f}? It can run or install something.` });
    expect(verdict('~/Documents/Report')).toEqual({ ask: "Open ~/Documents/Report? It's an alias, so it can open something else." });
    // The whole user disk is also under /System.
    expect(verdict('/System/Volumes/Data/Users/me/Downloads/Evil.app')).toMatchObject({ ask: expect.stringMatching(/can run/) });
  });

  it('asks about a file it cannot read', () => {
    const f = put('home/Documents/locked.pdf');
    const open = vi.spyOn(fs, 'openSync').mockImplementation(() => { throw Object.assign(new Error('no'), { code: 'EPERM' }); });
    fs.writeFileSync(f, 'x');
    expect(verdict('~/Documents/locked.pdf')).toEqual({ ask: "Open ~/Documents/locked.pdf? I can't read it to check what it is." });
    open.mockRestore();
  });

  it('names the file a link leads to, and reads each kind of target', () => {
    expect(verdict('~/Documents/notes.pdf')).toEqual({ ask: `Open ${tmp}/else/x.command? It can run or install something.` });
    expect(verdict('~/.ssh/config')).toMatchObject({ ask: expect.stringContaining('Open ~/.ssh/config?') });
    expect(openTarget('~/Documents/latest.pdf')).toEqual({ path: path.join(home, 'Documents/cv.pdf') });
    expect(openTarget('downloads')).toEqual({ path: path.join(home, 'Downloads') });
    expect(openTarget('www.example.com')).toEqual({ url: 'https://www.example.com' });
    expect(openTarget(' "Safari" ')).toEqual({ app: 'Safari' });
  });
});
