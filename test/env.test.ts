import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, expect, it } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-env-'));
const file = path.join(home, '.env');
let t = Date.now() / 1000;
// Each write gets its own mtime, so the change is seen however fast the test runs.
const write = (text: string) => { fs.writeFileSync(file, text); fs.utimesSync(file, ++t, ++t); };

process.env.BOB_HOME = home;
process.env.BOB_TEST_SHELL = 'from the shell';
delete process.env.ANTHROPIC_API_KEY;   // the tests own these; the real ones may be set in your shell
delete process.env.BOB_TEST_KEY;
let mod: typeof import('../server/env.ts');
beforeAll(async () => { mod = await import('../server/env.ts'); });

it('reads keys from ~/.bob/.env and skips commented lines', () => {
  write('# ANTHROPIC_API_KEY=sk-commented\nBOB_TEST_KEY=g-1\n');
  mod.loadEnv();
  expect(mod.env('ANTHROPIC_API_KEY')).toBeUndefined();
  expect(mod.env('BOB_TEST_KEY')).toBe('g-1');
});

it('picks up a changed file without a restart, and forgets removed lines', () => {
  write('ANTHROPIC_API_KEY=sk-new\n');
  mod.loadEnv();
  expect(mod.env('ANTHROPIC_API_KEY')).toBe('sk-new');
  expect(mod.env('BOB_TEST_KEY')).toBeUndefined();
});

it('treats a blank value as missing', () => {
  write('ANTHROPIC_API_KEY=\n');
  mod.loadEnv();
  expect(mod.env('ANTHROPIC_API_KEY')).toBeUndefined();
});

it('lets the real environment win over the file', () => {
  write('BOB_TEST_SHELL=from the file\n');
  mod.loadEnv();
  expect(process.env.BOB_TEST_SHELL).toBe('from the shell');
});

it('makes a new Anthropic client only when the key changes', () => {
  write('ANTHROPIC_API_KEY=sk-one\n');
  const a = mod.anthropic();
  expect(a.apiKey).toBe('sk-one');
  expect(mod.anthropic()).toBe(a);
  write('ANTHROPIC_API_KEY=sk-two\n');
  expect(mod.anthropic().apiKey).toBe('sk-two');
});
