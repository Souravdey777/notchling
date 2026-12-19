import * as THREE from 'three';
import { createStage, loadCharacter } from './scene';
import { BoneMap } from './boneMap';
import { Poser } from './pose';
import { ANIMS as PERSON, FACES, FACE_FN, blink } from './animations';
import { MASCOT_ANIMS } from './mascot';
import { AnimationController, MIN_SHOW, blendFace, blendPose } from './controller';
import { Face, PRESETS } from './face';
import type { BuddyEvent, State } from '../server/events';
import { Presence } from './presence';
import { Deck, songPosition } from './panel';
import { fillBubble, scrollIfLong } from './bubble';
import { chime } from './sound';
import { Speaker, record as recordMic } from './voice';

const params = new URLSearchParams(location.search);
// Bob's own recording (talking to him, dictation): the server is told, so his use of the microphone is never a "call".
let recordings = 0;
const record: typeof recordMic = (...args) => {
  const id = `${Date.now().toString(36)}-${++recordings}`;   // start and stop can arrive in either order: the id pairs them
  const tell = (on: boolean) => { fetch('/listening', { method: 'POST', body: JSON.stringify({ on, id }) }).catch(() => {}); };
  tell(true);
  const r = recordMic(...args);
  r.done.finally(() => tell(false)).catch(() => {});
  return r;
};
if (params.has('lab')) document.body.classList.add('lab'); // before the stage sizes the canvas
const config: { model: string; anims?: 'person' | 'mascot'; frame?: { up?: number; distance?: number }; speak?: boolean; voice?: string; voiceClone?: string } = await (await fetch('/config.json')).json();
config.model = params.get('model') ?? config.model; // ?model=path/to.glb for A/B checks
// "anims" in config.json: "mascot" for a round plush body (web/mascot.ts), else a person's moves.
const ANIMS = config.anims === 'mascot' ? MASCOT_ANIMS : PERSON;
const { renderer, scene, camera, controls } = createStage(document.querySelector('canvas')!);
const { root } = await loadCharacter('/' + config.model);
scene.add(root);

const bones = new BoneMap(root);
console.log(`[bob] rig: ${bones.rig}, ${bones.bones.length} bones, fingers: ${bones.fingers}`);
console.log('[bob] bones:', bones.bones.map((b) => b.name).join(', '));
if (bones.missing.length) console.warn('[bob] missing logical bones:', bones.missing.join(', '));
const poser = new Poser(root, bones);
// Orbiting is for inspection only; in the buddy a stray drag would leave him turned away.
controls.enabled = params.has('rig') || params.has('face') || params.has('orbit') || params.has('lab');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// Milestone 0 rig check: skeleton overlay + bone list.
if (params.has('rig')) {
  const helper = new THREE.SkeletonHelper(root);
  helper.renderOrder = 999; // draw over the ghosted mesh
  Object.assign(helper.material, { vertexColors: false, color: new THREE.Color(0xff2d75) });
  scene.add(helper);
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (m) Object.assign(m, { transparent: true, opacity: 0.35, depthWrite: false });
  });
  const panel = document.getElementById('rig')!;
  panel.hidden = false;
  panel.textContent =
    `model: ${config.model}\nrig: ${bones.rig} (${bones.bones.length} bones, fingers: ${bones.fingers})\n\n` +
    bones.bones.map((b) => b.name).join('\n') +
    `\n\nmissing logical (${bones.missing.length}):\n${bones.missing.join(', ')}`;
}

const face = new Face(root);
console.log('[bob] face keys:', face.names.join(', ') || 'none');

// Face lab (?face): frozen pose, camera on the face, a slider per shape key plus presets.
const faceLab = params.has('face');
if (faceLab) {
  poser.apply({}); // rest pose (arms aimed only), so what you see matches model coordinates
  const head = bones.get('head')!.getWorldPosition(new THREE.Vector3());
  controls.target.set(0, head.y + 0.11, 0);
  camera.position.set(0, head.y + 0.11, 0.8);
  controls.update();
  const panel = document.getElementById('rig')!;
  panel.hidden = false;
  panel.style.whiteSpace = 'normal';
  const values: Record<string, number> = {};
  const sliders = new Map<string, HTMLInputElement>();
  const apply = () => face.set(values);
  panel.innerHTML = '';
  const presetRow = document.createElement('div');
  for (const [name, preset] of Object.entries(PRESETS)) {
    const b = Object.assign(document.createElement('button'), { textContent: name });
    b.onclick = () => {
      for (const k of face.names) { values[k] = preset[k] ?? 0; sliders.get(k)!.value = String(values[k]); }
      apply();
    };
    presetRow.append(b, ' ');
  }
  panel.append(presetRow);
  for (const k of face.names) {
    const row = document.createElement('label');
    row.style.display = 'block';
    const input = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '1', step: '0.05', value: '0' });
    input.oninput = () => { values[k] = +input.value; apply(); };
    sliders.set(k, input);
    row.append(input, ' ', k);
    panel.append(row);
  }
}

