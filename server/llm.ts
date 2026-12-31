// Which model thinks for Bob: Claude (default), Gemini, a local model (Ollama, LM Studio, llama.cpp…), or a
// subscription you're already signed in to through its CLI (Claude Code, Codex, Gemini CLI, OpenCode: cli.ts).
// Claude goes through its own SDK in each caller; Gemini and local models both speak the OpenAI chat format,
// so this one small adapter covers them, and the CLIs come back through it in the same shape.
// With a local model nothing he hears or sees leaves this Mac.
import fs from 'node:fs';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { env, HOME, loadEnv } from './env.ts';   // first, so BOB_PROVIDER in ~/.bob/.env counts
import { ask, CliError, firstObject, INSTALL, installed, isCli, prewarm, resetAt, SIGN_IN, toolPrompt, type Cli, type Effort, type Piece } from './cli.ts';

export type Provider = 'claude' | 'gemini' | 'local' | Cli;
type Models = { fast?: string; strong?: string };
interface Brain { provider?: Provider; fallback?: Provider[] | false; gemini?: Models; local?: { url?: string } & Models; 'claude-code'?: Models; codex?: Models; 'gemini-cli'?: Models; opencode?: Models }

const cfg = (JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8')) as { brain?: Brain }).brain ?? {};
// Windows and Linux without an API key: think through the Claude subscription Claude Code is signed in to.
// env.ts has already read ~/.bob/.env, so a key there counts.
// On a Mac your brain is the one in the tray, as it always was: no first-run question, no fallback, nothing saved.
const MAC = process.platform === 'darwin';
const noKey = !MAC && !env('ANTHROPIC_API_KEY');
const SAVED = () => path.join(HOME, 'brain.json');
/** Your choice from the first-run setup or the tray, kept in ~/.bob/brain.json. */
function saved(): { provider?: Provider } {
  try { return JSON.parse(fs.readFileSync(SAVED(), 'utf8')); } catch { return {}; }
}
const known = (p: unknown): p is Provider => p === 'claude' || p === 'gemini' || p === 'local' || (typeof p === 'string' && isCli(p));
const fixed = env('BOB_PROVIDER') as Provider | undefined;   // BOB_PROVIDER: that one for this run, no fallback; a pick in the tray still wins, unsaved
const start = MAC ? undefined : saved().provider;
let chosen: Provider = fixed || (known(start) ? start : cfg.provider === 'claude' || !cfg.provider ? (noKey ? 'claude-code' : 'claude') : cfg.provider);

// ---- automatic fallback: a plan that hits its limit hands over to the next brain you have ----
// Your choice comes first; when its limit is used up (or, for a fallback, it isn't installed or signed in), the next one
// in this order that this computer has takes over until the limit resets, then your choice is back by itself.
// "fallback" in config.json's "brain" changes the order (a list) or turns it off (false).
const ORDER: Provider[] = ['claude-code', 'codex', 'gemini-cli', 'claude', 'gemini'];
/** What you'd call each one. */
export const LABEL: Record<Provider, string> = {
  claude: 'Claude (API key)', gemini: 'Gemini (API key)', local: 'your local model',
  'claude-code': 'Claude', codex: 'ChatGPT', 'gemini-cli': 'Gemini', opencode: 'OpenCode',
};
const aside = new Map<Provider, { until: number; why: 'limit' | 'missing' | 'signin' }>();
let have: { at: number; list: Provider[] } | undefined;
/** The brains this computer can use: CLIs installed, keys present. Looked up at most once a minute. */
function available(): Provider[] {
  if (have && Date.now() - have.at < 60_000) return have.list;
  loadEnv();   // a key added to ~/.bob/.env since the last look
  const listed = Array.isArray(cfg.fallback) ? cfg.fallback.filter(known) : ORDER;
  const list = listed.filter((p) => {
    if (isCli(p)) { try { return installed(p); } catch { return false; } }
    if (p === 'claude') return !!env('ANTHROPIC_API_KEY');
    if (p === 'gemini') return !!(env('GEMINI_API_KEY') ?? env('GOOGLE_API_KEY'));
    return Array.isArray(cfg.fallback);   // a local model only when you listed it
  });
  have = { at: Date.now(), list };
  return list;
}
/** Your choice, then the brains that can stand in for it, in order. */
export function chain(): Provider[] {
  if (MAC || fixed || cfg.fallback === false) return [chosen];
  return [chosen, ...available().filter((p) => p !== chosen)];
}
let using: Provider | undefined;
const watchers: ((t: Thinking) => void)[] = [];
export interface Thinking { chosen: Provider; using: Provider; until?: number; why?: string }
/** index.ts: say so when another brain takes over, and when yours is back. */
export const watchBrain = (f: (t: Thinking) => void) => { watchers.push(f); };

/** The brain thinking right now: your choice, unless its plan is used up. */
export function provider(): Provider {
  const now = Date.now();
  const p = chain().find((q) => (aside.get(q)?.until ?? 0) <= now) ?? chosen;
  if (using !== undefined && p !== using) { const t = thinking(p); queueMicrotask(() => watchers.forEach((f) => f(t))); }
  using = p;
  return p;
}
/** For the tray and the island: who you chose, who is thinking, and until when. */
export function thinking(p = provider()): Thinking {
  const a = aside.get(chosen);
  return p === chosen ? { chosen, using: p } : { chosen, using: p, until: a?.until, why: a?.why };
}
/** Takes a brain out of the chain: until its plan resets (or 30 min when it doesn't say), 10 min when it is missing. */
export function setAside(p: Provider, why: 'limit' | 'missing' | 'signin', until?: number) {
  aside.set(p, { why, until: until && until > Date.now() ? until : Date.now() + (why === 'limit' ? 30 : 10) * 60_000 });
  console.log(`[bob] ${LABEL[p]} set aside (${why}) until ${new Date(aside.get(p)!.until).toLocaleTimeString()}; thinking with ${LABEL[provider()]}`);
}

export const chosenProvider = () => chosen;
/** The tray's brain menu and the first-run setup (POST /model). keep: save it as your choice (initial: the shell's
 *  saved pick at startup, used only if you never chose here). */
export function setProvider(p: string, keep = true) {
  if (!known(p)) return provider();
  chosen = p;
  aside.delete(p);   // you picked it: try it again now
  if (keep && !fixed && !MAC) { try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(SAVED(), JSON.stringify({ provider: p }, null, 2)); } catch { /* read-only home */ } }
  return provider();
}
export const hasSavedChoice = () => !MAC && (!!fixed || known(saved().provider));
/** A new key or a newly installed CLI: look again now instead of within the minute. */
export const recheck = () => { have = undefined; };

