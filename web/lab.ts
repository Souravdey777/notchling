// ?lab (tray › Open the test lab): try what the notch does, feature by feature, without Claude Code,
// a meeting or a song doing anything. Every button sends the same events the server would, so what you
// see is the real island: bubbles, tiles, questions. Bob's moves and dev knobs sit under More.
import * as THREE from 'three';
import { mapHook, type BuddyEvent, type Card, type State } from '../server/events';
import { SAMPLES } from '../scripts/samples';
import { ONE_SHOT } from './controller';
import type { Bob } from './main';

// The island's tints (index.html), so a chip's dot is the colour he'll show.
const TINT: Partial<Record<State, string>> = {
  listening: '#ff9f0a', working: '#64d2ff', done: '#30d158', needs_attention: '#ffd60a', failed: '#ff453a', dance: '#ff375f',
};
// [label, sample that produces it ('' = play the state directly)]; samples go through the real hook mapping.
const MOVES: [string, string][] = [
  ['idle', ''], ['listening', 'listening'], ['working', 'typing'], ['needs attention', 'needs_attention'],
  ['done', 'done'], ['failed', 'error'], ['dance', 'dance'], ['sleep', ''],
];

// Claude Code, scripted: [delay before this hook (ms), sample from scripts/samples.ts or a hook payload].
type Hook = string | object;
const TASK: [number, Hook][] = [[0, 'listening'], [900, 'reading'], [700, 'searching'], [1500, 'typing'],
  [2500, 'running'], [2000, 'error'], [1800, 'typing'], [2200, 'running'], [2400, 'done']];
const bash = (command: string, extra: object = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, ...extra });
const TESTS_FAIL: [number, Hook][] = [[0, bash('npm test')], [1500, { ...bash('npm test'), hook_event_name: 'PostToolUseFailure' }], [2500, 'done']];
const BUILD_FAIL: [number, Hook][] = [[0, bash('npm run build')], [1500, { ...bash('npm run build'), hook_event_name: 'PostToolUseFailure' }], [2500, 'done']];
const OPENS_PR: [number, Hook][] = [[0, bash('gh pr create --fill')],
  [1500, { ...bash('gh pr create --fill'), hook_event_name: 'PostToolUse', tool_response: 'https://github.com/you/demo-app/pull/42' }], [1500, 'done']];

// Tiles that aren't sessions, as server/ambient.ts and the update check send them.
const in3 = () => Date.now() + 3 * 60_000;
const CARDS: Record<string, () => Card> = {
  meeting: () => ({ id: 'lab-meeting', kind: 'meeting', title: 'Design review', at: in3(), url: 'https://meet.google.com/lab-test' }),
  meetingNow: () => ({ id: 'lab-meeting', kind: 'meeting', title: 'Design review', at: Date.now() + 40_000, url: 'https://meet.google.com/lab-test' }),
  focus: () => ({ id: 'lab-focus', kind: 'focus', title: 'Focus', at: Date.now() + 25 * 60_000, held: [] }),
  held: () => ({ id: 'lab-focus', kind: 'focus', title: 'Held back', held: ['water break', '♪ Midnight City — M83'] }),
  playing: () => ({ id: 'music', kind: 'music', title: 'Midnight City', note: 'M83', playing: true, url: 'Spotify' }),
  paused: () => ({ id: 'music', kind: 'music', title: 'Midnight City', note: 'M83', playing: false, url: 'Spotify' }),
  update: () => ({ id: 'lab-update', kind: 'update', title: 'Bob v9.9.9', url: 'https://github.com/Souravdey777/notchling/releases/tag/v9.9.9', note: 'A test update' }),
  news: () => ({ id: `lab-news-${Date.now()}`, kind: 'news', title: 'Bob’s on Peerlist', note: 'Upvote him', url: 'https://peerlist.io/', at: Date.now() + 60_000 }),
};

