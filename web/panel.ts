import type { BuddyEvent, Card } from '../server/events';
import type { SessionRow } from './presence';

// The panel: hover the notch and the island opens into one black surface with the widgets you picked
// (menu bar › Panel), side by side in 1–4 columns. More widgets than columns: the rest are a sideways swipe
// away. Every text goes in with textContent, never HTML.

export type WidgetId = 'sessions' | 'bob' | 'music' | 'calendar' | 'apps';
export const WIDGETS: WidgetId[] = ['sessions', 'bob', 'music', 'calendar', 'apps'];
/** Shown until you pick (menu bar › Panel): Apps reads your browser's tabs, so it waits to be ticked. */
export const DEFAULT_WIDGETS: WidgetId[] = ['music', 'calendar', 'sessions', 'bob'];
export type Home = 'now' | 'smart' | 'first' | 'last';
const NAMES: Record<string, string> = { sessions: 'Claude Code', bob: 'Bob', music: 'Media', calendar: 'Calendar', apps: 'Apps', call: 'Call' };
export type Agenda = NonNullable<BuddyEvent['agenda']>;
/** How wide the open island is for each number of columns (electron/main.mjs's window fits the widest). */
export const DECK_WIDTH: Record<number, number> = { 1: 560, 2: 720, 3: 900, 4: 1080 };
const PAD = 18;   // the island's inner padding, each side

export interface DeckData {
  sessions: SessionRow[];
  music?: Card;
  agenda: Agenda;
  meetings: Card[];   // meeting cards with a call link: Join
  update?: Card;      // a newer Bob: Update, in the panel's top bar
  handsFree?: boolean; // listening without a key: Bob's widget says how to stop
  last?: { text: string; at: number };   // the last thing he said (the collapsed island shows only its icon)
  held?: Card;        // what focus held back, once it's over: in Bob's widget
  front?: { id: string; name: string };   // the app you're in (while the Apps widget is on): the Now page's app widget
  call?: Card;        // the call you're on: first on the Now page
}
export interface DeckActions {
  music(cmd: 'play' | 'pause' | 'next' | 'previous' | 'show'): void;   // show: bring the player (or the browser tab) forward
  seek(seconds: number): void;   // jump within the song (the progress bar)
  stop(): void;
  talk(): void;
  type(): void;
  join(url: string): void;
  dismiss(id: string): void;   // a card read or put away
  app(id: string, tab?: number): void;   // bring an app forward, or switch its front window to that tab
  call(act: 'mute' | 'unmute' | 'open' | 'leave'): void;   // the call card's buttons
  camera(): void;   // a look at yourself on camera for a few seconds (the pre-meeting mirror)
  changed(): void;             // the page or layout changed: redraw now
}

const SVG = 'http://www.w3.org/2000/svg';
const ICONS = {
  prev: 'M7.6 3.6v8.8L1.6 8zM14.4 3.6v8.8L8.4 8z',
  next: 'M8.4 3.6v8.8l6-4.4zM1.6 3.6v8.8l6-4.4z',
  play: 'M4.2 2.4v11.2L13.8 8z',
  pause: 'M3.6 2.6h3v10.8h-3zM9.4 2.6h3v10.8h-3z',
  note: 'M6 12.5V4l7.5-1.5V11M6 12.5a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0zM13.5 11a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0z',
  mic: 'M8 2a2 2 0 0 1 2 2v4a2 2 0 0 1-4 0V4a2 2 0 0 1 2-2zM4.5 7.5a3.5 3.5 0 0 0 7 0M8 11v3',
};
function icon(d: string, filled = true) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', d);
  if (!filled) p.setAttribute('class', 'stroke');
  svg.append(p);
  return svg;
}
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const button = (cls: string, label: string, onclick: () => void, content?: Node) => {
  const b = el('button', cls);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.title = label;
  if (content) b.append(content); else b.textContent = label;
  b.onclick = (e) => { e.stopPropagation(); onclick(); };
  return b;
};
const setText = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };
const clock = (s: number) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const hm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Where the song is now: the player's last reading plus the time since, while it plays. */
export function songPosition(c: Card, now = Date.now()) {
  if (!c.duration) return 0;
  const run = c.playing && c.sampled ? (now - c.sampled) / 1000 : 0;
  return Math.min(c.duration, (c.position ?? 0) + run);
}
/** Which widgets show on which page: `cols` side by side, in the order picked. */
export function pages(on: WidgetId[], cols: number) {
  const n = Math.max(1, Math.min(4, Math.round(cols) || 1, on.length || 1));
  const out: WidgetId[][] = [];
  for (let i = 0; i < on.length; i += n) out.push(on.slice(i, i + n));
  return { cols: n, pages: out.length ? out : [[]] };
}

/**
 * Titles that don't fit go round: they rest, slide to show the rest, and come back round to the start
 * (index.html .mq). Reduce Motion: they stay put and end in "…".
 */
function marquee(box: HTMLElement, text: string) {
  if (box.dataset.text === text && box.dataset.w === String(box.clientWidth)) return;
  box.dataset.text = text;
  box.dataset.w = String(box.clientWidth);
  const one = el('span', '', text);
  box.replaceChildren(one);
  box.classList.remove('run');
  const over = one.offsetWidth - box.clientWidth;
  if (over <= 0 || !box.clientWidth) return;
  const again = el('span', '', text);
  again.setAttribute('aria-hidden', 'true');
  const run = el('span', 'mq-run');
  run.append(one, again);
  box.replaceChildren(run);
  box.classList.add('run');
  box.style.setProperty('--mq-s', `${Math.max(6, (one.offsetWidth + 40) / 28 + 2.5)}s`);   // ~28 px/s plus the rest at the start
}

