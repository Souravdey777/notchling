import http from 'node:http';
import { hasSavedChoice, LABEL, provider, setProvider, thinking, watchBrain } from './llm.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer as createVite } from 'vite';
import { mapHook, newsCard, releaseUrl, updateCard, type BuddyEvent, type Card } from './events.ts';
// Bob's own release links: the repo his updates come from (package.json "bob.updateRepo", BOB_UPDATE_REPO overrides).
const MAC = process.platform === 'darwin';
const RELEASE_URL = releaseUrl(process.env.BOB_UPDATE_REPO ?? (() => {
  try { return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).bob?.updateRepo; } catch { return undefined; }
})());
import { callLink, startAmbient, type MusicCmd } from './ambient.ts';
import { stayAwake, Work } from './awake.ts';
import { watchAgents } from './agents.ts';
import { chat, describeNow, HOME, interject, isBusy, rememberCommand, warmChat, type Activity } from './brain.ts';
import { addCalendar, calendarUrlIn, upcoming } from './ics.ts';
import { answerSetup, profile, renameIn, saveProfile, setupStage, startSetup } from './profile.ts';
import { answerBrain, brainStage, keyIn, saveKey, startBrainSetup } from './brainsetup.ts';
import { macCommand, runMac } from './mac.ts';
import { watchSnap } from './hands.ts';
import { act, answer, ask, elevate, HandsError, handsElevated, holdCursor, instant, openApp as openNamed, openSetup, openSure, quiet, runTask, sayAtCursor, startHands, stop, stopHands, taskApp, watchFn, watchOverlay, watchTalk } from './hands.ts';
import { startWhisper, wavSamples } from './whisper.ts';
import { startTurn, turnDone } from './turn.ts';
import { tidy } from './dictate.ts';
import { cloneReady, speakClone, startCloneVoice, transcribe, VoiceError } from './voice.ts';
import { kokoroReady, speakKokoro, startKokoro } from './kokoro.ts';

const HOST = '127.0.0.1';
const PORT = Number(process.env.BOB_PORT ?? 4848);
const MAX_BODY = 5 * 1024 * 1024; // Write payloads carry file contents; past this we just skip the event.

const clients = new Set<http.ServerResponse>();

// Which app each session runs in (the hook sends macOS's __CFBundleIdentifier), so a click on him can
// bring that terminal/editor forward. Bundle ids only; anything else in the header is ignored.
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{2,99}$/;
const apps = new Map<string, string>();
let lastApp: string | undefined;
function rememberApp(session: unknown, header: string | string[] | undefined) {
  const id = typeof header === 'string' ? header.trim() : '';
  if (!BUNDLE_ID.test(id)) return;
  lastApp = id;
  if (typeof session !== 'string') return;
  apps.delete(session); apps.set(session, id);
  if (apps.size > 50) apps.delete(apps.keys().next().value!);   // oldest first
}

// What each Claude Code session was last doing, for the chat's "right now" note. In memory only.
const activity = new Map<string, Activity>();

// Tray › Keep Mac awake while AI works: on by default, held while any coding session is working.
const work = new Work();
let awakeOn = true;
setInterval(() => stayAwake(awakeOn && work.busy()), 30_000).unref();

export function broadcast(ev: BuddyEvent) {
  const data = `data: ${JSON.stringify(ev)}\n\n`;
  for (const res of clients) res.write(data);
  if (ev.session && ev.state && !['ambient', 'bob', 'hands'].includes(ev.session)) { work.note(ev.session, ev.state === 'failed' && !ev.ended ? 'working' : ev.state); stayAwake(awakeOn && work.busy()); }
  if (!ev.state || !ev.session || ev.session === 'ambient' || ev.session === 'bob' || ev.session === 'hands') return;
  const prev = activity.get(ev.session);
  activity.delete(ev.session);
  activity.set(ev.session, { project: ev.project ?? prev?.project, activity: ev.bubble ?? prev?.activity ?? '', at: Date.now() });
  if (activity.size > 20) activity.delete(activity.keys().next().value!);
}

