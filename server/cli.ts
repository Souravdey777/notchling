// Thinking through a subscription instead of an API key: Bob runs the coding CLI you're already signed in to
// (Claude Code, Codex, Gemini CLI or OpenCode) for one answer at a time and reads its reply. None of them
// expose function calling to a script, so tools are described in the prompt and the model answers with a
// JSON object of calls, which complete() in llm.ts turns back into the same Reply the API path gives.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';

/** Linux: claude on PATH, else where its installer, npm or the VS Code extension put it (an app started from the
 *  dock gets a bare PATH, without ~/.local/bin or nvm's). */
export function linuxClaude(env: NodeJS.ProcessEnv, home: string): string {
  for (const dir of (env.PATH ?? '').split(path.delimiter)) if (dir && fs.existsSync(path.join(dir, 'claude'))) return path.join(dir, 'claude');
  const nvm = path.join(home, '.nvm', 'versions', 'node');
  let nodes: string[] = [];
  try { nodes = fs.readdirSync(nvm).sort().reverse().map((v) => path.join(nvm, v, 'bin', 'claude')); } catch { /* no nvm */ }
  for (const p of [path.join(home, '.local', 'bin', 'claude'), path.join(home, '.claude', 'local', 'claude'), path.join(home, '.npm-global', 'bin', 'claude'), ...nodes, '/usr/local/bin/claude', '/usr/bin/claude', '/snap/bin/claude']) if (fs.existsSync(p)) return p;
  for (const root of ['.vscode', '.vscode-insiders', '.cursor', '.windsurf'].map((d) => path.join(home, d, 'extensions'))) {
    let dirs: string[] = [];
    try { dirs = fs.readdirSync(root).filter((d) => d.startsWith('anthropic.claude-code-')).sort().reverse(); } catch { continue; }
    for (const d of dirs) { const p = path.join(root, d, 'resources', 'native-binary', 'claude'); if (fs.existsSync(p)) return p; }
  }
  return 'claude';
}

/** Windows: the claude.exe to run. A bare "claude" only finds a real .exe on PATH (npm's claude.cmd shim can't be
 *  spawned without a shell), so look where Claude Code installs itself, then in the newest VS Code extension. */
export function claudeExe(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  if (env.BOB_CLAUDE_PATH) return env.BOB_CLAUDE_PATH;
  if (process.platform === 'linux') return linuxClaude(env, home);
  if (!WIN) return 'claude';
  for (const dir of (env.PATH ?? env.Path ?? '').split(path.delimiter)) {
    if (dir && fs.existsSync(path.join(dir, 'claude.exe'))) return path.join(dir, 'claude.exe');
  }
  for (const p of [path.join(home, '.local', 'bin', 'claude.exe'), path.join(home, '.claude', 'local', 'claude.exe')]) if (fs.existsSync(p)) return p;
  for (const root of ['.vscode', '.vscode-insiders', '.cursor', '.windsurf'].map((d) => path.join(home, d, 'extensions'))) {
    let dirs: string[] = [];
    try { dirs = fs.readdirSync(root).filter((d) => d.startsWith('anthropic.claude-code-')); } catch { continue; }
    const ver = (d: string) => (/-(\d+)\.(\d+)\.(\d+)/.exec(d) ?? []).slice(1).map(Number);
    dirs.sort((a, b) => { const [x, y] = [ver(a), ver(b)]; for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0); return 0; });
    for (const d of dirs) { const p = path.join(root, d, 'resources', 'native-binary', 'claude.exe'); if (fs.existsSync(p)) return p; }
  }
  return 'claude';
}

/** Windows: how to run an npm-installed CLI (codex, gemini, opencode). npm makes a .cmd shim, which can't be spawned
 *  without a shell (and a shell would mangle the prompt), so run the script it points at with node instead.
 *  A real .exe on PATH wins. Undefined: not installed. */
