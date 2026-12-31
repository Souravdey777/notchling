import { describe, expect, it } from 'vitest';
import { wavSamples } from '../server/whisper.ts';

/** A WAV in memory: PCM 16-bit or float 32-bit, any rate and channel count. */
function wav(samples: number[], { rate = 16000, channels = 1, float = false } = {}): Buffer {
  const bytes = float ? 4 : 2, data = Buffer.alloc(samples.length * bytes);
  samples.forEach((s, i) => (float ? data.writeFloatLE(s, i * 4) : data.writeInt16LE(Math.round(s * 0x7fff), i * 2)));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(float ? 3 : 1, 20); h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * bytes, 28); h.writeUInt16LE(channels * bytes, 32); h.writeUInt16LE(bytes * 8, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

describe('wavSamples', () => {
  it('reads 16 kHz PCM as it is', () => {
    const out = wavSamples(wav([0, 0.5, -0.5]));
    expect([...out].map((x) => Math.round(x * 100) / 100)).toEqual([0, 0.5, -0.5]);
  });
  it('averages stereo to mono and resamples to 16 kHz (Kokoro speaks float at 24 kHz)', () => {
    expect([...wavSamples(wav([1, 0, 1, 0], { channels: 2 }))].map((x) => Math.round(x * 100) / 100)).toEqual([0.5, 0.5]);
    expect(wavSamples(wav(new Array(24000).fill(0.25), { rate: 24000, float: true }))).toHaveLength(16000);
  });
  it('refuses what is not a WAV', () => {
    expect(() => wavSamples(Buffer.from('not audio at all, really'))).toThrow(/WAV/);
  });
});