/** POST /chat {"text": "..."}: he thinks, and the reply streams to the page as `reply` events. */
function handleChat(req: http.IncomingMessage, res: http.ServerResponse) {
  let body = '';
  req.on('data', (c: Buffer) => { if (body.length < 16_384) body += c; });
  req.on('end', () => {
    let text = '', spoken = false;
    try { const b = JSON.parse(body); text = String(b.text ?? '').trim().slice(0, 4000); spoken = !MAC && b.spoken === true; } catch { /* empty: rejected below */ }
    if (!text) return res.writeHead(400).end();
    // An API key pasted any time (busy or not, mid-setup or not): saved on this computer, never sent to a model.
    const key = MAC || brainStage() === 'key' ? undefined : keyIn(text);
    if (key) {
      res.writeHead(202, { 'Content-Type': 'application/json' }).end('{}');
      saveKey(key);
      sayInChat(`Saved your ${key.provider === 'claude' ? 'Claude' : 'Gemini'} API key on this computer. I'll use it when a plan runs out; choose it first in my brain menu if you like.`);
      return;
    }
    // Busy with your last message: what you add steers it (a restart while he thinks, his hands' next step while they work).
    if (isBusy()) return !MAC && interject(text) ? void res.writeHead(202, { 'Content-Type': 'application/json' }).end('{"added":true}') : void res.writeHead(409).end();
    res.writeHead(202, { 'Content-Type': 'application/json' }).end('{}');
    // The first-run questions (how he thinks; your names), or "call yourself Pip" any time.
    if (brainStage()) { sayInChat(answerBrain(text)); warmChat(); return; }
    if (setupStage()) {
      const said = answerSetup(text);
      // Named: then how he should think, unless that was chosen before.
      sayInChat(!setupStage() && profile().setup && !hasSavedChoice() ? `${said} ${startBrainSetup()}` : said);
      warmChat();
      return;
    }
    const rename = MAC ? undefined : renameIn(text);
    if (rename) { saveProfile({ name: rename, setup: true }); sayInChat(`Okay, I'm ${rename} now!`); warmChat(); return; }
    broadcast({ session: 'bob', state: 'working', reply: { text: '' } });
    // A calendar's private iCal address pasted in: saved (never sent to the model) and checked.
    const ics = MAC ? undefined : calendarUrlIn(text);
    if (ics) {
      addCalendar(HOME, ics).catch(() => "I couldn't save that calendar.").then((t) => {
        broadcast({ session: 'bob', reply: { text: t } });
        broadcast({ session: 'bob', reply: { done: true } });
      });
      return;
    }
    // "lock the screen", "kill port 3000", "next song": done here, no model.
    const mac = macCommand(text);
    if (mac) {
      runMac(mac, { ask: (q) => ask(q, broadcast, new AbortController().signal), music: ambient.music })
        .catch((e) => { console.error('[bob] quick command failed:', e); return MAC ? "That didn't work. macOS may need to allow Bob first." : "That didn't work."; })
        .then((t) => {
          rememberCommand(text, mac.cmd === 'screen_qr' && t.startsWith('Copied:') ? 'Copied the QR code.' : t);   // what the code says stays on this Mac
          broadcast({ session: 'bob', reply: { text: t } }); broadcast({ session: 'bob', reply: { done: true } });
        });
      return;
    }
    // "open Safari", "scroll down", "next tab": straight to his hands, no model at all. Only when it's sure what
    // to open: "open room" (a misheard "open Brave") goes to the model, which works out what was meant.
    const quick = instant(text);
    if (quick && (quick.name !== 'open' || openSure(String(quick.input.target)))) {
      const reply = (t: string) => {
        rememberCommand(text, t);
        broadcast({ session: 'bob', reply: { text: t } });
        broadcast({ session: 'bob', reply: { done: true } });
      };
      runTask(text, broadcast).then(
        (out) => { broadcast({ session: 'hands', state: 'done', bubble: out.notes.at(-1), icon: 'bolt', project: taskApp || undefined }); reply(out.notes.at(-1) ?? 'Done.'); },
        (e) => reply(e instanceof HandsError ? e.message : "My hands didn't work."),
      );
      return;
    }
    // Today's calendar for "what's next?" (fetched every 5 min at most; never waits more than a second for it).
    const t0 = Date.now();
    Promise.race([MAC ? [] : upcoming(HOME, t0, t0 + 24 * 3600_000).catch(() => []), new Promise<[]>((r) => setTimeout(() => r([]), 1000))]).then((cal) => {
      const now = describeNow([...activity.values()], ambient.mood(), new Date(), cal);
      return chat(text, now, (t) => broadcast({ session: 'bob', reply: { text: t } }), broadcast, spoken);
    }).then(() => broadcast({ session: 'bob', reply: { done: true } }));
  });
}

