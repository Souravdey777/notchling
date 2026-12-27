// The voice itself, in a process of its own (started by kokoro.ts): making a sentence keeps a processor busy for
// seconds, and inside the server that stopped everything else Bob does.
import fs from 'node:fs';
import { env } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const { kokoro: voice = {} }: { kokoro?: { voice?: string; pitch?: number; speed?: number } } =
  JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const VOICE = voice.voice ?? 'am_puck', PITCH = voice.pitch ?? 1.12, SPEED = voice.speed ?? 0.92;

process.on('disconnect', () => process.kill(process.pid, 'SIGKILL'));   // Bob quit. Not exit(): onnxruntime can crash on the way out

// Offline when the bundled copy is there.
if (fs.existsSync(`${env.cacheDir}/${MODEL}/onnx/model_quantized.onnx`)) env.allowRemoteModels = false;
const tts = await KokoroTTS.from_pretrained(MODEL, { dtype: 'q8', device: 'cpu' });

let queue: Promise<unknown> = Promise.resolve();   // one sentence at a time, in the order asked
process.on('message', ({ id, text }: { id: number; text: string }) => {
  queue = queue.then(async () => {
    const audio = await tts.generate(text, { voice: VOICE as 'am_puck', speed: SPEED });
    const wav = Buffer.from(audio.toWav());   // 32-bit float, mono: header rate and bytes/s at 24 and 28
    wav.writeUInt32LE(Math.round(audio.sampling_rate * PITCH), 24);
    wav.writeUInt32LE(Math.round(audio.sampling_rate * PITCH) * 4, 28);
    process.send!({ id, wav });
  }).catch((e) => process.send!({ id, error: e instanceof Error ? e.message : String(e) }));
});
process.send!({ ready: true });