/** fast: chat, dictation, the risk check and his hands' first try. strong: his hands when the fast one stalls. */
export function models(): { fast: string; strong: string } { return modelsOf(provider()); }
function modelsOf(current: Provider): { fast: string; strong: string } {
  if (current === 'gemini') return { fast: cfg.gemini?.fast ?? 'gemini-flash-latest', strong: cfg.gemini?.strong ?? 'gemini-pro-latest' };
  // Local: the instruct build answers directly; the plain qwen3-vl thinks first (20–80 s for a sentence).
  // A subscription CLI: '' leaves the choice to the CLI's own default. Claude Code: Sonnet at low effort answers as
  // fast as Haiku (~1 s) and is far better at working out what a misheard voice command meant.
  if (isCli(current)) {
    const d = ({ 'claude-code': { fast: MAC ? 'haiku' : 'sonnet', strong: 'sonnet' }, 'gemini-cli': { fast: 'flash', strong: 'pro' } } as Record<string, Models>)[current] ?? {};
    const c = cfg[current] ?? {};
    const fast = c.fast ?? d.fast ?? '';
    return { fast, strong: c.strong ?? d.strong ?? fast };
  }
  if (current === 'local') { const m = cfg.local?.fast ?? 'qwen3-vl:8b-instruct'; return { fast: m, strong: cfg.local?.strong ?? m }; }
  return { fast: process.env.BOB_HANDS_MODEL ?? 'claude-haiku-5-5', strong: 'claude-sonnet-5-5' };
}

export const NAME: Record<Provider, string> = {
  claude: 'Claude', gemini: 'Gemini', local: 'your local model',
  'claude-code': 'Claude Code', codex: 'Codex', 'gemini-cli': 'Gemini CLI', opencode: 'OpenCode',
};

/** A failure worth saying out loud, in one sentence for the bubble. */
export class LLMError extends Error {}

type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export type Msg =
  | { role: 'system' | 'user'; content: string | Part[] }
  | { role: 'assistant'; content: string | null; tool_calls?: Call[] }
  | { role: 'tool'; tool_call_id: string; content: string };
interface Call { id: string; type: 'function'; function: { name: string; arguments: string } }
export interface Tool { type: 'function'; function: { name: string; description: string; parameters: object } }
export interface Reply { text: string; calls: { id: string; name: string; input: Record<string, unknown> }[]; message: Msg }

/** Claude's tool definitions as plain function tools. Gemini's older schema reader rejects additionalProperties. */
const loose = (s: unknown): unknown => (Array.isArray(s) ? s.map(loose) : s && typeof s === 'object'
  ? Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'additionalProperties').map(([k, v]) => [k, loose(v)])) : s);