function handleEvent(req: http.IncomingMessage, res: http.ServerResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (c: Buffer) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); });
  req.on('end', () => {
    // Always answer {} so the hook never influences Claude Code.
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
    if (size > MAX_BODY) return;
    try {
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      rememberApp(payload?.session_id, req.headers['x-bob-app']);
      const ev = mapHook(payload);
      if (ev) broadcast(ev);
    } catch { /* malformed body: ignore, never log it */ }
  });
  req.on('error', () => res.destroy());
}

// Hold Fn: the page records while the key is down; on release it sends the audio to /dictate.
// The app in front when you pressed it is where the text goes. A quick tap (under 0.3 s) is nothing.
let dictateApp = '', fnAt = 0;
watchFn(async (what) => {
  if (what === 'down') {
    fnAt = Date.now();
    broadcast({ dictate: 'start' });
    dictateApp = (await act<{ app: string }>('target').catch(() => ({ app: '' }))).app;
  } else broadcast({ dictate: what === 'up' && Date.now() - fnAt > 300 ? 'stop' : 'cancel' });
});

// look_at_camera: the page (in front of you, mirror showing) takes one photo and posts it back. Never stored.
const snaps = new Map<string, { resolve: (jpeg: string) => void; reject: (e: Error) => void }>();
// Linux: the talk shortcut and his overlay come through the helper; the page and overlay.html act on them.
watchTalk(() => broadcast({ talk: true }));
watchOverlay((o) => broadcast({ overlay: o }));
watchSnap(() => new Promise<string>((resolve, reject) => {
  const id = Math.random().toString(36).slice(2);
  const timer = setTimeout(() => { snaps.delete(id); reject(new HandsError("I couldn't get a picture from your camera.")); }, 12_000);
  snaps.set(id, { resolve: (j) => { clearTimeout(timer); resolve(j); }, reject: (e) => { clearTimeout(timer); reject(e); } });
  broadcast({ snap: id });
}));
/** POST /snap {"id", "data": base64 JPEG} or {"id", "error"}: the photo look_at_camera asked for. */
function handleSnap(req: http.IncomingMessage, res: http.ServerResponse) {
  let body = '';
  req.on('data', (c: Buffer) => { if (body.length < 3_000_000) body += c; });
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
    try {
      const { id, data, error } = JSON.parse(body) as { id?: string; data?: string; error?: string };
      const s = snaps.get(String(id));
      if (!s) return;
      snaps.delete(String(id));
      if (typeof data === 'string' && data.length > 100) s.resolve(data.replace(/^data:image\/jpeg;base64,/, ''));
      else s.reject(new HandsError(error || "I couldn't get a picture from your camera."));
    } catch { /* malformed */ }
  });
}

/** POST /dictate (body: 16 kHz mono WAV): transcribe, tidy for the front app, paste. -> {"text": "..."}. */
function handleDictate(req: http.IncomingMessage, res: http.ServerResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (c: Buffer) => { size += c.length; if (size <= MAX_AUDIO) chunks.push(c); });
  req.on('end', async () => {
    const reply = (status: number, body: object) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (size > MAX_AUDIO) return reply(413, { error: 'That was too long for me.' });
    try {
      holdCursor('dictate', true);
      sayAtCursor('Writing…', 0);
      const text = await tidy(await transcribe(Buffer.concat(chunks)), dictateApp);
      if (text) await act('paste', { text });
      sayAtCursor(text ? '' : "I didn't catch that", text ? 1 : 2000);
      holdCursor('dictate', false, text ? 300 : 2000);
      reply(200, { text });
    } catch (e) {
      if (!(e instanceof VoiceError) && !(e instanceof HandsError)) console.error('[bob] dictation failed:', e);
      const msg = e instanceof VoiceError || e instanceof HandsError ? e.message : "I couldn't type that.";
      sayAtCursor(msg, 4000);
      holdCursor('dictate', false, 4000);
      reply(500, { error: msg });
    }
  });
}

