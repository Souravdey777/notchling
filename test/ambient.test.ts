import { describe, expect, it } from 'vitest';
import { mood, agendaOf, callLink, hourLabel, imageType, musicCard, SPOTIFY_ART } from '../server/ambient';

describe('ambient', () => {
  const calm = { away: false, lowBattery: false, hot: false, focus: false, music: '' };
  it('picks the mood for the brain: away > battery > hot > focus > music > idle', () => {
    expect(mood(calm)).toBe('idle');
    expect(mood({ ...calm, music: 'x' })).toBe('music');
    expect(mood({ ...calm, music: 'x', focus: true })).toBe('focus');
    expect(mood({ ...calm, focus: true, hot: true })).toBe('hot');
    expect(mood({ ...calm, hot: true, lowBattery: true })).toBe('battery');
    expect(mood({ ...calm, lowBattery: true, away: true })).toBe('away');
  });
  it('labels hours', () => {
    expect([0, 1, 11, 12, 13].map(hourLabel)).toEqual(['12am', '1am', '11am', '12pm', '1pm']);
  });
});

describe('callLink', () => {
  it('finds the call link in a calendar event, and nothing else', () => {
    expect(callLink(undefined, 'Room 4', 'Join: https://us02web.zoom.us/j/123?pwd=x thanks')).toBe('https://us02web.zoom.us/j/123?pwd=x');
    expect(callLink('https://meet.google.com/abc-defg-hij')).toBe('https://meet.google.com/abc-defg-hij');
    expect(callLink('https://evil.example/zoom.us/j/1', 'http://zoom.us/j/1')).toBeUndefined();
  });
});

describe('musicCard', () => {
  it('shows the song while playing or paused, nothing when the player is empty', () => {
    expect(musicCard({ app: 'Spotify', name: 'Midnight City', artist: 'M83', playing: true }))
      .toEqual({ id: 'music', kind: 'music', title: 'Midnight City', note: 'M83', playing: true, url: 'Spotify', player: 'com.spotify.client' });
    expect(musicCard({ app: 'Music', name: 'Song', artist: 'Band', playing: false })?.playing).toBe(false);
    expect(musicCard(null)).toBeNull();
  });
  it('carries the cover, length and position when the player gives them', () => {
    const card = musicCard({ app: 'Music', name: 'Song', artist: 'Band', playing: true, duration: 297.6, position: 102.5 }, '/art?v=3', 1000);
    expect(card).toMatchObject({ art: '/art?v=3', duration: 298, position: 102.5, sampled: 1000 });
    expect(musicCard({ app: 'Music', name: 'Song', artist: 'Band', playing: true, duration: 0 })).not.toHaveProperty('duration');
    expect(musicCard({ app: 'Music', name: 'Song', artist: 'Band', playing: true })).not.toHaveProperty('art');
  });
  it('lets only Spotify CDN covers through as links', () => {
    expect(SPOTIFY_ART.test('https://i.scdn.co/image/ab67616d0000b273abc123')).toBe(true);
    expect(SPOTIFY_ART.test('https://evil.example/image/x')).toBe(false);
    expect(SPOTIFY_ART.test('javascript:alert(1)')).toBe(false);
  });
  it('serves only JPEG and PNG covers', () => {
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff]))).toBe('image/jpeg');
    expect(imageType(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe('image/png');
    expect(imageType(Buffer.from('<svg>'))).toBeUndefined();
  });
});

describe('agendaOf', () => {
  it("keeps today's events not yet over, soonest first, at most six", () => {
    const now = 10_000;
    const evs = [
      { title: 'Later', start: 30_000, end: 40_000 },
      { title: 'Over', start: 1_000, end: 5_000 },
      { title: 'Now', start: 9_000, end: 12_000 },
      { title: '', start: 20_000 },
    ];
    expect(agendaOf(evs, now).map((e) => e.title)).toEqual(['Now', 'Event', 'Later']);
    expect(agendaOf(Array.from({ length: 9 }, (_, i) => ({ title: `E${i}`, start: now + i, end: now + i + 1 })), now)).toHaveLength(6);
    expect(agendaOf([{ title: 'x'.repeat(200), start: now + 1, end: now + 2 }], now)[0].title).toHaveLength(80);
  });
});
