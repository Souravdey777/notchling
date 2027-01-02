import { describe, expect, it } from 'vitest';
import { closing, describeNow } from '../server/brain';

describe('describeNow', () => {
  const at = new Date('2026-10-30T15:00:00');
  const min = 60_000;

  it('lists the last three sessions active in the past 30 min, with how long ago', () => {
    const note = describeNow([
      { project: 'old', activity: 'reading a.ts', at: at.getTime() - 45 * min },
      { project: 'api', activity: 'running npm test', at: at.getTime() - 20 * min },
      { project: 'web', activity: 'editing Header.tsx', at: at.getTime() - 5 * min },
      { activity: '', at: at.getTime() },
    ], 'idle', at);
    expect(note).not.toContain('old');
    expect(note).toContain('Claude Code in api: running npm test (20 min ago)');
    expect(note).toContain('Claude Code in web: editing Header.tsx (5 min ago)');
    expect(note).toContain('Claude Code in a project: working (just now)');
  });

  it('says when nothing is going on, and names the mood', () => {
    const note = describeNow([], 'away', at);
    expect(note).toContain('No Claude Code activity in the last 30 minutes.');
    expect(note).toContain('away from the keyboard');
    expect(describeNow([], 'idle', at)).not.toContain('Right now');
  });
});

it('ends with his hands\' own words only for one finished task that wasn\'t a question', () => {
  const out = (o: object, is_error = false) => [{ type: 'tool_result' as const, tool_use_id: 'a', content: JSON.stringify(o), is_error }];
  const hands = [{ name: 'use_computer' }], done = { state: 'done', ending: 'I wrote the note.', actions: ['Typing “hello”'] };
  expect(closing('write a note saying hello', hands, out(done))).toBe('I wrote the note.');
  expect(closing('write a note, and what is 2+2?', hands, out(done))).toBe('');
  expect(closing('open Mail and tell me who wrote', hands, out(done))).toBe('');
  expect(closing('write a note', hands, out({ ...done, state: 'stopped' }))).toBe('');
  expect(closing('write a note', hands, out({ ...done, ending: undefined }))).toBe('');
  expect(closing('write a note', hands, out({ ...done, actions: [] }))).toBe('');   // says so, did nothing
  expect(closing('write a note', hands, out(done, true))).toBe('');
  expect(closing('write a note', [{ name: 'look_at_screen' }], out(done))).toBe('');
});