/** The Mac's output volume as a slider (speaker icons either end): read when asked, set as you drag. */
function volumeControl() {
  const vol = el('label', 'vol'), slider = el('input');
  slider.type = 'range'; slider.min = '0'; slider.max = '100'; slider.setAttribute('aria-label', 'Volume');
  vol.append(icon('M2.5 6v4h2.6L9 13V3L5.1 6z'), slider, icon('M2.5 6v4h2.6L9 13V3L5.1 6zM11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.6a6.2 6.2 0 0 1 0 8.8', false));
  let readAt = 0, timer = 0;
  slider.addEventListener('pointerdown', (e) => e.stopPropagation());
  slider.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => { fetch('/volume', { method: 'POST', body: JSON.stringify({ level: Number(slider.value) }) }).catch(() => {}); }, 60);
    slider.style.setProperty('--v', `${slider.value}%`);
  });
  return {
    el: vol,
    /** Read the Mac's level (at most every 5 s), unless you're dragging it. */
    refresh() {
      if (performance.now() - readAt < 5000) return;
      readAt = performance.now();
      fetch('/volume').then((r) => r.json() as Promise<{ level: number | null }>).then(({ level }) => {
        vol.hidden = level === null;
        if (level !== null && document.activeElement !== slider) { slider.value = String(level); slider.style.setProperty('--v', `${level}%`); }
      }).catch(() => { vol.hidden = true; });
    },
  };
}

interface Widget { id: WidgetId; root: HTMLElement; update(d: DeckData, size: 'S' | 'M' | 'L', active: boolean): void; fit?(): void; reset?(): void }

function sessionsWidget(): Widget {
  const root = el('div', 'w w-sessions');
  const list = el('div', 'rows');
  root.append(el('p', 'lbl', 'Claude Code'), list);
  let key = '';
  return {
    id: 'sessions', root,
    update(d, size) {
      const rows = d.sessions.slice(0, size === 'L' ? 4 : 3);
      const k = JSON.stringify(rows.map((r) => [r.id, r.kind, r.title, r.status, r.color])) + size;
      if (k === key) return;
      key = k;
      if (!rows.length) return void list.replaceChildren(el('p', 'empty', 'No sessions right now'));
      list.replaceChildren(...rows.map((r) => {
        const b = el('button', `row k-${r.kind}`);
        b.type = 'button';
        b.title = `${r.title} · ${r.status}`;
        const dot = el('i');
        dot.style.background = r.kind === 'waiting' || r.kind === 'approval' ? '#ff9f0a' : r.kind === 'fail' || r.kind === 'build' || r.kind === 'failed' ? '#ff453a' : r.kind === 'done' || r.kind === 'pr' ? '#30d158' : r.color;
        const txt = el('span', 'txt');
        txt.append(el('b', 'one', r.title), el('small', 'one', r.status));
        b.append(dot, txt);
        b.onclick = (e) => { e.stopPropagation(); r.open(); };
        return b;
      }));
    },
  };
}

/** Bob: talk or type to him. After a focus block, what he held back while you worked, until you've read it. */
function bobWidget(a: DeckActions): Widget {
  const root = el('div', 'w w-bob');
  const lbl = el('p', 'lbl'), head = el('b', 'doing'), sub = el('small', 'one sub');
  const list = el('ul', 'held');
  const actions = el('div', 'acts');
  root.append(lbl, head, sub, list, actions);
  let key = '';
  return {
    id: 'bob', root,
    update(d) {
      const held = d.held?.held ?? [];
      const ago = d.last ? Math.max(0, Math.round((Date.now() - d.last.at) / 60_000)) : 0;
      const k = JSON.stringify([held, d.handsFree, d.last?.text, ago]);
      if (k === key) return;
      key = k;
      setText(lbl, 'Bob');
      if (held.length) {
        setText(head, `${held.length} thing${held.length === 1 ? '' : 's'} while you focused`);
        setText(sub, '');
        list.replaceChildren(...held.slice(0, 3).map((t) => el('li', 'one', t)));
        list.hidden = false;
        actions.replaceChildren(button('pill', 'Got it', () => a.dismiss(d.held!.id)));
        return;
      }
      setText(head, d.handsFree ? "I'm listening" : d.last ? d.last.text : 'Ready when you are');
      setText(sub, d.handsFree ? 'Press ⇧⌘Space or click the orange dot to stop'
        : d.last ? `${ago ? `${ago} min ago` : 'Just now'} · click my face or press ⇧⌘Space to talk` : 'Click my face or press ⇧⌘Space to talk');
      list.hidden = true;
      const talk = document.createDocumentFragment();
      talk.append(icon(ICONS.mic, false), 'Talk');
      actions.replaceChildren(button('pill primary', 'Talk', a.talk, talk), button('pill', 'Type', a.type));
    },
  };
}

