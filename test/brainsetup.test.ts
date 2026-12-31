import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-brainsetup-'));
process.env.BOB_HOME = home;
const s = await import('../server/brainsetup');
const has = (list: string[]) => (c: string) => list.includes(c);

describe.skipIf(process.platform === 'darwin')('choosing how he thinks', () => {
  it('names the plans it found and takes "subscription"', () => {
    expect(s.startBrainSetup(has(['claude-code', 'codex']))).toMatch(/Claude and ChatGPT plans \(found on this PC\)/);
    expect(s.answerBrain('hmm')).toMatch(/subscription.*API key/);
    expect(s.answerBrain('use my subscription', has(['claude-code', 'codex']))).toMatch(/Claude plan, and switch to ChatGPT by myself/);
    expect(s.brainStage()).toBeUndefined();
  });

  it('says how to get a plan when none is installed', () => {
    s.startBrainSetup(has([]));
    expect(s.answerBrain('no key please', has([]))).toMatch(/couldn't find Claude Code/);
  });

  it('takes an API key into ~/.bob/.env, never anywhere else', () => {
    s.startBrainSetup(has([]));
    expect(s.answerBrain('API key')).toMatch(/Paste your API key/);
    expect(s.answerBrain('not a key')).toMatch(/doesn't look like/);
    const key = `sk-ant-api03-${'a'.repeat(40)}`;
    expect(s.answerBrain(`here: ${key}`)).toMatch(/Saved on this computer only/);
    expect(fs.readFileSync(path.join(home, '.env'), 'utf8')).toBe(`ANTHROPIC_API_KEY=${key}\n`);
    expect(process.env.ANTHROPIC_API_KEY).toBe(key);
    s.saveKey({ env: 'ANTHROPIC_API_KEY', value: `${key}b`, provider: 'claude' });   // replaced, not added twice
    expect(fs.readFileSync(path.join(home, '.env'), 'utf8')).toBe(`ANTHROPIC_API_KEY=${key}b\n`);
  });

  it('spots keys in anything typed', () => {
    expect(s.keyIn(`my key is AIza${'B'.repeat(35)}`)?.env).toBe('GEMINI_API_KEY');
    expect(s.keyIn('sk-ant-short')).toBeUndefined();
    expect(s.keyIn('open the skating app')).toBeUndefined();
  });
});