export const asTools = (tools: Anthropic.Tool[]): Tool[] =>
  tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description ?? '', parameters: loose(t.input_schema) as object } }));

/** Claude-style text and image blocks as chat-format parts. */
export const asParts = (blocks: Anthropic.ContentBlockParam[]): Part[] => blocks.flatMap((b): Part[] => {
  if (b.type === 'text') return [{ type: 'text', text: b.text }];
  if (b.type === 'image' && b.source.type === 'base64') return [{ type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } }];
  return [];
});

/** One chat completion from Gemini or the local model. json: reply as a JSON object. */
/** effort: how long a subscription CLI thinks first (Claude Code; default low). */
/** A model name picked for one brain, for the brain thinking now: its fast or strong one. ('sonnet' is no use to Codex.) */
export function translate(model: string | undefined, to: Provider = provider()): string | undefined {
  if (!model) return model;
  const mine = modelsOf(to);
  if (model === mine.fast || model === mine.strong) return model;
  for (const q of [...ORDER, 'local', 'opencode'] as Provider[]) {
    if (q === to) continue;
    const o = modelsOf(q);
    if (model === o.strong && o.strong !== o.fast) return mine.strong || undefined;
    if (model === o.fast || model === o.strong) return mine.fast || undefined;
  }
  return model;
}

export async function complete(req: { model?: string; system: string; messages: Msg[]; tools?: Tool[]; json?: boolean; maxTokens?: number; effort?: Effort; signal?: AbortSignal }): Promise<Reply> {
  const current = provider();
  req = { ...req, model: translate(req.model, current) };
  if (isCli(current)) return completeCli(current, req);
  const gemini = current === 'gemini';
  const base = gemini ? 'https://generativelanguage.googleapis.com/v1beta/openai/' : (process.env.BOB_LOCAL_URL ?? cfg.local?.url ?? 'http://localhost:11434/v1/');
  loadEnv();
  const key = gemini ? env('GEMINI_API_KEY') ?? env('GOOGLE_API_KEY') : env('LOCAL_API_KEY') ?? 'local';
  if (!key) throw new LLMError('I need a Gemini key to think: add GEMINI_API_KEY to ~/.bob/.env (menu › Bob\'s brain › Add an API key…).');
  let res: Response;
  try {
    res = await fetch(new URL('chat/completions', base), {
      method: 'POST', signal: req.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: req.model ?? models().fast,
        max_tokens: req.maxTokens ?? 2000,
        messages: [{ role: 'system', content: req.system }, ...req.messages],
        ...(req.tools?.length ? { tools: req.tools } : {}),
        ...(req.json ? { response_format: { type: 'json_object' } } : {}),
        ...(gemini ? {} : { reasoning_effort: 'none' }),   // a thinking local model: as little of it as it allows
      }),
    });
  } catch (e) {
    if (req.signal?.aborted) throw e;
    throw new LLMError(gemini ? "I can't reach Gemini right now." : `I can't reach your local model at ${base}. Is Ollama (or LM Studio) running?`);
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error(`[bob] ${current} said ${res.status}: ${detail}`);
    if (res.status === 401 || res.status === 403) throw new LLMError('My Gemini key was rejected. Check GEMINI_API_KEY.');
    if (res.status === 429) {
      setAside(current, 'limit', Date.now() + (gemini ? 5 : 1) * 60_000);
      if (provider() !== current && !req.signal?.aborted) return complete(req);   // the next brain, the same request
      throw new LLMError("I'm rate-limited. Try me again in a minute.");
    }
    if (res.status === 404 && !gemini) throw new LLMError(`Your local model doesn't have ${req.model ?? models().fast}. Run: ollama pull ${req.model ?? models().fast}`);
    throw new LLMError(`Something broke on ${NAME[current]}'s side (${res.status}).`);
  }
  const message = ((await res.json()) as { choices: { message: { content: string | null; tool_calls?: Call[] } }[] }).choices[0].message;
  const calls = (message.tool_calls ?? []).map((c, i) => {
    let input: Record<string, unknown> = {};
    try { input = JSON.parse(c.function.arguments || '{}'); } catch { /* a broken call: perform() reports it */ }
    return { id: c.id || `call${i}`, name: c.function.name, input };
  });
  return { text: (message.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim(), calls, message: { role: 'assistant', content: message.content, tool_calls: message.tool_calls } };
}

/** The system prompt a CLI gets: the caller's, then the tools as text. The same string every time for the same tools,
 *  so a prewarmed process (warmUp) matches. */
function cliSystem(req: { system: string; tools?: Tool[]; json?: boolean }): string {
  const tools = req.tools?.length ? req.tools : undefined;
  return [req.system, tools && toolPrompt(tools.map((t) => t.function)), !tools && req.json && 'Reply with only one JSON object, no code fence.']
    .filter(Boolean).join('\n\n');
}

