import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { check, decide, normKey, typedAfter, type Target } from '../server/risk';

describe('risk check', () => {
  it('asks before clicking anything that sends, deletes or pays', () => {
    expect(check('press_element', { element: 3 }, { role: 'AXButton', name: 'Send' })).toEqual({ ask: 'Click "Send"?' });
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
    // Long text is cut in the middle, and says so: the end is where a second command hides.
    expect(check('key', { text: 'Return' }, term, `echo ${'x'.repeat(250)}; rm -rf ~`))
      .toEqual({ ask: expect.stringMatching(/^Press Return in Terminal\? I typed "echo x+ … x+; rm -rf ~" \(265 characters\)\.$/) });
  });

  it('leaves Return to the quick check, or alone, everywhere else', () => {
    const term = { app: 'Terminal', role: 'AXTextArea' };
    for (const typed of ['', '  ']) expect(check('key', { text: 'Return' }, term, typed)).toMatchObject({ decide: expect.any(String) });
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
    expect(after('ls', 'key', 'ctrl+u')).toBe('ls');   // ctrl+y brings it back
    expect(after('ls', 'key', 'Left')).toBe('ls');
    expect(after('ls', 'left_click', '')).toBe('ls');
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