// The island (index.html): idle = his face in the left ear; live = a short status line in the right ear;
// tall = an expanded card for replies, chat, "needs your OK" and the session list. Never under the notch.
const island = document.getElementById('island')!;
const live = island.querySelector<HTMLElement>('.live')!;
const msgBox = document.getElementById('msg')!;
// His hands at work (server/hands.ts `work` events): what he's doing now, and Stop.
const workBox = document.getElementById('work')!;
let work: BuddyEvent['work'];
workBox.querySelector<HTMLButtonElement>('.stop')!.onclick = () => { fetch('/stop', { method: 'POST' }).catch(() => {}); };
function showWork(w: BuddyEvent['work']) {
  work = w;
  if (!w) return;
  workBox.querySelector('.title')!.textContent = `${w.step ? `Step ${w.step} · ` : ''}${w.task}`;
  workBox.querySelector('.text')!.textContent = w.doing;
}
// Return allows and Esc cancels while he asks; the shell holds those two keys only for that long.
let keysOn = false;
const holdKeys = (on: boolean) => { if (on !== keysOn) desktop?.keys((keysOn = on)); };
let islandHover = false;   // idle + pointer on the island: the hint under it (#hint)
island.addEventListener('pointerenter', () => { islandHover = true; });
island.addEventListener('pointerleave', () => { islandHover = false; });
const head = bones.get('head');
const inspect = params.has('rig') || params.has('face') || params.has('orbit') || params.has('lab');
if (inspect) document.body.classList.add('inspect');
// Menu bar height = how tall the notch is. ponytail: no API reports the notch, so a ≥32 px menu bar
// (notched MacBooks use 37–38) means a ~200 px notch; other screens get a floating pill instead.
const menuBar = (screen as Screen & { availTop?: number }).availTop ?? 0;
const BAR = Math.max(32, menuBar), NOTCH = menuBar >= 32 ? 200 : 0;
island.style.setProperty('--bar', `${BAR}px`);
island.style.setProperty('--notch', `${NOTCH}px`);
island.classList.toggle('floating', !NOTCH);
let liveUntil = 0, zzz = false, liveKey = '';   // liveKey: the lasting line on show ('' = a message)
// Collapsed: no words in the island (they ran into the menu bar's icons); a message's icon shows in the slot left
// of the notch and its words in the panel's Bob widget. textRoom only keeps the old marquee measuring harmless.
const textRoom = () => 160;
let lastSaid: { text: string; at: number } | undefined;
let roomWas = 0;
const sessionColor = (id = '') => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${(h * 137.5) % 360} 70% 55%)`;   // golden-angle steps: neighbouring ids get far-apart hues
};
/** The desktop app shows the status line beside his cursor; a plain browser tab keeps it in the island. */
function atCursor() { return 'bobDesktop' in window; }
let liveAtCursor = false;
function say(text: string, session?: string, sticky = false, state?: State, meta?: string, icon?: BuddyEvent['icon']) {
  zzz = state === 'sleep';
  fillBubble(live, text, sessionColor(session), state, meta, icon);
  live.title = meta ? `${text} · ${meta}` : text;
  if (!zzz) lastSaid = { text: meta ? `${text} · ${meta}` : text, at: Date.now() };
  scrollIfLong(live, (roomWas = textRoom()));
  liveKey = '';
  if (state) island.dataset.state = state;
  liveUntil = sticky ? Infinity : performance.now() + 4000;
  // Desktop work (his hands) shows beside his cursor (native/hands.swift); everything else stays in the island.
  liveAtCursor = atCursor() && session === 'hands';
  if (liveAtCursor) fetch('/say', { method: 'POST', body: JSON.stringify({ text: meta ? `${text} · ${meta}` : text, ms: sticky ? 0 : 4000 }) }).catch(() => {});
}
// Waiting on you: the card stays open with the question and, when his hands can take the answer, Allow / Cancel.
let attn: { text: string; session?: string; confirm?: string } | undefined;
/** Set while his hands ask Allow / Cancel: a spoken yes or no answers it (listenLoop). */
let voiceAnswer: ((approved: boolean) => void) | undefined;
const YES = /^\W*(yes|yeah|yep|yup|sure|ok(ay)?|allow( it)?|go ahead|do it|confirm|approved?)\b/i;
const NO = /^\W*(no|nope|nah|cancel|stop|don'?t|deny|never ?mind)\b/i;
function showAttn(ev: BuddyEvent) {
  attn = { text: ev.bubble ?? 'needs you', session: ev.session, confirm: ev.confirm };
  msgBox.querySelector('.title')!.textContent = ev.project ?? (ev.session === 'hands' ? 'On your Mac' : 'Claude Code');
  msgBox.querySelector('.text')!.textContent = attn.text;
  const actions = msgBox.querySelector('.actions')!;
  const button = (label: string, primary: boolean, click: () => void) =>
    Object.assign(document.createElement('button'), { textContent: label, className: primary ? 'primary' : '', onclick: click });
  // Permissions his hands need: a checklist that ticks itself as you allow each one (server/hands.ts setup()).
  const checks = msgBox.querySelector('.checks')!;
  checks.replaceChildren(...(ev.setup ? ([['accessibility', 'Accessibility: mouse and keyboard'], ['screen', 'Screen Recording: seeing the screen']] as const)
    .map(([key, label]) => Object.assign(document.createElement('div'), { className: ev.setup![key] ? 'ok' : '', textContent: label })) : []));
  if (ev.setup) {
    actions.replaceChildren(button('Open Settings', true, () => { fetch('/setup', { method: 'POST' }).catch(() => {}); }));
    msgBox.classList.remove('asking');
    return;
  }
  if (attn.confirm) {
    const id = attn.confirm;
    const answer = (approved: boolean) => {
      voiceAnswer = undefined;
      actions.replaceChildren();
      msgBox.classList.remove('asking');
      holdKeys(false);
      onKey = undefined;
      fetch('/confirm', { method: 'POST', body: JSON.stringify({ id, approved }) }).catch(() => {});
    };
    actions.replaceChildren(button('Cancel', false, () => answer(false)), button('Allow', true, () => answer(true)));
    actions.querySelectorAll('button').forEach((b, i) => b.append(Object.assign(document.createElement('kbd'), { textContent: i ? '↩' : 'esc' })));
    const timer = msgBox.querySelector('.timer')!;
    timer.replaceChildren(document.createElement('i'));   // restart the 2-minute run-out
    msgBox.classList.add('asking');
    onKey = (k) => answer(k === 'Return');
    voiceAnswer = answer;   // hands-free: "yes" / "no" out loud works too
    holdKeys(true);
    return;
  } else if (ev.session === 'hands') actions.replaceChildren();   // answered on screen, by the hands' own prompt
  else actions.replaceChildren(button('Open', true, () => presence.open(ev.session)));
  msgBox.classList.remove('asking');
}
/** Width and height from what's showing; CSS springs between them. Runs every frame. */
function layout() {
  if (attn && !presence.isWaiting) attn = undefined;
  if (!attn?.confirm && keysOn) { holdKeys(false); onKey = undefined; voiceAnswer = undefined; }
  msgBox.hidden = !attn;
  workBox.hidden = !work || !!attn;
  const tall = !!attn || !workBox.hidden || !chatBox.hidden;
  // The status line (done, opened Safari...) always shows in the island; his hands' also shows by the cursor.
  // Between messages the right ear keeps what lasts: a meeting about to start, the focus timer, the song playing.
  // Holding fn to dictate comes first: it's what you're doing right now. The mic dot beside it moves with your voice.
  const secs = Math.floor((performance.now() - dictatingSince) / 1000);
  const message = !dictation && performance.now() < liveUntil && !zzz;
  const lasting = dictation ? { text: 'Dictating', meta: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, icon: 'mic' as const, tint: '#ff9f0a' }
    : message ? undefined : presence.status();
  // Only what's urgent stays in the ear as words: a meeting 2 minutes out or less, or dictation. The song has its
  // cover (ears()); the focus timer and a meeting further off are in the panel, not covering the menu bar.
  const soon = lasting?.icon === 'clock' && /^(now|in [0-2]m)$/.test(lasting.meta ?? '');
  const lastingText = lasting && (lasting.icon === 'mic' || soon) ? lasting : undefined;
  if (lastingText) {
    const key = `${lastingText.icon}|${lastingText.text}|${lastingText.meta}`;
    if (key !== liveKey) {
      fillBubble(live, lastingText.text, '', undefined, lastingText.meta, lastingText.icon);
      live.title = lastingText.meta ? `${lastingText.text} · ${lastingText.meta}` : lastingText.text;
      live.querySelector<HTMLElement>('.badge')!.style.setProperty('--tint', lastingText.tint);
      scrollIfLong(live, (roomWas = textRoom()));
      liveKey = key;
    }
  } else if (liveKey && !message) { liveKey = ''; if (zzz) say('zzz', undefined, true, 'sleep'); }   // the song stopped while he dozes
  if (textRoom() !== roomWas) scrollIfLong(live, (roomWas = textRoom()));   // the mic dot came or went
  const open = !tall && deckOpen && !inspect;
  if (open && !wasOpen) unfolding();   // it shows now: spring and unfold now, not when hovered behind a card
  wasOpen = open;
  const showLive = !tall && !open && (message || !!lastingText);   // asleep: nothing (no face to doze in the slot)
  island.classList.toggle('tall', tall);
  island.classList.toggle('open', open);
  island.classList.toggle('live', showLive);
  island.classList.toggle('idle', !tall && !open && !showLive);
  island.classList.toggle('attn', !!attn);
  island.classList.toggle('working', !workBox.hidden);
  island.classList.toggle('listening', !micDot.hidden);
  cursorWanted();
  const panel = island.querySelector<HTMLElement>('.panel')!;
  const now = performance.now();
  if (open && now - deckAt > 250) { deckAt = now; deck.update(deckData()); }   // a few times a second is plenty
  if (!open && !tall && now - earsAt > 250) { earsAt = now; ears(); }
  // Collapsed: the notch plus one slot on its left when there's something to show, shifted so the notch part stays
  // over the camera. Open: as wide as its columns. Tall: the reply or question card. Both centred.
  const collapsed = !tall && !open;
  // Right of it, while a song plays: the time left (a few characters, sized to fit).
  const slot = collapsed && (!micDot.hidden || showLive || !earArt.hidden) ? BAR + 10 : 0;
  const right = collapsed && !earTime.hidden ? Math.max(BAR, earTime.offsetWidth + 14) : 0;
  const width = tall ? 420 : open ? deck.width : NOTCH ? NOTCH + slot + right : Math.max(BAR, slot + right);
  island.style.setProperty('--shift', `${collapsed && NOTCH ? (slot - right) / 2 : 0}px`);
  island.style.setProperty('--w', `${width}px`);
  island.style.setProperty('--deck-w', `${deck.width}px`);
  island.style.setProperty('--ear', `${NOTCH ? (deck.width - NOTCH) / 2 : deck.width / 2}px`);   // what's beside the notch, open
  island.style.setProperty('--left', `${collapsed ? (NOTCH ? slot : width) : NOTCH ? (width - NOTCH) / 2 : BAR}px`);
  const h = tall ? BAR + panel.scrollHeight : open ? deckEl.scrollHeight : BAR;
  island.style.setProperty('--h', `${h}px`);
  document.documentElement.style.setProperty('--below', `${h}px`);   // the session tiles sit under the island, whatever its height
}
const card = document.getElementById('tiles')!;
card.classList.toggle('floating', !NOTCH);

// The panel (web/panel.ts): hovering the notch opens it, leaving it folds it away. The × folds it at once,
// and it stays folded until the pointer has left and come back.
const deckEl = island.querySelector<HTMLElement>('.deck')!;
const deck = new Deck(deckEl, {
  music: (cmd) => {
    const m = presence.music;
    // Play/pause flips at once; what the player answers then stands (a pause that didn't happen flips back).
    const anchor = (c: typeof m, playing: boolean) => { if (c) { c.position = songPosition(c); c.sampled = Date.now(); c.playing = playing; } };
    const toggled = cmd === 'play' || cmd === 'pause', was = m?.playing ?? false;
    if (m && toggled) anchor(m, cmd === 'play');
    deckAt = 0;
    fetch('/music', { method: 'POST', body: JSON.stringify({ cmd }) })
      .then((r) => r.json() as Promise<{ track: { playing: boolean; position?: number } | null }>)
      .then(({ track }) => {
        const now = presence.music;
        if (!track || !now) return;
        now.playing = track.playing;
        if (typeof track.position === 'number') { now.position = track.position; now.sampled = Date.now(); }
        deckAt = 0;
      }).catch(() => { if (m && toggled) anchor(m, was); deckAt = 0; });
  },
  seek: (seconds) => {
    const m = presence.music;
    if (m) { m.position = seconds; m.sampled = Date.now(); deckAt = 0; }   // move the bar now; the player follows
    fetch('/music', { method: 'POST', body: JSON.stringify({ cmd: 'seek', position: seconds }) }).catch(() => {});
  },
  stop: () => { fetch('/stop', { method: 'POST' }).catch(() => {}); },
  talk: () => talkByVoice(),
  type: () => { desktop?.focus(); openChat(true); },
  join: (url) => { fetch('/focus', { method: 'POST', body: JSON.stringify({ url }) }).catch(() => {}); },
  dismiss: (id) => { presence.dismiss(id); deckAt = 0; },
  camera: () => { void cameraCheck(); },
  call: (act) => {
    const c = presence.cardList().find((x) => x.kind === 'call');
    if (c && (act === 'mute' || act === 'unmute')) c.muted = act === 'mute';   // at once; the server's next word corrects it
    deckAt = 0;
    fetch('/call', { method: 'POST', body: JSON.stringify({ act }) }).catch(() => {});
  },
  app: (id, tab) => { fetch('/apps', { method: 'POST', body: JSON.stringify(tab ? { app: id, tab } : { app: id }) }).catch(() => {}); deckOpen = false; },
  changed: () => { deckAt = 0; },
});
let unfoldTimer = 0, wasOpen = false;
let deckOpen = false, deckShut = false, deckAt = 0, earsAt = 0, openTimer = 0, shutTimer = 0;
let agenda: NonNullable<BuddyEvent['agenda']> = [];
const deckData = () => {
  const cards = presence.cardList();
  return {
    sessions: prefs.sessions ? presence.sessionRows() : presence.sessionRows().filter((r) => r.id === 'hands'),
    music: presence.music, agenda,
    meetings: cards.filter((c) => c.kind === 'meeting' && !!c.url),
    update: cards.find((c) => c.kind === 'update'),
    held: cards.find((c) => c.kind === 'focus' && !c.at && !!c.held?.length),
    handsFree, last: lastSaid, front,
    call: cards.find((c) => c.kind === 'call'),
  };
};
island.addEventListener('pointerenter', () => {
  clearTimeout(shutTimer); shutTimer = 0;
  clearTimeout(openTimer);
  if (!deckShut) openTimer = window.setTimeout(openDeck, 150);   // passing over it on the way to the menu bar doesn't open it
});
// Opens the panel, unless the pointer rests on the mic dot: that's there to be clicked (stop listening), so it
// mustn't jump away into the panel's header first. Moving off the dot opens it as usual.
function openDeck() {
  if (!island.matches(':hover')) return;   // the pointer left meanwhile (a missed leave): don't open behind it
  if (micDot.matches(':hover') && !micDot.hidden) { openTimer = window.setTimeout(openDeck, 150); return; }
  if (!deckOpen) deck.opened(deckData());   // which page (the open animation runs when it really shows: unfolding())
  deckOpen = true; deckAt = 0;
}
/** The island has just become the open panel (it may be later than openDeck, if a card was showing then): size its
 * page at once, spring open (.opening, the length of the pop) and unfold the widgets once (.unfold). */
function unfolding() {
  island.classList.add('opening');   // first, so the page's height is set without a grow-in (index.html)
  deck.update(deckData());           // the right page and height from the first frame, its widgets active
  deckEl.classList.remove('unfold'); void deckEl.offsetWidth; deckEl.classList.add('unfold');
  clearTimeout(unfoldTimer);
  unfoldTimer = window.setTimeout(() => island.classList.remove('opening'), 500);   // the pop is .46 s: swipes after it animate normally
  clearTimeout(unfoldDone); unfoldDone = window.setTimeout(() => deckEl.classList.remove('unfold'), 900);
}
let unfoldDone = 0;
// Folding: 60 ms after the pointer leaves, counted from when it left. Moves outside keep arriving (the window
// forwards them), and restarting the count on each one kept the panel open until the pointer stopped.
const fold = () => {
  clearTimeout(openTimer);
  deckShut = false;
  if (!shutTimer) shutTimer = window.setTimeout(() => { shutTimer = 0; deckOpen = false; }, 60);
};
island.addEventListener('pointerleave', fold);
// Belt and braces: pointerleave can be missed when the pointer leaves fast or off the window (it's click-through
// outside the island). Any move outside it, the pointer leaving the window, or the window losing focus folds it.
addEventListener('pointermove', (e) => {
  if (!deckOpen) return;
  const r = island.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fold();
});
document.addEventListener('pointerleave', fold);
addEventListener('blur', fold);
deckEl.querySelector<HTMLElement>('.deck-close')!.addEventListener('click', (e) => { e.stopPropagation(); deckOpen = false; deckShut = true; });
deckEl.querySelector<HTMLElement>('.deck-name')!.addEventListener('click', (e) => { e.stopPropagation(); if (!controls.enabled) talkByVoice(); });

// Collapsed, while a song plays: its cover in the slot left of the notch.
const earArt = island.querySelector<HTMLImageElement>('.ear.left .art')!;
let artFailed = '';
earArt.onerror = () => { artFailed = earArt.getAttribute('src') ?? ''; earArt.hidden = true; };
let artReady = '';   // the slot opens once the cover has loaded, never empty
earArt.onload = () => { artReady = earArt.getAttribute('src') ?? ''; };
const earTime = island.querySelector<HTMLElement>('.ear.right .time')!;
let front: { id: string; name: string } | undefined;   // the app in front (the server says, while the Apps widget is on)
/** Collapsed: the slot left of the notch shows the song's cover while one plays, else the icon of the app you're in;
 * right of the notch, the song's time left. */
const deckApp = deckEl.querySelector<HTMLElement>('.deck-app')!;
/** The panel's top left: the app you're in (when known), in place of Bob's face and name. */
function headApp() {
  island.classList.toggle('front-known', !!front);
  deckApp.hidden = !front;
  if (!front) return;
  const img = deckApp.querySelector('img')!, src = `/appicon?id=${encodeURIComponent(front.id)}`;
  if (img.getAttribute('src') !== src) img.src = src;
  const name = deckApp.querySelector('b')!;
  if (name.textContent !== front.name) name.textContent = front.name;
}
const elapsed = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
function ears() {
  headApp();
  // On a call: its app beside the notch and how long it's been, in green, ahead of everything else.
  const call = presence.cardList().find((c) => c.kind === 'call');
  island.classList.toggle('on-call', !!call);
  if (call) {
    const src = call.player ? `/appicon?id=${encodeURIComponent(call.player)}` : undefined;
    earArt.classList.add('app');
    if (src && src !== artFailed) { if (earArt.getAttribute('src') !== src) earArt.src = src; earArt.hidden = artReady !== src; } else earArt.hidden = true;
    earArt.title = `On a call · ${call.title}`;
    const t = elapsed(Date.now() - (call.at ?? Date.now()));
    if (earTime.textContent !== t) earTime.textContent = t;
    earTime.hidden = false;
    return;
  }
  const m = presence.music;
  const playing = !!m?.playing;
  const src = playing && m?.art ? m.art : front ? `/appicon?id=${encodeURIComponent(front.id)}` : undefined;
  earArt.classList.toggle('app', !(playing && m?.art));
  if (src && src !== artFailed) { if (earArt.getAttribute('src') !== src) earArt.src = src; earArt.hidden = artReady !== src; }
  else earArt.hidden = true;
  earArt.title = playing && m ? `${m.title} · ${m.note ?? ''}` : front?.name ?? '';
  const left = playing && m?.duration ? `-${Math.floor((m.duration - songPosition(m)) / 60)}:${String(Math.floor((m.duration - songPosition(m)) % 60)).padStart(2, '0')}` : '';
  if (earTime.textContent !== left) earTime.textContent = left;
  earTime.hidden = !left;
}

// Pointer on his face: he smiles. (He doesn't follow the pointer around: that felt like being watched.)
const smile = { on: false, w: 0 };
const faceEl = island.querySelector<HTMLElement>('.face')!;
faceEl.addEventListener('pointerenter', () => { smile.on = true; });
faceEl.addEventListener('pointerleave', () => { smile.on = false; });
faceEl.addEventListener('click', (e) => { e.stopPropagation(); if (!controls.enabled) talkByVoice(); });

// His face in the island: the camera follows his head (eased, so nods and shakes still read).
const look = new THREE.Vector3(), _h = new THREE.Vector3();
function frameHead() {
  if (inspect || !head) return;
  head.getWorldPosition(_h).y += config.frame?.up ?? 0.09;   // "frame" in config.json: models whose head isn't person-sized
  look.lerp(_h, look.lengthSq() ? 0.15 : 1);
  camera.position.set(look.x, look.y + 0.01, look.z + (config.frame?.distance ?? 0.78));
  camera.lookAt(look);
}

// The lab: the big canvas fills the page, so the notch gets its own small view of his head. Same renderer (a second
// WebGL context couldn't share the lighting): drawn into a corner, copied out, then the full view paints over it.
const notchFace = params.has('lab') ? (() => {
  const view = island.querySelector('.face')!.appendChild(document.createElement('canvas'));
  view.className = 'notch-view';
  const g = view.getContext('2d')!;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50), at = new THREE.Vector3(), full = new THREE.Vector2();
  // Drawn at the circle's largest (58 px, the open card) and scaled down by CSS: no new canvas while it springs.
  const css = 58, px = Math.round(css * renderer.getPixelRatio());
  view.width = view.height = px;
  let frame = 0;
  return () => {
    if (!head || frame++ % 2) return;   // every other frame: a second full render each frame doubled the lab's GPU work
    head.getWorldPosition(_h).y += config.frame?.up ?? 0.09;   // framed like the app's notch (frameHead)
    at.lerp(_h, at.lengthSq() ? 0.28 : 1);   // frameHead eases 0.15 a frame; this runs every other one
    cam.position.set(at.x, at.y + 0.01, at.z + (config.frame?.distance ?? 0.78));
    cam.lookAt(at);
    renderer.setViewport(0, 0, css, css); renderer.setScissor(0, 0, css, css); renderer.setScissorTest(true);
    renderer.render(scene, cam);
    const src = renderer.domElement;
    g.clearRect(0, 0, px, px);
    g.drawImage(src, 0, src.height - px, px, px, 0, 0, px, px);   // GL's corner (0, 0) is the canvas's bottom left
    renderer.setScissorTest(false);
    renderer.getSize(full); renderer.setViewport(0, 0, full.x, full.y);
  };
})() : undefined;

// Pulsing ring at his feet while he needs you.
const ring = new THREE.Mesh(
  new THREE.RingGeometry(0.42, 0.47, 64),
  new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0, depthWrite: false }),
);
ring.rotation.x = -Math.PI / 2;
ring.position.y = 0.004;
scene.add(ring);

// Animation time: runs at `speed` and can be paused (the lab uses both; the buddy never does).
const time = { now: 0, speed: 1, paused: false };
const clock = new THREE.Clock();
const anim = new AnimationController();
const play = (state: State) => anim.push(state, time.now);
let forced = params.get('state') as State | null; // ?state=typing loops one state for inspection
const hold = (state: State | null) => { forced = state; if (state) play(state); };
let listen = true;                                 // false: ignore live Claude Code events (lab)
let reducedOverride: boolean | null = null;        // lab toggle; null follows the system setting

// Clicking the question in the "needs you" card opens that terminal; clicking the bar opens the chat (below).
const presence = new Presence(msgBox.querySelector<HTMLElement>('.text')!, island, card, sessionColor,
  () => { if (!prefs.muted) chime('needs_attention'); }, () => !controls.enabled || params.has('lab'));   // the lab tests the tiles too
presence.tilesOn = params.has('lab');   // the panel shows sessions and cards now; the lab still tests the old tiles

// Desktop: the window is click-through except over the island (electron/preload.cjs).
const desktop = (window as unknown as {
  bobDesktop?: { hover(over: boolean): void; focus(): void; keys(on: boolean): void; onKey(cb: (k: string) => void): void };
}).bobDesktop;
let onKey: ((k: string) => void) | undefined;
desktop?.onKey((k) => onKey?.(k));
if (desktop) {
  let over = false;
  const check = (x: number, y: number) => {
    const inside = (r: DOMRect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    // The tiles row is 440px wide even with one tile: only the tiles themselves catch the pointer.
    const now = inside(island.getBoundingClientRect())
      || (!card.hidden && !card.classList.contains('leaving') && [...card.children].some((t) => inside(t.getBoundingClientRect())));
    if (now !== over) desktop.hover((over = now));
    if (!now && deckOpen) fold();   // the shell's own hit test: off the island means folded
  };
  addEventListener('pointermove', (e) => check(e.clientX, e.clientY));
  document.addEventListener('pointerleave', () => check(-1, -1));
}

// Debug overlay (D): last 10 events, current state, FPS.
const debug = document.getElementById('debug')!;
const recent: string[] = [];
let fps = 0;
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === 'd' || e.key === 'D') debug.hidden = !debug.hidden;
});

// Chat (server/brain.ts): typed from the tray's Talk to me (Enter sends, Esc closes), or by voice with
// ⇧⌘Space: he listens at once, stops when you pause, server/voice.ts transcribes it on this Mac, and he
// answers out loud. Then he listens again, so a conversation needs one press; stay quiet and it ends.
// ⇧⌘Space switches hands-free listening on and off (below). The chat's mic button is one question at a time.
const chatBox = document.getElementById('chat')!;
const chatHeard = chatBox.querySelector<HTMLElement>('.heard')!;
const chatReply = chatBox.querySelector<HTMLElement>('.reply')!;
const chatInput = chatBox.querySelector('input')!;
const CHAT_LINGER = 30_000;
const speaker = new Speaker(config.voice, true);   // server voice first (bundled Kokoro or your clone), macOS voice as fallback
let chatTimer = 0, spokenTurn = false, conversing = false;
type Recording = ReturnType<typeof record> & { cancelled?: boolean };
let recording: Recording | undefined;
/** Voice first: the text box only shows when you chose to type (tray › Type to me). */
function openChat(typing = false) {
  clearTimeout(chatTimer);
  chatBox.hidden = false;
  if (typing) { chatBox.classList.add('typing'); chatInput.focus(); }
}
/** Closes the reply after `ms`; if you're typing, he's talking or listening then, it checks again shortly
 * instead of giving up (giving up left the island open for good). */
function lingerThenClose(ms: number) {
  clearTimeout(chatTimer);
  chatTimer = window.setTimeout(() => {
    if (chatInput.value || speaker.busy || recording) lingerThenClose(5_000);
    else closeChat();
  }, ms);
}
function closeChat() {
  chatBox.hidden = true;
  chatBox.classList.remove('typing');
  chatInput.blur();
  chatHeard.textContent = '';
}
function cancelListening() {
  conversing = false;
  if (recording) { recording.cancelled = true; recording.stop(); }
}
/** Back to rest once the current state has had its minimum show; queued sooner, the controller drops it as stale. */
const rest = (from: State) => window.setTimeout(() => { if (!forced && anim.current === from) play('idle'); }, MIN_SHOW * 1000);
async function send(text: string, spoken = false) {
  spokenTurn = spoken && prefs.speak;   // tray › Speak replies ("speak" in config.json without the app)
  chatHeard.textContent = text;
  handsTurn = false;   // a plain answer stays in the island, until his hands get involved
  document.body.classList.remove('replies-at-cursor');
  const res = await fetch('/chat', { method: 'POST', body: JSON.stringify({ text }) }).catch(() => undefined);
  if (res?.status === 409) chatReply.textContent = 'Still thinking about the last one…';
  else if (!res?.ok) chatReply.textContent = "I can't reach my server.";
}
async function talkByVoice() {
  presence.show();
  if (recording) return recording.stop();              // pressed again: that's all, send it now
  conversing = true;
  speaker.stop();                                      // talking over him interrupts him
  openChat();
  chatBox.classList.add('rec');
  chatInput.placeholder = 'Listening… (or type)';
  if (!forced) play('listening');
  const rec: Recording = record((level) => chatBox.style.setProperty('--level', level.toFixed(2)));
  recording = rec;
  try {
    const wav = await rec.done;
    if (rec.cancelled) return rest('listening');
    if (!wav) { conversing = false; return rest('listening'); }   // you stayed quiet: conversation over
    chatInput.placeholder = 'Got it…';
    const heard: { text?: string; error?: string } = await (await fetch('/listen', { method: 'POST', body: wav })).json();
    if (heard.text) return send(heard.text, true);
    chatReply.textContent = heard.error ?? "I didn't catch that.";
    conversing = false;
    rest('listening');
  } catch {
    chatReply.textContent = "I can't hear you: allow the microphone for Bob the Notchling (tray › Microphone access…).";
    conversing = false;
    rest('listening');
  } finally {
    if (recording === rec) recording = undefined;
    chatBox.classList.remove('rec');
    chatBox.style.setProperty('--level', '0');
    chatInput.placeholder = 'Talk to me…';
  }
}

// Hands-free: once on, he keeps listening. Each time you finish a sentence it goes to him, he answers,
// and he listens again; silence just starts a fresh listen. ⇧⌘Space, the orange dot or the tray turns it off.
const micDot = island.querySelector<HTMLButtonElement>('.micdot')!;
let handsFree = false, handsRec: Recording | undefined, replied: (() => void) | undefined;

// Hold Fn anywhere: what you say is typed where your caret is (server/dictate.ts tidies it for that app).
// The orange dot shows while it records.
let dictation: Recording | undefined, dictatedAt = 0, dictatingSince = 0;
function dictate(what: 'start' | 'stop' | 'cancel') {
  if (what === 'start') {
    if (dictation) return;
    presence.show();
    const rec: Recording = record((l) => micDot.style.setProperty('--level', l.toFixed(2)), true);
    dictation = rec;
    dictatingSince = performance.now();
    micDot.hidden = false;
    rec.done.then(async (wav) => {
      if (wav && !rec.cancelled) await fetch('/dictate', { method: 'POST', body: wav }).catch(() => {});
    }, () => fetch('/say', { method: 'POST', body: JSON.stringify({ text: 'Allow the microphone for Bob the Notchling to dictate', ms: 4000 }) }).catch(() => {}))
      .finally(() => {
        if (dictation === rec) dictation = undefined;
        dictatedAt = performance.now();
        micDot.hidden = !handsFree;
        micDot.style.setProperty('--level', '0');
      });
    return;
  }
  if (!dictation) return;
  if (what === 'cancel') dictation.cancelled = true;
  dictation.stop();
}
// Whisper's usual guesses at silence or room noise: not worth a turn.
const NOISE = /^\W*$|^\W*(\[.*\]|\(.*\)|thank you\.?|thanks for watching!?|you|bye\.?)\W*$/i;
let loopRun = 0;
async function listenLoop() {
  const run = ++loopRun;                                  // turning it off and on again must not leave two loops
  while (handsFree && run === loopRun) {
    const rec: Recording = record((l) => micDot.style.setProperty('--level', l.toFixed(2)));
    handsRec = rec;
    const began = performance.now();
    let wav: Blob | null;
    try { wav = await rec.done; }
    catch { chatReply.textContent = "I can't hear you: allow the microphone for Bob the Notchling (tray › Microphone access…)."; openChat(); return setHandsFree(false); }
    finally { micDot.style.setProperty('--level', '0'); }
    if (!handsFree || rec.cancelled) break;
    if (!wav) continue;                                   // quiet for a while: just listen again
    const heard: { text?: string } = await (await fetch('/listen', { method: 'POST', body: wav })).json().catch(() => ({}));
    const text = heard.text?.trim();
    if (!handsFree || !text || NOISE.test(text) || dictation || dictatedAt > began) continue;   // dictation, not for him
    if (voiceAnswer && text.split(/\s+/).length <= 5 && (YES.test(text) || NO.test(text))) { voiceAnswer(YES.test(text)); continue; }   // answering his question
    openChat();
    chatReply.textContent = '';
    const done = new Promise<void>((r) => { replied = r; setTimeout(r, 60_000); });   // don't talk over his answer
    await send(text, true);
    await done;
    await speaker.drained();                              // never listen while he talks: the mic would hear him
    while (speaker.speaking) await new Promise((r) => setTimeout(r, 200));
  }
}
function setHandsFree(on: boolean) {
  handsFree = on;
  micDot.hidden = !on;
  document.body.classList.toggle('hands-free', on);   // the hint says how to stop
  if (on) { cancelListening(); listenLoop(); }
  else if (handsRec) { handsRec.cancelled = true; handsRec.stop(); }
  fetch('/say', { method: 'POST', body: JSON.stringify({ text: on ? 'Listening' : 'Stopped listening', ms: 1500 }) }).catch(() => {});
}
micDot.addEventListener('click', (e) => { e.stopPropagation(); setHandsFree(false); });
const talkKey = () => { presence.show(); setHandsFree(!handsFree); };
chatBox.querySelector('.mic')!.addEventListener('click', talkByVoice);
// Back to the notch: folds the reply away now (hands-free keeps listening; its orange dot stays).
chatBox.querySelector('.tuck')!.addEventListener('click', (e) => { e.stopPropagation(); cancelListening(); speaker.stop(); clearTimeout(chatTimer); closeChat(); });
// Click the island to type to him. The desktop window has no Dock icon, so it asks the shell for focus first.
island.querySelector('.bar')!.addEventListener('click', () => {
  if (!controls.enabled && island.classList.contains('tall')) talkByVoice();   // with a card open, click the bar to talk
});
chatInput.addEventListener('input', () => {
  clearTimeout(chatTimer);
  if (recording) cancelListening();                    // started typing instead
  if (!forced && chatInput.value) play('listening');
});
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    speaker.stop();
    cancelListening();
    return closeChat();
  }
  if (e.key !== 'Enter' || !chatInput.value.trim()) return;
  conversing = false;
  send(chatInput.value);
  chatInput.value = '';
});
// A plain answer stays in the island under your question. Once his hands do something on your desktop in that
// turn, the answer moves beside his cursor (native/hands.swift), where you're watching him work.
let handsTurn = false;
function handsJoined() {
  if (handsTurn || !atCursor()) return;
  handsTurn = true;
  document.body.classList.add('replies-at-cursor');
  if (chatReply.textContent) replyAtCursor(chatReply.textContent, false);
}
let lastSent = 0, pending = 0;
function replyAtCursor(text: string, done: boolean) {
  clearTimeout(pending);
  const post = () => {
    lastSent = performance.now();
    // Streaming: stays up until done. Then long enough to read (about 15 characters a second), 5–40 s.
    const ms = done ? Math.min(40_000, Math.max(5000, text.length * 65)) : 0;
    fetch('/say', { method: 'POST', body: JSON.stringify({ text, ms }) }).catch(() => {});
  };
  if (done || performance.now() - lastSent > 150) post(); else pending = window.setTimeout(post, 150);   // at most ~7 updates a second
}
// His cursor on screen only while you talk to him or he replies (or speaks), plus a moment after; server/hands.ts holdCursor.
let replying = false, cursorUntil = 0, cursorLinger = 1500, cursorOn = false;
function cursorWanted() {
  const now = performance.now();
  if (recording || handsRec || replying || speaker.speaking) { cursorUntil = now + cursorLinger; }
  const want = now < cursorUntil;
  if (want !== cursorOn && atCursor()) fetch('/cursor', { method: 'POST', body: JSON.stringify({ visible: (cursorOn = want) }) }).catch(() => {});
}
function onReply(ev: BuddyEvent) {
  const { reply } = ev;
  if (ev.state && !forced) play(ev.state);
  if (!reply) return;
  if (reply.text === '' && !reply.done) { chatReply.textContent = ''; openChat(); replying = true; cursorLinger = 1500; }
  if (reply.text) {
    chatReply.textContent += reply.text;
    chatReply.scrollTop = chatReply.scrollHeight;
    if (spokenTurn) speaker.feed(reply.text);
    if (handsTurn) replyAtCursor(chatReply.textContent, false);
  }
  if (reply.done) {
    replying = false;
    if (handsTurn && chatReply.textContent) {   // the answer stays beside his cursor long enough to read
      replyAtCursor(chatReply.textContent, true);
      cursorLinger = Math.min(40_000, Math.max(5000, chatReply.textContent.length * 65));
    }
    replied?.();
    rest('working');
    if (spokenTurn) {
      speaker.flush();
      // Your turn again: listen as soon as he's finished saying it.
      speaker.drained().then(() => { if (conversing && !chatBox.hidden && !recording) talkByVoice(); });
    }
    lingerThenClose(CHAT_LINGER);
  }
}

function handle(ev: BuddyEvent) {
  const now = time.now;
  recent.unshift(`${new Date().toLocaleTimeString()}  ${ev.state ?? '-'}  ${ev.bubble ?? ''}`);
  recent.length = Math.min(recent.length, 10);
  if (ev.session === 'bob') return onReply(ev);   // his own chat, not a Claude Code session
  if (ev.agenda) { agenda = ev.agenda; deckAt = 0; }
  if (ev.front !== undefined) { front = ev.front ?? undefined; earsAt = 0; deckAt = 0; headApp(); }   // the header too, even while open
  if (ev.work !== undefined) showWork(ev.work);
  if (ev.work !== undefined && !ev.state && !ev.bubble) return;   // a progress line only
  const ambient = ev.session === 'ambient';      // server/ambient.ts: not a Claude Code session
  if (ev.dictate) return dictate(ev.dictate);
  if (ev.mirror) cameraCheck();
  if (ev.session === 'hands' && (ev.work || ev.state)) handsJoined();
  if (ev.card || ev.uncard) presence.setCard(ev);   // a meeting or the focus timer: a tile of its own
  // Tray › Show Claude Code sessions off: they never reach the island (no tiles, questions, chimes).
  if (!prefs.sessions && !ambient && ev.session !== 'hands') return;
  if (!ambient) presence.note(ev);
  // While a session waits on you, its "needs your OK" stays up; other sessions' chatter doesn't replace it.
  const waits = ev.state === 'needs_attention';
  if (waits) showAttn(ev);
  // Claude Code sessions stay quiet in the island unless they need you; hover shows them (presence.ts).
  const quiet = !ambient && ev.session !== 'hands' && !waits;
  if (ev.bubble && !quiet && (waits || !presence.isWaiting)) say(ev.bubble, ev.session, false, ev.state, ev.meta, ev.icon);
  if (ev.state && !forced && (waits || !presence.isWaiting)) play(ev.state);   // keep waving until answered
  if (ev.state && !prefs.muted) chime(ev.state);
}
/** Before a meeting: your camera, mirrored under the island for 15 s. No camera access = just the bubble. */
async function cameraCheck() {
  const video = document.querySelector<HTMLVideoElement>('#mirror')!;
  if (!video.hidden) return;
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: true }); } catch { return; }   // no camera, or not allowed
  const off = () => { stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; video.hidden = true; };
  setTimeout(off, 15_000);   // set before play(), so the camera always goes off, even if playing fails
  video.srcObject = stream; video.hidden = false;
  video.play().catch(off);
}
new EventSource('/stream').onmessage = (m) => { if (listen) handle(JSON.parse(m.data)); };
// Desktop shell (electron/main.mjs) sets window.bobShell from the tray and calls shell().
type ShellPrefs = { muted: boolean; speak: boolean; sessions: boolean; widgets?: string[]; cols?: number; home?: string };
const prefs: ShellPrefs = { muted: true, speak: config.speak === true, sessions: true };
function shell() {
  const next = (window as unknown as { bobShell?: ShellPrefs }).bobShell;
  if (!next) return;
  Object.assign(prefs, next);
  presence.sessionsOn = prefs.sessions;
  deck.configure(prefs.widgets, prefs.cols, prefs.home);   // menu bar › Panel
  deckAt = 0;
  // Spoken replies on: get his voice loading now (~8 s), so the first answer isn't in the fallback voice.
  if (prefs.speak) fetch('/speak', { method: 'POST', body: JSON.stringify({ text: 'Hi.' }) }).catch(() => {});
}

const api = {
  root, bones, poser, say, play, hold, handle, presence, anim, time, prefs, shell, scene, camera, controls, face, openChat: () => { desktop?.focus(); openChat(true); }, talkByVoice, talkKey, setHandsFree, get handsFree() { return handsFree; },
  render: () => renderer.render(scene, camera),
  get forced() { return forced; },
  setListen: (on: boolean) => { listen = on; },
  setReduced: (on: boolean | null) => { reducedOverride = on; },
};
export type Bob = typeof api;
Object.assign(window, { bob: api }); // console debugging
if (params.has('lab')) (await import('./lab')).lab(api);
shell();

let lastFrame = 0, frames = 0, fpsSince = 0;
renderer.setAnimationLoop(() => {
  const real = clock.getElapsedTime();
  // 60 fps cap (ProMotion screens would give 120); calm idle needs only 30. Hidden windows get no frames.
  const calm = (anim.current === 'idle' || anim.current === 'sleep') && anim.fade(time.now) === 1;
  if (real - lastFrame < 1 / (calm ? 30 : 60) - 0.002) return;
  if (!time.paused) time.now += Math.min(real - lastFrame, 0.5) * time.speed; // cap: no jump after being hidden
  lastFrame = real;
  const now = time.now, ctx = { reduced: reducedOverride ?? reduced.matches };
  if (forced) play(forced);
  anim.update(now);
  frames++;
  if (real - fpsSince >= 1) {
    fps = Math.round(frames / (real - fpsSince)); frames = 0; fpsSince = real;
    if (!debug.hidden) debug.textContent = `state: ${anim.current}   fps: ${fps}\n\n${recent.join('\n')}`;
  }
  presence.update();
  if (presence.isWaiting && !forced) play('needs_attention');   // no idle timeout while you're needed
  // Dozing: "zzz" stays up once his eyes close; gone as soon as he wakes (unless a new message replaced it).
  if (anim.current === 'sleep' && now - anim.since > 3.5 && !zzz) say('zzz', undefined, true, 'sleep');
  if (anim.current !== 'sleep' && zzz) { zzz = false; liveUntil = 0; }
  if (!zzz && performance.now() > liveUntil) island.dataset.state = anim.current;
  if (!faceLab) {
    const w = anim.fade(now), { current, prev } = anim;
    const t = now - anim.since, tp = now - anim.prevSince;
    poser.apply(w < 1 ? blendPose(ANIMS[prev](tp, ctx), ANIMS[current](t, ctx), w) : ANIMS[current](t, ctx));
    const faceOf = (s: State, ts: number) => FACE_FN[s]?.(ts) ?? FACES[s];
    const mix = w < 1 ? blendFace(faceOf(prev, tp), faceOf(current, t), w) : faceOf(current, t);
    // Talking: the jaw follows two out-of-step waves, close enough to speech rhythm at this size.
    const talk = speaker.speaking ? 0.1 + (ctx.reduced ? 0.15 : 0.35 * Math.abs(Math.sin(now * 11) * Math.sin(now * 3.7))) : 0;
    // The pointer on his face: a smile.
    smile.w += ((smile.on ? 1 : 0) - smile.w) * 0.15;
    const smiled = { ...mix };
    for (const [k, v] of Object.entries(PRESETS.happy)) smiled[k] = Math.max(smiled[k] ?? 0, v * smile.w);
    face.set({ ...smiled, jawDrop: Math.max(smiled.jawDrop ?? 0, talk), blink: Math.max(smiled.blink ?? 0, blink(now)) });
    const pulse = ctx.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now * 6);
    (ring.material as THREE.MeshBasicMaterial).opacity = (current === 'needs_attention' ? w : prev === 'needs_attention' ? 1 - w : 0) * (0.35 + 0.5 * pulse);
    ring.scale.setScalar(1 + (ctx.reduced ? 0 : 0.08 * pulse));
  }
  frameHead();
  layout();
  notchFace?.();
  renderer.render(scene, camera);
});