function musicWidget(a: DeckActions): Widget {
  const root = el('div', 'w w-music');
  const art = el('div', 'art'), img = el('img'), ph = icon(ICONS.note, false);
  img.alt = '';
  img.onerror = () => { img.hidden = true; };
  img.onload = () => { img.hidden = false; };
  art.append(ph, img);
  // The cover opens the player it's playing in (or the browser tab).
  art.setAttribute('role', 'button');
  art.tabIndex = 0;
  art.onclick = (e) => { e.stopPropagation(); a.music('show'); };
  art.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); a.music('show'); } };
  const meta = el('div', 'meta'), titles = el('div', 'titles');
  const title = el('b', 'mq'), artist = el('span', 'one artist'), source = el('small', 'one source');
  titles.append(title, artist, source);
  // A browser tab Bob can't reach into: no controls, but the tab is a click away, and how to allow them.
  const web = el('div', 'web-note');
  const webHint = el('small', 'hint');
  web.append(button('pill', 'Open tab', () => a.music('show')), webHint);
  // Control Center's order: a slim bar, the time gone and the time left under it, then the controls.
  const prog = el('div', 'prog'), t0 = el('span'), bar = el('i'), fill = el('b'), t1 = el('span'), times = el('div', 'times');
  bar.append(fill); times.append(t0, t1); prog.append(bar, times);
  // Click the bar to jump there.
  let length = 0;
  const seekAt = (x: number) => { const r = bar.getBoundingClientRect(); if (length && r.width) a.seek(Math.max(0, Math.min(1, (x - r.left) / r.width)) * length); };
  bar.addEventListener('pointerdown', (e) => { e.stopPropagation(); seekAt(e.clientX); });
  bar.title = 'Click to jump';
  const ctl = el('div', 'ctl');
  let playing: boolean | undefined;
  // Says which it means, as the button shows it: a stale "Play" never pauses music that's already playing.
  const play = button('pb play', 'Play', () => a.music(playing ? 'pause' : 'play'), icon(ICONS.play));
  const prev = button('pb skip', 'Previous track', () => a.music('previous'), icon(ICONS.prev)), next = button('pb skip', 'Next track', () => a.music('next'), icon(ICONS.next));
  ctl.append(prev, play, next);
  // Volume (the Mac's), in the medium and wide layouts (the Now page's music too): read when it shows, set as you drag.
  const volume = volumeControl(), vol = volume.el;
  meta.append(titles, prog, ctl, web, vol);
  const empty = el('p', 'empty', 'Nothing playing: music or a video in Spotify, Music or your browser shows here.');
  root.append(art, meta, empty);
  const w = {
    id: 'music' as const, root,
    fit() { if (!title.classList.contains('wrap')) marquee(title, title.dataset.text ?? ''); },
    update(d: DeckData, size: 'S' | 'M' | 'L', active: boolean) {
      const c = d.music;
      root.classList.toggle('none', !c);
      root.dataset.size = size;
      if (!c) return;
      art.title = c.source ? `Open the ${c.source.replace(/^.* in /, '')} tab` : c.url ? `Open ${c.url}` : '';
      setText(source, c.source ?? '');
      source.hidden = !c.source;
      artist.hidden = !!c.source && !!c.note && c.source.startsWith(c.note);   // no artist from the site: "YouTube in Chrome" says it once
      const blocked = c.controls === false;   // a browser tab without JavaScript from Apple Events
      prev.hidden = next.hidden = c.skips === false;   // play/pause only: next/previous can't reach that video
      root.classList.toggle('blocked', blocked);
      webHint.hidden = true;   // how to get the controls is in the menu (Show under the notch › Videos and music in browser tabs)
      length = c.duration ?? 0;
      if (active && size !== 'S') volume.refresh();
      if (c.art && img.getAttribute('src') !== c.art) img.src = c.art;
      if (!c.art) { img.removeAttribute('src'); img.hidden = true; }
      // A wide column has room: the title wraps onto two lines. Narrower, it goes round (marquee).
      const wrap = size === 'L';
      if (wrap !== title.classList.contains('wrap')) { title.classList.toggle('wrap', wrap); delete title.dataset.text; title.classList.remove('run'); }
      if (wrap) setText(title, c.title); else marquee(title, c.title);
      setText(artist, c.note ?? '');
      artist.title = c.note ?? '';
      title.title = c.title;
      prog.hidden = !c.duration;
      if (c.duration) {
        const p = songPosition(c);
        setText(t0, clock(p)); setText(t1, `-${clock(c.duration - p)}`);
        fill.style.width = `${(100 * p) / c.duration}%`;
      }
      if (c.playing !== playing) {
        playing = c.playing;
        play.replaceChildren(icon(playing ? ICONS.pause : ICONS.play));
        play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
        play.title = playing ? 'Pause' : 'Play';
      }
    },
  };
  return w;
}

function calendarWidget(a: DeckActions): Widget {
  const root = el('div', 'w w-calendar');
  const lbl = el('p', 'lbl'), list = el('div', 'rows');
  root.append(lbl, list);
  let key = '';
  return {
    id: 'calendar', root,
    update(d, size) {
      const now = Date.now();
      setText(lbl, `Today · ${new Date(now).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}`);
      const evs = d.agenda.filter((e) => e.end > now).slice(0, size === 'L' ? 4 : 2);
      const rows = evs.map((e) => {
        const mins = Math.round((e.start - now) / 60_000);
        const when = mins <= 0 ? 'now' : mins < 60 ? `in ${mins} min` : '';
        const link = d.meetings.find((m) => Math.abs((m.at ?? 0) - e.start) < 60_000)?.url;   // same start: same meeting (titles differ when untitled)
        return { title: e.title, time: `${hm(e.start)}–${hm(e.end)}${when ? ` · ${when}` : ''}`, link };
      });
      const k = JSON.stringify(rows);
      if (k === key) return;
      key = k;
      if (!rows.length) return void list.replaceChildren(el('p', 'empty', 'Nothing else on the calendar today'));
      list.replaceChildren(...rows.map((r, i) => {
        const row = el('div', 'ev');
        const txt = el('span', 'txt');
        txt.append(el('b', 'one', r.title), el('small', 'one', r.time));
        const bar = el('i');
        bar.style.background = i ? '#bf5af2' : '#64d2ff';
        row.append(bar, txt);
        if (r.link) row.append(button('pill primary', 'Join', () => a.join(r.link!)));
        return row;
      }));
    },
  };
}