const CSS = `
body.lab { background: #1c1c1e; color: #fff; }
#stage { position: fixed; inset: 0 340px 0 0; }
#stage canvas { width: 100%; height: 100%; display: block; }
#lab { position: fixed; top: 0; right: 0; bottom: 0; width: 340px; overflow: auto; box-sizing: border-box; padding: 14px;
  display: flex; flex-direction: column; gap: 10px; font-size: 12px; scrollbar-width: thin; }
#lab .card { background: #000; border-radius: 18px; box-shadow: 0 0 0 1px rgba(255,255,255,.09); padding: 12px 14px 14px; }
#lab h2, #lab summary { margin: 0 0 8px; font-size: 12px; font-weight: 600; color: var(--label2); }
#lab summary { margin: 0; cursor: pointer; list-style: none; display: flex; justify-content: space-between; }
#lab summary::after { content: '›'; transition: transform .2s; } #lab details[open] summary::after { transform: rotate(90deg); }
#lab details[open] summary { margin-bottom: 10px; }
#lab details h2 { margin-top: 14px; }
#lab .now { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; letter-spacing: -.015em; }
#lab .now i, #lab button i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--c, #8e8e93); }
#lab .now small { margin-left: auto; font-size: 11px; font-weight: 500; color: var(--label2); font-variant-numeric: tabular-nums; }
#lab .chips { display: flex; flex-wrap: wrap; gap: 6px; }
#lab button { height: 28px; padding: 0 12px; border: 0; border-radius: 14px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
  font: 600 12.5px/1 inherit; font-family: inherit; color: #fff; background: var(--fill); }
#lab button:hover { background: rgba(118,118,128,.36); } #lab button:active { filter: brightness(.85); }
#lab button.on { background: #0a84ff; }
#lab .rows button.on small { color: rgba(255,255,255,.75); }
/* The island and its tiles centre over Bob, not over the whole page. */
body.lab #island, body.lab #hint, body.lab #tiles, body.lab #mirror { left: calc((100% - 340px) / 2); }
#lab button:focus-visible, #lab input:focus-visible, #lab summary:focus-visible { outline: 2px solid #0a84ff; outline-offset: 2px; }
#lab .rows { display: flex; flex-direction: column; gap: 6px; }
#lab .rows button { height: auto; padding: 8px 12px; border-radius: 12px; flex-direction: column; align-items: flex-start; gap: 2px; text-align: left; }
#lab .rows small { font-size: 11px; font-weight: 400; color: var(--label2); }
#lab label { display: flex; align-items: center; gap: 8px; margin: 6px 0; font-size: 12.5px; cursor: pointer; }
#lab input[type=checkbox] { accent-color: #0a84ff; margin: 0; }
#lab input[type=range] { flex: 1; accent-color: #0a84ff; }
#lab .hint { margin-top: 8px; font-size: 11px; color: var(--label2); }
`;

