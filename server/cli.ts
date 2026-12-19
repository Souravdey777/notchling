// Thinking through a subscription instead of an API key: Bob runs the coding CLI you're already signed in to
// (Claude Code, Codex, Gemini CLI or OpenCode) for one answer at a time and reads its reply. None of them
// expose function calling to a script, so tools are described in the prompt and the model answers with a
// JSON object of calls, which complete() in llm.ts turns back into the same Reply the API path gives.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WIN = process.platform === 'win32';

/** Windows: the claude.exe to run. A bare "claude" only finds a real .exe on PATH (npm's claude.cmd shim can't be
 *  spawned without a shell), so look where Claude Code installs itself, then in the newest VS Code extension. */
export function claudeExe(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  if (!WIN) return 'claude';
  if (env.BOB_CLAUDE_PATH) return env.BOB_CLAUDE_PATH;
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

export type Cli = 'claude-code' | 'codex' | 'gemini-cli' | 'opencode';
export const CLIS: Cli[] = ['claude-code', 'codex', 'gemini-cli', 'opencode'];
export const isCli = (p: string): p is Cli => (CLIS as string[]).includes(p);

export const COMMAND: Record<Cli, string> = { 'claude-code': 'claude', codex: 'codex', 'gemini-cli': 'gemini', opencode: 'opencode' };
/** What to run once in a terminal when the CLI isn't signed in. */
export const SIGN_IN: Record<Cli, string> = { 'claude-code': 'claude', codex: 'codex login', 'gemini-cli': 'gemini', opencode: 'opencode auth login' };
/** Gemini CLI has no documented way to pass a picture to a one-shot prompt. */
export const SEES: Record<Cli, boolean> = { 'claude-code': true, codex: true, 'gemini-cli': false, opencode: true };

/** A prompt as text and pictures, in order. Pictures are base64 JPEG or PNG. */
export type Piece = { text: string } | { image: string; mediaType: string };

export interface Call { cmd: string; args: string[]; stdin?: string; outFile?: string }

/** The command line for one answer. dir: an empty folder of Bob's, for pictures and the reply file. */
export function buildCall(cli: Cli, req: { model?: string; system: string; pieces: Piece[]; dir: string }): Call {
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
      fs.writeFileSync(systemFile, req.system);
      return {
        cmd: claudeExe(),
        args: ['-p', ...model, '--system-prompt-file', systemFile, '--tools', '', '--settings', '{"disableAllHooks":true}', '--strict-mcp-config',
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

/** What went wrong, from the exit and whatever it printed. */
export function classify(cli: Cli, code: number | null, output: string): CliError {
  const o = output.toLowerCase();
  if (/usage limit|rate.?limit|quota|too many requests|429/.test(o)) return new CliError(o.slice(0, 300), 'limit');
  if (/log ?in|sign ?in|not (logged|signed)|authenticat|unauthori[sz]ed|\b401\b|credentials/.test(o)) return new CliError(o.slice(0, 300), 'signin');
  return new CliError(`${COMMAND[cli]} exited ${code}: ${output.slice(-300)}`, 'other');
}

/** One answer from the CLI, as text. Throws CliError. */
export async function ask(cli: Cli, req: { model?: string; system: string; pieces: Piece[]; signal?: AbortSignal; timeoutMs?: number }): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-cli-'));
  try {
    const call = buildCall(cli, { ...req, dir });
    // Claude Code prefers an API key when it sees one; this is the subscription path, so it doesn't get one.
    const env = { ...process.env };
    if (cli === 'claude-code') { delete env.ANTHROPIC_API_KEY; delete env.CLAUDECODE; }   // CLAUDECODE: Bob may start from inside a session
    const { code, stdout, stderr } = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(call.cmd, call.args, { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'], signal: req.signal, timeout: req.timeoutMs ?? 120_000 });
      let stdout = '', stderr = '';
      child.stdout.on('data', (d) => { stdout += d; });
      child.stderr.on('data', (d) => { stderr += d; });
      child.on('error', (e: NodeJS.ErrnoException) => reject(e.code === 'ENOENT' ? new CliError(`${call.cmd} not found`, 'missing') : e));
      child.on('close', (code) => resolve({ code, stdout, stderr }));
      child.stdin.on('error', () => { /* it exited before reading: the exit says why */ });
      child.stdin.end(call.stdin ?? '');
    });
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