/** The call you're on: its app, what it is (the meeting from your calendar), how long, and mute / open / leave. */
function callWidget(a: DeckActions): Widget {
  const root = el('div', 'w w-call');
  const volume = volumeControl();
  const quick = el('div', 'quick');
  const top = el('div', 'call-top'), img = el('img'), who = el('span', 'who'), name = el('b', 'one'), what = el('small', 'one');
  img.alt = '';
  who.append(name, what);
  top.append(img, who);
  const time = el('div', 'call-time');
  const acts = el('div', 'acts');
  root.append(top, time, acts, volume.el, quick);
  let key = '';
  const elapsed = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
  return {
    id: 'call' as WidgetId, root,
    update(d, _size, active) {
      const c = d.call;
      if (!c) return;
      setText(time, elapsed(Date.now() - (c.at ?? Date.now())));
      if (active) volume.refresh();
      const k = JSON.stringify([c.player, c.title, c.note, c.muted, c.controls, c.leave, c.link, d.music?.playing, !!d.music]);
      if (k === key) return;
      key = k;
      const src = c.player ? `/appicon?id=${encodeURIComponent(c.player)}` : '';
      if (img.getAttribute('src') !== src) img.src = src;
      setText(name, c.title);
      setText(what, c.note ?? 'On a call');
      const mic = c.muted ? 'M8 2a2 2 0 0 1 2 2v4a2 2 0 0 1-4 0V4a2 2 0 0 1 2-2zM4.5 7.5a3.5 3.5 0 0 0 7 0M8 11v3M2.5 2.5l11 11' : ICONS.mic;
      const mute = button(`pill${c.muted ? ' muted' : ''}`, c.muted ? 'Unmute' : 'Mute', () => a.call(c.muted ? 'unmute' : 'mute'));
      mute.textContent = ''; mute.append(icon(mic, false), c.muted ? 'Unmute' : 'Mute');
      acts.replaceChildren(...(c.controls ? [mute] : []), button('pill', 'Open', () => a.call('open')),
        ...(c.leave ? [button('pill leave', 'Leave', () => a.call('leave'))] : []));
      // Quick actions: the music (pause it, or play it on), a look at yourself on camera, the meeting's link.
      const items: HTMLElement[] = [];
      if (d.music) items.push(button('chip', d.music.playing ? 'Pause music' : 'Play music', () => a.music(d.music!.playing ? 'pause' : 'play')));
      items.push(button('chip', 'Check camera', () => a.camera()));
      if (c.link) {
        const copy = button('chip', 'Copy link', () => {
          navigator.clipboard.writeText(c.link!).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy link'; }, 1500); }).catch(() => {});
        });
        items.push(copy);
      }
      quick.replaceChildren(...items);
    },
  };
}

interface AppsNow {
  front: string; apps: { id: string; name: string }[];
  browser?: { id: string; name: string; total: number; readable: boolean; tabs: { index: number; title: string; site: string; active: boolean }[] };
}
/**
 * Apps: jump to anything that's running, and when you're in a browser, to any tab of its front window.
 * Read from the server (server/apps.ts) only while the panel is open: the apps alone as it opens (so the page is
 * ready before you swipe to it), the browser's tabs too once this page is the one showing, every 3 s.
 */
/** frontOnly: the Now page's version: the app you're in (its icon, name and Hide; its tabs if it's a browser), then
 * one row of the other apps to jump to. */
