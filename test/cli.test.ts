import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildCall, claudeExe, classify, firstObject, readReply, winCommand } from '../server/cli.ts';
import { asTools, complete, models, setProvider } from '../server/llm.ts';

const PNG = Buffer.from('fake picture').toString('base64');
const pieces = [{ text: 'Look:' }, { image: PNG, mediaType: 'image/png' }];
/** The CLI's own arguments: on Windows an npm-installed one is started as `node script.js …`. */
const from = (args: string[], first: string) => args.slice(args.indexOf(first));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bob-cli-test-'));

describe('command lines', () => {
  it('Claude Code: no tools, hooks or MCP, the picture inline', () => {
    const c = buildCall('claude-code', { model: 'haiku', system: 'sys', pieces, dir: tmp() });
    expect(c.cmd).toBe(claudeExe());
    expect(c.args).toEqual(expect.arrayContaining(['-p', '--tools', '', '--strict-mcp-config', '--no-session-persistence']));
    expect(c.args[c.args.indexOf('--input-format') + 1]).toBe('stream-json');
    expect(c.args[c.args.indexOf('--output-format') + 1]).toBe('stream-json');
    expect(c.args[c.args.indexOf('--settings') + 1]).toBe('{"disableAllHooks":true}');
    if (process.platform === 'win32') expect(fs.readFileSync(c.args[c.args.indexOf('--system-prompt-file') + 1], 'utf8')).toBe('sys');   // a file: Windows' command-line cap
    else expect(c.args[c.args.indexOf('--system-prompt') + 1]).toBe('sys');
    expect(JSON.parse(c.stdin!).message.content[1]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } });
  });

  it('Codex: read-only, the picture as a file, the reply from its last-message file', () => {
    const dir = tmp();
    const c = buildCall('codex', { system: 'sys', pieces, dir });
    expect(from(c.args, 'exec').slice(0, 5)).toEqual(['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only']);
    const image = c.args[c.args.indexOf('--image') + 1];
    expect(fs.readFileSync(image, 'utf8')).toBe('fake picture');
    expect(c.args).not.toContain('--model');
    expect(c.stdin).toContain('Picture 1 is attached');
    fs.writeFileSync(c.outFile!, ' Hello. \n');
    expect(readReply('codex', 'noise', c.outFile)).toBe('Hello.');
  });

  it('Gemini CLI: says the picture is missing instead of sending it', () => {
    const dir = tmp();
    const c = buildCall('gemini-cli', { model: 'flash', system: 'sys', pieces, dir });
    expect(from(c.args, '--model').slice(0, 4)).toEqual(['--model', 'flash', '--output-format', 'json']);
    expect(c.args.at(-1)).toContain('cannot see pictures');
    expect(fs.readdirSync(dir)).toEqual([]);
    expect(readReply('gemini-cli', JSON.stringify({ response: 'Hi.', stats: {} }))).toBe('Hi.');
  });

  it('OpenCode: the plan agent, the picture as a file, text events joined', () => {
    const c = buildCall('opencode', { system: 'sys', pieces, dir: tmp() });
    expect(from(c.args, 'run').slice(0, 3)).toEqual(['run', '--agent', 'plan']);
    expect(c.args).toContain('--file');
    const out = [{ type: 'step_start' }, { type: 'text', part: { text: 'Hel' } }, { type: 'text', part: { text: 'lo.' } }].map((l) => JSON.stringify(l)).join('\n');
    expect(readReply('opencode', out)).toBe('Hello.');
  });

  it('reads Claude Code errors as errors', () => {
    const out = JSON.stringify({ type: 'result', is_error: true, result: 'Not logged in · Please run /login' });
    expect(() => readReply('claude-code', out)).toThrow(/Not logged in/);
  });
});

describe.runIf(process.platform === 'win32')('claude.exe on Windows', () => {
  it('takes BOB_CLAUDE_PATH, then PATH, then the newest VS Code extension', () => {
    const home = tmp();
    expect(claudeExe({ BOB_CLAUDE_PATH: 'C:\\x\\claude.exe' }, home)).toBe('C:\\x\\claude.exe');
    expect(claudeExe({ PATH: '' }, home)).toBe('claude');
    const ext = (v: string) => {
      const dir = path.join(home, '.vscode', 'extensions', `anthropic.claude-code-${v}-win32-x64`, 'resources', 'native-binary');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'claude.exe'), '');
      return path.join(dir, 'claude.exe');
    };
    ext('2.1.9');
    const newest = ext('2.1.10');   // by number, not by name
    expect(claudeExe({ PATH: '' }, home)).toBe(newest);
    const onPath = path.join(home, 'bin');
    fs.mkdirSync(onPath);
    fs.writeFileSync(path.join(onPath, 'claude.exe'), '');
    expect(claudeExe({ PATH: onPath }, home)).toBe(path.join(onPath, 'claude.exe'));
  });
});

