import type { BuddyEvent, Card } from '../server/events';

const clock = () => Date.now() / 1000;   // wall time, seconds: the animation clock can be paused, and saved cards outlive a restart
const SAVED = 'bob.sessions';
const LEAVE_MS = 700;     // the tiles' pop played backwards (#tiles.leaving in index.html): .42 s + 7 × 40 ms stagger
const SHOW_FOR = 5_000;    // ms the tiles stay after you use the notch or a shortcut; then only the notch is left
const REMIND_EVERY = 30;   // s between reminder chimes while a session waits on you
const MAX_REMINDERS = 3;
const DONE_FOR = 10 * 60;  // s a finished session keeps its tile once you've opened it
const UNSEEN_FOR = 24 * 3600;   // ...and until you do, up to a day
const QUIET_FOR = 30 * 60; // s without events before a session's tile goes

/** One session in the panel's Claude Code widget. */
export interface SessionRow {
  id: string; title: string; status: string; color: string; open: () => void;
  kind: 'approval' | 'waiting' | 'task' | 'pr' | 'fail' | 'build' | 'done' | 'failed' | 'working';
}

interface Session {
  project?: string; title?: string; activity: string; since: number; last: number; state?: string;
  badge?: NonNullable<BuddyEvent['badge']>;                     // a PR it opened, its tests or build failing
  confirm?: boolean;                                            // his hands asking Allow / Cancel
  unseen?: boolean;                                             // finished or has news, and you haven't opened it yet
}

// Tile icons (16×16, stroked): what kind of thing the tile is. Plain sessions keep their colour square.
const ICON = {
  ask: 'M3 3.5h10v7.5H8l-3 2.5V11H3z',
  shield: 'M8 1.5l5 2v4c0 3.5-2.4 5.5-5 7-2.6-1.5-5-3.5-5-7v-4z',
  pr: 'M4.5 3v10M11.5 7v6M11.5 7a3 3 0 0 0-3-3h-4',
  fail: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6',
  build: 'M2.5 13.5l5.5-5.5M6.5 2.5l7 7-2 2-7-7z',
  task: 'M3 2l10 5-4.2 1.4L7.4 13z',
  meeting: 'M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2v3M10.5 2v3',
  focus: 'M12.5 10A5.5 5.5 0 0 1 6 3.5a5.5 5.5 0 1 0 6.5 6.5z',
  update: 'M8 2v8.5M4.5 7L8 10.5 11.5 7M3 13.5h10',
  playing: 'M5 2.5l8 5.5-8 5.5z',
  paused: 'M5.5 3v10M10.5 3v10',
  call: 'M5.2 2.5 3 3.4c-.6 2.9 1.6 6.8 4.4 8.9l1.6.9 2.2-1.6-1.8-2-1.5.8c-1-.7-2-1.9-2.4-3.1l1.2-1.1-.9-2.5z',
};
const SVG = 'http://www.w3.org/2000/svg';
function icon(d: string) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

/**
 * What makes him useful rather than decorative: click him to jump to the terminal that needs you
 * (or the latest one), hover for what each session is doing, and a few reminder chimes while a
 * session is waiting for your OK.
 */
export class Presence {
  private readonly sessions = new Map<string, Session>();
  private readonly cards = new Map<string, Card>();   // meetings and the focus timer
  private readonly dismissed = new Set<string>();     // cards whose tile you closed with ×; the ear still shows them
  private waiting?: string;          // session waiting for you
  private latest?: string;
  private remindAt = 0;
  private reminders = 0;
  private showing = false;
  private renderedAt = 0;
  private shown = false;
  private hideTimer = 0;
  private onTile = false;   // the pointer is on a tile: they stay up
  private leaveTimer = 0;
  /** Off in the test lab while it keeps the tiles open. */
  private auto = true;
  get autoHide() { return this.auto; }
  set autoHide(on: boolean) { this.auto = on; if (on && this.showing) this.show(); }   // the 5 s start over, so they do go
  /** Tray › Show Claude Code sessions. Off: only his own hands' tile and questions show. */
  sessionsOn = true;
  /** Off when the panel (web/panel.ts) shows sessions and cards instead of the tiles under the island. */
  tilesOn = true;