function appsWidget(a: DeckActions, frontOnly = false): Widget {
  const root = el('div', `w w-apps${frontOnly ? ' front' : ''}`);
  const lbl = el('p', 'lbl', 'Apps'), tabs = el('div', 'tabs'), icons = el('div', 'icons'), back = el('div', 'all-head');   // read only while the panel is open (see update)
  const head = el('div', 'app-head'), headIcon = el('img'), headName = el('b', 'one');
  headIcon.alt = '';
  const hide = button('pill', 'Hide', () => { if (now?.front) post({ hide: now.front }); });
  head.append(headIcon, headName, hide);
  head.hidden = !frontOnly;
  lbl.hidden = frontOnly;
  root.append(head, lbl, back, tabs, icons);
  /** Ask the server, then read again so the change shows (a closed tab gone, a hidden app no longer in front). */
  const post = (body: Record<string, unknown>) => {
    fetch('/apps', { method: 'POST', body: JSON.stringify(body) }).catch(() => {}).finally(() => { readAt = -Infinity; a.changed(); });
  };
  let now: AppsNow | undefined, readAt = -Infinity, reading = false, key = '', size: 'S' | 'M' | 'L' = 'S';
  let list: { id: string; name: string }[] = [], fitted = '', all = false;   // all: the grid of every running app ("+N")
  const GAP = 8, MIN = 26, MAX = 52, GROW = 0.6, SPARE = 1.6;   // SPARE: icon-widths kept free for the magnified ones to spread into
  const iconButton = (app: { id: string; name: string }) => {
    const btn = button(`ico${app.id === now!.front ? ' on' : ''}`, app.name, () => a.app(app.id));
    btn.textContent = '';
    const img = el('img');
    img.alt = '';
    img.src = `/appicon?id=${encodeURIComponent(app.id)}`;
    img.onerror = () => { img.replaceWith(el('span', 'letter', app.name.slice(0, 1))); };
    btn.append(img);
    return btn;
  };
  const showAll = (on: boolean) => { all = on; fitted = ''; key = ''; a.changed(); };
  /**
   * The apps you've used most recently fill the row: fewer apps, bigger icons (up to 52 px); more, smaller (down to 26).
   * A wide column (1 column) gets a second row. Still more than fit: the last place is "+N", which opens a grid of
   * every running app. Room for magnifying is kept aside on each row, so a hovered icon pushes its neighbours apart.
   */
  const fill = () => {
    const w = icons.clientWidth;
    if (!w || !now) return;
    if (all) {   // every app, in as many rows as it takes, magnifying like the row (room kept on each row for it)
      icons.classList.add('grid');
      const ico = 34, per = Math.max(1, Math.floor((w + GAP) / (ico + GAP) - SPARE));
      icons.style.setProperty('--ico', `${ico}px`);
      const k = `all|${w}|${list.map((x) => x.id).join()}|${now.front}`;
      if (k !== fitted) {
        fitted = k;
        const items = list.map(iconButton), lines: HTMLElement[] = [];
        for (let i = 0; i < items.length; i += per) { const line = el('div', 'irow'); line.append(...items.slice(i, i + per)); lines.push(line); }
        icons.replaceChildren(...lines); geom = [];   // rebuilt: measure again on the next move
      }
      return;
    }
    icons.classList.remove('grid');
    if (!list.length) { fitted = ''; icons.replaceChildren(el('p', 'empty', "Couldn't list your apps just now")); return; }
    const rows = size === 'L' ? 2 : 1;
    const perRow = Math.max(1, Math.floor((w + GAP) / (MIN + GAP) - SPARE));
    const room = perRow * (frontOnly ? 1 : rows), more = list.length > room;
    const shown = list.slice(0, more ? room - 1 : room);
    const inRow = Math.min(perRow, Math.ceil((shown.length + (more ? 1 : 0)) / rows));
    const ico = Math.max(MIN, Math.min(MAX, Math.floor((w - GAP * (inRow - 1)) / (inRow + SPARE))));
    icons.style.setProperty('--ico', `${ico}px`);
    icons.style.setProperty('--per-row', String(inRow));
    const k = `${w}|${rows}|${shown.map((x) => x.id).join()}|${list.length}|${now.front}`;
    if (k === fitted) return;
    fitted = k;
    const items = shown.map(iconButton);
    if (more) {
      const plus = button('ico more', `Show all ${list.length} apps`, () => showAll(true));
      plus.textContent = `+${list.length - shown.length}`;
      items.push(plus);
    }
    // Each row its own line, so the layout never packs more into one row than planned (magnifying needs the plan).
    const lines: HTMLElement[] = [];
    for (let i = 0; i < items.length; i += inRow) { const line = el('div', 'irow'); line.append(...items.slice(i, i + inRow)); lines.push(line); }
    icons.replaceChildren(...lines); geom = [];   // rebuilt: measure again on the next move
  };
  // The Dock's magnification, row by row: icons near the pointer grow, falling off smoothly with distance. They
  // really take the room (width, not a scale), so neighbours move apart. Measured from resting places, so the row
  // doesn't chase the pointer as it spreads.
  // Rows' resting geometry, measured once as the pointer comes in (icons growing mustn't move what we measure),
  // then one update per frame however fast the pointer moves.
  let geom: { top: number; bottom: number; left: number; kids: HTMLElement[] }[] = [], frame = 0, px = 0, py = 0;
  const measure = () => {
    const ico = parseFloat(icons.style.getPropertyValue('--ico')) || 40, grid = icons.classList.contains('grid');
    geom = ([...icons.children] as HTMLElement[]).map((line) => {
      const box = line.getBoundingClientRect(), kids = [...line.children] as HTMLElement[];
      const span = kids.length * ico + (kids.length - 1) * GAP;
      return { top: box.top, bottom: box.bottom, left: grid ? box.left : box.left + (box.width - span) / 2, kids };
    });
  };
  const paint = () => {
    frame = 0;
    const ico = parseFloat(icons.style.getPropertyValue('--ico')) || 40, reach = ico * 2.5;
    if (!geom.length) return;
    // One row magnifies: the one whose resting middle is nearest the pointer.
    const near = geom.reduce((best, r) => (Math.abs((r.top + r.bottom) / 2 - py) < Math.abs((best.top + best.bottom) / 2 - py) ? r : best), geom[0]);
    for (const r of geom) r.kids.forEach((b, i) => {
      const d = r === near ? Math.abs(px - (r.left + i * (ico + GAP) + ico / 2)) : Infinity;
      const size = ico * (1 + GROW * Math.max(0, Math.cos(Math.min(1, d / reach) * Math.PI / 2)));
      b.style.width = b.style.height = `${size}px`;
    });
  };
  const rest = () => {
    cancelAnimationFrame(frame); frame = 0; geom = [];
    icons.classList.remove('magnifying');
    icons.querySelectorAll<HTMLElement>('.ico').forEach((b) => { b.style.width = b.style.height = ''; });
  };
  icons.addEventListener('pointerenter', () => { if (!matchMedia('(prefers-reduced-motion: reduce)').matches) { rest(); measure(); icons.classList.add('magnifying'); } });
  icons.addEventListener('pointermove', (e) => {
    if (!icons.classList.contains('magnifying')) return;   // Reduce Motion, or not entered yet
    if (!geom.length) measure();
    px = e.clientX; py = e.clientY;
    if (!frame) frame = requestAnimationFrame(paint);
  });
  icons.addEventListener('pointerleave', rest);
  let readSinceOpen = false, withTabs = false;   // withTabs: the last read included the browser's tabs
  const read = (tabs: boolean) => {
    if (reading) return;
    reading = true;
    readSinceOpen = true;
    withTabs = tabs;
    fetch(tabs ? '/apps' : '/apps?tabs=0').then((r) => r.json() as Promise<AppsNow>).then((v) => { now = v; }).catch(() => { now ??= { front: '', apps: [] }; }).finally(() => { reading = false; readAt = performance.now(); a.changed(); });
  };
  return {
    id: 'apps', root,
    fit: fill,
    reset: () => { if (all) showAll(false); readSinceOpen = false; },   // opening again: the row, and a fresh read
    update(_d, s, active) {
      // While its page shows: everything, every 3 s. As the panel opens on another page: the apps alone, once, so the
      // page is ready (and the right height) before you swipe to it. Tabs (and macOS's first-time prompt to allow
      // reading them) only once the page is actually showing.
      if (active && (performance.now() - readAt > 3000 || !withTabs)) read(true);
      else if (!active && !readSinceOpen) read(false);
      if (!active && all) showAll(false);                         // swiped away: back to the row next time
      if (!now) return;
      size = s;
      const b = now.browser, maxTabs = size === 'L' ? 6 : 4;
      const k = JSON.stringify([now.front, now.apps.map((x) => x.id), b?.total, b?.readable, b?.tabs.slice(0, 12), size, all]);
      if (k === key) return;
      key = k;
      setText(lbl, all ? `All apps · ${now.apps.length}` : b?.readable ? `${b.name} · ${b.total} tab${b.total === 1 ? '' : 's'}` : b ? b.name : 'Apps');
      if (frontOnly) {
        // The panel's header already names the app (icon and name): here only what's new, the tab count, and Hide.
        headIcon.hidden = true;
        setText(headName, b?.readable ? `${b.total} tab${b.total === 1 ? '' : 's'} open` : b ? '' : 'Switch to');
      }
      back.replaceChildren(...(all ? [button('pill', 'Back', () => showAll(false))] : []));
      // The active tab and the next few after it, so the list shows where you are.
      const at = b ? Math.max(0, b.tabs.findIndex((t) => t.active)) : 0;
      const from = b ? Math.max(0, Math.min(at - 1, b.tabs.length - maxTabs)) : 0;
      const shown = b && !all ? b.tabs.slice(from, from + maxTabs) : [];
      tabs.hidden = !b || all;
      tabs.replaceChildren(...(b && !b.readable ? [el('p', 'empty', `Couldn't read ${b.name}'s tabs. The first time, macOS asks: allow it, then hover again.`)] : []),
        ...shown.map((t) => {
          const row = el('button', `tab${t.active ? ' on' : ''}`);
          row.type = 'button';
          row.title = t.site ? `${t.title} · ${t.site}` : t.title;
          row.append(el('i'), el('span', 'one', t.title));
          if (t.site && size !== 'S') row.append(el('small', '', t.site));
          row.onclick = (e) => { e.stopPropagation(); a.app(b!.id, t.index); };
          // × closes it (shows on hover). A span, not a button inside a button.
          const x = el('span', 'tab-x');
          x.setAttribute('role', 'button'); x.setAttribute('aria-label', `Close ${t.title}`); x.title = 'Close tab'; x.tabIndex = 0;
          const close = () => {   // once per row, and only that tab: the server checks its title still matches
            if (row.classList.contains('closing')) return;
            row.classList.add('closing');
            post({ app: b!.id, close: t.index, title: t.title });
          };
          x.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); close(); } };
          x.textContent = '×';
          x.onclick = (e) => { e.stopPropagation(); close(); };
          row.append(x);
          return row;
        }));
      list = frontOnly ? now.apps.filter((x) => x.id !== now!.front) : now.apps;   // the Now page: the others, to jump to
      fill();
    },
  };
}