/** Through Claude Code: start the process for this kind of answer now, so the next one is ~1 s faster. slot: keep one
 *  ready for it from now on. Nothing is sent and nothing is used from your plan until a real answer is asked for. */
export function warmUp(req: { model?: string; system: string; tools?: Tool[]; json?: boolean; effort?: Effort }, slot?: string) {
  if (MAC || provider() !== 'claude-code') return;
  prewarm({ model: req.model || models().fast || undefined, system: cliSystem(req), effort: req.effort ?? 'low' }, slot);
}

/** The same turn through a subscription CLI: the conversation as one prompt, tools as a JSON reply. */
async function completeCli(cli: Cli, req: Parameters<typeof complete>[0]): Promise<Reply> {
  const pieces: Piece[] = [];
  const add = (text: string) => pieces.push({ text });
  const label = req.messages.length > 1;
  for (const m of req.messages) {
    if (m.role === 'tool') { add(`\n<tool_result id="${m.tool_call_id}">\n${m.content}\n</tool_result>\n`); continue; }
    if (m.role === 'assistant') {
      const calls = (m.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, input: firstObject(c.function.arguments) ?? {} }));
      add(`\n<you>\n${calls.length ? JSON.stringify({ text: m.content ?? '', calls }) : m.content ?? ''}\n</you>\n`);
      continue;
    }
    if (label) add(`\n<${m.role}>\n`);
    for (const p of typeof m.content === 'string' ? [{ type: 'text' as const, text: m.content }] : m.content) {
      if (p.type === 'text') { add(p.text); continue; }
      const d = /^data:([^;]+);base64,(.*)$/s.exec(p.image_url.url);
      if (d) pieces.push({ image: d[2], mediaType: d[1] });
    }
    if (label) add(`\n</${m.role}>\n`);
  }
  const tools = req.tools?.length ? req.tools : undefined;
  const system = cliSystem(req);
  let reply: string;
  try {
    reply = await ask(cli, { model: req.model || models().fast || undefined, system, pieces, effort: req.effort ?? 'low', signal: req.signal });
  } catch (e) {
    if (req.signal?.aborted || !(e instanceof CliError)) throw e;
    console.error(`[bob] ${NAME[cli]} failed:`, e.message);
    // Its plan is used up (or, standing in, it isn't installed or signed in): the next brain takes the same request.
    if (e.kind === 'limit' || (cli !== chosen && (e.kind === 'missing' || e.kind === 'signin'))) {
      setAside(cli, e.kind as 'limit' | 'missing' | 'signin', e.kind === 'limit' ? resetAt(e.message) : undefined);
      if (provider() !== cli && !req.signal?.aborted) return complete(req);
    }
    if (e.kind === 'missing') throw new LLMError(MAC ? `I can't find ${NAME[cli]} on this Mac. Install it, or pick another brain in my menu.`
      : `I can't find ${NAME[cli]} on this computer. To use it, ${INSTALL[cli]}. Or pick another brain in my menu.`);
    if (e.kind === 'signin') throw new LLMError(`Sign in to ${NAME[cli]} first: run "${SIGN_IN[cli]}" once in a terminal.`);
    if (e.kind === 'limit') throw new LLMError(MAC ? `Your ${NAME[cli]} plan has hit its usage limit. Try me later, or pick another brain.`
      : `Your ${LABEL[cli]} plan has hit its usage limit, and I have no other brain to switch to. Sign in to Codex (ChatGPT) or Gemini CLI and I'll use them next time.`);
    throw new LLMError(`Something broke in ${NAME[cli]}. The server log has details.`);
  }
  reply = reply.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (!tools) {
    const obj = req.json ? firstObject(reply) : undefined;
    const text = obj ? JSON.stringify(obj) : reply;
    return { text, calls: [], message: { role: 'assistant', content: text } };
  }
  const obj = firstObject(reply);
  if (!obj || !('calls' in obj || 'text' in obj)) return { text: reply, calls: [], message: { role: 'assistant', content: reply } };
  const raw = Array.isArray(obj.calls) ? obj.calls as { name?: unknown; input?: unknown }[] : [];
  const calls = raw.filter((c) => c && typeof c.name === 'string').map((c, i) => ({
    id: `call${i}`, name: c.name as string,
    input: c.input && typeof c.input === 'object' && !Array.isArray(c.input) ? c.input as Record<string, unknown> : {},
  }));
  const text = typeof obj.text === 'string' ? obj.text.trim() : '';
  return {
    text, calls,
    message: { role: 'assistant', content: text, tool_calls: calls.length ? calls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: JSON.stringify(c.input) } })) : undefined },
  };
}
