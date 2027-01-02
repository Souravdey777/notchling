// "Continue with ChatGPT": Bob thinks on the ChatGPT plan you already have, with no API key.
// OpenAI's preview for open source, locally hosted apps: https://developers.openai.com/siwc/token-sharing-open-source
// You sign in in your own browser; Bob only gets tokens, kept in ~/.bob/chatgpt.json (readable by you alone, never logged).
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { HOME } from './env.ts';
import { LLMError, SetupError, type Msg, type Reply, type Tool } from './llm.ts';

const ISSUER = 'https://auth.openai.com';
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
const API = 'https://api.openai.com/v1';
const PLAN = 'chatgpt.tokens.use.direct';   // the permission to use your plan
const NEW_CLIENT = 'dynamic_agent_client';
export const FILE = path.join(HOME, 'chatgpt.json');

interface Saved {
  host: string;   // this Mac, as a random id
  client_id?: string; subject?: string; email?: string;
  access_token?: string; refresh_token?: string; expires_at?: number;
}
type Jwk = JsonWebKey & { kid?: string };
interface Tokens { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string }

const load = (): Saved | undefined => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return undefined; } };
function save(s: Saved) {
  fs.mkdirSync(HOME, { recursive: true });
  const tmp = `${FILE}.${crypto.randomUUID()}`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

/** Signed in, as far as this Mac knows. */
export const signedIn = () => !!load()?.refresh_token;

const random = () => crypto.randomBytes(32).toString('base64url');
const AGAIN = 'I need you to sign in to ChatGPT again.';

/** The ID token's claims, once its signature, issuer, audience, expiry and nonce all check out. */
export function verifyIdToken(token: string, want: { clientId: string; nonce: string }, keys: Jwk[], now = Date.now()) {
  const bad = (why: string) => new LLMError(`ChatGPT's sign-in reply didn't check out (${why}).`);
  const [head, body, sig] = token.split('.');
  let header: { alg?: string; kid?: string }, claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(head, 'base64url').toString());
    claims = JSON.parse(Buffer.from(body, 'base64url').toString());
  } catch { throw bad('unreadable'); }
  const jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
  if (header.alg !== 'RS256' || !header.kid || !jwk || !sig) throw bad('key');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  if (!crypto.verify('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(sig, 'base64url'))) throw bad('signature');
  if (claims.iss !== ISSUER) throw bad('issuer');
  if (![claims.aud].flat().includes(want.clientId)) throw bad('audience');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) throw bad('expired');
  if (claims.nonce !== want.nonce) throw bad('nonce');
  if (typeof claims.sub !== 'string' || !claims.sub) throw bad('account');
  return claims as { sub: string; email?: string };
}

async function tokenRequest(form: Record<string, string>): Promise<Tokens> {
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(form), signal: AbortSignal.timeout(30_000) });
  } catch { throw new LLMError("I can't reach ChatGPT right now."); }
  const body = await res.json().catch(() => ({})) as Tokens & { error?: string | { code?: string } };
  if (res.ok && body.access_token) return body;
  const code = typeof body.error === 'string' ? body.error : body.error?.code;
  console.error(`[bob] ChatGPT sign-in said ${res.status}${code ? `: ${code}` : ''}`);   // the code only: never the body
  throw Object.assign(new LLMError(`ChatGPT's sign-in didn't work (${code ?? res.status}).`), { code });
}

const openBrowser = (url: string) => { execFile('open', [url], (e) => { if (e) console.error("[bob] couldn't open the browser for ChatGPT sign-in"); }); };

