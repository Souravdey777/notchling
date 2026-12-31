import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { env } from '@huggingface/transformers';
import { loadModel } from '../server/model-cache';

const was = env.cacheDir, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-models-'));
const file = path.join(dir, 'someone/ear/onnx/model.onnx'), other = path.join(dir, 'someone/voice/model.onnx');
beforeEach(() => {
  env.cacheDir = dir;
  for (const f of [file, other]) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'half'); }
});
afterAll(() => { env.cacheDir = was; fs.rmSync(dir, { recursive: true }); });

it('fetches a damaged model again, once, and leaves the others', async () => {
  const load = vi.fn(async () => { if (fs.existsSync(file)) throw new Error('Load model from model.onnx failed:Protobuf parsing failed.'); return 'ear'; });
  expect(await loadModel('someone/ear', load)).toBe('ear');
  expect(load).toHaveBeenCalledTimes(2);
  expect(fs.existsSync(other)).toBe(true);
  const bad = vi.fn(async () => { throw new Error('Protobuf parsing failed.'); });
  await expect(loadModel('someone/voice', bad)).rejects.toThrow('Protobuf');
  expect(bad).toHaveBeenCalledTimes(2);
});

it('keeps the copy when something else went wrong', async () => {
  for (const why of ['fetch failed', 'Load model from model.onnx failed:bad allocation']) {
    await expect(loadModel('someone/ear', async () => { throw new Error(why); })).rejects.toThrow(why);
    expect(fs.existsSync(file)).toBe(true);
  }
});
