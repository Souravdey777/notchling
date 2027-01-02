// Which model thinks for Bob: Claude (default), ChatGPT, Gemini, a local model (Ollama, LM Studio, llama.cpp…), or another service you name.
// Claude goes through its own SDK in each caller; the last three speak the OpenAI chat format,
// so this one small adapter covers them; ChatGPT, on your own plan, is in chatgpt.ts. With a local model nothing he hears or sees leaves this Mac.
import fs from 'node:fs';
import type Anthropic from '@anthropic-ai/sdk';
import { completeChatGPT, signedIn } from './chatgpt.ts';
import { env, loadEnv } from './env.ts';   // first, so BOB_PROVIDER in ~/.bob/.env counts

export type Provider = 'claude' | 'chatgpt' | 'gemini' | 'local' | 'other';
interface Brain { provider?: Provider; chatgpt?: { fast?: string; strong?: string }; gemini?: { fast?: string; strong?: string }; local?: { url?: string; fast?: string; strong?: string } }

const cfg = (JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8')) as { brain?: Brain }).brain ?? {};
let current: Provider = (process.env.BOB_PROVIDER as Provider) || cfg.provider || 'claude';

export const provider = () => current;
/** The tray's Thinks with menu (POST /model). */
export function setProvider(p: string) {
  if (p === 'claude' || p === 'chatgpt' || p === 'gemini' || p === 'local' || p === 'other') current = p;
  return current;
}

/** fast: chat, dictation and the risk check. strong: his hands. */
export function models(): { fast: string; strong: string } {
  if (current === 'chatgpt') return { fast: cfg.chatgpt?.fast ?? 'gpt-6.2-sol', strong: cfg.chatgpt?.strong ?? 'gpt-6.2-sol' };
  if (current === 'gemini') return { fast: cfg.gemini?.fast ?? 'gemini-flash-latest', strong: cfg.gemini?.strong ?? 'gemini-pro-latest' };
  if (current === 'other') { loadEnv(); const m = env('AI_MODEL') ?? ''; return { fast: m, strong: m }; }
  // Local: the instruct build answers directly; the plain qwen3-vl thinks first (20–80 s for a sentence).
  if (current === 'local') { const m = cfg.local?.fast ?? 'qwen3-vl:8b-instruct'; return { fast: m, strong: cfg.local?.strong ?? m }; }
  return { fast: process.env.BOB_HANDS_MODEL ?? 'claude-haiku-5-5', strong: 'claude-sonnet-5-5' };
}

export const NAME: Record<Provider, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', local: 'your local model', other: 'your AI service' };

/** A failure worth saying out loud, in one sentence for the bubble. */
export class LLMError extends Error {}
/** No key or sign-in for this brain: the island offers the choice again. */
export class SetupError extends LLMError {}

/** Whether the brain picked has what it needs. A local model counts: it may just start later than Bob. */
export function ready(): boolean {
  loadEnv();
  if (current === 'claude') return !!(env('ANTHROPIC_API_KEY') ?? env('ANTHROPIC_AUTH_TOKEN'));
  if (current === 'chatgpt') return signedIn();
  if (current === 'gemini') return !!(env('GEMINI_API_KEY') ?? env('GOOGLE_API_KEY'));
  return current === 'local' || !!(env('AI_URL') && env('AI_MODEL'));
}

const localUrl = () => (process.env.BOB_LOCAL_URL ?? cfg.local?.url ?? 'http://localhost:11434/v1/').replace(/\/*$/, '/');
/** Is Ollama or LM Studio answering, with the model Bob uses? Throws the sentence that says what's missing. */
export async function checkLocal() {
  const want = cfg.local?.fast ?? 'qwen3-vl:8b-instruct';
  let list: { data?: { id: string }[] };
  try {
    const res = await fetch(new URL('models', localUrl()), { headers: { Authorization: `Bearer ${env('LOCAL_API_KEY') ?? 'local'}` }, signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(String(res.status));
    list = await res.json() as typeof list;
  } catch { throw new LLMError("I can't find Ollama or LM Studio. Start it, then pick this again."); }
  if (!list.data?.some((m) => m.id === want)) throw new LLMError(`Your local model app doesn't have ${want} yet. With Ollama: ollama pull ${want}`);
}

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

/** One chat completion from any brain but Claude. json: reply as a JSON object. */
export async function complete(req: { model?: string; system: string; messages: Msg[]; tools?: Tool[]; json?: boolean; maxTokens?: number; signal?: AbortSignal }): Promise<Reply> {
  if (current === 'chatgpt') return completeChatGPT({ ...req, model: req.model ?? models().fast });
  const gemini = current === 'gemini', other = current === 'other';
  loadEnv();
  if (other && !(URL.canParse(env('AI_URL') ?? '') && env('AI_MODEL'))) throw new LLMError('I need AI_URL, AI_API_KEY and AI_MODEL in ~/.bob/.env (menu › Bob\'s brain › Add an API key…).');
  // The key and your screenshots go there: never in the clear, except to this Mac itself.
  if (other && !/^(https:|http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$))/.test(new URL(env('AI_URL')!).href)) throw new LLMError('AI_URL has to start with https, so nobody on the way can read your key.');
  const at = gemini ? 'https://generativelanguage.googleapis.com/v1beta/openai/' : other ? env('AI_URL')! : localUrl();
  const base = at.replace(/\/*$/, '/');   // without the slash, "…/v1" would lose its v1
  const key = gemini ? env('GEMINI_API_KEY') ?? env('GOOGLE_API_KEY') : other ? env('AI_API_KEY') ?? 'none' : env('LOCAL_API_KEY') ?? 'local';
  if (!key) throw new SetupError('I need a Gemini key to think: add GEMINI_API_KEY to ~/.bob/.env (menu › Bob\'s brain › Add an API key…).');
  let res: Response;
  try {
    res = await fetch(new URL('chat/completions', base), {
      method: 'POST', signal: req.signal,
      redirect: other ? 'error' : 'follow',   // a redirect could leave https, or go to a server you didn't name
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: req.model ?? models().fast,
        max_tokens: req.maxTokens ?? 2000,
        messages: [{ role: 'system', content: req.system }, ...req.messages],
        ...(req.tools?.length ? { tools: req.tools } : {}),
        ...(req.json ? { response_format: { type: 'json_object' } } : {}),
        ...(current === 'local' ? { reasoning_effort: 'none' } : {}),   // a thinking local model: as little of it as it allows
      }),
    });
  } catch (e) {
    if (req.signal?.aborted) throw e;
    throw new LLMError(gemini ? "I can't reach Gemini right now." : other ? `I can't reach your AI service at ${new URL(base).host}. Check AI_URL.` : `I can't reach your local model at ${base}. Is Ollama (or LM Studio) running?`);
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error(`[bob] ${current} said ${res.status}: ${detail}`);
    if (res.status === 401 || res.status === 403) throw new LLMError(gemini ? 'My Gemini key was rejected. Check GEMINI_API_KEY.' : other ? 'Your AI service rejected the key. Check AI_API_KEY.' : 'Your local model rejected the key. Check LOCAL_API_KEY.');
    if (res.status === 429) throw new LLMError("I'm rate-limited. Try me again in a minute.");
    if (res.status === 404 && other) throw new LLMError(`Your AI service doesn't know ${req.model ?? models().fast} at that address. Check AI_MODEL and AI_URL.`);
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