/** POST /listen (body: 16 kHz mono WAV) -> {"text": "..."} or {"error": "..."}. Transcribed locally. */
const MAX_AUDIO = 4 * 1024 * 1024;   // ~2 min at 16 kHz mono 16-bit
// Listening fast: the page asks /turn at every short pause in what you're saying. It answers whether you sound finished
// (turn.ts) and starts writing down what you said so far, so when the turn does end, /listen with the same id and
// length finds the words ready instead of starting then. Only the newest clip of a turn is kept.
const early = new Map<string, { bytes: number; text: Promise<string> }>();
const turnId = (req: http.IncomingMessage) => {
  const id = new URL(req.url ?? '/', 'http://x').searchParams.get('id') ?? '';
  return /^[\w-]{8,64}$/.test(id) ? id : '';
};
function readAudio(req: http.IncomingMessage): Promise<Buffer | undefined> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size <= MAX_AUDIO) chunks.push(c); });
    req.on('end', () => resolve(size > MAX_AUDIO ? undefined : Buffer.concat(chunks)));
    req.on('error', () => resolve(undefined));
  });
}

/** POST /turn?id=… (WAV of this turn so far, at a pause) -> {"complete": 0..1, or null without the model}. */
async function handleTurn(req: http.IncomingMessage, res: http.ServerResponse) {
  const wav = await readAudio(req), id = turnId(req);
  if (!wav) return res.writeHead(413).end();
  let complete: number | undefined;
  try { complete = await turnDone(wavSamples(wav)); } catch (e) { console.error('[bob] turn check failed:', e instanceof Error ? e.message : e); }
  sendJson(res, { complete: complete ?? null });
  // Then the words, in the background (after the answer: the check must not wait for Whisper). Only when it sounds
  // finished: at every "not yet" pause it re-transcribed the whole turn so far, over and over.
  if (id && (complete === undefined || complete > 0.5) && early.get(id)?.bytes !== wav.length) {
    const text = transcribe(wav);
    text.catch(() => {});
    early.set(id, { bytes: wav.length, text });
    while (early.size > 4) early.delete(early.keys().next().value!);
  }
}

function handleListen(req: http.IncomingMessage, res: http.ServerResponse) {
  const reply = (status: number, body: object) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  const id = turnId(req);
  readAudio(req).then(async (wav) => {
    if (!wav) return reply(413, { error: 'That was too long for me.' });
    try {
      const ready = id ? early.get(id) : undefined;
      if (id) early.delete(id);
      reply(200, { text: await (ready?.bytes === wav.length ? ready.text : transcribe(wav)) });
    } catch (e) {
      if (!(e instanceof VoiceError)) console.error('[bob] listen failed:', e);
      reply(200, { error: e instanceof VoiceError ? e.message : "I couldn't make that out." });
    }
  });
}

/** POST /speak {"text": "one sentence"} -> WAV in the cloned voice if set up, else Bob's bundled voice; 503 while it
 * loads (the page then uses the system voice). */
function handleSpeak(req: http.IncomingMessage, res: http.ServerResponse) {
  let body = '';
  req.on('data', (c: Buffer) => { if (body.length < 8192) body += c; });
  req.on('end', async () => {
    let text = '';
    try { text = String(JSON.parse(body).text ?? '').trim().slice(0, 1000); } catch { /* empty: rejected below */ }
    if (!text) return res.writeHead(400).end();
    if (!cloneReady() && !kokoroReady()) { startKokoro(); return res.writeHead(503).end(); }
    try {
      const wav = cloneReady() ? await speakClone(text) : await speakKokoro(text);
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length }).end(wav);
    } catch (e) {
      if (!(e instanceof VoiceError)) console.error('[bob] speak failed:', e instanceof Error ? e.message : e);
      res.writeHead(503).end();
    }
  });
}

