// Has the speaker finished? Smart Turn v3 (pipecat-ai/smart-turn, BSD-2): a Whisper-tiny encoder with a classifier
// that hears from the words AND the voice (falling pitch, a trailing "and…") whether a turn is complete, ~65 ms on a
// CPU, 8.7 MB. The page asks after every 200 ms pause: complete -> he answers right away; not -> he waits up to 3 s,
// so "open my notes… and play some music" isn't cut in half at the pause. The same pause starts transcribing (index.ts),
// so the words are ready the moment the turn ends. Everything stays on this computer.
//
// Preprocessing exactly as the reference (smart-turn's inference.py / audio_utils.py): the last 8 s at 16 kHz,
// zero-padded at the START when shorter; zero-mean unit-variance normalised (WhisperFeatureExtractor do_normalize);
// an 80 x 800 log-mel; one input "input_features" float32 [1, 80, 800]; the output is already a probability.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WhisperFeatureExtractor } from '@huggingface/transformers';
import * as ort from 'onnxruntime-node';

const NAME = 'smart-turn-v3.2-cpu.onnx';
const SOURCE = `https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/main/${NAME}`;
const RATE = 16_000, SECONDS = 8, SAMPLES = RATE * SECONDS;
const HOME = process.env.BOB_HOME ?? path.join(os.homedir(), '.bob');
/** Shipped inside the app by the installers; else fetched once into ~/.bob/models. */
const PLACES = [process.env.BOB_TURN_MODEL, path.join(import.meta.dirname, '../models', NAME), path.join(HOME, 'models', NAME)].filter(Boolean) as string[];

let session: Promise<ort.InferenceSession | undefined> | undefined;
let features: WhisperFeatureExtractor | undefined;
let refetched = false;

async function fetchModel(to: string) {
  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 1_000_000) throw new Error('download too small');
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(`${to}.part`, bytes);
  fs.renameSync(`${to}.part`, to);
}

/** Loads the model (once), fetching it the first time. Undefined when it can't: the page then waits on silence alone. */
export function startTurn(): Promise<ort.InferenceSession | undefined> {
  return (session ??= (async () => {
    try {
      let file = PLACES.find((p) => fs.existsSync(p));
      if (!file) { file = PLACES.at(-1)!; await fetchModel(file); }
      const load = (f: string) => ort.InferenceSession.create(f, { intraOpNumThreads: 4, graphOptimizationLevel: 'all' });
      const s = await load(file).catch(async (e) => {   // a damaged copy: a fresh one takes its place, once per run
        if (refetched) throw e;
        refetched = true;
        const own = PLACES.at(-1)!;
        await fetchModel(own);
        return load(own);
      });
      features = new WhisperFeatureExtractor({ feature_size: 80, sampling_rate: RATE, hop_length: 160, chunk_length: SECONDS, n_fft: 400,
        n_samples: SAMPLES, nb_max_frames: SAMPLES / 160, padding_value: 0, return_attention_mask: false });
      console.log(`[bob] turn detection ready (${path.basename(file)})`);
      return s;
    } catch (e) {
      console.error('[bob] turn detection off, ending turns on silence:', e instanceof Error ? e.message : e);
      session = undefined;   // try again next time
      return undefined;
    }
  })());
}

/** The model's input: the last 8 s, padded at the start, normalised. */
export function prepare(samples: Float32Array): Float32Array {
  const out = new Float32Array(SAMPLES);
  const take = samples.subarray(Math.max(0, samples.length - SAMPLES));
  out.set(take, SAMPLES - take.length);
  let mean = 0;
  for (let i = 0; i < SAMPLES; i++) mean += out[i];
  mean /= SAMPLES;
  let v = 0;
  for (let i = 0; i < SAMPLES; i++) v += (out[i] - mean) ** 2;
  const sd = Math.sqrt(v / SAMPLES + 1e-7);
  for (let i = 0; i < SAMPLES; i++) out[i] = (out[i] - mean) / sd;
  return out;
}

/** How likely it is that the speaker has finished (0..1), from this turn's audio so far (16 kHz mono). Undefined when
 *  the model isn't available. */
export async function turnDone(samples: Float32Array): Promise<number | undefined> {
  const s = await startTurn();
  if (!s || !features) return undefined;
  const { input_features } = await features(prepare(samples)) as { input_features: { data: Float32Array; dims: number[] } };
  const input = new ort.Tensor('float32', input_features.data, input_features.dims);
  const out = await s.run({ [s.inputNames[0]]: input });
  return Number((out[s.outputNames[0]].data as Float32Array)[0]);
}