describe('failures', () => {
  it('tells a usage limit and a missing sign-in apart', () => {
    expect(classify('codex', 1, "ERROR: You've hit your usage limit.").kind).toBe('limit');
    expect(classify('claude-code', 1, 'Not logged in · Please run /login').kind).toBe('signin');
    expect(classify('gemini-cli', 1, 'something else').kind).toBe('other');
  });
});

describe('firstObject', () => {
  it('finds the object behind a fence or chatter, braces in strings included', () => {
    expect(firstObject('Sure!\n```json\n{"text": "a } b", "calls": []}\n```')).toEqual({ text: 'a } b', calls: [] });
    expect(firstObject('{broken} then {"ok": true}')).toEqual({ ok: true });
    expect(firstObject('no json here')).toBeUndefined();
  });
});

// The stand-in CLIs are #!/usr/bin/env node scripts, which Windows can't run without a shell: skipped there, so a
// test can never reach the real, signed-in claude.exe instead.
describe.skipIf(process.platform === 'win32')('through complete()', () => {
  const bin = tmp();
  const capture = path.join(bin, 'capture.json');
  const PATH = process.env.PATH;
  const write = (name: string, body: string) => fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env node\n${body}`, { mode: 0o755 });

  beforeAll(() => {
    // A stand-in claude: records what it was given, answers with one tool call.
    write('claude', `
const fs = require('node:fs');
let stdin = ''; process.stdin.on('data', (d) => stdin += d).on('end', () => {
  const mode = process.env.FAKE_MODE;
  if (mode === 'hang') return setTimeout(() => {}, 60_000);
  if (mode === 'signin') { console.log(JSON.stringify({ type: 'result', is_error: true, result: 'Not logged in · Please run /login' })); process.exit(1); }
  if (mode === 'plain') { console.log(JSON.stringify({ type: 'result', is_error: false, result: 'It is {sunny} today.' })); return; }
  if (mode === 'crash') { console.error('segfault'); process.exit(3); }
  if (mode === 'json') { console.log(JSON.stringify({ type: 'result', is_error: false, result: 'Here you go: {"consequential": false, "question": ""} Hope that helps.' })); return; }
  fs.writeFileSync(${JSON.stringify(capture)}, JSON.stringify({ args: process.argv.slice(2), stdin, key: process.env.ANTHROPIC_API_KEY ?? null }));
  const result = 'Sure.\\n{"text": "On it.", "calls": [{"name": "left_click", "input": {"coordinate": [10, 20]}}]}';
  console.log(JSON.stringify({ type: 'system' }));
  console.log(JSON.stringify({ type: 'result', is_error: false, result }));
});`);
    write('codex', `process.stdin.resume(); process.stdin.on('end', () => { console.error("ERROR: You've hit your usage limit."); process.exit(1); });`);
    process.env.PATH = `${bin}:${PATH}`;
  });
  afterEach(() => { setProvider('claude'); delete process.env.ANTHROPIC_API_KEY; delete process.env.FAKE_MODE; });

  it('turns a subscription reply into tool calls, without passing on an API key', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-should-not-be-used';
    expect(setProvider('claude-code')).toBe('claude-code');
    const fast = process.platform === 'darwin' ? 'haiku' : 'sonnet';
    expect(models()).toEqual({ fast, strong: 'sonnet' });
    const tools = asTools([{ name: 'left_click', description: 'Click', input_schema: { type: 'object', properties: {} } }]);
    const r = await complete({ system: 'You are Bob.', messages: [{ role: 'user', content: [{ type: 'text', text: 'click it' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG}` } }] }], tools });
    expect(r.text).toBe('On it.');
    expect(r.calls).toEqual([{ id: 'call0', name: 'left_click', input: { coordinate: [10, 20] } }]);
    expect(r.message).toMatchObject({ role: 'assistant', tool_calls: [{ function: { name: 'left_click', arguments: '{"coordinate":[10,20]}' } }] });
    const seen = JSON.parse(fs.readFileSync(capture, 'utf8'));
    expect(seen.key).toBeNull();
    expect(seen.args[seen.args.indexOf('--model') + 1]).toBe(fast);
    expect(seen.args[seen.args.indexOf('--system-prompt') + 1]).toMatch(/^You are Bob\.\n\nYou can use these tools[\s\S]*left_click/);
    expect(JSON.parse(seen.stdin).message.content.some((b: { type: string }) => b.type === 'image')).toBe(true);
  });

  it('feeds earlier calls and their results back as text', async () => {
    setProvider('claude-code');
    await complete({ system: 's', messages: [
      { role: 'user', content: 'click it' },
      { role: 'assistant', content: 'On it.', tool_calls: [{ id: 'call0', type: 'function', function: { name: 'left_click', arguments: '{"coordinate":[1,2]}' } }] },
      { role: 'tool', tool_call_id: 'call0', content: 'Clicked.' },
    ] });
    const text = JSON.parse(JSON.parse(fs.readFileSync(capture, 'utf8')).stdin).message.content.map((b: { text?: string }) => b.text ?? '').join('');
    expect(text).toContain('<user>\nclick it');
    expect(text).toContain('{"text":"On it.","calls":[{"id":"call0","name":"left_click","input":{"coordinate":[1,2]}}]}');
    expect(text).toContain('<tool_result id="call0">\nClicked.');
  });

  it('says what to do when the plan is used up or the CLI is missing', async () => {
    setProvider('codex');
    await expect(complete({ system: '', messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow(/(Codex|ChatGPT) plan has hit its usage limit/);
    setProvider('opencode');
    process.env.PATH = bin;   // no opencode here
    try {
      await expect(complete({ system: '', messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow(/can't find OpenCode/);
    } finally { process.env.PATH = `${bin}:${PATH}`; }
  });

  it('says to sign in, or that something broke, in a sentence', async () => {
    setProvider('claude-code');
    process.env.FAKE_MODE = 'signin';
    await expect(complete({ system: '', messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow('Sign in to Claude Code first: run "claude" once in a terminal.');
    process.env.FAKE_MODE = 'crash';
    await expect(complete({ system: '', messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow('Something broke in Claude Code. The server log has details.');
  });

  it('gives back a bare JSON object when asked for one', async () => {
    setProvider('claude-code');
    process.env.FAKE_MODE = 'json';
    const r = await complete({ system: 'Decide.', messages: [{ role: 'user', content: 'press Return' }], json: true });
    expect(JSON.parse(r.text)).toEqual({ consequential: false, question: '' });
    expect(r.calls).toEqual([]);
    expect(r.message).toEqual({ role: 'assistant', content: r.text });
  });

  it('takes a reply that ignored the JSON format as words with no calls', async () => {
    setProvider('claude-code');
    process.env.FAKE_MODE = 'plain';
    const tools = asTools([{ name: 'left_click', description: 'Click', input_schema: { type: 'object', properties: {} } }]);
    const r = await complete({ system: '', messages: [{ role: 'user', content: 'hi' }], tools });
    expect(r).toEqual({ text: 'It is {sunny} today.', calls: [], message: { role: 'assistant', content: 'It is {sunny} today.' } });
  });

  it('stops the CLI when the task is stopped, and says nothing about it', async () => {
    setProvider('claude-code');
    process.env.FAKE_MODE = 'hang';
    const ac = new AbortController();
    const started = Date.now();
    setTimeout(() => ac.abort(new Error('stopped by you')), 200);
    const err = await complete({ system: '', messages: [{ role: 'user', content: 'hi' }], signal: ac.signal }).catch((e) => e);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(err.name === 'AbortError' || /stopped by you/.test(err.message)).toBe(true);
    expect(err.constructor.name).not.toBe('LLMError');
  });
});

describe('subscription CLIs installed by npm on Windows', () => {
  it('runs the script behind an npm .cmd shim with node, and prefers a real .exe', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-npm-'));
    fs.mkdirSync(path.join(dir, 'node_modules', '@google', 'gemini-cli', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules', '@google', 'gemini-cli', 'dist', 'index.js'), '');
    fs.writeFileSync(path.join(dir, 'gemini.cmd'), '@ECHO off\r\nSETLOCAL\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@google\\gemini-cli\\dist\\index.js" %*\r\n');
    const env = { PATH: dir };
    expect(winCommand('gemini', env)).toEqual({ cmd: 'node', pre: [path.join(dir, 'node_modules', '@google', 'gemini-cli', 'dist', 'index.js')] });
    fs.writeFileSync(path.join(dir, 'codex.exe'), '');
    expect(winCommand('codex', env)).toEqual({ cmd: path.join(dir, 'codex.exe'), pre: [] });
    expect(winCommand('opencode', env)).toBeUndefined();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
