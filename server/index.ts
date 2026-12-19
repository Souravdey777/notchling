import http from 'node:http';
import { provider, setProvider } from './llm.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer as createVite } from 'vite';
import { mapHook, RELEASE_URL, updateCard, type BuddyEvent, type Card } from './events.ts';
import { ART_FILE, callLink, imageType, startAmbient, volume, type MusicCmd, type Track } from './ambient.ts';
import { activate, appIcon, closeTab, frontApp, hideApp, onFront, readApps, setTracking, switchTab } from './apps.ts';
import { startCalls } from './calls.ts';
import { stayAwake, Work } from './awake.ts';
import { watchAgents } from './agents.ts';
import { chat, describeNow, isBusy, type Activity } from './brain.ts';
import { macCommand, runMac } from './mac.ts';
import { act, answer, ask, HandsError, holdCursor, instant, openSetup, runTask, sayAtCursor, stop, taskApp, watchFn } from './hands.ts';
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

onFront((front) => broadcast({ front }));   // the app in front changed (only reported while the Apps widget is on)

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
    let text = '';
    try { text = String(JSON.parse(body).text ?? '').trim().slice(0, 4000); } catch { /* empty: rejected below */ }
    if (!text) return res.writeHead(400).end();
    if (isBusy()) return res.writeHead(409).end();
    res.writeHead(202, { 'Content-Type': 'application/json' }).end('{}');
    broadcast({ session: 'bob', state: 'working', reply: { text: '' } });
    // "lock the screen", "kill port 3000", "next song": done here, no model.
    const mac = macCommand(text);
    if (mac) {
      runMac(mac, { ask: (q) => ask(q, broadcast, new AbortController().signal), music: ambient.music })
        .catch(() => "That didn't work. macOS may need to allow Bob first.")
        .then((t) => { broadcast({ session: 'bob', reply: { text: t } }); broadcast({ session: 'bob', reply: { done: true } }); });
      return;
    }
    // "open Safari", "scroll down", "next tab": straight to his hands, no model at all.
    if (instant(text)) {
      const reply = (t: string) => {
        broadcast({ session: 'bob', reply: { text: t } });
        broadcast({ session: 'bob', reply: { done: true } });
      };
      runTask(text, broadcast).then(
        (out) => { broadcast({ session: 'hands', state: 'done', bubble: out.notes.at(-1), icon: 'bolt', project: taskApp || undefined }); reply(out.notes.at(-1) ?? 'Done.'); },
        (e) => reply(e instanceof HandsError ? e.message : "My hands didn't work."),
      );
      return;
    }
    const now = describeNow([...activity.values()], ambient.mood(), new Date());
    chat(text, now, (t) => broadcast({ session: 'bob', reply: { text: t } }), broadcast)
      .then(() => broadcast({ session: 'bob', reply: { done: true } }));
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
function handleListen(req: http.IncomingMessage, res: http.ServerResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (c: Buffer) => { size += c.length; if (size <= MAX_AUDIO) chunks.push(c); });
  req.on('end', async () => {
    const reply = (status: number, body: object) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (size > MAX_AUDIO) return reply(413, { error: 'That was too long for me.' });
    try {
      reply(200, { text: await transcribe(Buffer.concat(chunks)) });
    } catch (e) {
      if (!(e instanceof VoiceError)) console.error('[bob] listen failed:', e);
      reply(200, { error: e instanceof VoiceError ? e.message : "I couldn't make that out." });
    }
  });
  req.on('error', () => res.destroy());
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
    if (typeof url === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url) && process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore' }).on('error', () => {});
      return;
    }
    // The update tile: Bob's own new DMG, straight to Downloads.
    if (typeof url === 'string' && RELEASE_URL.test(url) && process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore' }).on('error', () => {});
      return;
    }
    // A meeting tile: its call link, only if it is one (Zoom, Meet, Teams, ...).
    if (typeof url === 'string' && callLink(url) === url && process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore' }).on('error', () => {});
      return;
    }
    // His last-task tile: bring that app forward (a name, never a path or flag).
    if (typeof app === 'string' && /^[\p{L}\p{N} .&'’()+-]{1,60}$/u.test(app) && !app.startsWith('-') && process.platform === 'darwin') {
      spawn('open', ['-a', app], { stdio: 'ignore' }).on('error', () => {});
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
    const card = updateCard(input);
    if (!card) return res.writeHead(400).end();
    updateTile = card;
    broadcast({ card });
    if (input.say === true) broadcast({ state: 'done', session: 'ambient', bubble: `${card.title.replace('Bob ', '')} is out · hover me` });   // the tile carries the news
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ heard: clients.size > 0 }));
  });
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
const handleNow = (res: http.ServerResponse) => { refreshPerms(); sendJson(res, { ...ambient.now(), perms }); };

