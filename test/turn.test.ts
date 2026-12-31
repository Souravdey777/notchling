import { describe, expect, it } from 'vitest';
import { prepare } from '../server/turn';

describe('turn detection input', () => {
  it('keeps the last 8 s, pads short audio at the start, and normalises it', () => {
    const short = new Float32Array(16000).fill(0.5);
    const x = prepare(short);
    expect(x.length).toBe(128000);
    expect(x[0]).toBeCloseTo(x[100000], 5);          // the padding at the start is all one value
    expect(x[127999]).toBeGreaterThan(x[0]);         // the audio sits at the end
    const mean = x.reduce((a, v) => a + v, 0) / x.length;
    expect(Math.abs(mean)).toBeLessThan(1e-4);
    const long = new Float32Array(200000);
    long[200000 - 1] = 1;                            // the newest sample survives, the oldest are dropped
    expect(prepare(long)[127999]).toBeGreaterThan(10);
  });
});
