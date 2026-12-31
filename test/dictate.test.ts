import { describe, expect, it } from 'vitest';
import { styleFor, tidy } from '../server/dictate';

describe('dictation style', () => {
  it('writes for the app in front', () => {
    expect(styleFor('Mail')).toMatch(/^an email/);
    expect(styleFor('Slack')).toMatch(/^a chat message/);
    expect(styleFor('Claude')).toMatch(/^a prompt/);
    expect(styleFor('TextEdit')).toMatch(/^plain/);
  });

  it('writes notes for notes and docs apps', () => {
    for (const app of ['Notes', 'Notion', 'Obsidian', 'Bear', 'Craft', 'Pages', 'Microsoft Word']) expect(styleFor(app)).toMatch(/^notes/);
    // Bob pastes plain text, and these three don't turn Markdown into formatting.
    for (const app of ['Notes', 'Pages', 'Microsoft Word']) expect(styleFor(app)).toMatch(/never Markdown/);
    for (const app of ['Notion', 'Obsidian', 'Bear', 'Craft']) expect(styleFor(app)).toMatch(/^notes: Markdown/);
    expect(styleFor('WordPress')).not.toMatch(/^notes/);
  });

  it('types nothing for silence, without asking the model', async () => {
    for (const heard of ['', '  ', '[BLANK_AUDIO]', ' you', '(music)']) expect(await tidy(heard, 'Claude')).toBe('');
  });
});
