import { describe, expect, it } from 'vitest';
import { cleanTranscript } from '../server/voice';
import { encodeWav, endpointer, PAUSE_MS, type Verdict } from '../web/voice';

/** Runs frames of the given RMS through a fresh endpointer; returns how many ms in it ended, or -1. `verdict`: what the
 *  turn model said about the pause (given from the frame the pause asked). */
function endsAt(frames: number[], verdict?: Verdict) {
  const end = endpointer(64);
  let asked = false;
  const i = frames.findIndex((rms) => { const r = end(rms, asked ? verdict : undefined); if (r.pause) asked = true; return r.done; });
  return i < 0 ? -1 : (i + 1) * 64;
}
const ms = (n: number, rms: number) => Array<number>(Math.round(n / 64)).fill(rms);

describe('endpointer', () => {
  it('asks the turn model after a short pause', () => {
    const end = endpointer(64);
    const pauses = [...ms(500, 0.002), ...ms(1500, 0.08), ...ms(1000, 0.002)].map((rms) => end(rms).pause);
    expect(pauses.filter(Boolean)).toHaveLength(1);
    expect((pauses.indexOf(true) + 1) * 64).toBeGreaterThanOrEqual(2000 + PAUSE_MS);
    expect((pauses.indexOf(true) + 1) * 64).toBeLessThan(2000 + PAUSE_MS + 128);
  });

  it('ends right after a finished sentence, waits through a pause in an unfinished one', () => {
    const talk = [...ms(500, 0.002), ...ms(1500, 0.08), ...ms(4000, 0.002)];
    expect(endsAt(talk, 'complete')).toBeLessThan(2000 + 400);
    const unfinished = endsAt(talk, 'incomplete');
    expect(unfinished).toBeGreaterThanOrEqual(2000 + 2900);   // "open Brave and…": he waits for the rest
    expect(unfinished).toBeLessThan(2000 + 3200);
  });

  it('without the model, ends on a longer silence than before (a second cut people off)', () => {
    const at = endsAt([...ms(500, 0.002), ...ms(1500, 0.08), ...ms(3000, 0.002)]);
    expect(at).toBeGreaterThanOrEqual(2000 + 1400);
    expect(at).toBeLessThan(2000 + 1700);
  });

  it('keeps listening when you start again after a pause', () => {
    const end = endpointer(64);
    const frames = [...ms(500, 0.002), ...ms(1000, 0.08), ...ms(1000, 0.002), ...ms(1000, 0.08), ...ms(300, 0.002)];
    expect(frames.some((rms) => end(rms, 'incomplete').done)).toBe(false);
  });

  it('adapts to a noisy room: steady fan noise is not speech, talking over it is', () => {
    const fan = 0.03;  // above the fixed floor, so a fixed threshold would never end
    const at = endsAt([...ms(1000, fan), ...ms(1500, 0.2), ...ms(3000, fan)]);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(2500 + 1700);
  });

  it('gives up when you never say anything, and ignores a cough', () => {
    expect(endsAt(ms(7000, 0.002))).toBeGreaterThanOrEqual(6000);
    const cough = endsAt([...ms(500, 0.002), ...ms(128, 0.2), ...ms(7000, 0.002)]);
    expect(cough).toBeGreaterThanOrEqual(6000);   // too short to count: waits for real speech
  });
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

describe('listening again mid-sentence', () => {
  it("doesn't take your voice for the room's noise when it already knows the room", () => {
    const fresh = endpointer(64), known = endpointer(64, 0.002);
    let a: ReturnType<typeof fresh> | undefined, b: ReturnType<typeof known> | undefined;
    for (let i = 0; i < 20; i++) { a = fresh(0.05); b = known(0.05); }   // talking from the first frame
    expect(a!.spoke).toBe(false);   // calibrated on your voice: hears nothing
    expect(b!.spoke).toBe(true);
  });
  it('still measures a room that only got a little louder', () => {
    const end = endpointer(64, 0.004);
    let r: ReturnType<typeof end> | undefined;
    for (let i = 0; i < 4; i++) r = end(0.006);
    expect(r!.noise).toBeCloseTo(0.006);
  });
});
