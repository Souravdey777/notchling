import { describe, expect, it } from 'vitest';
import { activate, appIcon, BUNDLE_ID, byRecent, closeTab, hideApp, noteFront, siteOf, switchTab } from '../server/apps';

describe('apps', () => {
  it('passes on only the site of a tab, never the rest of its address', () => {
    expect(siteOf('https://mail.google.com/mail/u/0/#inbox')).toBe('mail.google.com');
    expect(siteOf('https://www.github.com/a/b?token=secret')).toBe('github.com');
    expect(siteOf('file:///Users/me/secret.pdf')).toBe('');
    expect(siteOf('not a url')).toBe('');
  });
  it('lets only well-formed bundle ids reach a script', async () => {
    expect(BUNDLE_ID.test('com.google.Chrome')).toBe(true);
    expect(BUNDLE_ID.test('com.apple.Safari')).toBe(true);
    for (const bad of ['', 'Chrome', 'com.x"; do shell script "rm', 'com..x', 'a.b c', '-eFOO.bar', '-l.x']) expect(BUNDLE_ID.test(bad)).toBe(false);
    expect(await appIcon('-eFOO.bar')).toBeNull();
    expect(await activate('x"); evil')).toBe(false);
    expect(await appIcon('../../etc')).toBeNull();
  });
  it('switches tabs only in known browsers, by a sane tab number', async () => {
    expect(await switchTab('com.apple.Terminal', 1)).toBe(false);
    expect(await switchTab('com.google.Chrome', 0)).toBe(false);
    expect(await switchTab('com.google.Chrome', 1.5)).toBe(false);
    expect(await closeTab('com.apple.Terminal', 1)).toBe(false);
    expect(await closeTab('com.google.Chrome', -1)).toBe(false);
    expect(await hideApp('-eFOO.bar')).toBe(false);
  });
});

describe('recent apps', () => {
  it('puts the front app first, then the most recently used, then the rest as opened', () => {
    noteFront('com.a.one'); noteFront('com.a.three'); noteFront('com.a.two');   // two is the latest
    const apps = ['com.a.one', 'com.a.two', 'com.a.three', 'com.a.four', 'com.a.five'].map((id) => ({ id }));
    expect(byRecent(apps, 'com.a.five').map((a) => a.id)).toEqual(['com.a.five', 'com.a.two', 'com.a.three', 'com.a.one', 'com.a.four']);
  });
});
