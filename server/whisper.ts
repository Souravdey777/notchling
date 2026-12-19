// Listening on Windows and Linux, with nothing to install: Whisper through transformers.js (the same library that
// speaks for him in kokoro.ts), on this computer's CPU. The model is fetched once (~100 MB for base.en) into the
// transformers.js cache, then everything stays local: audio never leaves the machine.
// config.json "whisper": "tiny" | "base" | "small" (default base); with "language": "en" the English-only model.
import fs from 'node:fs';
import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

const settings: { language?: string; whisper?: string } = JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const SIZE = /^(tiny|base|small)$/.test(settings.whisper ?? '') ? settings.whisper! : 'base';
const ENGLISH = (settings.language ?? 'en') === 'en';
export const MODEL = `onnx-community/whisper-${SIZE}${ENGLISH ? '.en' : ''}`;

let asr: Promise<AutomaticSpeechRecognitionPipeline> | undefined;

/** Starts loading the model (once): the first dictation then doesn't wait for the download. */
export function startWhisper() {
  if (asr) return asr;
  // Cast: pipeline()'s overloads are a union too large for tsc.
  const load = pipeline as unknown as (task: string, model: string, options: object) => Promise<AutomaticSpeechRecognitionPipeline>;
  asr = load('automatic-speech-recognition', MODEL, {
    device: 'cpu',
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' },   // a full-precision ear, a small fast decoder
  });
  asr.then(() => console.log(`[bob] listening with ${MODEL}`),
    (e) => { console.error('[bob] whisper failed to load:', e instanceof Error ? e.message : e); asr = undefined; });
  return asr;
}

/** A WAV file (PCM 16-bit or 32-bit float, any rate, mono or not) -> mono 16 kHz samples in -1..1. */
export function wavSamples(wav: Buffer): Float32Array {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let fmt = 1, channels = 1, rate = 16000, bits = 16, data: Buffer | undefined;
  for (let at = 12; at + 8 <= wav.length;) {
    const id = wav.toString('ascii', at, at + 4), size = wav.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ') { fmt = wav.readUInt16LE(body); channels = wav.readUInt16LE(body + 2); rate = wav.readUInt32LE(body + 4); bits = wav.readUInt16LE(body + 14); }
    if (id === 'data') { data = wav.subarray(body, Math.min(wav.length, body + size)); break; }
    at = body + size + (size % 2);
  }
  if (!data) throw new Error('WAV has no data');
  const step = (bits / 8) * channels, frames = Math.floor(data.length / step);
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const at = i * step + c * (bits / 8);
      sum += fmt === 3 ? data.readFloatLE(at) : bits === 16 ? data.readInt16LE(at) / 0x8000 : bits === 8 ? (data[at] - 128) / 128 : data.readInt32LE(at) / 0x80000000;
    }
    mono[i] = sum / channels;
  }
  if (rate === 16000) return mono;
  const out = new Float32Array(Math.floor(frames * 16000 / rate));   // linear resampling is plenty for speech
  for (let i = 0; i < out.length; i++) {
    const x = i * rate / 16000, j = Math.floor(x), f = x - j;
    out[i] = (mono[j] ?? 0) * (1 - f) + (mono[j + 1] ?? mono[j] ?? 0) * f;
  }
  return out;
}

/** What was said in the WAV, as one line. Silence and noise markers ("[BLANK_AUDIO]", "(wind)") come back as ''. */
export async function transcribeLocal(wav: Buffer): Promise<string> {
  const samples = wavSamples(wav);
  if (samples.length < 16000 * 0.3) return '';
  const run = await startWhisper();
  const out = await run(samples, ENGLISH ? {} : { task: 'transcribe', ...(settings.language && settings.language !== 'auto' ? { language: settings.language } : {}) });
  const text = (Array.isArray(out) ? out[0] : out).text ?? '';
  return text.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}