/** POST /settings (tray): {awake, meetings, music, water, bed, health}, any subset. */
async function handleSettings(req: http.IncomingMessage, res: http.ServerResponse) {
  const p = await readJson(req);
  if (typeof p.awake === 'boolean') { awakeOn = p.awake; stayAwake(awakeOn && work.busy()); }
  if (typeof p.apps === 'boolean') { appsOn = p.apps; void setTracking(p.apps); }   // the Apps widget on or off: follow the front app, or stop
  calls?.configure(p);
  if (typeof p.callpause === 'boolean') callPause = p.callpause;
  ambient.configure(p);
  sendJson(res, {});
}

/** POST /music {"cmd": "play"|"pause"|"playpause"|"next"|"previous"} (tray, or a spoken "pause"): answers with the track now. */
async function handleMusic(req: http.IncomingMessage, res: http.ServerResponse) {
  const { cmd, position } = await readJson(req);
  if (!['play', 'pause', 'playpause', 'next', 'previous', 'seek', 'show'].includes(cmd as string)) return res.writeHead(400).end();
  if (cmd === 'seek' && typeof position !== 'number') return res.writeHead(400).end();
  sendJson(res, { track: await ambient.music(cmd as MusicCmd, position as number | undefined) });
}

/** GET /volume: the Mac's output volume. POST /volume {"level": 0-100}: set it. Answers {level} (null if unknown). */
async function handleVolume(req: http.IncomingMessage, res: http.ServerResponse) {
  const p = req.method === 'POST' ? await readJson(req) : {};
  if (req.method === 'POST' && typeof p.level !== 'number') return res.writeHead(400).end();
  const level = await volume(p.level as number | undefined);
  sendJson(res, { level: Number.isNaN(level) ? null : level });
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
  const song = ambient.song();
  if (song) res.write(`data: ${JSON.stringify({ card: song })}\n\n`);   // and with the song that's on
  res.write(`data: ${JSON.stringify({ agenda: ambient.agenda() })}\n\n`);   // and today's calendar
  const front = frontApp();
  if (front) res.write(`data: ${JSON.stringify({ front })}\n\n`);   // and the app in front (Apps widget on)
  calls?.pageConnected();   // a reload mid-recording never said it stopped
  const call = calls?.now();
  if (call) res.write(`data: ${JSON.stringify({ card: call })}\n\n`);   // and the call you're on
  clients.add(res);
  req.on('close', () => clients.delete(res));
}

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

/** Bob's page (same origin) or no browser at all (curl, the tray): Sec-Fetch-Site is set by every current browser. */
const ownPage = (req: http.IncomingMessage) => { const site = req.headers['sec-fetch-site']; return site === undefined || site === 'same-origin'; };

