// Listening on Windows and Linux, with nothing to install: Whisper through transformers.js (the same library that
// speaks for him in kokoro.ts), on this computer's CPU. The model is fetched once (~100 MB for base.en) into the
// transformers.js cache, then everything stays local: audio never leaves the machine.
// config.json "whisper": "tiny" | "base" | "small" (default base); with "language": "en" the English-only model.
import fs from 'node:fs';
import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { loadModel } from './model-cache.ts';

const settings: { language?: string; whisper?: string } = JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const want = process.env.BOB_WHISPER_SIZE ?? settings.whisper ?? '';
const SIZE = /^(tiny|base|small)$/.test(want) ? want : 'base';
// With a vocabulary prompt (below) the base model spells your app names right; "small" hears better still, ~2.5x slower.
const ENGLISH = (settings.language ?? 'en') === 'en';
export const MODEL = `onnx-community/whisper-${SIZE}${ENGLISH ? '.en' : ''}`;

let asr: Promise<AutomaticSpeechRecognitionPipeline> | undefined;

/** Starts loading the model (once): the first dictation then doesn't wait for the download. */
export function startWhisper() {
  if (asr) return asr;
  // Cast: pipeline()'s overloads are a union too large for tsc.
  const load = pipeline as unknown as (task: string, model: string, options: object) => Promise<AutomaticSpeechRecognitionPipeline>;
  asr = loadModel(MODEL, () => load('automatic-speech-recognition', MODEL, {
    device: 'cpu',
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' },   // a full-precision ear, a small fast decoder
  }));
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

const clean = (text: string) => text.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

type Tok = { encode(t: string, o?: object): number[]; decode(ids: number[], o?: object): string; model: { tokens_to_ids: Map<string, number> } };
type Asr = AutomaticSpeechRecognitionPipeline & { processor: (s: Float32Array) => Promise<{ input_features: unknown }>; tokenizer: Tok;
  model: { generate(o: object): Promise<{ tolist(): bigint[][] }> } };

/** What was said in the WAV, as one line. Silence and noise markers ("[BLANK_AUDIO]", "(wind)") come back as ''.
 *  prompt: words it should expect (your app names): Whisper's "previous text", which is how it is told how names are
 *  spelled, so "open Brave" stops coming back as "open rave" or "open room". */
export async function transcribeLocal(wav: Buffer, prompt = ''): Promise<string> {
  const samples = wavSamples(wav);
  if (samples.length < 16000 * 0.3) return '';
  const run = await startWhisper() as Asr;
  if (prompt && ENGLISH && samples.length <= 16000 * 29) {   // one 30 s window: past that the pipeline chunks it
    try {
      const tok = run.tokenizer, id = (t: string) => tok.model.tokens_to_ids.get(t);
      const [prev, sot, nots] = [id('<|startofprev|>'), id('<|startoftranscript|>'), id('<|notimestamps|>')];
      if (prev !== undefined && sot !== undefined && nots !== undefined) {
        const words = tok.encode(' ' + prompt.trim(), { add_special_tokens: false }).slice(-150);   // Whisper reads up to 223
        const init = [prev, ...words, sot, nots];
        const { input_features } = await run.processor(samples);
        const out = await run.model.generate({ inputs: input_features, decoder_input_ids: init, max_new_tokens: 200 });
        const ids = out.tolist()[0].map(Number).slice(init.length);
        return clean(tok.decode(ids, { skip_special_tokens: true }));
      }
    } catch (e) { console.error('[bob] whisper with a prompt failed, listening without one:', e instanceof Error ? e.message : e); }
  }
  const long = samples.length > 16000 * 29 ? { chunk_length_s: 30, stride_length_s: 5 } : {};   // past one window: in pieces
  const out = await run(samples, ENGLISH ? long : { ...long, task: 'transcribe', ...(settings.language && settings.language !== 'auto' ? { language: settings.language } : {}) });
  return clean((Array.isArray(out) ? out[0] : out).text ?? '');
}
