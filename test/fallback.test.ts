import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The fallback chain, for real: no fixed BOB_PROVIDER here, two API keys so two brains are always available.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-fallback-'));
process.env.BOB_HOME = home;
delete process.env.BOB_PROVIDER;
process.env.ANTHROPIC_API_KEY = 'test-not-a-key';
process.env.GEMINI_API_KEY = 'test-not-a-key';
const llm = await import('../server/llm');
const { resetAt, classify } = await import('../server/cli');

describe.skipIf(process.platform === 'darwin')('when a plan hits its limit', () => {
  it('hands over to the next brain, says so, and comes back when it resets', async () => {
    llm.setProvider('claude');
    expect(JSON.parse(fs.readFileSync(path.join(home, 'brain.json'), 'utf8'))).toEqual({ provider: 'claude' });
    expect(llm.chain()[0]).toBe('claude');
    expect(llm.chain()).toContain('gemini');
    expect(llm.provider()).toBe('claude');
    const heard: string[] = [];
    llm.watchBrain((t) => heard.push(`${t.chosen}->${t.using}`));
    llm.setAside('claude', 'limit', Date.now() + 60_000);
    const next = llm.provider();
    expect(next).not.toBe('claude');
    expect(llm.thinking()).toMatchObject({ chosen: 'claude', using: next, why: 'limit' });
    await Promise.resolve();
    expect(heard).toEqual([`claude->${next}`]);
    llm.setProvider('claude');   // picking it again tries it again
    expect(llm.provider()).toBe('claude');
  });

  it('stays with your choice when every brain is used up', () => {
    llm.setProvider('claude');
    for (const p of llm.chain()) llm.setAside(p, 'limit', Date.now() + 60_000);
    expect(llm.provider()).toBe('claude');
    llm.setProvider('claude');
  });

  it("gives the stand-in its own model: 'sonnet' means nothing to Gemini", () => {
    expect(llm.translate('sonnet', 'gemini')).toBe('gemini-flash-latest');
    expect(llm.translate('claude-sonnet-5-5', 'gemini')).toBe('gemini-pro-latest');
    expect(llm.translate('gemini-pro-latest', 'claude-code')).toBe('sonnet');
    expect(llm.translate(undefined, 'codex')).toBeUndefined();
  });

  it('reads when the plan resets from what the CLI said', () => {
    const now = new Date(2026, 11, 20, 13, 0);
    expect(resetAt('Claude AI usage limit reached|1766232000', now)).toBe(1766232000_000);
    expect(new Date(resetAt('5-hour limit reached ∙ resets 3pm', now)!).getHours()).toBe(15);
    const tomorrow = new Date(resetAt("You've hit your limit · resets 9am (Asia/Calcutta)", now)!);
    expect([tomorrow.getDate(), tomorrow.getHours()]).toEqual([21, 9]);
    expect(resetAt('something broke', now)).toBeUndefined();
  });

  it('knows a used-up plan in each CLI', () => {
    expect(classify('claude-code', 1, '5-hour limit reached ∙ resets 3pm').kind).toBe('limit');
    expect(classify('claude-code', 1, "You've hit your limit · resets 3pm").kind).toBe('limit');
    expect(classify('gemini-cli', 1, 'RESOURCE_EXHAUSTED: Quota exceeded').kind).toBe('limit');
    expect(classify('codex', 1, 'ERROR: You have run out of usage').kind).toBe('limit');
    expect(classify('codex', 1, 'ERROR: stream disconnected').kind).toBe('other');
  });
});
