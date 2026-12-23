// Claude uses its own SDK. Azure can use Responses as well as the shared OpenAI chat format.
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import type Anthropic from '@anthropic-ai/sdk';
import { env, loadEnv } from './env.ts';   // first, so BOB_PROVIDER in ~/.bob/.env counts

export const NAME = { claude: 'Claude', gemini: 'Gemini', azure: 'Azure Foundry', local: 'your local model' };
export type Provider = keyof typeof NAME;
interface Deployments { fast?: string; strong?: string }
interface Brain { provider?: Provider; gemini?: Deployments; azure?: Deployments & { endpoint?: string }; local?: Deployments & { url?: string } }

const cfg = (JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8')) as { brain?: Brain }).brain ?? {};
let current: Provider = 'claude';
setProvider(cfg.provider);
setProvider(env('BOB_PROVIDER'));

// Switching in the tray takes effect on the next turn, never halfway through a tool loop.
const active = new AsyncLocalStorage<Provider>();
export const provider = () => active.getStore() ?? current;
export const withProvider = <T>(run: () => T) => active.run(provider(), run);
/** The tray's Thinks with menu (POST /model). */
export function setProvider(p: unknown) {
  if (typeof p === 'string' && Object.hasOwn(NAME, p)) current = p as Provider;
  return current;
}

/** fast: chat, dictation, the risk check and his hands' first try. strong: his hands when the fast one stalls. */
export function models(): { fast: string; strong: string } {
  const current = provider();
  if (current === 'azure') {
    loadEnv();
    const fast = env('AZURE_FOUNDRY_FAST_MODEL') ?? cfg.azure?.fast;
    if (!fast) throw new LLMError('Set AZURE_FOUNDRY_FAST_MODEL to your Azure deployment name in ~/.bob/.env.');
    return { fast, strong: env('AZURE_FOUNDRY_STRONG_MODEL') ?? cfg.azure?.strong ?? fast };
  }
  if (current === 'gemini') return { fast: cfg.gemini?.fast ?? 'gemini-flash-latest', strong: cfg.gemini?.strong ?? 'gemini-pro-latest' };
  // Local: the instruct build answers directly; the plain qwen3-vl thinks first (20–80 s for a sentence).
  if (current === 'local') { const m = cfg.local?.fast ?? 'qwen3-vl:8b-instruct'; return { fast: m, strong: cfg.local?.strong ?? m }; }
  return { fast: process.env.BOB_HANDS_MODEL ?? 'claude-haiku-5-5', strong: 'claude-sonnet-5-5' };
}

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
interface Request { model?: string; system: string; messages: Msg[]; tools?: Tool[]; json?: boolean; maxTokens?: number; signal?: AbortSignal }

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

function azureBase() {
  const base = env('AZURE_FOUNDRY_ENDPOINT') ?? cfg.azure?.endpoint;
  if (!base || !/^https:\/\/[a-z0-9-]+\.(services\.ai\.azure\.com|openai\.azure\.com)(\/openai\/v1)?\/?$/i.test(base)) {
    throw new LLMError('Set AZURE_FOUNDRY_ENDPOINT in ~/.bob/.env to your HTTPS Azure resource URL, e.g. https://my-resource.services.ai.azure.com.');
  }
  return new URL('/openai/v1/', base);
}

// A deployment can have an arbitrary alias. Remember an explicit Azure routing error per resource and alias.
const responsesDeployments = new Set<string>();
type OutputItem =
  | { type: 'message'; content: { type: string; text?: string }[] }
  | { type: 'function_call'; call_id: string; name: string; arguments: string }
  | { type: 'reasoning'; encrypted_content?: string };

// Replay the exact output items (including encrypted reasoning) for the next tool round only.
// Keeping them off the serialized chat message also keeps them out of conversation history.
const turnOutput = new WeakMap<Msg, OutputItem[]>();
function responseInput(message: Msg): object[] {
  if (message.role === 'tool') {
    return [{ type: 'function_call_output', call_id: message.tool_call_id, output: message.content }];
  }
  if (message.role === 'assistant') return turnOutput.get(message) ?? [message];
  if (typeof message.content === 'string') return [message];
  const content = message.content.map(part => part.type === 'text'
    ? { type: 'input_text', text: part.text }
    : { type: 'input_image', image_url: part.image_url.url });
  return [{ role: message.role, content }];
}

function responsesBody(req: Request, model: string) {
  return {
    model, store: false, include: ['reasoning.encrypted_content'],
    reasoning: { effort: 'low' },
    max_output_tokens: req.maxTokens ?? 2000,
    input: [{ role: 'system', content: req.system }, ...req.messages.flatMap(responseInput)],
    tools: req.tools?.map(tool => ({ type: 'function', ...tool.function, strict: false })),
    ...(req.json ? { text: { format: { type: 'json_object' } } } : {}),
  };
}

function responsesReply(data: { status: string; output?: OutputItem[]; incomplete_details?: { reason?: string } }): Reply {
  if (data.incomplete_details?.reason === 'max_output_tokens') throw new LLMError('Azure reached the token limit before finishing. Try a shorter task.');
  if (data.status !== 'completed' || !data.output) throw new LLMError('Azure Foundry did not finish the request.');
  const calls: Reply['calls'] = [];
  const text: string[] = [];
  for (const item of data.output) {
    if (item.type === 'message') {
      for (const part of item.content) {
        if (part.type === 'refusal') throw new LLMError('Azure Foundry declined this request.');
        if (part.type === 'output_text' && part.text) text.push(part.text);
      }
    } else if (item.type === 'function_call') {
      let input;
      try { input = JSON.parse(item.arguments); } catch { throw new LLMError('Azure returned invalid tool arguments.'); }
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new LLMError('Azure returned invalid tool arguments.');
      calls.push({ id: item.call_id, name: item.name, input });
    }
  }
  const content = text.join('\n').trim();
  if (!content && !calls.length) throw new LLMError('No usable reply from Azure Foundry.');
  const message: Msg = { role: 'assistant', content };
  if (calls.length) turnOutput.set(message, data.output);
  return { text: content, calls, message };
}

/** One completion. json: reply as a JSON object. */
export async function complete(req: Request): Promise<Reply> {
  loadEnv();
  const current = provider();
  const azure = current === 'azure';
  const gemini = current === 'gemini';
  const base = azure ? azureBase() : gemini ? 'https://generativelanguage.googleapis.com/v1beta/openai/' : (process.env.BOB_LOCAL_URL ?? cfg.local?.url ?? 'http://localhost:11434/v1/');
  const key = azure ? env('AZURE_FOUNDRY_API_KEY') : gemini ? env('GEMINI_API_KEY') ?? env('GOOGLE_API_KEY') : env('LOCAL_API_KEY') ?? 'local';
  if (azure && !key) throw new LLMError('Add AZURE_FOUNDRY_API_KEY to ~/.bob/.env (menu › Bob’s brain › Add an API key…).');
  if (!key) throw new LLMError('I need a Gemini key to think: add GEMINI_API_KEY to ~/.bob/.env (menu › Bob\'s brain › Add an API key…).');
  const model = req.model ?? models().fast;
  const deployment = `${base}:${model}`;
  let responses = azure && (model === 'gpt-6.2-sol' || responsesDeployments.has(deployment));
  const send = (tokenField: string) => fetch(new URL(responses ? 'responses' : 'chat/completions', base), {
    method: 'POST', signal: req.signal,
    ...(azure ? { redirect: 'error' } : {}),
    headers: { 'Content-Type': 'application/json', ...(azure ? { 'api-key': key } : { Authorization: `Bearer ${key}` }) },
    body: JSON.stringify(responses ? responsesBody(req, model) : {
      model,
      [tokenField]: req.maxTokens ?? 2000,
      messages: [{ role: 'system', content: req.system }, ...req.messages],
      ...(req.tools?.length ? { tools: req.tools } : {}),
      ...(req.json ? { response_format: { type: 'json_object' } } : {}),
      ...(current === 'local' ? { reasoning_effort: 'none' } : {}),
    }),
  });
  let res: Response;
  let azureError: { code?: string; param?: string; message?: string } | undefined;
  try {
    res = await send(azure ? 'max_completion_tokens' : 'max_tokens');
    if (azure && !responses && res.status === 400) {
      azureError = (await res.json().catch(() => null))?.error;
      // Retry only an explicit API/parameter mismatch, never a refusal or an ambiguous failure.
      if (azureError?.param === 'reasoning_effort' && azureError.message?.includes('/v1/responses')) {
        responses = true;
        res = await send('max_completion_tokens');
        if (res.ok) responsesDeployments.add(deployment);
      } else if (azureError?.param === 'max_completion_tokens' && azureError.code === 'unsupported_parameter') {
        res = await send('max_tokens');
      }
    }
  } catch (e) {
    if (req.signal?.aborted) throw e;
    if (azure) throw new LLMError("I can't reach Azure Foundry. Check AZURE_FOUNDRY_ENDPOINT.");
    throw new LLMError(gemini ? "I can't reach Gemini right now." : `I can't reach your local model at ${base}. Is Ollama (or LM Studio) running?`);
  }
  if (!res.ok) {
    if (azure) {
      if (res.status === 400) {
        if (!res.bodyUsed) azureError = (await res.json().catch(() => null))?.error;
        if (azureError?.code === 'content_filter') throw new LLMError('Azure Foundry declined this request.');
        const param = azureError?.param;
        if (param && /^[\w.[\]-]{1,80}$/.test(param)) throw new LLMError(`Azure rejected "${param}" for deployment "${model}".`);
        throw new LLMError(`Azure rejected the request. Check the capabilities of deployment "${model}".`);
      }
      if (res.status === 401) throw new LLMError('Azure rejected my key. Check AZURE_FOUNDRY_API_KEY.');
      if (res.status === 403) throw new LLMError('Access denied. Check permissions and network access to your Azure resource.');
      if (res.status === 404) throw new LLMError(`Check AZURE_FOUNDRY_ENDPOINT and the Azure deployment name "${model}".`);
      if (res.status === 429) throw new LLMError('Azure Foundry rate limit or quota reached. Try again later.');
      throw new LLMError(`Azure Foundry request failed (${res.status}).`);
    }
    const detail = (await res.text()).slice(0, 300);
    console.error(`[bob] ${current} said ${res.status}: ${detail}`);
    if (res.status === 401 || res.status === 403) throw new LLMError(gemini ? 'My Gemini key was rejected. Check GEMINI_API_KEY.' : 'Check LOCAL_API_KEY for your local model.');
    if (res.status === 429) throw new LLMError("I'm rate-limited. Try me again in a minute.");
    if (res.status === 404 && !gemini) throw new LLMError(`Your local model doesn't have ${req.model ?? models().fast}. Run: ollama pull ${req.model ?? models().fast}`);
    throw new LLMError(`Something broke on ${NAME[current]}'s side (${res.status}).`);
  }
  if (responses) return responsesReply(await res.json());
  const data = await res.json() as { choices?: { finish_reason?: string; message?: { content: string | null; tool_calls?: Call[]; refusal?: string } }[] };
  const choice = data.choices?.[0];
  const message = choice?.message;
  if (azure && (choice?.finish_reason === 'content_filter' || message?.refusal)) throw new LLMError('Azure Foundry declined this request.');
  if (azure && choice?.finish_reason === 'length') throw new LLMError('Azure reached the token limit before finishing. Try a shorter task.');
  if (!message || (azure && !message.content?.trim() && !message.tool_calls?.length)) throw new LLMError(`No usable reply from ${NAME[current]}.`);
  const calls = (message.tool_calls ?? []).map((c, i) => {
    let input: Record<string, unknown> = {};
    try { input = JSON.parse(c.function.arguments || '{}'); } catch { /* a broken call: perform() reports it */ }
    return { id: c.id || `call${i}`, name: c.function.name, input };
  });
  return { text: (message.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim(), calls, message: { role: 'assistant', content: message.content, tool_calls: message.tool_calls } };
}
