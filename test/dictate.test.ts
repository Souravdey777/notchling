import { describe, expect, it } from 'vitest';
import { spaced, styleFor, tidy } from '../server/dictate';

describe('dictation style', () => {
  it('writes for the app in front', () => {
    expect(styleFor({ app: 'Mail' })).toMatch(/^an email/);
    expect(styleFor({ app: 'Slack' })).toMatch(/^a chat message/);
    expect(styleFor({ app: 'Claude' })).toMatch(/^a prompt/);
    expect(styleFor({ app: 'TextEdit' })).toMatch(/^plain/);
  });

  it('writes notes for notes and docs apps', () => {
    for (const app of ['Notes', 'Notion', 'Obsidian', 'Bear', 'Craft', 'Pages', 'Microsoft Word']) expect(styleFor({ app })).toMatch(/^notes/);
    // Bob pastes plain text, and these three don't turn Markdown into formatting.
    for (const app of ['Notes', 'Pages', 'Microsoft Word']) expect(styleFor({ app })).toMatch(/never Markdown/);
    for (const app of ['Notion', 'Obsidian', 'Bear', 'Craft']) expect(styleFor({ app })).toMatch(/^notes: Markdown/);
    expect(styleFor({ app: 'WordPress' })).not.toMatch(/^notes/);
  });

  it('knows a website from the browser it is in', () => {
    const chrome = (site: string, line = false) => styleFor({ app: 'Google Chrome', site, line });
    for (const s of ['mail.google.com', 'outlook.office.com', 'outlook.live.com', 'outlook.cloud.microsoft']) expect(chrome(s), s).toMatch(/^an email/);
    for (const s of ['app.slack.com', 'web.whatsapp.com', 'discord.com']) expect(chrome(s), s).toMatch(/^a chat message/);
    for (const s of ['chatgpt.com', 'claude.ai', 'gemini.google.com']) expect(chrome(s), s).toMatch(/^a prompt/);
    expect(chrome('www.notion.so')).toMatch(/^notes: Markdown/);
    expect(chrome('docs.google.com')).toMatch(/never Markdown/);
    expect(chrome('github.com')).toMatch(/^a comment/);
    // Looks like one, isn't.
    for (const s of ['mail.google.com.evil.example', 'notgithub.com', 'example.com', '']) expect(chrome(s), s).toMatch(/^plain/);
  });

  it("falls back to the tab's title, only in a browser that doesn't share its page", () => {
    const tab = (title: string, app = 'Dia', site?: string) => styleFor({ app, title, site });
    expect(tab('Inbox (3) - sam@example.com - Gmail')).toMatch(/^an email/);
    expect(tab('Inbox - Gmail - Google Chrome', 'Google Chrome')).toMatch(/^an email/);
    expect(tab('ChatGPT')).toMatch(/^a prompt/);
    expect(tab('general - Acme - Slack')).toMatch(/^a chat message/);
    expect(tab('Fix login by sam · Pull Request #4 · acme/web · GitHub')).toMatch(/^a comment/);
    expect(tab('How to use Gmail filters')).toMatch(/^plain/);
    expect(tab('ChatGPT', 'TextEdit')).toMatch(/^plain/);
    expect(tab('ChatGPT', 'Safari', 'example.com')).toMatch(/^plain/);   // the real address wins
  });

  it('keeps a subject or a search to one line, but not a chat box', () => {
    expect(styleFor({ app: 'Mail', line: true })).toMatch(/^one short line/);
    expect(styleFor({ app: 'Safari', line: true })).toMatch(/^one short line/);
    expect(styleFor({ app: 'Messages', line: true })).toMatch(/^a chat message/);
    expect(styleFor({ app: 'Safari', site: 'chatgpt.com', line: true })).toMatch(/^a prompt/);
  });

  it('types nothing for silence, without asking the model', async () => {
    for (const heard of ['', '  ', '[BLANK_AUDIO]', ' you', '(music)']) expect(await tidy(heard, { app: 'Claude' })).toBe('');
  });
});

it('puts a space between two dictations, and only where one belongs', () => {
  expect(spaced('Please bring it.', '.')).toBe(' Please bring it.');
  expect(spaced('and more', 'd')).toBe(' and more');
  for (const before of ['', ' ', '\n', '(', '/', '@', undefined]) expect(spaced('Hello', before)).toBe('Hello');
  expect(spaced(', then', 'd')).toBe(', then');
  expect(spaced('明日', '。')).toBe('明日');
  expect(spaced('世界', '好')).toBe('世界');
});