const CLAUDE_APP = 'com.anthropic.claudefordesktop';
const THREADS = path.join(os.homedir(), 'Library/Application Support/Claude/claude-code-sessions');
/** The Claude app's thread id (local_…) for a Claude Code session id, from the app's own session records. */
const threads = new Map<string, string>();   // session id → thread id; a thread's id never changes
function claudeThread(session: string, dir = THREADS): string | undefined {
  if (threads.has(session)) return threads.get(session);
  // ponytail: scans the records on the first click per session (~0.3 s for 500); index them if that drags.
  let files: string[] = [];
  try { files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /local_[\w-]+\.json$/.test(f)); } catch { return; }
  for (const f of files) {
    try {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      if (!text.includes(session)) continue;   // cheap check before parsing
      const rec = JSON.parse(text);
      if (rec.cliSessionId === session && /^local_[A-Za-z0-9-]{1,64}$/.test(rec.sessionId)) {
        threads.set(session, rec.sessionId);
        return rec.sessionId;
      }
    } catch { /* half-written record: skip */ }
  }
}
const OPENS = ['darwin', 'win32', 'linux'].includes(process.platform);
/** A checked https link, in the default browser. */
const openUrl = (url: string) => {
  if (process.platform === 'win32') act('open', { target: url }).catch(() => {});
  else if (process.platform === 'linux') spawn('gio', ['open', url], { stdio: 'ignore' }).on('error', () => {});
  else spawn('open', [url], { stdio: 'ignore' }).on('error', () => {});
};
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** POST /focus {"session": "...", "thread": bool}: open the app that session runs in, or with `thread`, its
 *  conversation in the Claude app (claude://resume imports a terminal session there). macOS only. */
function handleFocus(req: http.IncomingMessage, res: http.ServerResponse) {
  let body = '';
  req.on('data', (c: Buffer) => { if (body.length < 1024) body += c; });
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
    let session: unknown, thread: unknown, url: unknown, app: unknown;
    try { ({ session, thread, url, app } = JSON.parse(body)); } catch { /* no session: fall back to the last app */ }
    // A PR tile: open the pull request itself (only GitHub PR links, as the hooks found them).
    if (typeof url === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url) && OPENS) {
      openUrl(url);
      return;
    }
    // The update tile: Bob's own new DMG, straight to Downloads.
    if (typeof url === 'string' && RELEASE_URL.test(url) && OPENS) {
      openUrl(url);
      return;
    }
    // The news tile: only the link it carries.
    if (typeof url === 'string' && url === newsTile?.url && process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore' }).on('error', () => {});
      return;
    }
    // A meeting tile: its call link, only if it is one (Zoom, Meet, Teams, ...).
    if (typeof url === 'string' && callLink(url) === url && OPENS) {
      openUrl(url);
      return;
    }
    // His last-task tile: bring that app forward (a name, never a path or flag).
    if (typeof app === 'string' && /^[\p{L}\p{N} .&'’()+-]{1,60}$/u.test(app) && !app.startsWith('-') && OPENS) {
      if (process.platform === 'win32') act('activate', { app }).catch(() => {});
      else if (process.platform === 'linux') openNamed(app).catch(() => {});
      else spawn('open', ['-a', app], { stdio: 'ignore' }).on('error', () => {});
      return;
    }
    const id = (typeof session === 'string' && apps.get(session)) || lastApp;
    if (thread === true && typeof session === 'string' && SESSION_ID.test(session) && process.platform === 'darwin') {
      // Inside the Claude app: its own thread id opens that exact thread. From a terminal: resume imports it.
      const local = claudeThread(session);
      const url = local ? `claude://code/continue?session=${local}` : id !== CLAUDE_APP ? `claude://resume?session=${session}` : '';
      spawn('open', url ? [url] : ['-b', CLAUDE_APP], { stdio: 'ignore' }).on('error', () => {});
      return;
    }
    if (id && process.platform === 'darwin') spawn('open', ['-b', id], { stdio: 'ignore' }).on('error', () => {});
  });
}

/** POST /confirm {"id": "...", "approved": true|false}: the island's Allow / Cancel for his hands. */
function handleConfirm(req: http.IncomingMessage, res: http.ServerResponse) {
  let body = '';
  req.on('data', (c: Buffer) => { if (body.length < 1024) body += c; });
  req.on('end', async () => {
    let id: unknown, approved: unknown;
    try { ({ id, approved } = JSON.parse(body)); } catch { /* rejected below */ }
    if (typeof id !== 'string' || !id || typeof approved !== 'boolean') return res.writeHead(400).end();
    try {
      await answer(id, approved);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
    } catch (e) {
      if (!(e instanceof HandsError)) console.error('[bob] confirm failed:', e);
      res.writeHead(502).end();
    }
  });
}

/** POST /update {version, url, headline, say} (tray): a newer release. The tile stays until Bob is updated;
 *  say: he also tells you once, in a bubble. Answers {heard}: whether a page was listening. */