export function winCommand(name: string, env: NodeJS.ProcessEnv = process.env): { cmd: string; pre: string[] } | undefined {
  const dirs = [...(env.PATH ?? env.Path ?? '').split(path.delimiter), env.APPDATA && path.join(env.APPDATA, 'npm')].filter(Boolean) as string[];
  for (const dir of dirs) {
    const exe = path.join(dir, `${name}.exe`);
    if (fs.existsSync(exe)) return { cmd: exe, pre: [] };
    const shim = path.join(dir, `${name}.cmd`);
    if (!fs.existsSync(shim)) continue;
    const text = fs.readFileSync(shim, 'utf8');
    const js = /"%~?dp0%?\\([^"]+?\.(?:c|m)?js)"/i.exec(text)?.[1];
    if (js) {
      const script = path.join(dir, js);
      const node = fs.existsSync(path.join(dir, 'node.exe')) ? path.join(dir, 'node.exe') : 'node';
      if (fs.existsSync(script)) return { cmd: node, pre: [script] };
    }
    const bin = /"%~?dp0%?\\([^"]+?\.exe)"/i.exec(text)?.[1];   // a shim around a native binary
    if (bin && fs.existsSync(path.join(dir, bin))) return { cmd: path.join(dir, bin), pre: [] };
  }
  return undefined;
}

export type Cli = 'claude-code' | 'codex' | 'gemini-cli' | 'opencode';
export const CLIS: Cli[] = ['claude-code', 'codex', 'gemini-cli', 'opencode'];
export const isCli = (p: string): p is Cli => (CLIS as string[]).includes(p);

export const COMMAND: Record<Cli, string> = { 'claude-code': 'claude', codex: 'codex', 'gemini-cli': 'gemini', opencode: 'opencode' };
/** What to run once in a terminal when the CLI isn't signed in. */
export const SIGN_IN: Record<Cli, string> = { 'claude-code': 'claude', codex: 'codex login', 'gemini-cli': 'gemini', opencode: 'opencode auth login' };
/** How to get it, for when it isn't installed. */
export const INSTALL: Record<Cli, string> = {
  'claude-code': 'install Claude Code (claude.ai/download), then run "claude" once to sign in',
  codex: 'run "npm i -g @openai/codex", then "codex login" to sign in with ChatGPT',
  'gemini-cli': 'run "npm i -g @google/gemini-cli", then "gemini" once to sign in with Google',
  opencode: 'run "npm i -g opencode-ai", then "opencode auth login"',
};
/** Gemini CLI has no documented way to pass a picture to a one-shot prompt. */
export const SEES: Record<Cli, boolean> = { 'claude-code': true, codex: true, 'gemini-cli': false, opencode: true };

/** A prompt as text and pictures, in order. Pictures are base64 JPEG or PNG. */
export type Piece = { text: string } | { image: string; mediaType: string };

export interface Call { cmd: string; args: string[]; stdin?: string; outFile?: string }