/** The open island's content: the widgets picked, in columns, with page dots when they don't all fit. */
/**
 * The open island's content. Pages sit side by side on a strip; a two-finger swipe drags the strip with your
 * fingers (rubber-banding at the ends), and letting go snaps to the nearest page, as macOS does. Dots jump.
 */
export class Deck {
  readonly root: HTMLElement;
  private readonly track: HTMLElement;
  private readonly strip: HTMLElement;
  private readonly dots: HTMLElement;
  private readonly notes: HTMLElement;
  private readonly actions: DeckActions;
  private readonly all: Record<WidgetId, Widget>;
  // The "Now" page has its own music and app widgets (a widget's view can only be in one place at a time).
  private readonly nowMusic: Widget;
  private readonly nowApp: Widget;
  private readonly nowCall: Widget;
  private on: WidgetId[] = [...DEFAULT_WIDGETS];
  private cols = 4;
  private home: Home = 'now';
  private page = 0;
  private count = 1;         // pages now
  private widest = 1;        // the most columns any page has: the panel is as wide as that
  private drag = 0;          // px the strip is dragged from its page, while a swipe is under way
  private settle = 0;        // timer: the swipe has ended (no wheel events for a moment)
  private built = '';
  private notesKey = '';
  private readonly resized: ResizeObserver;