let updateTile: Card | null = null;
function handleUpdate(req: http.IncomingMessage, res: http.ServerResponse) {
  let body = '';
  req.on('data', (c: Buffer) => { if (body.length < 2048) body += c; });
  req.on('end', () => {
    let input: Record<string, unknown> = {};
    try { input = JSON.parse(body); } catch { /* rejected below */ }
    const card = updateCard(input, RELEASE_URL);
    if (!card) return res.writeHead(400).end();
    updateTile = card;
    broadcast({ card });
    if (input.say === true) broadcast({ state: 'done', session: 'ambient', bubble: `${card.title.replace('Bob ', '')} is out · hover me` });   // the tile carries the news
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ heard: clients.size > 0 }));
  });
}

/** POST /news (tray): site/news.json as it is, or {} for none. Its tile stays until you open or close it, or it's over.
 *  say: also a bubble, once; answers {heard} like /update. A focus session holds the bubble for the next check. */
let newsTile: Card | null = null;
async function handleNews(req: http.IncomingMessage, res: http.ServerResponse) {
  const body = await readJson(req), card = newsCard(body);
  if (newsTile && newsTile.id !== card?.id) broadcast({ uncard: newsTile.id });
  newsTile = card;
  if (card) broadcast({ card });
  const heard = !!card && clients.size > 0 && !ambient.now().focus;
  if (card && heard && body.say === true) broadcast({ session: 'ambient', bubble: card.title });
  sendJson(res, { heard });
}

/** A small JSON body from the tray or the page, or {} when it isn't one. */
function readJson(req: http.IncomingMessage, max = 2048) {
  return new Promise<Record<string, unknown>>((resolve) => {
    let b = '';
    req.on('data', (c: Buffer) => { if (b.length < max) b += c; });
    req.on('end', () => { try { const v = JSON.parse(b); resolve(v && typeof v === 'object' ? v : {}); } catch { resolve({}); } });
  });
}
const sendJson = (res: http.ServerResponse, v: unknown) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(v));

// What the tray shows live: the song, the focus timer, and the two permissions only his hands helper can see
// (refreshed in the background: the first ask may compile the helper).
let perms: { accessibility?: boolean; screen?: boolean } = {}, permsAt = 0;
function refreshPerms() {
  if (Date.now() - permsAt < 20_000) return;
  permsAt = Date.now();
  act<{ accessibility: boolean; screen: boolean }>('info').then((i) => { perms = { accessibility: i.accessibility, screen: i.screen }; }, () => {});
}
const handleNow = (res: http.ServerResponse) => { refreshPerms(); sendJson(res, { ...ambient.now(), perms, elevated: handsElevated(), name: profile().name, user: profile().user, thinking: thinking() }); };

// Another brain took over (your plan's limit), or yours is back: he says so, once each way.
watchBrain((t) => {
  const at = t.until ? new Date(t.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const line = t.using === t.chosen ? `${LABEL[t.chosen]} is back` : `${LABEL[t.chosen]} limit hit: using ${LABEL[t.using]}${at ? ` until ${at}` : ''}`;
  console.log(`[bob] ${line}`);
  broadcast({ session: 'ambient', bubble: line });
  warmChat();
});

/** He says something in the chat, as if answering (setup, renaming: no model). */
function sayInChat(text: string) {
  broadcast({ session: 'bob', reply: { text: '' } });
  broadcast({ session: 'bob', reply: { text } });
  broadcast({ session: 'bob', reply: { done: true } });
}
/** The first-run chat (or the tray's Rename): asks your name, then what to call him. */
function beginSetup() { sayInChat(startSetup()); }
/** Tray › Choose subscription or API key, and the first start after an update that added the question. */
function beginBrainSetup() { sayInChat(startBrainSetup()); }

/** POST /settings (tray): {awake, meetings, music, water, bed, health}, any subset. */
async function handleSettings(req: http.IncomingMessage, res: http.ServerResponse) {
  const p = await readJson(req);
  if (typeof p.awake === 'boolean') { awakeOn = p.awake; stayAwake(awakeOn && work.busy()); }
  ambient.configure(p);
  sendJson(res, {});
}

/** POST /music {"cmd": "play"|"pause"|"playpause"|"next"|"previous"} (tray, or a spoken "pause"): answers with the track now. */
async function handleMusic(req: http.IncomingMessage, res: http.ServerResponse) {
  const { cmd } = await readJson(req);
  if (!['play', 'pause', 'playpause', 'next', 'previous'].includes(cmd as string)) return res.writeHead(400).end();
  sendJson(res, { track: await ambient.music(cmd as MusicCmd) });
}

/** POST /pomodoro {"on": true|false}: start or stop the focus timer (tray). */
function handlePomodoro(req: http.IncomingMessage, res: http.ServerResponse) {
  let body = '';
  req.on('data', (c: Buffer) => { if (body.length < 1024) body += c; });
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
    try { ambient.focus(JSON.parse(body).on === true); } catch { /* ignore */ }
  });
}

