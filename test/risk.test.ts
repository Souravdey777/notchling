import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { check, decide, normKey } from '../server/risk';
import { provider, setProvider } from '../server/llm';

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

  it('asks when the quick check fails', async ({ onTestFinished }) => {
    const previous = provider();
    onTestFinished(() => { setProvider(previous); });
    setProvider('claude'); // Use the mock below even if ~/.bob/.env selects a cloud deployment.
    const broken = { messages: { create: async () => { throw new Error('offline'); } } } as unknown as Anthropic;
    expect(await decide(() => broken, 'press Return', '', new AbortController().signal))
      .toEqual({ consequential: true, question: 'Go ahead and press Return?' });
  });
});
