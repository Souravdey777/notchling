// Bob's own voice, shipped with the app: Kokoro-82M (Apache 2.0), run on this Mac's CPU. No account, no
// download for the user (the model sits in node_modules, fetched once by `npm run package`). Loads in ~8 s
// the first time a reply is spoken; until then /speak says no and the page uses the macOS voice.
// config.json "kokoro": { voice, pitch, speed } shapes him. Default: Puck, a little higher and slower, so he
// sounds small and friendly. pitch plays the audio slightly faster (1 = as made).
// The model runs in kokoro-voice.ts, a process of its own, so Bob keeps answering while a sentence is made.
import { fork, type ChildProcess } from 'node:child_process';

let child: ChildProcess | undefined, ready = false, seq = 0;
const waiting = new Map<number, { resolve: (wav: Buffer) => void; reject: (e: Error) => void }>();

/** Starts loading the model (once; again if it stopped). */
export function startKokoro() {
  if (child) return;
  const c = child = fork(new URL('./kokoro-voice.ts', import.meta.url), { serialization: 'advanced' });
  c.on('message', (m: { ready?: true; id: number; wav?: Uint8Array; error?: string }) => {
    if (m.ready) { ready = true; return; }
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.wav) w?.resolve(Buffer.from(m.wav));
    else w?.reject(new Error(m.error));
  });
  const gone = (why: string) => {
    if (child !== c) return;
    child = undefined;
    ready = false;
    console.error('[bob] the voice stopped:', why);
    for (const w of waiting.values()) w.reject(new Error('the voice stopped'));
    waiting.clear();
  };
  c.on('error', (e) => gone(e.message));
  c.on('exit', (code, signal) => gone(String(signal ?? code)));
}

export const kokoroReady = () => ready;

/** One sentence as WAV bytes, made one at a time in the order asked. */
export function speakKokoro(text: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (!child || !ready) return reject(new Error('the voice is not ready'));
    waiting.set(++seq, { resolve, reject });
    child.send({ id: seq, text });
  });
}
