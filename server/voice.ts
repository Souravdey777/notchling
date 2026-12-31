// Voice, on this Mac. Listening: whisper.cpp (`brew install whisper-cpp`) and a ggml model file; audio never
// leaves the machine, only the transcript goes on to the chat like typed text. Speaking: see the clone below.
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { HOME } from './brain.ts';
import { act, appNames } from './hands.ts';
import { profile } from './profile.ts';
import { transcribeLocal } from './whisper.ts';

const MODELS = path.join(HOME, 'models');

/** BOB_WHISPER_MODEL, else the first ggml-*.bin in ~/.bob/models. */
export function modelPath(): string | undefined {
  if (process.env.BOB_WHISPER_MODEL) return process.env.BOB_WHISPER_MODEL;
  try { return fs.readdirSync(MODELS).filter((f) => /^ggml-.*\.bin$/.test(f)).sort().map((f) => path.join(MODELS, f))[0]; }
  catch { return undefined; }
}

/** Whisper's stdout -> one line of what you said; noise markers like [BLANK_AUDIO] or (wind) become ''. */
export function cleanTranscript(out: string): string {
  return out.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

export class VoiceError extends Error {}

// Whisper spells names it was told about: your apps and words go here ("vocabulary" in config.json adds yours).
// "language" in config.json (e.g. "en") stops it guessing the language on every short clip.
const settings: { language?: string; vocabulary?: string[] } = JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const MAC_VOCAB = ['Bob', 'Claude', 'Claude Code', 'Anthropic', 'Fn key', 'Whisper', 'Wispr Flow', 'GitHub', 'Slack',
  'Photoshop', 'Premiere', 'DaVinci Resolve', 'Figma', 'npm', 'API', ...(settings.vocabulary ?? [])];
const VOCAB = ['Bob', 'Claude', 'Claude Code', 'Anthropic', 'Whisper', 'GitHub', 'Slack', 'Photoshop', 'Premiere', 'DaVinci Resolve',
  'Figma', 'npm', 'API', 'Brave', 'Chrome', 'YouTube', 'WhatsApp', 'Spotify', 'Notion', 'VS Code'];
/** The words to expect: his own, then the apps on this computer, then yours from config.json (the speech model keeps
 *  the end of a long list, so yours are never the ones cut). */
export const hint = () => process.platform === 'darwin' ? `Vocabulary: ${MAC_VOCAB.join(', ')}.` : `Vocabulary: ${[...new Set([profile().name, profile().user, ...VOCAB, ...appNames().slice(0, 80), ...(settings.vocabulary ?? [])].filter(Boolean))].join(', ')}.`;

/** Whisper when a model is installed (the "more accurate" upgrade), else Apple's built-in speech on a Mac, and
 *  Whisper through transformers.js (whisper.ts, nothing to install) on Windows and Linux. */
export async function transcribe(wav: Buffer): Promise<string> {
  const model = modelPath();
  if (!model && process.platform !== 'darwin') {
    try {
      const text = await transcribeLocal(wav, hint());
      return /^\W*vocabulary\b/i.test(text) ? '' : text;   // on silence it can read the hint back
    }
    catch (e) { console.error('[bob] whisper failed:', e); throw new VoiceError("I couldn't listen: my speech model didn't load (it downloads once, about 100 MB)."); }
  }
  const file = path.join(os.tmpdir(), `bob-${crypto.randomUUID()}.wav`);
  fs.writeFileSync(file, wav);
  if (!model) {
    try { return (await act<{ text: string }>('transcribe', { file })).text ?? ''; }
    catch (e) { throw new VoiceError(e instanceof Error ? e.message.replace(/^My hands said: /, '') : String(e)); }
    finally { fs.rm(file, () => {}); }
  }
  // English-only models (*.en.bin) can't auto-detect; the multilingual ones can.
  const lang = /\.en[.-]/.test(path.basename(model)) ? 'en' : settings.language ?? 'auto';
  try {
    const out = await new Promise<string>((resolve, reject) =>
      // ponytail: silence can still come back as "you"; the page only sends audio once it heard speech.
      // whisper's --vad (needs a second model) is the fix if it shows up in practice.
      execFile('whisper-cli', ['-m', model, '-f', file, '-nt', '-np', '-sns', '-l', lang, '--prompt', hint()], { timeout: 30_000 },
        (err, stdout) => (err ? reject(err) : resolve(stdout))));
    const text = cleanTranscript(out);
    return /^\W*vocabulary\b/i.test(text) ? '' : text;   // on silence it can read the hint back
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new VoiceError(process.platform === 'darwin' ? 'whisper-cli not found: brew install whisper-cpp' : 'whisper-cli not found: put it on PATH, or remove the ggml model from ~/.bob/models');
    throw e;
  } finally {
    fs.rm(file, () => {});
  }
}

// Speaking in your own cloned voice, locally (server/tts.py: Chatterbox Turbo on the GPU). Opt-in with
// "voiceClone": "<path to a 10–30 s recording of you>" in config.json, and the Python env in ~/.bob/tts.
// Loading takes ~40 s at startup; until it's ready, or if it dies, /speak says no and the page uses the system voice.
const config: { speak?: boolean; voiceClone?: string } = JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const PYTHON = path.join(HOME, 'tts', 'bin', 'python');
let worker: ReturnType<typeof spawn> | undefined, ready = false, nextId = 0;
const jobs = new Map<number, { resolve: (wav: Buffer) => void; reject: (e: Error) => void }>();

export function startCloneVoice() {
  if (config.speak === false) return;   // text-only replies: don't load the voice model (~2 GB, CPU/GPU)
  const sample = config.voiceClone?.replace(/^~(?=\/)/, os.homedir());
  if (!sample) return;
  if (!fs.existsSync(PYTHON) || !fs.existsSync(sample)) {
    console.warn(`[bob] voice clone off: needs ${PYTHON} and ${sample}`);
    return;
  }
  const started = Date.now();
  const tail: string[] = [];   // last lines of the model's chatter, for when it dies
  worker = spawn(PYTHON, [fileURLToPath(new URL('./tts.py', import.meta.url)), sample], {
    env: { ...process.env, HF_HUB_OFFLINE: '1' }, stdio: ['pipe', 'pipe', 'pipe'],
  });
  worker.stderr!.on('data', (c: Buffer) => { tail.push(...c.toString().split('\n').filter(Boolean)); tail.splice(0, tail.length - 10); });
  readline.createInterface({ input: worker.stdout! }).on('line', (line) => {
    let msg: { ready?: boolean; id?: number; path?: string; error?: string };
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.ready) { ready = true; console.log(`[bob] your voice is ready (${Math.round((Date.now() - started) / 1000)} s)`); return; }
    const job = jobs.get(msg.id!);
    jobs.delete(msg.id!);
    if (!job) return;
    if (!msg.path) return job.reject(new Error(msg.error ?? 'no audio'));
    fs.readFile(msg.path, (err, wav) => { fs.rm(msg.path!, () => {}); err ? job.reject(err) : job.resolve(wav); });
  });
  worker.on('exit', (code) => {
    if (code) console.error(`[bob] voice clone stopped (exit ${code}):\n${tail.join('\n')}`);
    ready = false;
    worker = undefined;
    for (const job of jobs.values()) job.reject(new Error('voice clone stopped'));
    jobs.clear();
  });
}

export const cloneReady = () => ready;

/** One sentence in your voice, as WAV bytes. Sentences are made one at a time, in the order asked. */
export function speakClone(text: string): Promise<Buffer> {
  if (!ready || !worker) return Promise.reject(new VoiceError('voice clone not ready'));
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject });
    worker!.stdin!.write(JSON.stringify({ id, text }) + '\n');
  });
}
