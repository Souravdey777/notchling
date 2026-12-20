// The chat brain: persona files from ~/.bob + a short "right now" note + the conversation so far.
// Claude by default; Gemini or a local model when the tray says so (server/llm.ts).
import Anthropic from '@anthropic-ai/sdk';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BuddyEvent } from './events.ts';
import { appNames, tellTask, TOOLS, useTool } from './hands.ts';
import { profile } from './profile.ts';
import { asParts, asTools, complete, LLMError, models, NAME, provider, setAside, warmUp, type Msg } from './llm.ts';

export const HOME = process.env.BOB_HOME ?? path.join(os.homedir(), '.bob');
// ~/.bob/.env holds ANTHROPIC_API_KEY; vars already in the environment win.
try { process.loadEnvFile(path.join(HOME, '.env')); } catch { /* no file: chat says it needs a key */ }
const MAX_TURNS = 20;                // ponytail: in-memory history, lost on restart until Phase 3 memory
const RECENT = 30 * 60_000;

export interface Activity { project?: string; activity: string; at: number }

const MOODS: Record<string, string> = {
  away: 'away from the keyboard', battery: 'battery is low', hot: 'CPU is maxed out',
  focus: 'in a focus block', music: 'listening to music',
};

/** What's going on right now, for the model: time, mood, the last few Claude Code sessions. */
export function describeNow(sessions: Activity[], mood: string | undefined, at: Date, calendar: { title: string; start: number; allDay?: boolean }[] = []): string {
  const lines = [`Local time: ${at.toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}`];
  const hm = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (calendar.length) lines.push(`On their calendar (next 24 h): ${calendar.slice(0, 8).map((e) => `${e.allDay ? 'all day' : hm(e.start)} ${e.title}`).join('; ')}`);
  if (mood && MOODS[mood]) lines.push(`Right now he is ${MOODS[mood]}.`);
  const recent = sessions.filter((s) => at.getTime() - s.at < RECENT).slice(-3);
  if (!recent.length) lines.push('No Claude Code activity in the last 30 minutes.');
  for (const s of recent) {
    const mins = Math.round((at.getTime() - s.at) / 60_000);
    lines.push(`Claude Code in ${s.project ?? 'a project'}: ${s.activity || 'working'} (${mins ? `${mins} min ago` : 'just now'})`);
  }
  return lines.join('\n');
}

const read = (name: string) => { try { return fs.readFileSync(path.join(HOME, name), 'utf8').trim(); } catch { return ''; } };

const MAC = process.platform === 'darwin';
const COMPUTER = MAC ? 'Mac' : 'PC';

/** Read on every message, so edits to soul.md / me.md apply without a restart. */
export function persona(): string {
  const apps = appNames();
  return [
    `You are ${profile().name}: a small, furry, friendly creature who lives ${MAC ? 'in the notch' : 'in a little island'} at the top of their ${COMPUTER} screen and helps them work.`,
    'Your replies appear in a small speech bubble beside you: answer in one to four short sentences, plain text, no markdown.',
    'Messages inside <spoken> were said aloud and written down by speech recognition, which mishears words, names most of all ' +
      '(it wrote "open room" and "open rave" when they said "open Brave"). Work out what they most likely said from the sounds, ' +
      'the conversation and the apps below, and act on that, using the right name (use_computer with "Open Brave", not "open room"). ' +
      'Never act on a word that makes no sense where it is; if you really cannot tell, ask in a few words.',
    profile().user && `You are helping ${profile().user}; use their name now and then, not every time.`,
    profile().name !== 'Bob' && `${profile().user || 'They'} named you ${profile().name}. That is your name; people may still call you Bob, the app's name.`,
    apps.length && `Apps on this ${COMPUTER}: ${apps.join(', ')}.`,
    `You have hands on their ${COMPUTER}: use_computer does things on screen, look_at_screen shows you the screen, look_at_camera shows you them through their camera. ` +
      'Use them only when asked to do or look at something. Before a task, say in a few words what you are about to do; ' +
      'after it, say what happened. If your hands are not running, say so plainly.',
    read('soul.md') && `# How you are\n${read('soul.md')}`,
    read('me.md') && `# Who you are helping\n${read('me.md')}`,
  ].filter(Boolean).join('\n\n');
}

