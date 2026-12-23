// #57: a local model said "Email sent!" with no tool run, or after one that failed.
import { afterAll, beforeEach, expect, it, vi } from 'vitest';

const useTool = vi.hoisted(() => vi.fn());
vi.mock('../server/hands.ts', async (real) => ({ ...(await real<object>()), useTool }));
import { chat } from '../server/brain';
import { finish } from '../server/hands';
import { setProvider } from '../server/llm';

let replies: { content: string; tool_calls?: object[] }[], verdict: string, sent: any[];
const call = { id: 'a', type: 'function', function: { name: 'use_computer', arguments: '{"task":"send it"}' } };
beforeEach(() => {
  setProvider('local');
  sent = [];
  verdict = '{"claim":"email sent","shown":false}';
  vi.stubGlobal('fetch', async (_: unknown, init: { body: string }) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    return new Response(JSON.stringify({ choices: [{ message: body.response_format ? { content: verdict } : replies.shift() }] }));
  });
});
afterAll(() => { setProvider('claude'); vi.unstubAllGlobals(); });
const ask = async () => { let out = ''; await chat('send a test email', 'noon', (t) => { out += t; }, () => {}); return out; };

it('does not show a claim when no tool ran, nor keep it in the history', async () => {
  replies = [{ content: 'Email sent!' }, { content: 'Hello' }];
  expect(await ask()).toContain('no record');
  verdict = '{"claim":"none","shown":false}';
  expect(await ask()).toBe('Hello');
  const chatCall = JSON.stringify(sent.filter((b) => !b.response_format).at(-1).messages);
  expect(chatCall).not.toContain('Email sent!');
  expect(chatCall).toContain('<what_ran>\\nnothing');
});

it('gives the tool\'s own error instead of a claim, and checks against it', async () => {
  useTool.mockResolvedValue({ content: 'I still need Accessibility permission.', is_error: true });
  replies = [{ content: '', tool_calls: [call] }, { content: 'The email has been sent.' }];
  expect(await ask()).toBe("I couldn't finish that. I still need Accessibility permission.");
  expect(sent.at(-1).messages[1].content).toContain('FAILED I still need Accessibility permission.');
});

it('shows a claim the record supports, and a reply when the check breaks', async () => {
  useTool.mockResolvedValue({ content: '{"state":"done"}' });
  verdict = '{"claim":"email sent","shown":true}';
  replies = [{ content: '', tool_calls: [call] }, { content: 'Sent.' }];
  expect(await ask()).toBe('Sent.');
  verdict = 'not json';
  replies = [{ content: 'Hi there' }];
  expect(await ask()).toBe('Hi there');
});

it('hands that did nothing are not done, unless they read an answer off the screen', async () => {
  expect((await finish([], [])).state).toBe('stopped');
  expect((await finish(['Sent the email.'], [])).state).toBe('stopped');
  expect((await finish(['Sent the email.'], ['Pressing “Send”'])).state).toBe('done');
  verdict = '{"claim":"none","shown":false}';
  expect((await finish(['The total is $12.'], [])).state).toBe('done');
});
