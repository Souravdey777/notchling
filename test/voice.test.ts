import { describe, expect, it } from 'vitest';
import { cleanTranscript } from '../server/voice';
import { encodeWav, endpointer, ownVoice } from '../web/voice';

/** Runs frames of the given RMS through a fresh endpointer; returns how many ms in it ended, or -1. */
function endsAt(frames: number[]) {
  const end = endpointer(64);
  const i = frames.findIndex((rms) => end(rms).done);
  return i < 0 ? -1 : (i + 1) * 64;
}
const ms = (n: number, rms: number) => Array<number>(Math.round(n / 64)).fill(rms);

describe('endpointer', () => {
  it('ends about a second after you stop talking', () => {
    const at = endsAt([...ms(500, 0.002), ...ms(1500, 0.08), ...ms(3000, 0.002)]);
    expect(at).toBeGreaterThanOrEqual(2000 + 900);
    expect(at).toBeLessThan(2000 + 1200);
  });

  it('adapts to a noisy room: steady fan noise is not speech, talking over it is', () => {
    const fan = 0.03;  // above the fixed floor, so a fixed threshold would never end
    const at = endsAt([...ms(1000, fan), ...ms(1500, 0.2), ...ms(3000, fan)]);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(2500 + 1200);
  });

  it('hears a short yes over noise while he asks, and only then', () => {
    const fan = 0.03, yes = [...ms(1000, fan), ...ms(192, 0.08), ...ms(1500, fan)];
    const heard = (asking: boolean) => { const end = endpointer(64, () => asking); return yes.some((rms) => { const r = end(rms); return r.spoke && r.done; }); };
    expect(heard(true)).toBe(true);
    expect(heard(false)).toBe(false);
  });

  it('ends when you stop, with music rising and falling behind you', () => {
    const music = (n: number) => Array.from({ length: Math.round(n / 64) }, (_, i) => 0.02 + 0.018 * Math.sin(i / 2));
    const at = endsAt([...music(1000), ...ms(1500, 0.2), ...music(8000)]);
    expect(at).toBeGreaterThan(2500);
    expect(at).toBeLessThan(2500 + 1300);
  });

  it('gives up when you never say anything, and ignores a cough', () => {
    expect(endsAt(ms(7000, 0.002))).toBeGreaterThanOrEqual(6000);
    const cough = endsAt([...ms(500, 0.002), ...ms(128, 0.2), ...ms(7000, 0.002)]);
    expect(cough).toBeGreaterThanOrEqual(6000);   // too short to count: waits for real speech
  });
});

it('knows his own voice from yours when you talk over him', () => {
  const said = 'I am opening Messages now. Say yes when you are ready.';
  expect(ownVoice('opening messages now', said)).toBe(true);
  expect(ownVoice('Yes.', said)).toBe(true);   // could be him: never an Allow
  expect(ownVoice('no wait stop', said)).toBe(false);
  expect(ownVoice('yes', 'I am opening Messages now.')).toBe(false);
});

describe('voice', () => {
  it('cleans whisper output down to what you said', () => {
    expect(cleanTranscript('\n Hey Bob, what am I working on?\n')).toBe('Hey Bob, what am I working on?');
    expect(cleanTranscript(' [BLANK_AUDIO]\n')).toBe('');
    expect(cleanTranscript(' (wind blowing) okay [MUSIC] go')).toBe('okay go');
  });

  it('encodes 16 kHz mono 16-bit WAV', () => {
    const v = new DataView(encodeWav(new Float32Array([0, 1, -1, 2])));
    const tag = (at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => v.getUint8(at + i)));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(v.getUint16(22, true)).toBe(1);          // mono
    expect(v.getUint32(24, true)).toBe(16_000);     // sample rate
    expect(v.getUint32(40, true)).toBe(8);          // 4 samples * 2 bytes
    expect([44, 46, 48, 50].map((at) => v.getInt16(at, true))).toEqual([0, 32767, -32767, 32767]); // clipped
  });
});
