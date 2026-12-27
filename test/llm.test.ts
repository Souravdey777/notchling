import { afterEach, expect, it, vi } from 'vitest';
import { asTools, complete, setProvider } from '../server/llm.ts';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setProvider('claude'); });

it('sends the chat format and reads tool calls back', async () => {
  setProvider('local');
  const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '<think>hm</think>On it.',
    tool_calls: [{ id: 'c1', type: 'function', function: { name: 'left_click', arguments: '{"coordinate":[10,20]}' } }] } }] })));
  vi.stubGlobal('fetch', fetch);
  const tools = asTools([{ name: 'left_click', description: 'Click', input_schema: { type: 'object', properties: {}, additionalProperties: false } }]);
  const r = await complete({ model: 'm', system: 'sys', messages: [{ role: 'user', content: 'hi' }], tools });
  expect(r.text).toBe('On it.');
  expect(r.calls).toEqual([{ id: 'c1', name: 'left_click', input: { coordinate: [10, 20] } }]);
  const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
  expect(String(url)).toBe('http://localhost:11434/v1/chat/completions');
  const body = JSON.parse(String(init.body));
  expect(body.messages[0]).toEqual({ role: 'system', content: 'sys' });
  expect(body.tools[0].function.parameters).not.toHaveProperty('additionalProperties');
});

it('says plainly when the local model is not running', async () => {
  setProvider('local');
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
  await expect(complete({ system: '', messages: [] })).rejects.toThrow(/Is Ollama/);
});

it('talks to another service with the address, key and model you gave', async () => {
  setProvider('other');
  for (const k of ['AI_URL', 'AI_API_KEY', 'AI_MODEL']) vi.stubEnv(k, '');
  await expect(complete({ system: '', messages: [] })).rejects.toThrow(/AI_URL, AI_API_KEY and AI_MODEL/);
  vi.stubEnv('AI_MODEL', 'big');
  const never = vi.fn();
  vi.stubGlobal('fetch', never);
  for (const url of ['http://ai.example/v1', 'http://localhost.ai.example/v1', 'http://localhost@ai.example/v1', 'file:///x']) {
    vi.stubEnv('AI_URL', url);
    await expect(complete({ system: '', messages: [] }), url).rejects.toThrow(/https/);
  }
  expect(never).not.toHaveBeenCalled();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Hi.' } }] }))));
  vi.stubEnv('AI_URL', 'http://localhost:9000/v1');   // on this Mac: fine
  expect((await complete({ system: '', messages: [] })).text).toBe('Hi.');
  vi.stubEnv('AI_URL', 'https://ai.example/v1');   // no slash at the end, as people paste it
  vi.stubEnv('AI_API_KEY', 'k1');
  const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Hi.' } }] })));
  vi.stubGlobal('fetch', fetch);
  expect((await complete({ system: '', messages: [] })).text).toBe('Hi.');
  const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
  expect(String(url)).toBe('https://ai.example/v1/chat/completions');
  expect(init.redirect).toBe('error');
  expect(init.headers).toMatchObject({ Authorization: 'Bearer k1' });
  expect(JSON.parse(String(init.body))).toMatchObject({ model: 'big' });
  expect(JSON.parse(String(init.body))).not.toHaveProperty('reasoning_effort');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 401 })));
  await expect(complete({ system: '', messages: [] })).rejects.toThrow('Your AI service rejected the key. Check AI_API_KEY.');
});