  constructor(root: HTMLElement, actions: DeckActions) {
    this.root = root;
    this.track = root.querySelector<HTMLElement>('.deck-grid')!;
    this.strip = el('div', 'deck-strip');
    this.track.replaceChildren(this.strip);
    // A page whose content grows or shrinks (tabs arriving, a song starting): the panel follows at once, not on
    // the next redraw. Not while a swipe is under way: place() handles that.
    this.resized = new ResizeObserver(() => { if (!this.drag) this.place(0, this.strip.classList.contains('snap')); });
    this.dots = root.querySelector<HTMLElement>('.deck-dots')!;
    this.notes = root.querySelector<HTMLElement>('.deck-notes')!;
    this.actions = actions;
    this.all = { sessions: sessionsWidget(), bob: bobWidget(actions), music: musicWidget(actions), calendar: calendarWidget(actions), apps: appsWidget(actions) };
    this.nowMusic = musicWidget(actions);
    this.nowApp = appsWidget(actions, true);
    this.nowCall = callWidget(actions);
    // Two-finger swipes. The strip follows your fingers (painted once a frame), snaps once you've gone half a page or
    // let go, and the trackpad's momentum after a snap is swallowed, so it never starts a second, jerky swipe.
    let frame = 0, locked = 0, heights: number[] | null = null;
    const paint = () => {
      frame = 0;
      const n = this.count, w = this.track.clientWidth || 1;
      const edge = (this.page === 0 && this.drag > 0) || (this.page === n - 1 && this.drag < 0);   // past the ends: a little give (rubber band)
      const shown = Math.max(-w, Math.min(w, edge ? this.drag * 0.3 : this.drag));
      if (!edge && Math.abs(shown) >= w * 0.5) { snap(shown < 0 ? this.page + 1 : this.page - 1); return; }   // halfway: it's going there
      this.place(shown, false, heights);
    };
    const snap = (to: number) => {
      clearTimeout(this.settle); cancelAnimationFrame(frame); frame = 0;
      this.drag = 0; heights = null;
      locked = window.setTimeout(() => { locked = 0; }, 250);   // the momentum tail: ignored until it's quiet
      this.go(Math.max(0, Math.min(this.count - 1, to)));
    };
    root.addEventListener('wheel', (e) => {
      if (this.count < 2 || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      if (locked) { clearTimeout(locked); locked = window.setTimeout(() => { locked = 0; }, 250); return; }
      // Measured once per swipe: every page's height (reading layout on each event is what made it stutter).
      heights ??= [...this.strip.children].map((c) => (c as HTMLElement).getBoundingClientRect().height);
      this.drag -= e.deltaX;
      if (!frame) frame = requestAnimationFrame(paint);
      clearTimeout(this.settle);
      // Fingers up (no events for a moment) short of halfway: past a fifth of a page goes on, else back.
      this.settle = window.setTimeout(() => {
        const w = this.track.clientWidth || 1, d = this.drag;
        snap(d < -w * 0.2 ? this.page + 1 : d > w * 0.2 ? this.page - 1 : this.page);
      }, 90);
    }, { passive: true });
  }

  /** Menu bar › Panel: which widgets, in what order, how many side by side, and where it opens. */
  configure(on: string[] | undefined, cols: number | undefined, home?: string) {
    this.home = home === 'first' || home === 'last' || home === 'smart' ? home : 'now';
    this.built = '';   // the Now page comes and goes with the setting
    const picked = (Array.isArray(on) ? on : DEFAULT_WIDGETS).filter((w): w is WidgetId => (WIDGETS as string[]).includes(w));
    const next = picked.length ? picked : [...DEFAULT_WIDGETS];   // the same fallback the menu shows
    if (next.join() === this.on.join() && (cols ?? 4) === this.cols) return;   // another menu tick (mute...): stay on this page
    this.on = next;
    this.cols = cols ?? 4;
    this.page = 0;
  }

  /**
   * "What you're doing" (Opens on › Now): music while it plays, and the app you're in, side by side; just one of them
   * when the other isn't there (or when the app in front is the music player itself). Nothing to show: no Now page.
   */
  private nowPage(d: DeckData): Widget[] {
    if (this.home !== 'now' && !d.call) return [];   // a call always gets the Now page
    const player = d.music?.player ?? '';   // Spotify, Music, or the browser a video is playing in
    const music = !!d.music;   // a song in the player, playing or paused: pausing it never takes the widget (and its Play) away
    const app = !!d.front && !(music && d.front.id === player);
    // On a call, it comes first (and the app you're in is the call app: no need for both).
    const call = !!d.call, callApp = call && d.front?.id === d.call?.player;
    return [...(call ? [this.nowCall] : []), ...(music ? [this.nowMusic] : []), ...(app && !callApp ? [this.nowApp] : [])].slice(0, 3);
  }
  /** Every page: the Now page (if any) first, then your widgets, `cols` side by side. */
  private pagesOf(d: DeckData) {
    const now = this.nowPage(d), { cols, pages: mine } = pages(this.on, this.cols);
    const list = [...(now.length ? [{ widgets: now, cols: now.length, now: true }] : []),
      ...mine.map((p) => ({ widgets: p.map((id) => this.all[id]), cols, now: false }))];
    return list;
  }
  get width() { return DECK_WIDTH[Math.max(1, Math.min(4, this.widest))]; }

  /** The strip at the current page, moved by `dx` px; `ease` animates it there (a snap) instead of following a finger. */
  private place(dx: number, ease: boolean, heights?: number[] | null) {
    this.strip.classList.toggle('snap', ease);
    this.strip.style.transform = `translateX(calc(${-this.page} * (100% + var(--page-gap)) / var(--pages) + ${dx}px))`;
    // As tall as the page showing. Mid-swipe, as tall as the taller of it and the page coming in, so neither is
    // cut off (the cover's corners, the second row of apps); it settles to the new page's height as it snaps.
    const h = (i: number) => heights?.[i] ?? (this.strip.children[i] as HTMLElement | undefined)?.getBoundingClientRect().height ?? 0;   // exact: never a half-pixel short
    const next = dx < 0 ? this.page + 1 : dx > 0 ? this.page - 1 : this.page;
    const tall = Math.ceil(Math.max(h(this.page), h(next)));
    if (tall) this.track.style.height = `${tall}px`;
  }

  private go(p: number) {
    this.page = Math.max(0, Math.min(this.count - 1, p));
    this.place(0, true);
    this.dots.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === this.page));
    this.actions.changed();
  }

  /**
   * The panel is opening: which page it opens on (menu bar › Panel › Opens on). "What you're doing": the Now page.
   * "What needs you": a session waiting, else the song playing, else the first page. "The first page". "Where I left off".
   */
  opened(d: DeckData) {
    [...this.on.map((id) => this.all[id]), this.nowMusic, this.nowApp, this.nowCall].forEach((w) => w.reset?.());
    const all = this.pagesOf(d), pageOf = (w: Widget) => all.findIndex((p) => p.widgets.includes(w));
    let to = this.page;
    if (this.home === 'first' || this.home === 'now' || d.call) to = 0;   // on a call: the Now page, where the call is
    if (this.home === 'smart' && !d.call) {   // on a call, the Now page (with the call) stays first
      const needs = d.sessions.some((r) => r.kind === 'waiting' || r.kind === 'approval') ? pageOf(this.all.sessions) : -1;
      const music = d.music?.playing ? pageOf(this.all.music) : -1;
      to = needs >= 0 ? needs : music >= 0 ? music : 0;
    }
    to = Math.max(0, Math.min(all.length - 1, to));
    if (to !== this.page) { this.page = to; this.place(0, false); this.dots.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === to)); }
  }

  /** The top bar, whatever widgets are picked: Join for a meeting about to start, Update for a newer Bob. */
  private note(d: DeckData) {
    const now = Date.now();
    const meeting = d.meetings.filter((m) => m.at && m.at - now < 5 * 60_000 && now < m.at + 10 * 60_000).sort((x, y) => x.at! - y.at!)[0];
    const key = `${meeting?.id ?? ''}|${d.update?.title ?? ''}`;
    if (key === this.notesKey) return;
    this.notesKey = key;
    const items: HTMLElement[] = [];
    if (meeting?.url) {
      const b = button('pill primary', `Join ${meeting.title}`, () => this.actions.join(meeting.url!));
      b.textContent = '';
      b.append(el('span', 'one', `Join ${meeting.title}`));
      items.push(b);
    }
    // One at a time: a meeting about to start comes first.
    if (d.update?.url && !items.length) items.push(button('pill', `Update to ${d.update.title.replace(/^Bob\s*/, '')}`, () => this.actions.join(d.update!.url!)));
    this.notes.replaceChildren(...items);
  }

  /** Redraws what changed: web/main.ts calls it a few times a second while the panel is open. */
  update(d: DeckData) {
    const all = this.pagesOf(d);
    this.widest = Math.max(...all.map((p) => p.cols));
    const sizeOf = (cols: number) => { const cell = (this.width - 2 * PAD) / cols; return cell >= 400 ? 'L' as const : cell >= 300 ? 'M' as const : 'S' as const; };
    const ids = (p: { widgets: Widget[]; now: boolean }) => `${p.now ? 'now:' : ''}${p.widgets.map((w) => w.id).join()}`;
    const key = `${all.map(ids).join('|')}|${this.cols}|${this.widest}`;
    if (key !== this.built) {
      const wasNow = this.built.startsWith('now:'), isNow = all[0]?.now ?? false;
      if (wasNow !== isNow && this.built) this.page = Math.max(0, this.page + (isNow ? 1 : -1));   // stay on the same page as the Now page comes or goes
      this.built = key;
      this.count = all.length;
      if (this.page >= all.length) this.page = 0;
      this.strip.style.setProperty('--pages', String(all.length));
      this.strip.replaceChildren(...all.map((p) => {
        const page = el('div', `deck-page${p.now ? ' now' : ''}`);
        page.style.setProperty('--cols', String(p.cols));
        page.dataset.size = sizeOf(p.cols);
        // Unfolding order (index.html .unfold): the middle column first, then outward, like pages opening.
        p.widgets.forEach((w, i) => w.root.style.setProperty('--d', String(Math.abs(i - (p.widgets.length - 1) / 2))));
        page.append(...p.widgets.map((w) => w.root));
        return page;
      }));
      this.resized.disconnect();
      for (const page of this.strip.children) this.resized.observe(page);
      this.dots.hidden = all.length < 2;
      this.dots.replaceChildren(...all.map((p, i) => {
        const b = button(i === this.page ? 'on' : '', `Page ${i + 1}: ${p.now ? 'Now' : p.widgets.map((w) => NAMES[w.id]).join(', ')}`, () => this.go(i));
        b.textContent = '';
        return b;
      }));
      this.place(0, false);   // the right height now: the first frame shows the whole page, never a clipped one
      requestAnimationFrame(() => { all.forEach((p) => p.widgets.forEach((w) => w.fit?.())); this.place(0, false); });   // widths are known once laid out
    }
    all.forEach((p, i) => p.widgets.forEach((w) => w.update(d, sizeOf(p.cols), i === this.page)));
    if (!this.drag) this.place(0, this.strip.classList.contains('snap'));   // keep the height right as content changes
    this.note(d);
  }
}