let client: Anthropic | undefined;
const history: Anthropic.MessageParam[] = [];
let busy = false;

export const isBusy = () => busy;

const MAX_STEPS = 6;   // tool rounds per message; the last round must answer in words

/** Streams a reply, using his hands when asked to do something on the Mac. `report` drives the
 *  character while a task runs. Errors come back as a short sentence for the bubble, never thrown. */
/** Through the Claude subscription: have Claude Code started for the next message already (~1 s sooner). */
export function warmChat() {
  if (provider() === 'claude-code') warmUp({ system: persona(), tools: asTools(TOOLS), effort: 'low' }, 'chat');
}

// Follow-ups (Skydive-style: keep talking while he works). What you add while he's still thinking restarts the thinking
// with all of it; once his hands are on a task, it goes to them for their next step (hands.ts tellTask).
let turn: { ac: AbortController; acting: boolean; extra: string[] } | undefined;
/** More from you while he's busy with the last message. False: nothing to add it to right now. */
export function interject(text: string): boolean {
  if (!busy) return false;
  if (tellTask(text)) return true;
  if (turn && !turn.acting) { turn.extra.push(text); turn.ac.abort('more'); return true; }
  return false;
}

/** spoken: it came from the microphone, so it may hold misheard words for the model to correct. */
export async function chat(text: string, now: string, onText: (delta: string) => void, report: (ev: BuddyEvent) => void, spoken = false): Promise<void> {
  busy = true;
  let said = text;
  try {
    for (;;) {
      const ac = new AbortController();
      const t = (turn = { ac, acting: false, extra: [] as string[] });
      const asked = spoken ? `<spoken>${said}</spoken>` : said;
      try {
        if (provider() !== 'claude') return await chatOther(asked, now, onText, report, t);
        try { return await chatClaude(asked, now, onText, report, t); }
        catch (e) {
          // The API key's limit: the next brain you have (your subscription, Gemini) answers the same message.
          if (!(e instanceof Anthropic.RateLimitError)) throw e;
          setAside('claude', 'limit', Date.now() + 5 * 60_000);
          if (provider() === 'claude') throw e;
          return await chatOther(asked, now, onText, report, t);
        }
      } catch (e) {
        if (!(ac.signal.aborted && ac.signal.reason === 'more' && t.extra.length)) throw e;
        said = `${said} ${t.extra.join(' ')}`;   // you added to it: think again, with all of it
        report({ session: 'bob', reply: { text: '' } });
      }
    }
  } catch (e) {
    onText(explain(e));
  } finally {
    busy = false;
    turn = undefined;
  }
}

type Turn = NonNullable<typeof turn>;
async function chatClaude(text: string, now: string, onText: (delta: string) => void, report: (ev: BuddyEvent) => void, t: Turn): Promise<void> {
  client ??= new Anthropic();
  const user: Anthropic.MessageParam = { role: 'user', content: `<now>\n${now}\n</now>\n\n${text}` };
  const turnMsgs: Anthropic.MessageParam[] = [user];
  let said = '';
  for (let step = 1; ; step++) {
    const stream = client.messages.stream({
      model: models().fast,   // the cheapest: short replies for a speech bubble
      max_tokens: 4000,
      output_config: { effort: 'low' },
      tools: TOOLS,
      tool_choice: { type: step < MAX_STEPS ? 'auto' : 'none' },
      system: [{ type: 'text', text: persona(), cache_control: { type: 'ephemeral' } }],
      messages: [...history, ...turnMsgs],
    }, { signal: t.ac.signal });
    if (said) onText(' ');
    stream.on('text', onText);
    const reply = await stream.finalMessage();
    if (reply.stop_reason === 'refusal') return onText("I'd rather not answer that one.");
    said += reply.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    if (reply.stop_reason !== 'tool_use') break;
    const calls = reply.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    t.acting = true;   // from here, what you add goes to his hands, not a restart
    turnMsgs.push({ role: 'assistant', content: reply.content },
      { role: 'user', content: await Promise.all(calls.map((c) => useTool(c, report))) });
  }
  // Text only: replaying thinking, tool calls and screenshots would tie the history to this model,
  // forbid trimming it, and keep pictures of your screen in memory.
  history.push(user, { role: 'assistant', content: said || '(done)' });
  if (history.length > MAX_TURNS * 2) history.splice(0, 2);
}