export function lab(m: Bob) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  // Him, full size: the canvas normally sits in the island's face circle, which clips it to 24 px.
  const stage = Object.assign(document.createElement('div'), { id: 'stage' });
  stage.append(document.querySelector('#island .face canvas')!);
  document.body.prepend(stage);   // first: the island and its tiles stay on top

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  };
  const panel = el('div', { id: 'lab' });
  document.body.append(panel);
  const button = (text: string, click: () => void, tint?: string) => {
    const b = el('button', { onclick: click }, ...(tint !== undefined ? [el('i')] : []), text);
    if (tint) b.style.setProperty('--c', tint);
    return b;
  };
  const check = (text: string, on: boolean, change: (on: boolean) => void) => {
    const box = el('input', { type: 'checkbox', checked: on });
    box.onchange = () => change(box.checked);
    change(on);
    return el('label', {}, box, text);
  };

  // What he's doing now.
  const dot = el('i'), name = el('span'), clock = el('small');
  panel.append(el('div', { className: 'card now' }, dot, name, clock));

  const PROJECT = '/lab/demo-app';   // a folder name, so the session gets a tile under the island
  const fire = (hook: Hook, session = 'lab', cwd = PROJECT) => {
    const ev = mapHook({ session_id: session, cwd, ...(typeof hook === 'string' ? SAMPLES[hook] : hook) as object });
    if (ev) m.handle(ev);
  };
  // The island opens its tiles on hover; the lab keeps it open (More › Options) so you see them at once.
  let pinned = true;
  m.presence.autoHide = !pinned;
  const pin = () => { if (pinned) document.getElementById('island')!.dispatchEvent(new PointerEvent('pointerenter')); };
  let timers: number[] = [];
  let active: HTMLElement | undefined;   // the row that's playing, lit until it's done
  const light = (b?: HTMLElement) => { active?.classList.remove('on'); active = b; b?.classList.add('on'); };
  /** Runs steps one after another: [delay before it (ms), what to do]. A new run stops the last one. */
  const run = (steps: [number, () => void][]) => {
    timers.forEach(clearTimeout);
    m.hold(null);
    let at = 0;
    timers = steps.map(([delay, f]) => window.setTimeout(() => { f(); pin(); }, (at += delay) / m.time.speed));
    timers.push(window.setTimeout(() => light(), (at + 600) / m.time.speed));
  };
  const hooks = (steps: [number, Hook][], session = 'lab', cwd = PROJECT) => run(steps.map(([d, h]) => [d, () => fire(h, session, cwd)]));
  const send = (ev: BuddyEvent) => () => m.handle(ev);
  const amb = (ev: Omit<BuddyEvent, 'session'>) => send({ session: 'ambient', ...ev });
  const tile = (name: string) => amb({ card: CARDS[name]() });

  // Moves: one tap plays it; Loop (under More) keeps it going.
  let loop = false;
  const moveButtons = new Map<string, HTMLButtonElement>();
  const choose = (label: string, sample: string) => {
    const state = (sample ? mapHook(SAMPLES[sample] as object)?.state : label) as State;
    if (sample) fire(sample); else m.play(state);
    m.hold(loop ? state : null);
    for (const [l, b] of moveButtons) b.classList.toggle('on', loop && l === label);
  };
  const moves = (list: [string, string][]) => el('div', { className: 'chips' }, ...list.map(([label, sample]) => {
    const state = (sample ? mapHook(SAMPLES[sample] as object)?.state : label) as State;
    const b = button(label, () => choose(label, sample), TINT[state] ?? '');
    moveButtons.set(label, b);
    return b;
  }));

  // What the island asks the server to do, the lab answers itself, the way the server would: nothing in it
  // opens System Settings, plays your music, opens a link or answers a task that isn't running.
  const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
  const realFetch = window.fetch.bind(window);
  let playing = true;
  window.fetch = (input, init) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    const body = (() => { try { return JSON.parse(String(init?.body ?? '{}')); } catch { return {}; } })();
    if (path === '/confirm') {
      run([[0, send({ session: 'hands', state: 'working', bubble: body.approved ? 'thanks, going ahead' : 'ok, not doing that' })],
        [1500, send({ session: 'hands', state: 'done', ended: true, bubble: body.approved ? 'Sent the email to Sam' : 'Didn’t send it', project: 'Mail' })]]);
      return json({});
    }
    if (path === '/brain') return new Promise((r) => setTimeout(r, 1200)).then(() => json(body.key?.startsWith('sk-ant-api') ? { provider: 'claude' } : { error: body.key ? "That doesn't look like a Claude or Gemini API key." : "I can't find Ollama or LM Studio. Start it, then pick this again." }));
    if (path === '/answer') return json({});
    if (path === '/setup') {
      run([[600, send({ session: 'hands', state: 'needs_attention', bubble: 'I need two permissions first', setup: { accessibility: true, screen: true } })],
        [1200, send({ session: 'hands', state: 'working', bubble: 'all set, on it' })],
        [1500, send({ session: 'hands', state: 'done', ended: true, bubble: 'Ready to use your Mac', project: 'System Settings' })]]);
      return json({});
    }
    if (path === '/music') {
      playing = body.cmd === 'play' ? true : body.cmd === 'pause' ? false : !playing;
      return json({ track: { app: 'Spotify', name: 'Midnight City', artist: 'M83', playing } });
    }
    if (path === '/focus') { m.handle({ session: 'ambient', bubble: `would open ${body.url ?? 'the app'}` }); return json({}); }
    return realFetch(input, init);
  };

  // A feature: a heading, then one row per thing it does.
  const rows = new Map<string, () => void>();   // every row by its label, for the tour
  const feature = (title: string, list: [label: string, note: string, go: () => void][], hint?: string) =>
    panel.appendChild(el('div', { className: 'card' }, el('h2', { textContent: title }),
      el('div', { className: 'rows' }, ...list.map(([label, note, go]) => {
        const b = el('button', {}, label, el('small', { textContent: note }));
        const play = () => { stopTour(); light(b); go(); };
        b.onclick = play;
        rows.set(label, () => { light(b); b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); go(); });
        return b;
      })),
      ...(hint ? [el('div', { className: 'hint', textContent: hint })] : [])));

  // The tour: the notch's features one after another, hands off. [row, how long it gets (ms)].
  const TOUR: [string, number][] = [['Three at once', 3500], ['Tests fail', 5000], ['Opens a pull request', 4000], ['Does a task', 8000],
    ['He answers', 4000], ['A song plays', 2500], ['In 3 minutes', 3500], ['Focus on', 3000], ['Water break', 2500],
    ['An update is out', 2500], ['Dance!', 8500]];
  let tourTimers: number[] = [];
  const tourButton = button('Take the tour', () => (tourTimers.length ? stopTour() : startTour()));
  const stopTour = () => { tourTimers.forEach(clearTimeout); tourTimers = []; tourButton.textContent = 'Take the tour'; tourButton.classList.remove('on'); };
  const startTour = () => {
    reset();
    let at = 0;
    tourTimers = TOUR.map(([label, ms]) => { const t = window.setTimeout(() => rows.get(label)!(), at); at += ms; return t; });
    tourTimers.push(window.setTimeout(stopTour, at));
    tourButton.textContent = 'Stop the tour'; tourButton.classList.add('on');
  };
  /** A clean island: no sessions, tiles, question or running scenario. */
  const reset = () => { timers.forEach(clearTimeout); light(); m.presence.clear(); m.hold(null); m.play('idle'); m.handle({ pick: null }); m.handle({ question: null }); };
  reset();   // last time's lab sessions are saved in this browser; start without them
  panel.appendChild(el('div', { className: 'card' }, el('div', { className: 'chips' }, tourButton,
    button('Reset', () => { stopTour(); reset(); }))));
  const once = (f: () => void) => () => run([[0, f]]);
  const ask = (text: string, extra: Partial<BuddyEvent> = {}) => once(send({ session: 'hands', state: 'needs_attention', bubble: text, ...extra }));

  feature('Claude Code sessions', [
    ['Works on a task', 'reads, edits, runs tests, finishes: a tile shows what it is doing', () => hooks(TASK)],
    ['Asks for your OK', 'a permission request: Bob waves and the island asks', () => hooks([[0, 'typing'], [600, 'needs_attention']])],
    ['Waits for your answer', 'a question from Claude Code', () => hooks([[0, { hook_event_name: 'Notification' }]])],
    ['Tests fail', 'the tile turns into “Tests failed”', () => hooks(TESTS_FAIL)],
    ['Build fails', 'the tile turns into “Build failed”', () => hooks(BUILD_FAIL)],
    ['Opens a pull request', 'the tile links to the PR', () => hooks(OPENS_PR)],
    ['Fails', 'the turn ends in an error', () => hooks([[0, 'failed_turn']])],
    ['Three at once', 'three projects working side by side', () => run([
      [0, () => fire({ hook_event_name: 'UserPromptSubmit', prompt: 'Fix the login bug' }, 'lab-1', '/lab/web')],
      [300, () => fire('typing', 'lab-1', '/lab/web')],
      [300, () => fire({ hook_event_name: 'UserPromptSubmit', prompt: 'Rate-limit /chat' }, 'lab-2', '/lab/api')],
      [300, () => fire('running', 'lab-2', '/lab/api')],
      [300, () => fire({ hook_event_name: 'UserPromptSubmit', prompt: 'Write the release notes' }, 'lab-3', '/lab/docs')],
      [300, () => fire('reading', 'lab-3', '/lab/docs')]])],
  ]);

  feature('Claude Code talks to you', [
    ['Says a line', 'Claude Code speaks through Bob', once(send({ claude: { text: 'The tests pass, and the build is ready to look at' } }))],
    ['Asks you a question', 'you pick an answer, and it goes back to the session', once(send({ question: { id: 'lab', text: 'Which database should the new project use?', options: ['Postgres', 'SQLite', 'You choose'] } }))],
  ]);

  feature('Other AI agents', [
    ['Codex works', 'found by its process: a tile while it uses the CPU', once(send({ session: 'agent:Codex:/lab/api', state: 'working', title: 'Codex', project: 'api' }))],
    ['Cursor finishes', 'its process went quiet', once(send({ session: 'agent:Cursor:/lab/web', state: 'done', title: 'Cursor', project: 'web' }))],
  ]);

  feature('Bob on your Mac', [
    ['Picks what to think with', 'the first-run choice', once(send({ pick: 'now' }))],
    ['Does a task', 'opens an app and works through the steps', () => {
      const task = 'find Jev in Contacts';
      const w = (step: number, doing: string) => send({ session: 'hands', state: 'working', work: { task, step, doing } });
      run([[0, send({ session: 'hands', state: 'working', bubble: 'on it', work: { task, step: 0, doing: 'Thinking' } })],
        [1200, w(1, 'Opening Contacts')], [1500, w(2, 'Typing “Jev” in Search')], [1500, w(3, 'Reading the results')],
        [1500, send({ session: 'hands', work: null, state: 'done', ended: true, bubble: 'Found Jev Patel', project: 'Contacts', meta: '3 steps' })]]);
    }],
    ['Asks before acting', 'Allow / Cancel, or say yes or no', ask('May I send the email to Sam?', { confirm: 'lab-test' })],
    ['Needs permissions', 'the checklist that ticks as you allow them', ask('I need two permissions first', { setup: { accessibility: true, screen: false } })],
    ['Answers instantly', 'a quick command, no model', once(send({ session: 'hands', state: 'done', ended: true, bubble: 'Wi-Fi is on', icon: 'bolt' }))],
  ]);

  feature('Talk to Bob', [
    ['Open the chat', 'the box to type to him', () => m.openChat()],
    ['He answers', 'a reply streams in', () => {
      const words = 'Your next meeting is the design review at 3. Want me to start a focus block until then?'.split(' ');
      run([[0, send({ session: 'bob', state: 'working', reply: { text: '' } })],
        ...words.map((w, i) => [i ? 90 : 900, send({ session: 'bob', reply: { text: (i ? ' ' : '') + w } })] as [number, () => void]),
        [200, send({ session: 'bob', reply: { done: true } })]]);
    }],
  ]);

  feature('Music', [
    ['A song plays', 'its tile, pink while playing', once(() => { playing = true; tile('playing')(); })],
    ['Paused', 'the same tile, grey', once(() => { playing = false; tile('paused')(); })],
    ['The song changes', 'a bubble with the new one', once(amb({ bubble: '♪ Midnight City — M83' }))],
  ], 'Click the tile to play or pause it.');

  feature('Meetings', [
    ['In 3 minutes', 'a reminder and a tile you click to join', once(() => { tile('meeting')(); amb({ bubble: 'Design review in 3', icon: 'clock' })(); })],
    ['Starting now', 'the tile jumps to the top', once(tile('meetingNow'))],
    ['Camera check', 'your camera for 15 s, before the call', once(amb({ mirror: true, bubble: 'camera check' }))],
  ]);

  feature('Focus', [
    ['Focus on', '25 minutes; only meetings get through', once(() => { amb({ bubble: 'focus · 25 min' })(); tile('focus')(); })],
    ['Focus over', 'a “Held back” tile with what it kept quiet', once(() => { tile('held')(); amb({ bubble: 'break · 5 min', icon: 'figure' })(); })],
  ]);

  feature('Reminders and warnings', [
    ['Water break', 'every 45 active minutes', once(amb({ bubble: 'water break', icon: 'glass' }))],
    ['Bedtime', 'after midnight', once(amb({ bubble: 'it’s 1am… bed?', icon: 'moon' }))],
    ['Battery low', 'at 10% and below', once(amb({ bubble: 'battery 9%' }))],
    ['Memory tight', 'under 10% free', once(amb({ bubble: 'memory’s tight' }))],
    ['Disk almost full', 'under 10 GB left', once(amb({ bubble: 'disk almost full · 7 GB left' }))],
  ]);

  feature('Bob himself', [
    ['An update is out', 'a tile that downloads it', once(tile('update'))],
    ['News about Bob', 'a tile that opens a link', once(tile('news'))],
    ['Dance!', 'tray › Make Bob dance', () => hooks([[0, 'dance']])],
  ]);

  // Rarely needed: everything else, folded away.
  const more = panel.appendChild(el('details', { className: 'card' }, el('summary', { textContent: 'More' })));
  const sub = (title: string, ...kids: Node[]) => more.append(el('h2', { textContent: title }), ...kids);
  sub("Bob's moves", moves(MOVES));
  more.append(check('Loop the chosen move', false, (on) => {
    loop = on;
    if (!on) { m.hold(null); for (const b of moveButtons.values()) b.classList.remove('on'); }
  }));

  const speedLabel = el('span', { textContent: '1.00×' });
  const speed = el('input', { type: 'range', min: '0.1', max: '1', step: '0.05', value: '1', ariaLabel: 'Animation speed' });
  speed.oninput = () => { m.time.speed = +speed.value; speedLabel.textContent = `${(+speed.value).toFixed(2)}×`; };
  const pause = button('Pause', () => { m.time.paused = !m.time.paused; pause.textContent = m.time.paused ? 'Resume' : 'Pause'; pause.classList.toggle('on', m.time.paused); });
  sub('Speed', el('label', {}, speed, speedLabel, pause));

  const pos = (bone: string) => m.bones.get(bone)!.getWorldPosition(new THREE.Vector3());
  const views: [string, () => [THREE.Vector3, number]][] = [
    ['Full body', () => [new THREE.Vector3(0, 0.98, 0), 5.4]],
    ['Upper body', () => [pos('upperChest').setX(0), 2.0]],
    ['Hands', () => [pos('lHand').add(pos('rHand')).multiplyScalar(0.5), 1.1]],
    ['Face', () => [pos('head').add(new THREE.Vector3(0, 0.11, 0)), 0.8]],
  ];
  sub('Camera · drag to orbit, scroll to zoom', el('div', { className: 'chips' }, ...views.map(([label, view]) => button(label, () => {
    const [target, dist] = view();
    m.controls.target.copy(target);
    m.camera.position.set(target.x, target.y + dist * 0.02, target.z + dist);
    m.controls.update();
  }))));

  sub('Options',
    check('Keep the island open', true, (on) => { pinned = on; m.presence.autoHide = !on; }),
    check('Listen to live Claude Code events', false, (on) => m.setListen(on)),
    check('Reduced motion', matchMedia('(prefers-reduced-motion: reduce)').matches, (on) => m.setReduced(on)),
    check('Sound', false, (on) => { m.prefs.muted = !on; }),
    check('Debug overlay (D)', false, (on) => { document.getElementById('debug')!.hidden = !on; }));

  setInterval(() => {
    const state = m.anim.current, t = m.time.now - m.anim.since, len = ONE_SHOT[state];
    dot.style.setProperty('--c', TINT[state] ?? '#8e8e93');
    name.textContent = state.replace('_', ' ') + (m.forced ? ' · looping' : '');
    clock.textContent = `${t.toFixed(1)}s${len ? ` / ${len}s` : ''}${m.time.paused ? ' · paused' : ''}`;
  }, 100);
}
