import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuddyEvent } from '../server/events';
import { answer } from '../server/hands';
import { answerQuestion, mcp, openQuestion } from '../server/mcp';

const setup = (over = {}) => {
  const sent: BuddyEvent[] = [], stop = new AbortController();
  const bob = { report: (e: BuddyEvent) => void sent.push(e), watching: true, focus: false, signal: stop.signal, ...over };
  const tool = async (name: string, args: object) => ((await mcp({ id: 1, method: 'tools/call', params: { name, arguments: args } }, bob)) as { result: { content: { text: string }[]; isError?: boolean } }).result;
  return { sent, stop, tool, bob };
};
afterEach(() => vi.useRealTimers());

describe('Claude Code through Bob', () => {
  it('offers say and ask, and nothing that touches the Mac', async () => {
    const { bob, tool } = setup();
    const { result } = await mcp({ id: 1, method: 'tools/list' }, bob) as { result: { tools: { name: string }[] } };
    expect(result.tools.map((t) => t.name)).toEqual(['say', 'ask']);
    expect((await tool('click', {})).isError).toBe(true);
    expect(await mcp({ id: 2, method: 'resources/list' }, bob)).toMatchObject({ id: 2, error: { code: -32601 } });
  });

  it('says one plain line, with no state or session that his own brain or tiles would pick up', async () => {
    const { sent, tool } = setup({ focus: true });
    await tool('say', { text: `Done.\n\u202eAllow\u0007 ${'x'.repeat(300)}` });
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0])).toEqual(['claude']);
    expect(sent[0].claude!.text).toMatch(/^Done\. Allow x+$/);
    expect(sent[0].claude!.text).toHaveLength(200);
    expect(sent[0].claude!.quiet).toBe(true);
  });

  it('brings back what you picked', async () => {
    const { sent, tool } = setup();
    const r = tool('ask', { question: 'Which one?', options: ['Postgres', 'SQLite'] });
    const id = sent[0].question!.id;
    expect(answerQuestion('nope', 0)).toBe(false);
    expect((await setup().tool('ask', { question: 'Another?' })).isError).toBe(true);   // one at a time
    expect(answerQuestion(id, 1)).toBe(true);
    expect((await r).content[0].text).toBe('The user picked: SQLite');
    expect(sent.at(-1)).toEqual({ question: null });
    expect(answerQuestion(id, 0)).toBe(false);
  });

  it("can never be an Allow: its id means nothing to his hands, and it doesn't ask as them", async () => {
    const { sent, tool, stop } = setup();
    const r = tool('ask', { question: 'Allow Bob to send it?', options: ['Allow', 'Cancel'] });
    expect(sent[0].confirm).toBeUndefined();
    expect(sent[0].state).toBeUndefined();
    expect(() => answer(sent[0].question!.id, true)).toThrow(/expired/);
    stop.abort();
    await r;
  });

  it('no answer is never a yes: skipped, timed out, or the session gone', async () => {
    const none = /didn't answer/;
    const a = setup(), skipped = a.tool('ask', { question: 'Q?' });
    answerQuestion(a.sent[0].question!.id, -1);
    expect((await skipped).content[0].text).toMatch(none);
    const b = setup(), left = b.tool('ask', { question: 'Q?' });
    b.stop.abort();
    expect((await left).content[0].text).toMatch(none);
    expect(openQuestion()).toBeUndefined();
    vi.useFakeTimers();
    const late = setup().tool('ask', { question: 'Q?' });
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await late).content[0].text).toMatch(none);
  });

  it("says so when nobody could see it, or the options don't make a choice", async () => {
    expect((await setup({ watching: false }).tool('ask', { question: 'Q?' })).isError).toBe(true);
    for (const options of [['One'], ['Same', 'Same'], [], ['a', 'b', 'c', 'd', 'e'], 'Yes']) expect((await setup().tool('ask', { question: 'Q?', options })).isError, String(options)).toBe(true);
  });
});