/** The same turn with Gemini or the local model: no streaming, the reply lands whole. */
async function chatOther(text: string, now: string, onText: (delta: string) => void, report: (ev: BuddyEvent) => void, t?: Turn) {
  const user = `<now>\n${now}\n</now>\n\n${text}`;
  const past = history.map((m): Msg => (m.role === 'user' ? { role: 'user', content: String(m.content) } : { role: 'assistant', content: String(m.content) }));
  const turn: Msg[] = [{ role: 'user', content: user }];
  let said = '';
  for (let step = 1; ; step++) {
    const r = await complete({ system: persona(), messages: [...past, ...turn], tools: step < MAX_STEPS ? asTools(TOOLS) : undefined, maxTokens: 1500, effort: 'low', signal: t?.ac.signal });
    if (r.text) { onText((said ? ' ' : '') + r.text); said += r.text; }
    if (!r.calls.length) break;
    if (t) t.acting = true;   // from here, what you add goes to his hands, not a restart
    turn.push(r.message);
    const shots: Msg[] = [];
    let finished = r.calls.every((c) => c.name === 'use_computer');
    for (const c of r.calls) {
      const out = await useTool({ type: 'tool_use', id: c.id, name: c.name, input: c.input } as Anthropic.ToolUseBlock, report);
      if (out.is_error || typeof out.content !== 'string' || !out.content.includes('"state":"done"')) finished = false;
      const content = typeof out.content === 'string' ? out.content : asParts(out.content as Anthropic.ContentBlockParam[]);
      // Tool results carry text only in this format: a screenshot follows as a picture from the user.
      turn.push({ role: 'tool', tool_call_id: c.id, content: typeof content === 'string' ? content : 'The screenshot is in the next message.' });
      if (typeof content !== 'string') shots.push({ role: 'user', content });
    }
    turn.push(...shots);
    // Every task done: he already said what he'd do and his hands showed it happen, so no second round trip just
    // to say "done" (~2 s through a subscription CLI). A stopped or failed task still gets his explanation.
    if (finished && said) break;
  }
  history.push({ role: 'user', content: user }, { role: 'assistant', content: said || '(done)' });
  if (history.length > MAX_TURNS * 2) history.splice(0, 2);
  warmChat();   // the next message's process, for the prompt as it is now
}

function explain(e: unknown): string {
  if (e instanceof LLMError) return e.message;
  if (e instanceof Anthropic.AuthenticationError) return 'My API key was rejected. Check ANTHROPIC_API_KEY.';
  if (e instanceof Anthropic.RateLimitError) return "I'm rate-limited. Try me again in a minute.";
  if (e instanceof Anthropic.APIConnectionError) return "I can't reach Anthropic right now.";
  if (e instanceof Anthropic.APIError) return `Something broke on the API side (${e.status}).`;
  if (e instanceof Anthropic.AnthropicError) return 'I need an API key to think: set ANTHROPIC_API_KEY and restart me.';
  if (provider() !== 'claude') console.error(`[bob] ${NAME[provider()]} chat failed:`, e);
  console.error('[bob] chat failed:', e);
  return 'Something went wrong. The server log has details.';
}
