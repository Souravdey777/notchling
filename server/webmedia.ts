// Media playing in a browser tab (YouTube, Netflix, SoundCloud...): option 1, read from the browser itself.
// Off until you tick it (menu bar › Show under the notch): it needs Automation permission for each browser.
// Bob looks through the open tabs of running browsers (never private/incognito windows) for a known media site.
// With that permission alone he can show a video you're on and bring its tab forward. With the browser's "Allow JavaScript from Apple Events" turned on
// (Chrome: View › Developer; Safari: Develop menu), he also reads the page's player (playing or paused, time,
// the cover from the site's own media session) and controls it. Only the matching tab leaves this file; the other
// tabs' addresses are only compared against the list below, never kept.
import { execFile } from 'node:child_process';

const MAC = process.platform === 'darwin';
const jxa = (script: string, ...args: string[]) => new Promise<string>((resolve) =>
  !MAC ? resolve('') : execFile('osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout: 10_000 }, (err, out) => resolve(err ? '' : out.trim())));

/** Sites whose tabs count as media, and the name shown under the title when the page doesn't give an artist. */
export const SITES: [RegExp, string][] = [
  [/(^|\.)music\.youtube\.com$/, 'YouTube Music'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)netflix\.com$/, 'Netflix'],
  [/(^|\.)open\.spotify\.com$/, 'Spotify'], [/(^|\.)soundcloud\.com$/, 'SoundCloud'], [/(^|\.)twitch\.tv$/, 'Twitch'],
  [/(^|\.)vimeo\.com$/, 'Vimeo'], [/(^|\.)music\.apple\.com$/, 'Apple Music'], [/(^|\.)primevideo\.com$/, 'Prime Video'],
  [/(^|\.)disneyplus\.com$/, 'Disney+'], [/(^|\.)tidal\.com$/, 'TIDAL'], [/(^|\.)deezer\.com$/, 'Deezer'],
  [/(^|\.)audiomack\.com$/, 'Audiomack'], [/(^|\.)boomplay\.com$/, 'Boomplay'],
];
export const siteName = (host: string) => SITES.find(([re]) => re.test(host))?.[1];
/** Without asking the page, only an address that is itself a video or track counts (not YouTube's home or a search). */
export const looksLikeMedia = (url: string) => {
  try {
    const u = new URL(url), site = siteName(u.hostname);
    if (site === 'YouTube' || site === 'YouTube Music') return /^\/(watch|shorts\/)/.test(u.pathname);
    if (site === 'Netflix') return u.pathname.startsWith('/watch');
    return !!site && u.pathname.length > 1;   // anything but the site's front page
  } catch { return false; }
};
const BROWSERS: [string, 'chrome' | 'safari', string][] = [
  ['com.google.Chrome', 'chrome', 'Chrome'], ['com.brave.Browser', 'chrome', 'Brave'], ['com.microsoft.edgemac', 'chrome', 'Edge'], ['com.apple.Safari', 'safari', 'Safari'],
  ['company.thebrowser.Browser', 'chrome', 'Arc'], ['com.vivaldi.Vivaldi', 'chrome', 'Vivaldi'], ['com.operasoftware.Opera', 'chrome', 'Opera'],
];
/** Browsers that can't be asked about their tabs at all: what's playing is their front window's title (micwatch.swift). */
export const WINDOW_ONLY: [RegExp, string, string][] = [[/^org\.mozilla\.(firefox|nightly|plugincontainer)/, 'Firefox', 'org.mozilla.firefox'], [/^app\.zen-browser\./, 'Zen', 'app.zen-browser.zen']];   // not Thunderbird
/** Which browser a process sending sound out belongs to (helpers carry their app's id; Safari plays through WebKit's). */
export function browserOfSound(id: string): string | undefined {
  if (/^com\.apple\.(Safari|WebKit)/.test(id)) return 'com.apple.Safari';
  const b = BROWSERS.find(([bid]) => id === bid || id.startsWith(`${bid}.`));
  if (b) return b[0];
  return WINDOW_ONLY.find(([re]) => re.test(id))?.[2];   // its content processes (plugin-container...) share the family's prefix
}
/** A browser playing that can't be asked anything (Firefox): its front window's title is the video. */
export function windowOnlyMedia(app: string, title: string | undefined, url?: string): WebMedia | null {
  const name = WINDOW_ONLY.find(([re]) => re.test(app))?.[1];
  if (!name) return null;
  const clean = (title ?? '').replace(/\s*[—–-]\s*(Mozilla Firefox|Firefox|Zen Browser|Zen)\s*$/i, '').trim();
  const site = SITES.find(([, n]) => new RegExp(`[-|–·]\\s*${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i').test(clean))?.[1];
  const page = url && /^https:\/\//.test(url) ? url : '';
  const host = (() => { try { return page ? new URL(page).hostname : ''; } catch { return ''; } })();
  const fromHost = host ? siteName(host) : undefined;
  const known = site ?? fromHost;
  return { browser: app, kind: 'app', browserName: name, url: page, art: page ? youtubeCover(page) : undefined, site: known ?? name,
    title: (known ? cleanTitle(clean, known) : clean || `Playing in ${name}`).slice(0, 200), artist: known ?? name, playing: true, controls: false };
}

// Run inside the media tab: its first player with a length, and what the site tells the system (media session).
// A muted player (an autoplaying trailer or preview) isn't media you're listening to.
const STATE = `(() => { const m = [...document.querySelectorAll('video,audio')].find((x) => x.duration > 0 && !x.muted && x.volume > 0);
  if (!m) return ''; const md = navigator.mediaSession && navigator.mediaSession.metadata;
  const art = md && md.artwork && md.artwork.length ? md.artwork[md.artwork.length - 1].src : '';
  return JSON.stringify({ p: m.paused, t: m.currentTime, d: isFinite(m.duration) ? m.duration : 0, title: md ? md.title : '', artist: md ? md.artist : '', art }); })()`;

// argv: the page script, then "id|kind" for each running candidate browser, then the hosts that count (one regex).
const FIND = `function run(argv) {
  const [js, sites, prefer, ...browsers] = argv, re = new RegExp(sites);
  let best = null;
  for (const b of browsers) {
    const [id, kind] = b.split('|');
    let app;
    try { app = Application(id); if (!app.running()) continue; } catch (e) { continue; }   // not installed, or not running
    const wins = app.windows;
    for (let w = 0; w < wins.length; w++) {
      if (!app.running()) break;   // quit while being looked at: never ask a quitting browser anything (it would relaunch)
      let urls, titles, tabs;
      try {
        let mode = '';
        if (kind !== 'safari') { try { mode = wins[w].mode(); } catch (e) { try { if (wins[w].incognito()) mode = 'incognito'; } catch (e2) {} } }   // (Arc: incognito, not mode)
        if (mode === 'incognito') continue;   // private windows stay private
        tabs = wins[w].tabs; urls = tabs.url(); titles = kind === 'safari' ? tabs.name() : tabs.title();
      } catch (e) { continue; }
      let active = 0;
      try { active = kind === 'safari' ? wins[w].currentTab.index() : wins[w].activeTabIndex(); } catch (e) {}
      for (let i = 0; i < urls.length; i++) {
        const host = ((String(urls[i] || '').match(/^https:\\/\\/([^/:?#]+)/) || [])[1] || '').toLowerCase();
        if (!re.test(host)) continue;
        let state;   // undefined: couldn't ask the page (JavaScript from Apple Events off); null: no player in it
        try { const r = kind === 'safari' ? app.doJavaScript(js, { in: tabs[i] }) : tabs[i].execute({ javascript: js }); state = r ? JSON.parse(r) : null; } catch (e) { state = undefined; }
        const c = { id, kind, url: urls[i], title: titles[i] || '', host, active: i + 1 === active && w === 0, state };   // active: the tab in front of its front window
        if (state && !state.p) return JSON.stringify(c);   // playing: that's the one
        // A page with a player beats one Bob can't ask, which beats a page with no player at all.
        // The browser that's playing sound beats them all (Bob can hear which one, not which tab).
        const score = (x) => (x.state ? 2 : x.state === null ? -1 : 0) + (x.active ? 1 : 0) + (x.id === prefer ? 3 : 0);
        if (!best || score(c) > score(best)) best = c;
      }
    }
  }
  return JSON.stringify(best);
}`;

// argv: id, kind, the tab's address, the page script to run there ('' = just bring the tab forward).
const IN_TAB = `function run(argv) {
  const [id, kind, url, js] = argv;
  let app;
  try { app = Application(id); if (!app.running()) return 'no'; } catch (e) { return 'no'; }
  // The exact address; failing that (autoplay moved on to the next video), a tab on the same site, the active one first.
  const host = (u) => ((String(u || '').match(/^https:\\/\\/([^/:?#]+)/) || [])[1] || '');
  const wins = app.windows;
  let at = null;
  for (let w = 0; w < wins.length && !at; w++) {
    const urls = wins[w].tabs.url();
    const i = urls.indexOf(url);
    if (i >= 0) at = [w, i];
  }
  for (let w = 0; w < wins.length && !at; w++) {
    const urls = wins[w].tabs.url();
    let active = 0;
    try { active = (kind === 'safari' ? wins[w].currentTab.index() : wins[w].activeTabIndex()) - 1; } catch (e) {}
    if (host(urls[active]) === host(url)) at = [w, active];
    else { const i = urls.findIndex((u) => host(u) === host(url)); if (i >= 0) at = [w, i]; }
  }
  if (at) {
    const [w, i] = at, tabs = wins[w].tabs;
    {
      if (!js) {
        if (kind === 'safari') wins[w].currentTab = tabs[i]; else wins[w].activeTabIndex = i + 1;
        wins[w].index = 1; app.activate(); return 'ok';
      }
      try { if (kind === 'safari') app.doJavaScript(js, { in: tabs[i] }); else tabs[i].execute({ javascript: js }); return 'ok'; } catch (e) { return 'no'; }
    }
  }
  return 'no';
}`;

export interface WebMedia {
  browser: string; kind: 'chrome' | 'safari' | 'app'; browserName: string; url: string; site: string;
  title: string; artist: string; playing: boolean; controls: boolean;   // controls: the page's own player (JavaScript from Apple Events)
  keys?: boolean;   // no page access, but play/pause/next go as the Mac's media keys (Bob has Accessibility)
  duration?: number; position?: number; art?: string;
}

/** "Some Video - YouTube" -> "Some Video"; "(3) Song | SoundCloud" -> "Song". */
export function cleanTitle(title: string, site: string) {
  return title.replace(/^\(\d+\)\s*/, '').replace(new RegExp(`\\s*[-|–·]\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '').trim() || site;
}

/**
 * The media tab worth showing, or null; undefined when the browsers couldn't be read this time (keep what was shown).
 * Playing anywhere counts. Paused, only the tab you're on, or the one already on show (`was`). Without JavaScript
 * access, only a video or track you have in front.
 */
/** A YouTube video's thumbnail, from its address alone (no page access needed). */
export function youtubeCover(url: string): string | undefined {
  try {
    const u = new URL(url);
    if (!/(^|\.)youtube\.com$/.test(u.hostname)) return;
    const id = u.pathname === '/watch' ? u.searchParams.get('v') : u.pathname.match(/^\/shorts\/([^/]+)/)?.[1];
    return id && /^[\w-]{11}$/.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : undefined;
  } catch { return undefined; }
}

export async function readWebMedia(was?: string, loud?: string): Promise<WebMedia | null | undefined> {
  if (!MAC) return null;
  const sites = SITES.map(([re]) => re.source).join('|');
  let c: { id: string; kind: 'chrome' | 'safari'; url: string; title: string; host: string; active: boolean; state?: { p: boolean; t: number; d: number; title: string; artist: string; art: string } | null } | null;
  const out = await jxa(FIND, STATE, sites, loud ?? '', ...BROWSERS.map(([id, kind]) => `${id}|${kind}`));
  if (!out) return undefined;
  try { c = JSON.parse(out); } catch { return undefined; }
  if (!c || typeof c.url !== 'string' || !c.url.startsWith('https://')) return null;
  const site = siteName(c.host);
  if (!site) return null;
  const controls = !!c.state;
  if (c.state === null) return null;          // a media site's page with no player on it (a search page, the home page)
  const heard = c.id === loud;   // its browser is the one playing sound
  if (!controls && !heard && (!c.active || !looksLikeMedia(c.url))) return null;   // can't tell if it's playing: only a video or track you're on
  if (controls && c.state!.p && !c.active && c.url !== was) return null;   // a video paused in some other tab long ago isn't what you're watching
  const art = c.state?.art && /^https:\/\/[^\s"'<>]{1,500}$/.test(c.state.art) ? c.state.art : youtubeCover(c.url);
  return {
    browser: c.id, kind: c.kind, browserName: BROWSERS.find(([id]) => id === c!.id)?.[2] ?? 'Browser', url: c.url, site,
    title: (c.state?.title || cleanTitle(c.title, site)).slice(0, 200), artist: (c.state?.artist || site).slice(0, 120),
    playing: controls ? !c.state!.p : heard, controls,
    duration: controls && c.state!.d > 0 ? c.state!.d : undefined, position: controls ? Math.max(0, c.state!.t) : undefined, art,
  };
}

const PLAYER = `const m = [...document.querySelectorAll('video,audio')].find((x) => x.duration > 0)`;
/** Do something to the tab's player (or just bring the tab forward with 'show'). Only fixed scripts, a checked number. */
export async function controlWebMedia(w: WebMedia, cmd: 'play' | 'pause' | 'playpause' | 'next' | 'previous' | 'seek' | 'show', seconds?: number) {
  let js = '';
  if (w.kind === 'app') return cmd === 'show' && (await jxa(`const a = Application(${JSON.stringify(w.browser)}); a.running() ? (a.activate(), 'ok') : 'no'`)) === 'ok';   // no tabs to pick: the browser, only if it's still open
  if (cmd === 'show') { /* no script: just bring the tab forward */ }
  else if (!w.controls) return false;
  else if (cmd === 'play' || cmd === 'pause' || cmd === 'playpause') js = `(() => { ${PLAYER}; if (!m) return; ${cmd === 'play' ? 'm.play()' : cmd === 'pause' ? 'm.pause()' : 'm.paused ? m.play() : m.pause()'}; })()`;
  else if (cmd === 'previous') js = `(() => { ${PLAYER}; if (m) m.currentTime = 0; })()`;
  else if (cmd === 'next') js = `(() => { const b = document.querySelector('.ytp-next-button, ytmusic-player-bar .next-button, [data-testid="control-button-skip-forward"]'); if (b) b.click(); })()`;   // known players' own buttons only
  else if (cmd === 'seek') {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0 || seconds > 24 * 3600) return false;
    js = `(() => { ${PLAYER}; if (m) m.currentTime = ${Math.round(seconds * 10) / 10}; })()`;
  }
  return (await jxa(IN_TAB, w.browser, w.kind, w.url, js)) === 'ok';
}