function handleStream(req: http.IncomingMessage, res: http.ServerResponse) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write('retry: 1000\n\n');
  if (updateTile) res.write(`data: ${JSON.stringify({ card: updateTile })}\n\n`);
  if (newsTile) res.write(`data: ${JSON.stringify({ card: newsTile })}\n\n`);
  const song = ambient.song();
  if (song) res.write(`data: ${JSON.stringify({ card: song })}\n\n`);   // and with the song that's on
  clients.add(res);
  req.on('close', () => clients.delete(res));
  // First start (not on the Mac): once the island is up, he introduces himself and asks your name and his.
  if (MAC) return;
  if (!profile().setup && !setupStage() && !greeted) { greeted = true; setTimeout(beginSetup, 2500); }
  else if (profile().setup && !hasSavedChoice() && !brainStage() && !greeted && process.env.BOB_PROVIDER === undefined) { greeted = true; setTimeout(beginBrainSetup, 2500); }
}
let greeted = false;

const server = http.createServer();
const vite = await createVite({
  server: { middlewareMode: true, hmr: { server } },
  appType: 'spa',
  logLevel: 'warn',
});

// Only this machine's own tools and page: the Host check stops DNS rebinding (another site reading
// /stream, which carries meeting titles and tracks), the Origin check stops other sites posting events.
// curl (the hook) and Node's fetch (the tray) send no Origin.
const OWN = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const trusted = (req: http.IncomingMessage) => {
  const origin = req.headers.origin;
  return OWN.has(req.headers.host ?? '') && (!origin || OWN.has(origin.replace(/^https?:\/\//, '')));
};

server.on('request', (req, res) => {
  if (!trusted(req)) return res.writeHead(403).end();
  const path = (req.url ?? '/').split('?')[0];
  if (req.method === 'POST' && path === '/event') return handleEvent(req, res);
  if (req.method === 'POST' && path === '/focus') return handleFocus(req, res);
  if (req.method === 'POST' && path === '/pomodoro') return handlePomodoro(req, res);
  if (req.method === 'POST' && path === '/update') return handleUpdate(req, res);
  if (req.method === 'POST' && path === '/news') return void handleNews(req, res);
  if (req.method === 'POST' && path === '/settings') return void handleSettings(req, res);
  if (req.method === 'POST' && path === '/music') return void handleMusic(req, res);
  if (req.method === 'GET' && path === '/now') return handleNow(res);
  if (req.method === 'POST' && path === '/intro') {   // tray › Rename ({}), or › Choose subscription or API key ({"brain": true})
    readJson(req, 256).then((b) => { if (b.brain === true) beginBrainSetup(); else beginSetup(); res.writeHead(204).end(); });
    return;
  }
  if (req.method === 'POST' && path === '/notice') {   // the shell: a short line from Bob ("mic muted")
    readJson(req, 512).then(({ bubble }) => { if (typeof bubble === 'string' && bubble) broadcast({ session: 'ambient', bubble: bubble.slice(0, 40) }); res.writeHead(204).end(); });
    return;
  }
  if (req.method === 'POST' && path === '/confirm') return handleConfirm(req, res);
  if (req.method === 'POST' && path === '/model') {   // tray › Bob's brain: {"provider": "claude"|"gemini"|"local"|"claude-code"|"codex"|"gemini-cli"|"opencode"}
    let body = '';
    req.on('data', (c: Buffer) => { if (body.length < 1024) body += c; });
    req.on('end', () => {
      let p = provider();
      // initial: the shell's saved pick at startup, which only counts if you never chose in the setup chat.
      try { const b = JSON.parse(body); if (!b.initial || !hasSavedChoice()) p = setProvider(b.provider, !b.initial); } catch { /* keep it */ }
      console.log(`[bob] thinking with ${p}`);
      warmChat();
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(thinking()));
    });
    return;
  }
  if (req.method === 'POST' && path === '/cursor') {   // the page: you're talking to him, or he's replying
    let body = '';
    req.on('data', (c: Buffer) => { if (body.length < 256) body += c; });
    req.on('end', () => { try { holdCursor('talk', JSON.parse(body).visible === true); } catch { /* ignore */ } res.writeHead(204).end(); });
    return;
  }
  if (req.method === 'POST' && path === '/quiet') {   // the page: listening now, turn other apps down (Windows)
    let body = '';
    req.on('data', (c: Buffer) => { if (body.length < 256) body += c; });
    req.on('end', () => {
      try { const { who, on } = JSON.parse(body); if (/^[a-z]{1,10}$/.test(who)) quiet(who, on === true); } catch { /* ignore */ }
      res.writeHead(204).end();
    });
    return;
  }
  if (req.method === 'POST' && path === '/shutdown') {   // the shell, before an update installs: let go of every file
    res.writeHead(204).end();
    stopHands().finally(() => process.exit(0));
    return;
  }
  if (req.method === 'POST' && path === '/stop') { stop(); return res.writeHead(204).end(); }
  if (req.method === 'POST' && path === '/elevate') {   // tray › Let Bob use admin apps (Windows)
    res.writeHead(204).end();
    elevate().then(() => broadcast({ session: 'ambient', bubble: 'I can use admin apps now' }),
      (e) => broadcast({ session: 'ambient', bubble: e instanceof HandsError ? e.message.slice(0, 60) : "that didn't work" }));
    return;
  }
  if (req.method === 'POST' && path === '/say') {   // the island's status line, shown beside his cursor instead
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 20_000) req.destroy(); });
    req.on('end', () => {
      try { const { text, ms } = JSON.parse(body); if (typeof text === 'string') sayAtCursor(text, typeof ms === 'number' ? ms : undefined); } catch { /* ignore */ }
      res.writeHead(204).end();
    });
    return;
  }
  if (req.method === 'POST' && path === '/setup') { openSetup().catch(() => {}); return res.writeHead(204).end(); }
  if (req.method === 'POST' && path === '/chat') return handleChat(req, res);
  if (req.method === 'POST' && path === '/listen') return handleListen(req, res);
  if (req.method === 'POST' && path === '/turn') return void handleTurn(req, res);
  if (req.method === 'POST' && path === '/snap') return handleSnap(req, res);
  if (req.method === 'POST' && path === '/dictate') return handleDictate(req, res);
  if (req.method === 'POST' && path === '/speak') return handleSpeak(req, res);
  if (req.method === 'GET' && path === '/stream') return handleStream(req, res);
  vite.middlewares(req, res, () => res.writeHead(404).end());
});

