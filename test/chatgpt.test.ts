import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

process.env.BOB_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-chatgpt-'));
let gpt: typeof import('../server/chatgpt.ts'), llm: typeof import('../server/llm.ts'), risk: typeof import('../server/risk.ts');
beforeAll(async () => {
  gpt = await import('../server/chatgpt.ts');
  llm = await import('../server/llm.ts');
  risk = await import('../server/risk.ts');
});

const PLAN = 'chatgpt.tokens.use.direct';
const pair = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const { privateKey, publicKey } = pair();
const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }];
const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(claims: object = {}, key = privateKey, header: object = { alg: 'RS256', kid: 'k1' }) {
  const body = `${part(header)}.${part({ iss: 'https://auth.openai.com', aud: 'oaiapp_1', sub: 'me', email: 'me@example.com', nonce: 'n', exp: Date.now() / 1000 + 600, ...claims })}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}

const realFetch = fetch;
const json = (o: object, status = 200) => new Response(JSON.stringify(o), { status });
const sse = (...events: object[]) => new Response(events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join(''));
const saved = () => JSON.parse(fs.readFileSync(gpt.FILE, 'utf8'));
const signedIn = (over: object = {}) => fs.writeFileSync(gpt.FILE, JSON.stringify({ host: 'urn:uuid:h', client_id: 'oaiapp_1', subject: 'me', access_token: 'at', refresh_token: 'rt', expires_at: Date.now() + 3600_000, ...over }));

beforeEach(() => { fs.rmSync(gpt.FILE, { force: true }); vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); llm.setProvider('claude'); });

/** Signs in against a pretend OpenAI. reply: what the browser brings back; claims/scope: what the token exchange returns. */
async function pretend(o: { reply?: Record<string, string>; claims?: object; scope?: string; first?: Record<string, string> } = {}) {
  let asked!: URL, exchange!: URLSearchParams;
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
    if (String(url).endsWith('jwks.json')) return json({ keys });
    exchange = init!.body as URLSearchParams;
    return json({ access_token: 'secret-at', refresh_token: 'secret-rt', expires_in: 3600, scope: o.scope ?? `openid ${PLAN}`, id_token: jwt({ nonce: asked.searchParams.get('nonce'), ...o.claims }) });
  }));
  const statuses: number[] = [];
  const done = gpt.signIn(async (u) => {
    asked = new URL(u);
    const back = (q: Record<string, string>) => realFetch(`${asked.searchParams.get('redirect_uri')}?${new URLSearchParams(q)}`).then((r) => statuses.push(r.status));
    if (o.first) await back(o.first);
    await back({ code: 'c', client_id: 'oaiapp_1', state: asked.searchParams.get('state')!, ...o.reply });
  }, 1000);
  return { done, get asked() { return asked; }, get exchange() { return exchange; }, statuses };
}

it('signs in, checks the reply and saves it for your eyes only', async () => {
  const p = await pretend({ first: { code: 'evil', client_id: 'oaiapp_x', state: 'guess' } });
  expect(await p.done).toEqual({ email: 'me@example.com' });
  expect(p.statuses[0]).toBe(400);   // a wrong state is turned away, and the real reply still works
  expect(p.asked.searchParams.get('client_id')).toBe('dynamic_agent_client');
  expect(p.asked.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
  expect(crypto.createHash('sha256').update(p.exchange.get('code_verifier')!).digest('base64url')).toBe(p.asked.searchParams.get('code_challenge'));
  expect(p.exchange.get('code')).toBe('c');
  expect(saved()).toMatchObject({ client_id: 'oaiapp_1', subject: 'me', access_token: 'secret-at', refresh_token: 'secret-rt' });
  expect(fs.statSync(gpt.FILE).mode & 0o777).toBe(0o600);
  // The next sign-in keeps this Mac's id and the client it was given.
  const again = await pretend();
  await again.done;
  expect(again.asked.searchParams.get('client_id')).toBe('oaiapp_1');
  expect(again.asked.searchParams.get('ext_agent_host_id')).toBe(p.asked.searchParams.get('ext_agent_host_id'));
  expect(JSON.stringify([vi.mocked(console.log).mock.calls, vi.mocked(console.error).mock.calls])).not.toContain('secret');
});

it.each([
  ['a wrong state', { reply: { state: 'guess' } }, /timed out/],
  ['you said no', { reply: { error: 'access_denied' } }, /didn't allow/],
  ['no plan permission', { scope: 'openid' }, /permission/],
  ['a wrong nonce', { claims: { nonce: 'old' } }, /nonce/],
  ['no issued client id', { reply: { client_id: 'dynamic_agent_client' } }, /incomplete/],
])('refuses a sign-in with %s', async (_, o, why) => {
  await expect((await pretend(o)).done).rejects.toThrow(why);
  expect(saved().access_token).toBeUndefined();
});

it('survives a malformed request, and refuses another host name', async () => {
  const statuses: (number | undefined)[] = [];
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no exchange'); }));
  await expect(gpt.signIn(async (u) => {
    const q = new URL(u).searchParams, port = new URL(q.get('redirect_uri')!).port;
    const get = (path: string, headers = {}) => new Promise<void>((ok, no) => {
      http.get({ host: '127.0.0.1', port, path, headers }, (r) => { statuses.push(r.statusCode); r.resume(); ok(); }).on('error', no);
    });
    await get('//');
    await get(`/auth/callback?code=c&client_id=oaiapp_1&state=${q.get('state')}`, { host: 'evil.example' });
  }, 300)).rejects.toThrow(/timed out/);
  expect(statuses).toEqual([400, 400]);
});

it('after a refused exchange, the next try reuses the id it was given', async () => {
  const p = await pretend();
  const ok = fetch;
  vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'invalid_grant' }, 400)));
  await expect(p.done).rejects.toThrow(/once more/);
  expect(saved()).toEqual({ host: expect.any(String), client_id: 'oaiapp_1' });
  vi.stubGlobal('fetch', ok);
  const again = await pretend();
  await again.done;
  expect(again.asked.searchParams.get('client_id')).toBe('oaiapp_1');
  expect(again.asked.searchParams.has('agent_name_hint')).toBe(false);
  expect(again.asked.searchParams.get('prompt')).toBe('consent');
});

it('does not swap in another account', async () => {
  signedIn();
  await expect((await pretend({ claims: { sub: 'someone else' } })).done).rejects.toThrow(/different ChatGPT account/);
  expect(saved().access_token).toBe('at');
});

it('signs out here even when OpenAI is unreachable, then lets another account in on the second try', async () => {
  signedIn({ email: 'me@example.com' });
  const f = vi.fn(async (_url: string, _init?: RequestInit): Promise<Response> => { throw new Error('offline'); });
  vi.stubGlobal('fetch', f);
  await gpt.signOut();
  expect(saved()).toEqual({ host: 'urn:uuid:h', client_id: 'oaiapp_1', subject: 'me' });
  expect(Object.fromEntries(f.mock.calls[0][1]!.body as URLSearchParams)).toEqual({ token: 'rt', token_type_hint: 'refresh_token', client_id: 'oaiapp_1' });
  expect(gpt.signedIn()).toBe(false);
  const other = await pretend({ claims: { sub: 'someone else' } });
  await expect(other.done).rejects.toThrow(/once more/);
  expect(other.asked.searchParams.get('prompt')).toBe('consent');
  const again = await pretend({ claims: { sub: 'someone else' } });
  await again.done;
  expect(again.asked.searchParams.get('client_id')).toBe('dynamic_agent_client');
  expect(saved().subject).toBe('someone else');
});

it('refuses a forged or stale ID token', () => {
  const check = (t: string) => () => gpt.verifyIdToken(t, { clientId: 'oaiapp_1', nonce: 'n' }, keys);
  expect(check(jwt())().sub).toBe('me');
  expect(check(jwt({}, pair().privateKey))).toThrow(/signature/);
  expect(check(jwt({}, privateKey, { alg: 'none', kid: 'k1' }))).toThrow(/key/);
  expect(check(jwt({ aud: 'oaiapp_2' }))).toThrow(/audience/);
  expect(check(jwt({ iss: 'https://evil.example' }))).toThrow(/issuer/);
  expect(check(jwt({ exp: 1 }))).toThrow(/expired/);
  expect(check('')).toThrow(/unreadable/);
});

it('renews once for two requests, and keeps the new pair', async () => {
  signedIn({ expires_at: 0 });
  const f = vi.fn(async () => json({ access_token: 'at2', refresh_token: 'rt2', expires_in: 3600 }));
  vi.stubGlobal('fetch', f);
  expect(await Promise.all([gpt.accessToken(), gpt.accessToken()])).toEqual(['at2', 'at2']);
  expect(f).toHaveBeenCalledTimes(1);
  expect(saved()).toMatchObject({ client_id: 'oaiapp_1', access_token: 'at2', refresh_token: 'rt2' });
});

it('asks for a new sign-in only when the old one is dead', async () => {
  signedIn({ expires_at: 0 });
  vi.stubGlobal('fetch', vi.fn(async () => json({}, 503)));
  await expect(gpt.accessToken()).rejects.toThrow(/503/);
  expect(saved().refresh_token).toBe('rt');
  vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'invalid_grant' }, 400)));
  await expect(gpt.accessToken()).rejects.toThrow(/sign in to ChatGPT again/);
  expect(saved()).toEqual({ host: 'urn:uuid:h', client_id: 'oaiapp_1', subject: 'me' });
});

it('sends pictures, tools and tool results in the shape this route takes, and reads calls back', async () => {
  signedIn();
  llm.setProvider('chatgpt');
  const f = vi.fn(async () => sse(
    { type: 'response.output_item.done', item: { type: 'message', content: [{ type: 'output_text', text: 'On it.' }] } },
    { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'c2', namespace: 'bob', name: 'left_click', arguments: '{"element":3}' } },
    { type: 'response.completed', response: { output: [] } }));
  vi.stubGlobal('fetch', f);
  const r = await llm.complete({
    system: 'sys', maxTokens: 9, json: true,
    tools: [{ type: 'function', function: { name: 'left_click', description: 'Click', parameters: { type: 'object' } } }],
    messages: [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'Looking.', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'look', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: 'ok' },
      { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }] },
    ],
  });
  expect(r.text).toBe('On it.');
  expect(r.calls).toEqual([{ id: 'c2', name: 'left_click', input: { element: 3 } }]);
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('https://api.openai.com/v1/responses');
  const body = JSON.parse(String(init.body));
  expect(Object.keys(body).sort()).toEqual(['input', 'instructions', 'model', 'store', 'stream', 'tools']);   // nothing this route rejects
  expect(body).toMatchObject({ instructions: 'sys', store: false, stream: true });
  expect(body.tools).toEqual([{ type: 'namespace', name: 'bob', description: expect.any(String),
    tools: [{ type: 'function', name: 'left_click', description: 'Click', parameters: { type: 'object' }, strict: false }] }]);
  expect(body.input).toEqual([
    { role: 'user', content: [{ type: 'input_text', text: 'hi' }] },
    { role: 'assistant', content: [{ type: 'output_text', text: 'Looking.' }] },
    { type: 'function_call', call_id: 'c1', namespace: 'bob', name: 'look', arguments: '{}' },
    { type: 'function_call_output', call_id: 'c1', output: 'ok' },
    { role: 'user', content: [{ type: 'input_image', image_url: 'data:image/png;base64,AA', detail: 'high' }] },
  ]);
});

it.each([
  ['cut off', () => sse({ type: 'response.output_text.delta', delta: '{"consequential": false' }), /halfway/],
  ['over the plan limit mid-stream', () => sse({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }), /limit/],
  ['over the plan limit', () => json({ error: { code: 'subscription_sharing_usage_limit_exceeded' } }, 429), /limit/],
  ['not eligible', () => json({ error: { code: 'subscription_sharing_user_not_eligible' } }, 403), /can't be used/],
  ['offline', () => { throw new TypeError('fetch failed'); }, /can't reach/],
])('%s: one clear sentence, and the risk check asks you', async (_, reply, why) => {
  signedIn();
  llm.setProvider('chatgpt');
  vi.stubGlobal('fetch', vi.fn(async () => reply()));
  await expect(llm.complete({ system: '', messages: [] })).rejects.toThrow(why);
  const d = await risk.decide(() => { throw new Error('not Claude'); }, 'press Send', '', new AbortController().signal);
  expect(d.consequential).toBe(true);
});