/** Opens the browser, waits for you to approve, checks the reply and saves the sign-in. */
export async function signIn(open: (url: string) => void = openBrowser, timeout = 5 * 60_000): Promise<{ email?: string }> {
  const saved = load() ?? { host: `urn:uuid:${crypto.randomUUID()}` };
  save(saved);   // the host id has to exist before the first sign-in
  const state = random(), nonce = random(), verifier = random();

  const server = http.createServer();
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}/auth/callback`;
  const url = new URL(`${ISSUER}/api/accounts/authorize`);
  url.search = new URLSearchParams({
    client_id: saved.client_id ?? NEW_CLIENT,
    ...(saved.client_id ? {} : { agent_name_hint: 'Bob the Notchling' }),
    // Known here but not signed in: OpenAI only asks for your approval again if told to.
    ...(saved.client_id && !saved.refresh_token ? { prompt: 'consent' } : {}),
    ext_agent_host_id: saved.host,
    response_type: 'code', redirect_uri: redirect, resource: API,
    scope: `openid profile email offline_access resource.invoke ${PLAN}`,
    state, nonce, code_challenge_method: 'S256',
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
  }).toString();

  let timer: NodeJS.Timeout | undefined;
  try {
    const back = await new Promise<URLSearchParams>((ok, no) => {
      timer = setTimeout(() => no(new LLMError('The ChatGPT sign-in timed out.')), timeout);
      server.on('request', (req, res) => {
        const u = URL.parse(req.url ?? '/', redirect);   // null for a malformed target such as "//"
        // Not our reply (another page or program guessing at the port): turn it away and keep waiting.
        if (!u || req.method !== 'GET' || req.headers.host !== new URL(redirect).host || u.pathname !== '/auth/callback' || u.searchParams.get('state') !== state) return void res.writeHead(400).end();
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }).end('<p style="font:16px system-ui;margin:3em">You can close this tab and go back to Bob.</p>');
        ok(u.searchParams);
      });
      open(url.toString());
    });
    if (back.get('error')) console.error(`[bob] ChatGPT sign-in came back with ${JSON.stringify([back.get('error'), back.get('error_description')]).slice(0, 300)}`);
    if (back.get('error')) throw new LLMError(back.get('error') === 'access_denied' ? "You didn't allow it, so I'm not using your ChatGPT plan." : "ChatGPT's sign-in didn't work.");
    const given = back.get('client_id') ?? undefined, code = back.get('code');
    const clientId = saved.client_id ?? given;
    if (!code || !clientId || clientId === NEW_CLIENT || (given && given !== clientId)) throw new LLMError("ChatGPT's sign-in reply was incomplete. Try again.");

    // Keep the id before the exchange: when that fails (invalid_grant), OpenAI wants the next try to use it, not register again.
    if (!saved.client_id) save({ ...saved, client_id: clientId });
    const t = await tokenRequest({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirect, resource: API }).catch((e) => {
      // Its shape only, never the code itself.
      console.error(`[bob] ChatGPT sign-in: reply had ${[...back.keys()].join(', ')}; code ${code.length} characters, ${/^[\w.~-]+$/.test(code) ? 'plain' : 'with special characters'}; ${saved.client_id ? 'returning' : 'new'} client`);
      throw e.code === 'invalid_grant' ? new LLMError("ChatGPT's sign-in didn't go through. Try once more.") : e;
    });
    const { keys } = await (await fetch(`${ISSUER}/.well-known/jwks.json`, { signal: AbortSignal.timeout(30_000) })).json() as { keys: Jwk[] };
    const who = verifyIdToken(t.id_token ?? '', { clientId, nonce }, keys);
    if (saved.subject && saved.subject !== who.sub) {
      if (saved.refresh_token) throw new LLMError('That was a different ChatGPT account from last time.');
      save({ host: saved.host });   // signed out: a new account needs its own registration
      throw new LLMError('That was a different ChatGPT account from last time. Try once more to use it.');
    }
    if (!(t.scope ?? '').split(' ').includes(PLAN)) throw new LLMError("ChatGPT didn't give me permission to use your plan.");
    if (!t.refresh_token) throw new LLMError("ChatGPT's sign-in reply was incomplete. Try again.");
    save({ host: saved.host, client_id: clientId, subject: who.sub, email: who.email, ...fresh(t) });
    return { email: who.email };
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

const fresh = (t: Tokens) => ({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + (t.expires_in ?? 3600) * 1000 });

// What OpenAI says when the renewal token can't be used again: only a new sign-in helps.
const DEAD = /^(invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused))$/;
let renewing: Promise<string> | undefined;

/** A token that still works. The renewal token changes every time, so only one renewal runs at once. */
// ponytail: one process at a time; two servers sharing ~/.bob could race a renewal. Lock the file if that happens.
export async function accessToken(force = false): Promise<string> {
  if (renewing) return renewing;
  const s = load();
  if (!s?.access_token || !s.refresh_token || !s.client_id) throw new SetupError('I need you to sign in to ChatGPT first.');
  if (!force && (s.expires_at ?? 0) > Date.now() + 2 * 60_000) return s.access_token;
  renewing = (async () => {
    try {
      const t = await tokenRequest({ grant_type: 'refresh_token', client_id: s.client_id!, refresh_token: s.refresh_token!, resource: API });
      save({ ...s, ...fresh({ ...t, refresh_token: t.refresh_token ?? s.refresh_token }) });
      return t.access_token;
    } catch (e) {
      if (!DEAD.test((e as { code?: string }).code ?? '')) throw e;   // a network blip: keep the sign-in
      save({ ...s, access_token: undefined, refresh_token: undefined, expires_at: undefined });
      throw new SetupError(AGAIN);
    }
  })().finally(() => { renewing = undefined; });
  return renewing;
}

/** Forgets the tokens here, and asks OpenAI to cancel them. The app's id stays, for signing in again. */
export async function signOut() {
  await renewing?.catch(() => {});   // it would save a new pair after us
  const s = load();
  if (!s) return;
  save({ host: s.host, client_id: s.client_id, subject: s.subject });
  if (!s.refresh_token || !s.client_id) return;
  const ok = await fetch(`${ISSUER}/api/accounts/oauth/revoke`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ token: s.refresh_token, token_type_hint: 'refresh_token', client_id: s.client_id }) }).then((r) => r.ok, () => false);
  if (!ok) console.error("[bob] signed out here, but ChatGPT couldn't be told");
}

/** What went wrong, in one sentence. */
function problem(status: number, code = ''): LLMError {
  if (code === 'subscription_sharing_usage_limit_exceeded') return new LLMError("You've reached your ChatGPT plan's limit for now. See chatgpt.com/settings/usage.");
  if (code === 'subscription_sharing_user_not_eligible') return new LLMError("Your ChatGPT plan can't be used with other apps.");
  if (status === 401) return new SetupError(AGAIN);
  if (status === 403) return new LLMError("ChatGPT didn't allow that with your plan.");
  if (status === 429) return new LLMError("I'm rate-limited. Try me again in a minute.");
  return new LLMError(`Something broke on ChatGPT's side (${code || status}).`);
}

