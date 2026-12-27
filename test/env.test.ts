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

it('saves a pasted key on its own line, privately, and leaves the rest alone', () => {
  const key = `sk-ant-api03-${'a$&b'.replace(/\W/g, '_').repeat(8)}`;
  fs.chmodSync(file, 0o644);
  write('# mine\nANTHROPIC_API_KEY=\nBOB_TEST_KEY=g-1');
  mod.saveKey('ANTHROPIC_API_KEY', key, file);
  mod.saveKey('GEMINI_API_KEY', 'AIza-x', file);
  expect(fs.readFileSync(file, 'utf8')).toBe(`# mine\nANTHROPIC_API_KEY=${key}\nBOB_TEST_KEY=g-1\nGEMINI_API_KEY=AIza-x\n`);
  expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  expect(mod.env('ANTHROPIC_API_KEY')).toBe(key);   // works at once
});

it('knows whose key it is, and turns the wrong kinds away', () => {
  expect(mod.keyName(`sk-ant-api03-${'x'.repeat(40)}`)).toBe('ANTHROPIC_API_KEY');
  expect(mod.keyName(`AIza${'x'.repeat(35)}`)).toBe('GEMINI_API_KEY');
  // A Claude plan's token, an OpenAI key, and a line smuggled in after the key.
  for (const k of [`sk-ant-oat01-${'x'.repeat(40)}`, `sk-proj-${'x'.repeat(40)}`, `sk-ant-api03-${'x'.repeat(40)}\nBOB_HOME=/tmp`, '']) expect(mod.keyName(k), k).toBeUndefined();
});