  constructor(
    private readonly target: HTMLElement,      // click: open the terminal that needs you
    hover: HTMLElement,                         // hover: list what each session is doing
    private readonly card: HTMLElement,
    private readonly color: (session?: string) => string,
    private readonly remind: () => void,
    private readonly active: () => boolean,   // false in the debug labs, where the canvas orbits
  ) {
    let down: { x: number; y: number } | undefined;
    // Screen px, not client px: when you drag the window by his body, client coordinates don't change.
    target.addEventListener('pointerdown', (e) => { down = { x: e.screenX, y: e.screenY }; });
    target.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.screenX - down.x, e.screenY - down.y) < 5 && this.active()) this.open();
      down = undefined;
    });
    // Saved before the seven states: failed_turn/error are 'failed', the old kinds of work are 'working'.
    const OLD: Record<string, string> = { failed_turn: 'failed', error: 'failed', reading: 'working', typing: 'working', running: 'working', thinking: 'working' };
    try {
      for (const [id, s] of JSON.parse(localStorage.getItem(SAVED) ?? '[]') as [string, Session][]) {
        if (s.state && OLD[s.state]) s.state = OLD[s.state];
        this.sessions.set(id, id === 'hands' ? { ...s, unseen: false } : s);
      }
    } catch { /* none saved */ }
    // Hovering or clicking the island, or a tile: the tiles show (again) for SHOW_FOR. A tile, not the row: the row
    // is 440 px wide, and passing under the menu bar over its empty part kept them up for good.
    // While the pointer rests on a tile they stay; the SHOW_FOR starts over when it leaves.
    for (const type of ['pointerenter', 'pointerdown']) hover.addEventListener(type, () => this.show());
    const onTile = (t: EventTarget | null) => t instanceof Element && !!t.closest('#tiles .tile');
    // On the document: tiles are re-made every second, so the one under the pointer never says it was left.
    const track = (now: boolean) => { if (now !== this.onTile) { this.onTile = now; if (this.showing) this.show(); } };
    document.addEventListener('pointerover', (e) => track(onTile(e.target)));
    document.addEventListener('pointerleave', () => track(false));
    card.addEventListener('pointerdown', () => this.show());
  }

  note(ev: BuddyEvent) {
    const now = clock(), id = ev.session ?? '';
    if (ev.merged !== undefined) {   // a PR got merged, from whichever session: its "PR #N ready" tile goes back to the session's state
      for (const s of this.sessions.values()) {
        if (s.badge?.kind !== 'pr') continue;   // ponytail: by number alone, so another repo's PR with that number clears too; rare and only a tile
        if (ev.merged === true ? s.project === ev.project : s.badge.url?.endsWith(`/pull/${ev.merged}`)) s.badge = undefined;
      }
    }
    if (ev.badge !== undefined) {   // a PR opened or a test run, from the PostToolUse hooks (server/events.ts)
      const s = this.sessions.get(id) ?? { activity: '', since: now, last: now };
      s.project = ev.project ?? s.project;
      if (ev.badge) { s.badge = ev.badge; s.unseen = true; }
      else if (s.badge && s.badge.kind !== 'pr') s.badge = undefined;   // tests or build pass again
      s.last = now;
      this.sessions.set(id, s);
    }
    if (ev.state) {
      const s = this.sessions.get(id) ?? { activity: '', since: now, last: now };
      s.project = ev.project ?? s.project;
      s.title ??= ev.title;   // the session's first prompt you sent while he watched, like the app's session title
      if (ev.bubble) s.activity = ev.bubble;
      s.last = now;
      s.state = ev.state === 'failed' && !ev.ended ? 'working' : ev.state;   // a failed tool mid-turn: still working
      s.confirm = !!ev.confirm;
      // Finished: waits for you to look. Any new prompt means you're back in it.
      // His own hands' tasks you watched happen: their card leaves 10 min after, like a session you've opened.
      s.unseen = id === 'hands' ? false : s.state === 'done' || s.state === 'failed' ? true : s.state === 'listening' ? false : s.unseen;
      this.sessions.delete(id); this.sessions.set(id, s);     // most recent last
      if (this.sessions.size > 16) this.sessions.delete(this.sessions.keys().next().value!);
      this.latest = id;
    }
    this.save();
    if (ev.state === 'needs_attention') { this.waiting = id; this.remindAt = now + REMIND_EVERY; this.reminders = 0; }
    else if (ev.state && id === this.waiting) this.waiting = undefined;   // that session moved on: you answered
    this.render();
  }

  /** Cards survive a restart: what finished while he was closed still waits for you. Not "needs you": that question is gone. */
  private save() {
    const keep = [...this.sessions].map(([id, s]) => [id, s.state === 'needs_attention' ? { ...s, state: 'done' } : s]);
    localStorage.setItem(SAVED, JSON.stringify(keep));
  }

  /** A meeting or the focus timer (server/ambient.ts): a tile of its own, not a session. */
  setCard(ev: BuddyEvent) {
    if (ev.card) { this.cards.set(ev.card.id, ev.card); this.dismissed.delete(ev.card.id); }   // news about it: its tile is back
    if (ev.uncard) { this.cards.delete(ev.uncard); this.dismissed.delete(ev.uncard); }
    this.render();
  }

  /** What stays in the right ear between messages: a meeting about to start, the focus timer, the song playing. */
  status(): { text: string; meta?: string; icon: 'clock' | 'timer' | 'note'; tint: string } | undefined {
    const ms = clock() * 1000, mins = (at = ms) => Math.max(0, Math.round((at - ms) / 60_000));
    const c = (kind: Card['kind']) => [...this.cards.values()].find((x) => x.kind === kind);
    const focus = c('focus'), music = c('music');
    const meeting = [...this.cards.values()].filter((x) => x.kind === 'meeting' && x.at && ms < x.at + 10 * 60_000).sort((a, b) => a.at! - b.at!)[0];
    if (meeting?.at) return { text: meeting.title, meta: mins(meeting.at) ? `in ${mins(meeting.at)}m` : 'now', icon: 'clock', tint: '#ff9f0a' };
    if (focus?.at) return { text: focus.title, meta: `${mins(focus.at)}m left`, icon: 'timer', tint: '#bf5af2' };
    if (music?.playing) return { text: music.note ? `${music.title} — ${music.note}` : music.title, icon: 'note', tint: '#ff375f' };
  }

  /** True while some session is waiting for you (the bubble stays up until then). */
  get isWaiting() { return this.waiting !== undefined && (this.sessionsOn || this.waiting === 'hands'); }

  update() {
    const now = clock();
    if (this.showing && now > this.renderedAt + 1) this.render();   // keep minutes and states fresh
    if (!this.isWaiting || now < this.remindAt || this.reminders >= MAX_REMINDERS) return;
    this.reminders++;
    this.remindAt = now + REMIND_EVERY;
    this.remind();
  }

  /** thread: open the session's conversation in the Claude app instead of the app it runs in. */
  open(session = this.waiting ?? this.latest, thread = false, url?: string) {
    if (session === 'hands') return;   // his own question is already open in the island
    fetch('/focus', { method: 'POST', body: JSON.stringify({ session, thread, url }) }).catch(() => {});
  }

  /** Hover: one black square per live session, under the island; the one waiting for you first. Click: its thread in Claude. */
  /** Sessions worth showing now, newest first: real sessions (a project folder) and his hands. Dance, the demo and the timer carry no project. */
  private live(now: number) {
    return [...this.sessions.entries()].reverse().filter(([id, s]) => (id === 'hands' || (this.sessionsOn && s.project)) &&
      now - s.last < (s.unseen ? UNSEEN_FOR : s.state === 'done' || s.state === 'failed' ? DONE_FOR : QUIET_FOR));
  }
  /** Needs you → failed → PR ready → working → done; newest first within each (the sort is stable). */
  private rank = ([id, s]: [string, Session]) => id === this.waiting ? 0 : s.badge && s.badge.kind !== 'pr' ? 1 : s.badge?.kind === 'pr' ? 2
    : s.state === 'done' || s.state === 'idle' || s.state === 'failed' ? 5 : 3;

  /** For the panel's Claude Code widget: one row per session, the one that needs you first. */
  sessionRows(): SessionRow[] {
    const now = clock();
    return this.live(now).sort((a, b) => this.rank(a) - this.rank(b)).map(([id, s]) => {
      const d = this.describe(id, s, now);
      return { id, kind: d.kind, title: d.title, status: d.status, color: this.color(s.project ?? id), open: d.click };
    });
  }
  /** Meetings, the focus timer and the update: the cards you haven't put away. */
  cardList(): Card[] { return [...this.cards.values()].filter((c) => !this.dismissed.has(c.id)); }
  /** Put a card away (the panel's ×): the "held back" list once read goes for good, others until news about them. */
  dismiss(id: string) {
    const c = this.cards.get(id);
    if (c?.kind === 'focus' && !c.at) this.cards.delete(id); else this.dismissed.add(id);
  }
  /** The song in the player (playing or paused), whether or not its tile was put away. */
  get music(): Card | undefined { return this.cards.get('music'); }

  private render() {
    this.target.style.cursor = this.active() ? 'pointer' : '';
    const now = (this.renderedAt = clock());
    const live = this.live(now);
    const ms = now * 1000, MIN = 60_000;
    // A meeting counts from 5 min before until 10 min after it starts; then it's gone.
    for (const c of this.cards.values()) if (c.kind === 'meeting' && ms >= (c.at ?? 0) + 10 * MIN) { this.cards.delete(c.id); this.dismissed.delete(c.id); }
    if (!this.tilesOn) { this.card.hidden = true; return; }
    const cards = [...this.cards.values()].filter((c) => !this.dismissed.has(c.id));
    const rank = this.rank;
    const cardRank = (c: Card) => c.kind === 'meeting' ? ((c.at ?? 0) - ms < 2 * MIN ? 0.5 : 4) : c.kind === 'update' ? 4.5 : c.kind === 'music' ? 5.5 : 6;
    type Tile = { rank: number; make: (i: number) => HTMLButtonElement };
    const tiles: Tile[] = [
      ...live.map((e) => ({ rank: rank(e), make: (i: number) => this.sessionTile(e[0], e[1], now, i) })),
      ...cards.map((c) => ({ rank: cardRank(c), make: (i: number) => this.cardTile(c, ms, i) })),
    ];
    tiles.sort((a, b) => a.rank - b.rank);
    const show = this.showing && this.active() && tiles.length > 0;
    if (!show) {
      if (this.shown) {   // fade out (CSS .leaving), then hide
        this.shown = false;
        this.card.classList.add('leaving');
        this.leaveTimer = window.setTimeout(() => { this.card.hidden = true; this.card.classList.remove('leaving'); }, LEAVE_MS);
      } else if (!this.card.classList.contains('leaving')) this.card.hidden = true;
      return;
    }
    clearTimeout(this.leaveTimer);   // shown again mid-fade
    this.card.classList.remove('leaving');
    this.fresh = !this.shown;   // animate in once per hover, not on every refresh
    this.card.hidden = false;
    this.shown = true;
    const next = tiles.slice(0, 8).map((t, i) => t.make(i));
    const old = [...this.card.children] as HTMLElement[];
    // Same tiles as on screen (this runs every second): keep them and take only the new clicks. Re-made under the
    // pointer, a tile loses its hover for a frame and its × pops in again: it blinks. Inline styles differ (pop or not).
    const looks = (el: Element) => el.outerHTML.replace(/ style="[^"]*"/g, '');
    if (old.length === next.length && old.every((o, i) => looks(o) === looks(next[i]))) {
      old.forEach((o, i) => {
        o.onclick = next[i].onclick;
        const x = o.querySelector<HTMLElement>('.x');
        if (x) x.onclick = next[i].querySelector<HTMLElement>('.x')!.onclick;
      });
    } else this.card.replaceChildren(...next);
  }

  private fresh = false;
  /** You used the notch or a shortcut (talk, hands-free, dictation): the tiles appear at once, for SHOW_FOR. */
  show() {
    clearTimeout(this.hideTimer);
    if (!this.showing) { this.showing = true; this.render(); }
    this.hideTimer = window.setTimeout(() => { if (this.autoHide && this.showing && !this.onTile) { this.showing = false; this.render(); } }, SHOW_FOR);
  }
  /** The × in a tile's corner (shown on hover): puts the tile away without opening it. */
  private closable<T extends HTMLElement>(tile: T, close: () => void): T {
    const x = document.createElement('span');
    x.className = 'x';
    x.setAttribute('role', 'button');
    x.setAttribute('aria-label', 'Dismiss');
    x.title = 'Dismiss';
    x.append(icon('M5 5l6 6M11 5l-6 6'));
    x.onclick = (e) => { e.stopPropagation(); close(); this.render(); };
    tile.append(x);
    return tile;
  }
  /** Everything gone: sessions and tiles (the test lab starts and resets with this). */
  clear() {
    this.sessions.clear(); this.cards.clear();
    this.waiting = this.latest = undefined;
    this.save(); this.render();
  }

  /** One shape for every tile: the project line (or the title) led by its icon or colour dot, the title, one status line. */
  private tile(kind: string, i: number, mark: string | undefined, title: string, status: string, above = '', tip = '') {
    const tile = document.createElement('button');
    tile.className = `tile ${kind}`;
    tile.style.setProperty('--i', String(i));
    if (!this.fresh) tile.style.animation = 'none';
    tile.title = tip;
    let dot: Element;
    if (mark?.startsWith('M')) dot = icon(mark);
    else { dot = document.createElement('i'); (dot as HTMLElement).style.background = mark ?? '#888'; }
    const head = document.createElement('div'), name = document.createElement('b'), state = document.createElement('small');
    head.className = 'head';
    name.textContent = title;
    state.textContent = status;
    if (above) { const em = document.createElement('em'); em.textContent = above; head.append(dot, em); tile.append(head, name, state); }
    else { head.append(dot, name); tile.append(head, state); }
    return tile;
  }

  /** What a session's tile or panel row says, and what clicking it does. */
  private describe(id: string, s: Session, now: number) {
    const mins = Math.max(0, Math.round((now - s.since) / 60));
    const waiting = id === this.waiting, done = s.state === 'done' || s.state === 'idle';
    const hands = id === 'hands';
    // His hands, finished: the "last task" tile, named by the app it ended in; click brings that app forward.
    const task = hands && !waiting && (done || s.state === 'failed') && !!s.project;
    const kind: SessionRow['kind'] = waiting ? (s.confirm ? 'approval' : 'waiting') : task ? 'task' : s.badge?.kind ?? (done ? 'done' : s.state === 'failed' ? 'failed' : 'working');
    const seen = (t: string) => (s.unseen ? `${t} · not seen` : t);
    const status = kind === 'approval' ? 'Allow / Cancel' : waiting ? 'Needs you' : task ? s.activity : s.badge ? s.badge.text
      : done ? seen('Done') : s.state === 'failed' ? seen('Stopped') : `Working${mins ? ` · ${mins}m` : ''}`;
    const title = hands ? (task ? s.project! : 'On your Mac') : s.title ?? s.project!;
    const click = () => {
      s.unseen = false; this.save();
      if (task) fetch('/focus', { method: 'POST', body: JSON.stringify({ app: s.project }) }).catch(() => {});
      else this.open(id, true, kind === 'pr' ? s.badge?.url : undefined);
      this.render();
    };
    return { kind, status, title, task, waiting, hands, click };
  }

  private sessionTile(id: string, s: Session, now: number, i: number) {
    const { kind, status, title, waiting, hands, click } = this.describe(id, s, now);
    const mark = { approval: ICON.shield, waiting: ICON.ask, pr: ICON.pr, fail: ICON.fail, build: ICON.build, task: ICON.task }[kind as string]
      ?? this.color(s.project ?? id);   // one colour per project, the same in every session of it
    const tile = this.tile(kind === 'failed' ? 'working' : kind, i, mark, title, status, !hands && s.title ? s.project : '',
      [s.title, s.project, s.activity].filter(Boolean).join(' · '));
    tile.onclick = click;
    // A question still waiting keeps its tile: putting it away wouldn't answer it.
    return waiting ? tile : this.closable(tile, () => { this.sessions.delete(id); if (this.latest === id) this.latest = undefined; this.save(); });
  }

  private cardTile(c: Card, ms: number, i: number) {
    const left = Math.round(((c.at ?? ms) - ms) / 60_000), held = c.held ?? [];
    const status = c.kind === 'update' ? 'Download'
      : c.kind === 'music' ? `${c.playing ? 'Playing' : 'Paused'}${c.note ? ` · ${c.note}` : ''}`
      : c.kind === 'meeting' ? (left > 0 ? `In ${left} min` : 'Now')
      : c.at ? held.length ? `${Math.max(0, left)}m · ${held.length} held` : `${Math.max(0, left)}m left` : `${held.length} while focusing`;
    const tip = c.kind === 'music' ? `${c.url} · click to ${c.playing ? 'pause' : 'play'}` : c.kind === 'update' ? (c.note ?? 'A new version of Bob') : c.kind === 'meeting' ? (c.url ? 'Click to join' : 'No call link') : held.join('\n');
    const tile = c.kind === 'update' && c.note   // the news first: "Bob v0.0.3" above "Watches Codex and Cursor too"
      ? this.tile(c.kind, i, ICON.update, c.note, status, c.title, tip)
      : c.kind === 'music'   // the icon is the state: ▶ while playing, ❚❚ while paused
        ? this.tile(c.playing ? 'music' : 'music paused', i, c.playing ? ICON.playing : ICON.paused, c.title, status, '', tip)
        : this.tile(c.kind, i, ICON[c.kind], c.kind === 'update' ? `${c.title} is out` : c.title, status, '', tip);
    tile.onclick = () => {
      if ((c.kind === 'meeting' || c.kind === 'update') && c.url) fetch('/focus', { method: 'POST', body: JSON.stringify({ url: c.url }) }).catch(() => {});
      if (c.kind === 'music') {   // flip now, then show what the player really did (a failed pause flips back)
        const cmd = c.playing ? 'pause' : 'play', was = c.playing;
        c.playing = !c.playing;
        fetch('/music', { method: 'POST', body: JSON.stringify({ cmd }) })
          .then((r) => r.json() as Promise<{ track: { playing: boolean } | null }>)
          .then(({ track }) => { if (track) c.playing = track.playing; else this.cards.delete(c.id); })
          .catch(() => { c.playing = was; })
          .finally(() => this.render());
      }
      if (c.kind === 'focus' && !c.at) this.cards.delete(c.id);   // "Held back" read: gone
      this.render();
    };
    return this.closable(tile, () => this.dismissed.add(c.id));   // the song's tile comes back when the song or play/pause changes
  }
}