// Keep SSE connections alive through idle periods.
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 15_000).unref();

const APP = process.argv.includes('--app');
// npm run dev: open the desktop window too; quitting it from the tray stops everything.
async function openApp() {
  const { default: electron } = await import('electron') as unknown as { default: string };
  spawn(electron, ['.'], { stdio: 'inherit' }).on('exit', () => process.exit(0));
}

server.on('error', async (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EADDRINUSE') { console.error(e); process.exit(1); }
  if (!APP) { console.error(`[bob] port ${PORT} is busy (already running?)`); process.exit(1); }
  // A server is already up (another terminal/session): just open the window against it.
  console.log(`[bob] server already running on ${PORT}; opening the window`);
  await vite.close();
  openApp();
});
let ambient: ReturnType<typeof startAmbient> = { focus: () => {}, mood: () => 'idle', configure: () => {}, now: () => ({ track: null, focus: false, focusEnds: 0 }), music: async () => null, song: () => null };
server.listen(PORT, HOST, () => {
  ambient = startAmbient(broadcast);   // only once we own the port: a second server would double every reminder
  startCloneVoice();                   // same: one copy of the voice model in memory
  watchAgents(broadcast);              // Codex, Cursor, OpenCode, Copilot: no hooks, so a process scan
  if (process.platform !== 'darwin' && process.env.BOB_HANDS !== '0') startHands();   // the dictation key and Esc-twice live in the helper (BOB_HANDS=0: a headless server)
  if (process.platform !== 'darwin') startWhisper().catch(() => {});   // the speech model, so the first dictation doesn't wait
  if (!MAC) startTurn().catch(() => {});         // and the turn model (fetched once, 8.7 MB), so the first sentence ends on time
  warmChat();                          // the Claude subscription: Claude Code started before the first message
  console.log(`[bob] http://${HOST}:${PORT}`);
  if (APP) openApp();
});
