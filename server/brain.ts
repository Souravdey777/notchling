// The chat brain: persona files from ~/.bob + a short "right now" note + the conversation so far.
// Claude by default; Gemini or a local model when the tray says so (server/llm.ts).
import Anthropic from '@anthropic-ai/sdk';
import fs from 'node:fs';
import path from 'node:path';
import type { BuddyEvent } from './events.ts';
import { TOOLS, useTool } from './hands.ts';
import { asParts, asTools, complete, LLMError, models, NAME, provider, type Msg } from './llm.ts';
import { anthropic, HOME } from './env.ts';
import { unsupported } from './claims.ts';

export { HOME };
const MAX_TURNS = 20;                // ponytail: in-memory history, lost on restart until Phase 3 memory
const RECENT = 30 * 60_000;

export interface Activity { project?: string; activity: string; at: number }

const MOODS: Record<string, string> = {
  away: 'away from the keyboard', battery: 'battery is low', hot: 'CPU is maxed out',
  focus: 'in a focus block', music: 'listening to music',
};

/** What's going on right now, for the model: time, mood, the last few Claude Code sessions. */
export function describeNow(sessions: Activity[], mood: string | undefined, at: Date): string {
  const lines = [`Local time: ${at.toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}`];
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

/** Read on every message, so edits to soul.md / me.md apply without a restart. */
function persona(): string {
  return [
    'You are Bob: a small, furry, friendly creature who lives in the notch at the top of their Mac screen and helps them work.',
    'Your replies appear in a small speech bubble beside you: answer in one to four short sentences, plain text, no markdown.',
    'You have hands on their Mac: use_computer does things on screen, look_at_screen shows you the screen. ' +
      'Use them only when asked to do or look at something. Before a task, say in a few words what you are about to do; ' +
      'after it, say what happened. If your hands are not running, say so plainly.',
    'Say something is done, sent or checked only when a tool result from this conversation shows it: "actions" lists what your hands really did. ' +
      'If a tool failed or none ran, say that. <what_ran> in an earlier message is the log of what your tools did then; nothing else happened.',
    read('soul.md') && `# How you are\n${read('soul.md')}`,
    read('me.md') && `# Who you are helping\n${read('me.md')}`,
  ].filter(Boolean).join('\n\n');
}

const history: Anthropic.MessageParam[] = [];
let ran: string[] = [];   // the last few tool calls and how they ended, across turns: what a claim is checked against

/** One tool call for the record: Bob's own words around the result, never a screenshot. */
export function ranLine(name: string, input: unknown, out: Anthropic.ToolResultBlockParam): string {
  const text = typeof out.content === 'string' ? out.content : 'looked at the screen';
  return `${name} ${JSON.stringify(input)}: ${out.is_error ? 'FAILED ' : ''}${text}`.replace(/\s+/g, ' ').slice(0, 600);
}
/** Remembers a turn as text, with what ran in it: said on its own, "sent!" would look true next time. */
function remember(user: string, said: string, lines: string[]) {
  history.push({ role: 'user', content: `${user}\n\n<what_ran>\n${lines.join('\n') || 'nothing'}\n</what_ran>` }, { role: 'assistant', content: said || '(done)' });
  if (history.length > MAX_TURNS * 2) history.splice(0, 2);
  ran = [...ran, ...lines].slice(-10);
}
let busy = false;

export const isBusy = () => busy;

const MAX_STEPS = 6;   // tool rounds per message; the last round must answer in words

/** Streams a reply, using his hands when asked to do something on the Mac. `report` drives the
 *  character while a task runs. Errors come back as a short sentence for the bubble, never thrown. */
export async function chat(text: string, now: string, onText: (delta: string) => void, report: (ev: BuddyEvent) => void): Promise<void> {
  busy = true;
  try {
    if (provider() !== 'claude') return await chatOther(text, now, onText, report);
    const client = anthropic();
    const user = `<now>\n${now}\n</now>\n\n${text}`;
    const turn: Anthropic.MessageParam[] = [{ role: 'user', content: user }];
    const lines: string[] = [];
    let said = '';
    for (let step = 1; ; step++) {
      const stream = client.messages.stream({
        model: models().fast,   // the cheapest: short replies for a speech bubble
        max_tokens: 4000,
        output_config: { effort: 'low' },
        tools: TOOLS,
        tool_choice: { type: step < MAX_STEPS ? 'auto' : 'none' },
        system: [{ type: 'text', text: persona(), cache_control: { type: 'ephemeral' } }],
        messages: [...history, ...turn],
      });
      if (said) onText(' ');
      stream.on('text', onText);
      const reply = await stream.finalMessage();
      if (reply.stop_reason === 'refusal') return onText("I'd rather not answer that one.");
      said += reply.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      if (reply.stop_reason !== 'tool_use') break;
      const calls = reply.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      const results = await Promise.all(calls.map((c) => useTool(c, report)));
      calls.forEach((c, i) => lines.push(ranLine(c.name, c.input, results[i])));
      turn.push({ role: 'assistant', content: reply.content }, { role: 'user', content: results });
    }
    // Text only: replaying thinking, tool calls and screenshots would tie the history to this model,
    // forbid trimming it, and keep pictures of your screen in memory.
    remember(user, said, lines);
  } catch (e) {
    onText(explain(e));
  } finally {
    busy = false;
  }
}

/** The same turn with Gemini or the local model: no streaming, the reply lands whole, and a claim that
 *  something is done is checked against what ran before you see it. */
async function chatOther(text: string, now: string, onText: (delta: string) => void, report: (ev: BuddyEvent) => void) {
  const user = `<now>\n${now}\n</now>\n\n${text}`;
  const past = history.map((m): Msg => (m.role === 'user' ? { role: 'user', content: String(m.content) } : { role: 'assistant', content: String(m.content) }));
  const turn: Msg[] = [{ role: 'user', content: user }];
  const lines: string[] = [];
  let said = '', failed = '';
  const say = (t: string) => { onText((said ? ' ' : '') + t); said += (said ? ' ' : '') + t; };
  for (let step = 1; ; step++) {
    const r = await complete({ system: persona(), messages: [...past, ...turn], tools: step < MAX_STEPS ? asTools(TOOLS) : undefined, maxTokens: 1500 });
    const last = !r.calls.length;
    // Of the text around tool calls only the opening line is shown; the island follows the steps after that.
    if (r.text && (last || step === 1)) {
      const made = await unsupported(r.text, [now, ...ran, ...lines]);
      if (!made) say(r.text);
      else if (last) say(failed ? `I couldn't finish that. ${failed}` : "I can't say that's done: I have no record of it happening.");
    }
    if (last) break;
    turn.push(r.message);
    const shots: Msg[] = [];
    for (const c of r.calls) {
      const out = await useTool({ type: 'tool_use', id: c.id, name: c.name, input: c.input } as Anthropic.ToolUseBlock, report);
      lines.push(ranLine(c.name, c.input, out));
      failed = out.is_error && typeof out.content === 'string' ? out.content : '';
      const content = typeof out.content === 'string' ? out.content : asParts(out.content as Anthropic.ContentBlockParam[]);
      // Tool results carry text only in this format: a screenshot follows as a picture from the user.
      turn.push({ role: 'tool', tool_call_id: c.id, content: typeof content === 'string' ? content : 'The screenshot is in the next message.' });
      if (typeof content !== 'string') shots.push({ role: 'user', content });
    }
    turn.push(...shots);
  }
  remember(user, said, lines);
}

function explain(e: unknown): string {
  if (e instanceof LLMError) return e.message;
  if (e instanceof Anthropic.AuthenticationError) return 'My API key was rejected. Check ANTHROPIC_API_KEY.';
  if (e instanceof Anthropic.RateLimitError) return "I'm rate-limited. Try me again in a minute.";
  if (e instanceof Anthropic.APIConnectionError) return "I can't reach Anthropic right now.";
  if (e instanceof Anthropic.APIError) return `Something broke on the API side (${e.status}).`;
  if (e instanceof Anthropic.AnthropicError) return 'I need an API key to think: add ANTHROPIC_API_KEY to ~/.bob/.env (menu › Bob\'s brain › Add an API key…).';
  if (provider() !== 'claude') console.error(`[bob] ${NAME[provider()]} chat failed:`, e);
  console.error('[bob] chat failed:', e);
  return 'Something went wrong. The server log has details.';
}
