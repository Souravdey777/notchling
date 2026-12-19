import { describe, expect, it } from 'vitest';
import { cleanTitle, looksLikeMedia, siteName } from '../server/webmedia';

describe('web media', () => {
  it('knows media sites by exact host, never look-alikes or shopping', () => {
    expect(siteName('www.youtube.com')).toBe('YouTube');
    expect(siteName('music.youtube.com')).toBe('YouTube Music');
    expect(siteName('evilyoutube.com')).toBeUndefined();
    expect(siteName('youtube.com.evil.net')).toBeUndefined();
    expect(siteName('www.amazon.com')).toBeUndefined();
    expect(siteName('www.primevideo.com')).toBe('Prime Video');
  });
  it('without asking the page, counts only a video or track, not a home or search page', () => {
    expect(looksLikeMedia('https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(looksLikeMedia('https://www.youtube.com/shorts/abc')).toBe(true);
    expect(looksLikeMedia('https://www.youtube.com/')).toBe(false);
    expect(looksLikeMedia('https://www.youtube.com/results?search_query=x')).toBe(false);
    expect(looksLikeMedia('https://www.netflix.com/browse')).toBe(false);
    expect(looksLikeMedia('https://soundcloud.com/artist/track')).toBe(true);
    expect(looksLikeMedia('https://soundcloud.com/')).toBe(false);
    expect(looksLikeMedia('not a url')).toBe(false);
  });
  it('tidies tab titles', () => {
    expect(cleanTitle('(69924) audi x6 - YouTube', 'YouTube')).toBe('audi x6');
    expect(cleanTitle('Song | SoundCloud', 'SoundCloud')).toBe('Song');
    expect(cleanTitle('Track – YouTube Music', 'YouTube Music')).toBe('Track');
    expect(cleanTitle('', 'Vimeo')).toBe('Vimeo');
  });
});

describe('youtubeCover', () => {
  it("is the video's thumbnail, from its address alone", async () => {
    const { youtubeCover } = await import('../server/webmedia.ts');
    expect(youtubeCover('https://www.youtube.com/watch?v=HiD7yIlgb8o&t=3')).toBe('https://i.ytimg.com/vi/HiD7yIlgb8o/hqdefault.jpg');
    expect(youtubeCover('https://youtube.com/shorts/abcdefghijk')).toBe('https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
    expect(youtubeCover('https://www.youtube.com/')).toBeUndefined();
    expect(youtubeCover('https://evil.example/watch?v=HiD7yIlgb8o')).toBeUndefined();
    expect(youtubeCover('https://www.youtube.com/watch?v=bad"id')).toBeUndefined();
  });
});

describe('sound to browser', () => {
  it('maps the processes playing sound to their browser', async () => {
    const { browserOfSound } = await import('../server/webmedia.ts');
    expect(browserOfSound('com.google.Chrome.helper')).toBe('com.google.Chrome');
    expect(browserOfSound('com.google.Chrome')).toBe('com.google.Chrome');
    expect(browserOfSound('com.apple.WebKit.GPU')).toBe('com.apple.Safari');
    expect(browserOfSound('org.mozilla.plugincontainer')).toBe('org.mozilla.firefox');
    expect(browserOfSound('company.thebrowser.Browser.helper')).toBe('company.thebrowser.Browser');
    expect(browserOfSound('com.spotify.client')).toBeUndefined();
    expect(browserOfSound('org.mozilla.thunderbird')).toBeUndefined();   // a mail sound isn't Firefox playing
    expect(browserOfSound('com.google.ChromeX')).toBeUndefined();
  });
  it("makes a Firefox card from its window's title", async () => {
    const { windowOnlyMedia } = await import('../server/webmedia.ts');
    expect(windowOnlyMedia('org.mozilla.firefox', 'HIDDEN FEELINGS EP 11 - YouTube — Mozilla Firefox')).toMatchObject({
      kind: 'app', browserName: 'Firefox', site: 'YouTube', title: 'HIDDEN FEELINGS EP 11', playing: true, controls: false,
    });
    expect(windowOnlyMedia('org.mozilla.firefox', undefined)).toMatchObject({ title: 'Playing in Firefox', site: 'Firefox' });
    expect(windowOnlyMedia('com.google.Chrome', 'x')).toBeNull();
    expect(windowOnlyMedia('org.mozilla.firefox', 'HIDDEN FEELINGS EP 11 - YouTube', 'https://www.youtube.com/watch?v=HiD7yIlgb8o')).toMatchObject({
      site: 'YouTube', title: 'HIDDEN FEELINGS EP 11', url: 'https://www.youtube.com/watch?v=HiD7yIlgb8o', art: 'https://i.ytimg.com/vi/HiD7yIlgb8o/hqdefault.jpg',
    });
    expect(windowOnlyMedia('org.mozilla.firefox', 'Netflix', 'https://www.netflix.com/watch/1')).toMatchObject({ site: 'Netflix', title: 'Netflix' });
  });
});
