import type { State } from '../server/events';
import { MAC } from './platform';

// On a Mac: three chimes. Frequencies in Hz, played in sequence.
const TUNES: Partial<Record<State, number[]>> = {
  needs_attention: [880, 1175],
  done: [660, 880, 1320],
  failed: [330, 247],
};
function tune(notes: number[]) {
  ctx ??= new AudioContext();
  notes.forEach((f, i) => {
    const t = ctx!.currentTime + i * 0.11;
    const osc = ctx!.createOscillator(), gain = ctx!.createGain();
    osc.type = 'sine';
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.15, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(t);
    osc.stop(t + 0.26);
  });
}

// Elsewhere: his little noises, made on the fly (no audio files): chirps that glide in pitch, like a small creature, so you can
// hear what he's doing without looking. Soft and short; the tray's Sound effects turns them all off.
export type Sfx = 'listen' | 'heard' | 'think' | 'step' | 'done' | 'failed' | 'attention' | 'shutter' | 'look' | 'hello';

type Note = { f: number; to?: number; at: number; len: number; vol?: number; wave?: OscillatorType };
const SOUNDS: Record<Sfx, Note[]> = {
  listen: [{ f: 520, to: 880, at: 0, len: 0.09 }, { f: 700, to: 1180, at: 0.1, len: 0.1 }],                 // "bwip-bwip?" ears up
  heard: [{ f: 980, to: 620, at: 0, len: 0.12 }],                                                              // "boop": got it
  think: [{ f: 420, to: 470, at: 0, len: 0.14, vol: 0.06 }, { f: 470, to: 430, at: 0.16, len: 0.16, vol: 0.06 }],  // "hmm-mm"
  step: [{ f: 1500, to: 1300, at: 0, len: 0.035, vol: 0.05, wave: 'triangle' }],                                // a tiny tick per action
  done: [{ f: 660, to: 700, at: 0, len: 0.09 }, { f: 880, to: 930, at: 0.1, len: 0.09 }, { f: 1180, to: 1320, at: 0.2, len: 0.16 }],
  failed: [{ f: 440, to: 400, at: 0, len: 0.16 }, { f: 330, to: 240, at: 0.18, len: 0.26 }],                    // "wom-wom"
  attention: [{ f: 880, to: 1000, at: 0, len: 0.08 }, { f: 1175, to: 1320, at: 0.12, len: 0.1 }],               // "eep-eep!"
  shutter: [{ f: 2400, to: 1800, at: 0, len: 0.03, vol: 0.08, wave: 'square' }, { f: 1900, to: 1500, at: 0.05, len: 0.04, vol: 0.06, wave: 'square' }],
  look: [{ f: 600, to: 1000, at: 0, len: 0.18, vol: 0.07 }],                                                    // "ooh?" eyes on the screen
  hello: [{ f: 560, to: 760, at: 0, len: 0.1 }, { f: 760, to: 640, at: 0.12, len: 0.1 }, { f: 820, to: 1100, at: 0.24, len: 0.14 }],
};

let ctx: AudioContext | undefined;

/** One of his noises. */
export function sfx(name: Sfx) {
  const notes = SOUNDS[name];
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  for (const n of notes) {
    const t = ctx.currentTime + n.at, peak = n.vol ?? 0.11;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = n.wave ?? 'sine';
    osc.frequency.setValueAtTime(n.f, t);
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, t + n.len);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + n.len);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + n.len + 0.02);
  }
}

const FOR_STATE: Partial<Record<State, Sfx>> = { needs_attention: 'attention', done: 'done', failed: 'failed' };
/** The sound for a session state change, if it has one. */
export function chime(state: State) {
  if (MAC) { if (TUNES[state]) tune(TUNES[state]); return; }
  const s = FOR_STATE[state];
  if (s) sfx(s);
}
