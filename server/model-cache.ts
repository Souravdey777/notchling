// Speech models are fetched once and kept. Closing Bob halfway through leaves half a file, and every later start
// would fail on it: so a damaged copy is thrown away and fetched again, once.
import fs from 'node:fs';
import path from 'node:path';
import { env } from '@huggingface/transformers';

/** What reading a damaged file says. Being offline or out of memory says something else, and keeps the copy. */
const DAMAGED = /^(?!.*(alloc|memory)).*(protobuf|load model from|deserializ|\bJSON\b|external data|corrupt)/is;

/** Runs `load`; when the kept copy of `model` turns out to be damaged, deletes it and runs `load` once more. */
export async function loadModel<T>(model: string, load: () => Promise<T>): Promise<T> {
  try { return await load(); } catch (e) {
    const dir = path.join(env.cacheDir ?? '', model);
    if (!env.cacheDir || !DAMAGED.test(e instanceof Error ? e.message : String(e)) || !fs.existsSync(dir)) throw e;
    console.error(`[bob] ${model} is damaged, fetching it again`);
    fs.rmSync(dir, { recursive: true, force: true });
    env.allowRemoteModels = true;   // off when a copy was there (kokoro.ts)
    return load();
  }
}
