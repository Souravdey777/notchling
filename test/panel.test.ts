import { describe, expect, it } from 'vitest';
import { DECK_WIDTH, pages, songPosition } from '../web/panel';

describe('panel pages', () => {
  it('puts as many widgets side by side as there are columns, the rest on later pages', () => {
    expect(pages(['sessions', 'bob', 'music', 'calendar'], 4)).toEqual({ cols: 4, pages: [['sessions', 'bob', 'music', 'calendar']] });
    expect(pages(['sessions', 'bob', 'music', 'calendar'], 2).pages).toEqual([['sessions', 'bob'], ['music', 'calendar']]);
    expect(pages(['sessions', 'bob', 'music'], 1).pages).toHaveLength(3);
  });
  it('never has more columns than widgets, nor fewer than 1 or more than 4', () => {
    expect(pages(['music', 'calendar'], 4).cols).toBe(2);
    expect(pages(['music'], 3)).toEqual({ cols: 1, pages: [['music']] });
    expect(pages(['music', 'bob'], 0).cols).toBe(1);
    expect(pages(['sessions', 'bob', 'music', 'calendar'], 9).cols).toBe(4);
  });
  it('has a width for every column count', () => {
    for (const n of [1, 2, 3, 4]) expect(DECK_WIDTH[n]).toBeGreaterThan(0);
    expect(DECK_WIDTH[4]).toBeLessThanOrEqual(1120 - 20);   // electron/main.mjs's window, with room for the shadow
  });
});

describe('songPosition', () => {
  const card = { id: 'music', kind: 'music' as const, title: 'Song', duration: 200, position: 50, sampled: 1_000_000 };
  it('runs on from the last reading while playing', () => {
    expect(songPosition({ ...card, playing: true }, 1_010_000)).toBe(60);
  });
  it('stays put while paused, and never passes the end', () => {
    expect(songPosition({ ...card, playing: false }, 1_010_000)).toBe(50);
    expect(songPosition({ ...card, playing: true }, 9_000_000)).toBe(200);
  });
  it('is 0 without a length', () => {
    expect(songPosition({ id: 'music', kind: 'music', title: 'x', playing: true })).toBe(0);
  });
});