/** The command line for one answer. dir: an empty folder of Bob's, for pictures and the reply file. */
export type Effort = 'low' | 'medium' | 'high';
export function buildCall(cli: Cli, req: { model?: string; system: string; pieces: Piece[]; dir: string; effort?: Effort }): Call {
  const call = buildCallFor(cli, req);
  if (WIN && cli !== 'claude-code') {
    const w = winCommand(call.cmd);
    if (w) return { ...call, cmd: w.cmd, args: [...w.pre, ...call.args] };
  }
  return call;
}
function buildCallFor(cli: Cli, req: { model?: string; system: string; pieces: Piece[]; dir: string; effort?: Effort }): Call {
  const files: string[] = [];
  let text = '';
  for (const p of req.pieces) {
    if ('text' in p) { text += p.text; continue; }
    if (!SEES[cli]) { text += '\n[A screenshot was taken, but this model cannot see pictures.]\n'; continue; }
    const file = path.join(req.dir, `image${files.length + 1}.${p.mediaType === 'image/png' ? 'png' : 'jpg'}`);
    fs.writeFileSync(file, Buffer.from(p.image, 'base64'));
    files.push(file);
    text += `\n[Picture ${files.length} is attached.]\n`;
  }
  const model = req.model ? ['--model', req.model] : [];
  switch (cli) {
    case 'claude-code': {
      // stream-json carries the pictures inline. No tools, no hooks (Bob's own would see this as a session),
      // no MCP servers, nothing saved: just the model.
      const content = req.pieces.map((p) => ('text' in p ? { type: 'text', text: p.text }
        : { type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.image } }));
      // The system prompt goes in a file: Windows caps a command line at 32,767 characters, and hands' prompt is long.
      const systemFile = path.join(req.dir, 'system.txt');
      if (WIN) fs.writeFileSync(systemFile, req.system);
      return {
        cmd: claudeExe(),
        // --effort: how long it thinks first. Low answers a short request in ~1 s instead of ~3 s.
        args: ['-p', ...model, ...(req.effort && !MAC ? ['--effort', req.effort] : []), ...(WIN ? ['--system-prompt-file', systemFile] : ['--system-prompt', req.system]), '--tools', '', '--settings', '{"disableAllHooks":true}', '--strict-mcp-config',
          '--disable-slash-commands', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
        stdin: JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n',
      };
    }
    case 'codex': {
      const outFile = path.join(req.dir, 'reply.txt');
      return {
        cmd: 'codex',
        args: ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '--color', 'never', '-c', 'model_reasoning_effort="low"',
          ...(req.model ? ['--model', req.model] : []), ...files.flatMap((f) => ['--image', f]), '--output-last-message', outFile, '-'],
        stdin: `${req.system}\n\n${text}`,
        outFile,
      };
    }
    case 'gemini-cli':
      return { cmd: 'gemini', args: [...model, '--output-format', 'json', '--prompt', `${req.system}\n\n${text}`] };
    case 'opencode':
      return { cmd: 'opencode', args: ['run', ...model, '--agent', 'plan', '--format', 'json', ...files.flatMap((f) => ['--file', f]), `${req.system}\n\n${text}`] };
  }
}

/** The model's answer from what the CLI printed. */
export function readReply(cli: Cli, stdout: string, outFile?: string): string {
  if (cli === 'codex') return outFile && fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8').trim() : '';
  if (cli === 'gemini-cli') {
    try { return String((JSON.parse(stdout) as { response?: string }).response ?? '').trim(); } catch { return stdout.trim(); }
  }
  const lines = stdout.split('\n').flatMap((l) => { try { return [JSON.parse(l) as Record<string, any>]; } catch { return []; } });
  if (cli === 'claude-code') {
    const result = lines.find((l) => l.type === 'result');
    if (result?.is_error) throw new Error(String(result.result ?? result.subtype ?? 'error'));
    return String(result?.result ?? '').trim();
  }
  // OpenCode's json events: text parts carry the answer.
  const text = lines.filter((l) => l.type === 'text').map((l) => l.part?.text ?? l.text ?? '').join('');
  return (text || (lines.length ? '' : stdout)).trim();
}

export class CliError extends Error {
  kind: 'missing' | 'signin' | 'limit' | 'other';
  constructor(message: string, kind: CliError['kind']) { super(message); this.kind = kind; }
}

// How each CLI says its plan is used up: Claude Code "Claude AI usage limit reached|1766232000" (older) or
// "5-hour limit reached ∙ resets 3pm" / "You've hit your limit · resets 3pm (Asia/Calcutta)", Codex "You've hit your usage
// limit", Gemini CLI "Quota exceeded" / RESOURCE_EXHAUSTED, OpenCode passing on its provider's 429.
const LIMIT = /usage limit|limit reached|hit your limit|out of (?:extra )?usage|rate.?limit|quota|resource.?exhausted|too many requests|\b429\b/;

/** When a used-up plan works again, from the CLI's message: an epoch after "|", or "resets 3pm" / "resets 15:30"
 *  (the next time it is that o'clock here). Undefined when it doesn't say. */