/** The models your account offers here, best first as OpenAI lists them. */
export async function listModels(): Promise<{ slug: string; display_name: string }[]> {
  const res = await fetch(`${API}/models`, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw problem(res.status);
  const { models = [] } = await res.json() as { models?: { slug: string; display_name: string; visibility: string }[] };
  return models.filter((m) => m.visibility === 'list');
}

/** Bob's chat-format messages as Responses input items. */
export function asInput(messages: Msg[]): object[] {
  return messages.flatMap((m): object[] => {
    if (m.role === 'tool') return [{ type: 'function_call_output', call_id: m.tool_call_id, output: m.content }];
    if (m.role === 'assistant') return [
      ...(m.content ? [{ role: 'assistant', content: [{ type: 'output_text', text: m.content }] }] : []),
      ...(m.tool_calls ?? []).map((c) => ({ type: 'function_call', call_id: c.id, namespace: 'bob', name: c.function.name, arguments: c.function.arguments })),
    ];
    const parts = typeof m.content === 'string' ? [{ type: 'text' as const, text: m.content }] : m.content;
    return [{ role: m.role === 'system' ? 'developer' : 'user', content: parts.map((p) => (p.type === 'text'
      ? { type: 'input_text', text: p.text } : { type: 'input_image', image_url: p.image_url.url, detail: 'high' })) }];
  });
}

/** This route takes functions only inside a namespace. strict off: Bob's tools have optional fields. */
export const asNamespace = (tools: Tool[]) => [{
  type: 'namespace', name: 'bob', description: "Bob's tools for this Mac.",
  tools: tools.map((t) => ({ type: 'function', ...t.function, strict: false })),
}];

interface Item { type: string; content?: { type: string; text?: string; refusal?: string }[]; call_id?: string; name?: string; arguments?: string }
interface Event { type: string; item?: Item; code?: string; error?: { code?: string }; response?: { output?: Item[]; error?: { code?: string } | null; incomplete_details?: { reason?: string } | null } }

/** The finished output of a streamed reply. Anything short of response.completed is a failure. */
export async function readStream(body: AsyncIterable<Uint8Array>): Promise<Item[]> {
  const items: Item[] = [], text = new TextDecoder();
  let rest = '';
  for await (const chunk of body) {
    rest += text.decode(chunk, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      const e = JSON.parse(data) as Event;
      if (e.type === 'response.output_item.done' && e.item) items.push(e.item);
      if (e.type === 'response.completed') return items.length ? items : e.response?.output ?? [];
      if (e.type === 'response.failed' || e.type === 'response.incomplete' || e.type === 'error') {
        const code = e.response?.error?.code ?? e.response?.incomplete_details?.reason ?? e.error?.code ?? e.code;
        console.error(`[bob] chatgpt ${e.type}: ${code}`);
        throw problem(0, code ?? e.type);
      }
    }
  }
  throw new LLMError('ChatGPT stopped halfway through its answer.');
}

/** complete() in llm.ts, on your ChatGPT plan. */
export async function completeChatGPT(req: { model: string; system: string; messages: Msg[]; tools?: Tool[]; signal?: AbortSignal }): Promise<Reply> {
  const token = await accessToken();
  const limit = AbortSignal.timeout(120_000);
  const started = Date.now();
  let items: Item[];
  try {
    const res = await fetch(`${API}/responses`, {
      method: 'POST', signal: req.signal ? AbortSignal.any([req.signal, limit]) : limit,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        model: req.model, instructions: req.system, input: asInput(req.messages), store: false, stream: true,
        ...(req.tools?.length ? { tools: asNamespace(req.tools) } : {}),
      }),
    });
    if (!res.ok || !res.body) {
      const detail = await res.text();
      let code: string | undefined;
      try { code = JSON.parse(detail).error?.code; } catch { /* not JSON */ }
      console.error(`[bob] chatgpt said ${res.status}: ${detail.slice(0, 300)}`);
      throw problem(res.status, code);
    }
    items = await readStream(res.body);
  } catch (e) {
    if (req.signal?.aborted || e instanceof LLMError) throw e;
    throw new LLMError(limit.aborted ? 'ChatGPT took too long to answer.' : "I can't reach ChatGPT right now.");
  }
  console.log(`[bob] chatgpt ${req.model}: ${Date.now() - started} ms`);
  const text = items.filter((i) => i.type === 'message').flatMap((i) => i.content ?? []).map((c) => c.text ?? c.refusal ?? '').join('').trim();
  const raw = items.filter((i) => i.type === 'function_call');
  const calls = raw.map((c) => {
    let input: Record<string, unknown> = {};
    try { input = JSON.parse(c.arguments || '{}'); } catch { /* a broken call: perform() reports it */ }
    return { id: c.call_id!, name: c.name!, input };
  });
  return { text, calls, message: { role: 'assistant', content: text || null,
    ...(raw.length ? { tool_calls: raw.map((c) => ({ id: c.call_id!, type: 'function' as const, function: { name: c.name!, arguments: c.arguments || '{}' } })) } : {}) } };
}