server.on('request', (req, res) => {
  if (!trusted(req)) return res.writeHead(403).end();
  const path = (req.url ?? '/').split('?')[0];
  if (req.method === 'POST' && path === '/event') return handleEvent(req, res);
  if (req.method === 'POST' && path === '/focus') return handleFocus(req, res);
  if (req.method === 'POST' && path === '/pomodoro') return handlePomodoro(req, res);
  if (req.method === 'POST' && path === '/update') return handleUpdate(req, res);
  if (req.method === 'POST' && path === '/settings') return void handleSettings(req, res);
  if (req.method === 'POST' && path === '/music') return void handleMusic(req, res);
  if (req.method === 'GET' && path === '/now') return handleNow(res);
  // Reads about this Mac (its apps, its tabs, the cover playing) only for Bob's own page or local tools: a browser
  // marks a request another site makes (an <img> pointed here) as cross-site, and that gets nothing.
  if (req.method === 'GET' && (path === '/apps' || path === '/appicon' || path === '/art' || path === '/volume') && !ownPage(req)) return res.writeHead(403).end();
  if (path === '/volume' && (req.method === 'GET' || req.method === 'POST')) return void handleVolume(req, res);   // after the gate above
  if (req.method === 'POST' && path === '/call') {   // the call card's buttons: {"act": "mute"|"unmute"|"open"|"leave"}
    readJson(req, 256).then(async ({ act }) => {
      const ok = ['mute', 'unmute', 'open', 'leave'].includes(act as string) && calls ? await calls.act(act as 'mute') : false;
      res.writeHead(ok ? 204 : 400).end();
    }).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
    return;
  }
  if (req.method === 'POST' && path === '/listening') {   // the page: Bob's own recording started or stopped (not a call)
    readJson(req, 128).then(({ on, id }) => { if (typeof on === 'boolean' && typeof id === 'string' && id.length <= 40) calls?.listening(id, on); res.writeHead(204).end(); });
    return;
  }
  // The panel's Apps widget (server/apps.ts): what's running and the browser's tabs; jump to an app or a tab.
  if (req.method === 'GET' && path === '/apps') {
    const tabs = new URL(req.url ?? '/', 'http://x').searchParams.get('tabs') !== '0';
    readApps(12, tabs).then((a) => sendJson(res, a), () => res.writeHead(500).end());
    return;
  }
  if (req.method === 'POST' && path === '/apps') {
    readJson(req, 512).then(async (p) => {
      const ok = typeof p.close === 'number' && typeof p.app === 'string' ? await closeTab(p.app, p.close, typeof p.title === 'string' ? p.title : '')
        : typeof p.hide === 'string' ? await hideApp(p.hide)
        : typeof p.tab === 'number' && typeof p.app === 'string' ? await switchTab(p.app, p.tab)
        : typeof p.app === 'string' ? await activate(p.app) : false;
      res.writeHead(ok ? 204 : 400).end();
    }).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
    return;
  }
  if (req.method === 'GET' && path === '/appicon') {
    const id = new URL(req.url ?? '/', 'http://x').searchParams.get('id') ?? '';
    appIcon(id).then((png) => {
      if (!png) return void res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }).end(png);
    }, () => res.writeHead(500).end());
    return;
  }
  if (req.method === 'GET' && path === '/art') {   // Apple Music's cover for the song playing (server/ambient.ts copies it out)
    fs.readFile(ART_FILE, (err, b) => {
      const type = err ? undefined : imageType(b);
      if (!type) return void res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(b);
    });
    return;
  }
  if (req.method === 'POST' && path === '/notice') {   // the shell: a short line from Bob ("mic muted")
    readJson(req, 512).then(({ bubble }) => { if (typeof bubble === 'string' && bubble) broadcast({ session: 'ambient', bubble: bubble.slice(0, 40) }); res.writeHead(204).end(); });
    return;
  }
  if (req.method === 'POST' && path === '/confirm') return handleConfirm(req, res);
  if (req.method === 'POST' && path === '/model') {   // tray › Thinks with: {"provider": "claude"|"gemini"|"local"}
    let body = '';
    req.on('data', (c: Buffer) => { if (body.length < 1024) body += c; });
    req.on('end', () => {
      let p = provider();
      try { p = setProvider(JSON.parse(body).provider); } catch { /* keep it */ }
      console.log(`[bob] thinking with ${p}`);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ provider: p }));
    });
    return;
  }
  if (req.method === 'POST' && path === '/cursor') {   // the page: you're talking to him, or he's replying
    let body = '';
    req.on('data', (c: Buffer) => { if (body.length < 256) body += c; });
    req.on('end', () => { try { holdCursor('talk', JSON.parse(body).visible === true); } catch { /* ignore */ } res.writeHead(204).end(); });
    return;
  }
  if (req.method === 'POST' && path === '/stop') { stop(); return res.writeHead(204).end(); }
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

// Ctrl-C or a kill: leave through process.exit, so 'exit' hooks run (ambient.ts stops its player listener at once).
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => process.exit(0));

server.on('error', async (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EADDRINUSE') { console.error(e); process.exit(1); }
  if (!APP) { console.error(`[bob] port ${PORT} is busy (already running?)`); process.exit(1); }
  // A server is already up (another terminal/session): just open the window against it.
  console.log(`[bob] server already running on ${PORT}; opening the window`);
  await vite.close();
  openApp();
});
let ambient: ReturnType<typeof startAmbient> = { focus: () => {}, mood: () => 'idle', configure: () => {}, now: () => ({ track: null, focus: false, focusEnds: 0 }), music: async () => null, resume: async () => {}, song: () => null, agenda: () => [], webmedia: () => false };
let calls: ReturnType<typeof startCalls> | undefined, appsOn = false, callPause = true, pausedForCall: Track | null = null;
server.listen(PORT, HOST, () => {
  ambient = startAmbient(broadcast);   // only once we own the port: a second server would double every reminder
  // Calls: the card while you're on one. Meeting tabs are looked for only if Bob may already read your browser.
  calls = startCalls({
    send: (card) => broadcast(card ? { card } : { uncard: 'call' }), browsers: () => appsOn || ambient.webmedia(), agenda: () => ambient.agenda(),
    // Pause music during calls (menu tick, on by default): paused as the call starts, played on after it, if Bob paused it.
    // The very player it paused (Spotify, Music or that browser tab), even if another one is on show by then.
    // Not a browser Bob can't look into: its "playing" is a guess (the call itself makes sound), and a media key could start it instead.
    started: () => { const t = ambient.now().track; if (callPause && t?.playing && (!t.web || t.web.controls)) { pausedForCall = t; void ambient.music('pause'); } },
    ended: () => { const t = pausedForCall; pausedForCall = null; if (t) void ambient.resume(t); },
  });
  startCloneVoice();                   // same: one copy of the voice model in memory
  watchAgents(broadcast);              // Codex, Cursor, OpenCode, Copilot: no hooks, so a process scan
  console.log(`[bob] http://${HOST}:${PORT}`);
  if (APP) openApp();
});