export function resetAt(message: string, now = new Date()): number | undefined {
  const epoch = /\|(\d{10})\b/.exec(message);
  if (epoch) return Number(epoch[1]) * 1000;
  const m = /resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(message);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0), ampm = m[3]?.toLowerCase();
  if (ampm === 'pm' && h < 12) h += 12;
  if (ampm === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return undefined;
  const at = new Date(now);
  at.setHours(h, min, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** Is this CLI on this computer? (Signed in or not: that shows on first use.) */
export function installed(cli: Cli, env: NodeJS.ProcessEnv = process.env): boolean {
  if (cli === 'claude-code') {
    const exe = claudeExe(env);
    if (exe !== 'claude') return true;
    return onPath(WIN ? 'claude.exe' : 'claude', env);
  }
  if (WIN) return winCommand(COMMAND[cli], env) !== undefined;
  return onPath(COMMAND[cli], env);
}
const onPath = (file: string, env: NodeJS.ProcessEnv) =>
  (env.PATH ?? env.Path ?? '').split(path.delimiter).some((dir) => dir && fs.existsSync(path.join(dir, file)));

/** What went wrong, from the exit and whatever it printed. */
export function classify(cli: Cli, code: number | null, output: string): CliError {
  const o = output.toLowerCase();
  if (LIMIT.test(o)) return new CliError(output.slice(0, 300), 'limit');
  if (/log ?in|sign ?in|not (logged|signed)|authenticat|unauthori[sz]ed|\b401\b|credentials/.test(o)) return new CliError(o.slice(0, 300), 'signin');
  return new CliError(`${COMMAND[cli]} exited ${code}: ${output.slice(-300)}`, 'other');
}

/** One answer from the CLI, as text. Throws CliError. */
type Run = { code: number | null; stdout: string; stderr: string };
/** A started CLI: its stdin still open, its whole output collected until it exits. */
interface Started { child: ChildProcess; dir: string; done: Promise<Run>; cmd: string }

function start(cmd: string, args: string[], dir: string, env: NodeJS.ProcessEnv): Started {
  const child = spawn(cmd, args, { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const done = new Promise<Run>((resolve, reject) => {
    let stdout = '', stderr = '';
    child.stdout!.on('data', (d) => { stdout += d; });
    child.stderr!.on('data', (d) => { stderr += d; });
    child.on('error', (e: NodeJS.ErrnoException) => reject(e.code === 'ENOENT' ? new CliError(`${cmd} not found`, 'missing') : e));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
  done.catch(() => {});
  child.stdin!.on('error', () => { /* it exited before reading: the exit says why */ });
  return { child, dir, done, cmd };
}

// Speed: Claude Code takes 1–3 s to start, more than many answers take. Each answer leaves the next process for
// the same model, effort and system prompt already started, waiting on stdin, so a hands task's next step skips
// that. Still one process per answer: nothing carries over between them. Three at most, each gone after 90 s
// unused, except the chat one (prewarm with keep), which is always ready: ~100 MB, and no usage until asked.
const WARM = !MAC && process.env.BOB_WARM !== '0' && !process.env.VITEST;
type WarmReq = { model?: string; system: string; effort?: Effort };
const warm = new Map<string, { s: Started; timer: NodeJS.Timeout }>();
const slots = new Map<string, string>();   // a kept kind of answer ("chat") -> its key
const kept = { has: (key: string) => [...slots.values()].includes(key) };
const keyOf = (req: WarmReq) => `${req.model ?? ''}\0${req.effort ?? ''}\0${req.system}`;
const drop = (key: string) => {
  const w = warm.get(key);
  if (!w) return;
  warm.delete(key);
  clearTimeout(w.timer);
  w.s.child.kill();
  w.s.done.finally(() => fs.rmSync(w.s.dir, { recursive: true, force: true }));
};
const claudeEnv = () => {
  // Claude Code prefers an API key when it sees one; this is the subscription path, so it doesn't get one.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; delete env.CLAUDECODE;   // CLAUDECODE: Bob may start from inside a session
  return env;
};
function prestart(req: WarmReq) {
  if (!WARM) return;
  const key = keyOf(req);
  if (warm.get(key)?.s.child.exitCode === null) return;
  drop(key);
  while (warm.size >= 3) drop([...warm.keys()].find((k) => !kept.has(k)) ?? warm.keys().next().value!);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-cli-'));
  const call = buildCall('claude-code', { ...req, pieces: [], dir });
  const s = start(call.cmd, call.args, dir, claudeEnv());
  // A kept one is renewed every 10 minutes, so a sign-in refresh or an update to claude.exe is picked up.
  const timer = setTimeout(() => { drop(key); if (kept.has(key)) prestart(req); }, kept.has(key) ? 10 * 60_000 : 90_000);
  timer.unref();
  warm.set(key, { s, timer });
}
/** Starts Claude Code for this kind of answer now, so the first one doesn't wait for it. slot: keep one ready for
 *  it from now on ("chat"); a new prompt for the same slot (an app installed, soul.md edited) replaces the old one. */
export function prewarm(req: WarmReq, slot?: string) {
  if (slot) {
    const old = slots.get(slot), key = keyOf(req);
    slots.set(slot, key);
    if (old && old !== key && !kept.has(old)) drop(old);
  }
  prestart(req);
}
function takeWarm(req: WarmReq): Started | undefined {
  const key = keyOf(req);
  const w = warm.get(key);
  if (!w) return;
  warm.delete(key);
  clearTimeout(w.timer);
  if (w.s.child.exitCode !== null) { fs.rmSync(w.s.dir, { recursive: true, force: true }); return; }
  return w.s;
}

/** One answer from the CLI, as text. Throws CliError. */
export async function ask(cli: Cli, req: { model?: string; system: string; pieces: Piece[]; effort?: Effort; signal?: AbortSignal; timeoutMs?: number }): Promise<string> {
  let started = cli === 'claude-code' ? takeWarm(req) : undefined;
  const dir = started?.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'bob-cli-'));
  try {
    const call = buildCall(cli, { ...req, dir });
    started ??= start(call.cmd, call.args, dir, cli === 'claude-code' ? claudeEnv() : { ...process.env });
    if (cli === 'claude-code') prestart(req);   // the next one starts while this one thinks
    const s = started;
    s.child.stdin!.end(call.stdin ?? '');
    const stop = () => s.child.kill();
    req.signal?.addEventListener('abort', stop);
    const timer = setTimeout(stop, req.timeoutMs ?? 120_000);
    let r: Run;
    try { r = await s.done; } finally { clearTimeout(timer); req.signal?.removeEventListener('abort', stop); }
    const { code, stdout, stderr } = r;
    if (req.signal?.aborted) throw req.signal.reason;
    if (code === null) throw new CliError(`${call.cmd} timed out or was stopped`, 'other');
    let reply = '';
    try { reply = readReply(cli, stdout, call.outFile); } catch (e) { throw classify(cli, code, `${(e as Error).message}\n${stderr}`); }
    if (code !== 0 || !reply) throw classify(cli, code, `${stderr}\n${stdout}`);
    return reply;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });   // screenshots never stay on disk
  }
}

/** The tools as prompt text, and how to call them. */
export function toolPrompt(tools: { name: string; description: string; parameters: object }[]): string {
  return [
    'You can use these tools. Each is a name, what it does, and a JSON Schema for its input:',
    ...tools.map((t) => `- ${t.name}: ${t.description}\n  input: ${JSON.stringify(t.parameters)}`),
    'Reply with only one JSON object, no code fence and nothing before or after it:',
    '{"text": "what you say, or an empty string", "calls": [{"name": "tool name", "input": {...}}]}',
    'Leave "calls" empty when you are done or need no tool. You will get each tool\'s result in the next message.',
  ].join('\n');
}

/** The first JSON object in a reply, fences and chatter around it ignored. */
export function firstObject(reply: string): Record<string, unknown> | undefined {
  const s = reply.replace(/```(?:json)?/g, '');
  for (let start = s.indexOf('{'); start >= 0; start = s.indexOf('{', start + 1)) {
    let depth = 0, inString = false;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (inString) { if (ch === '\\') i++; else if (ch === '"') inString = false; continue; }
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try { const v = JSON.parse(s.slice(start, i + 1)); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* try the next one */ }
        break;
      }
    }
  }
  return undefined;
}
