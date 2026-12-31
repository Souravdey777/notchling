// Voice: record from the mic until you stop talking (-> WAV for server/voice.ts), and speak his replies
// with the system's text-to-speech. Both stay on this Mac.
import { MAC } from './platform';

const RATE = 16_000;          // whisper.cpp wants 16 kHz mono
const FRAME = 1024;           // 64 ms per check
const MIN_SPEECH = 0.012;     // RMS floor for "talking", however quiet the room
const OVER_NOISE = 3;         // ...and this many times the room's own noise level
const SPOKE_MS = 250;         // this much talking before a pause can end it (a cough isn't a question)
// When you've finished, on a Mac: a second of quiet. Elsewhere a short pause asks a small
// turn model (server/turn.ts) whether you sound finished. Yes: he answers after that pause. No ("open my notes and…"):
// he keeps listening for up to WAIT_MS, so a breath in the middle of a request doesn't cut it in half.
export const PAUSE_MS = 200;  // the pause that asks
const DONE_MS = 300;          // finished, by the model: this much quiet and it's over
const WAIT_MS = 3000;         // not finished, by the model: wait this long for the rest
const SILENCE_MS = MAC ? 1000 : 1500;   // no model (a Mac, still loading, or it failed): this much quiet
const CALIBRATE_MS = 200;     // the room's own noise, measured right after the mic opens
const NOTHING_MS = 6000;      // never started talking -> give up
const MAX_MS = MAC ? 60_000 : 30_000;   // hands-free: Whisper's own window (longer was 40 transcriptions of noise)
const HELD_MS = 60_000;        // holding the key: as long as you hold it (sent to Whisper in 30 s pieces)

/** The turn model's verdict on the pause you're in: finished, not yet, or no answer (yet). */
export type Verdict = 'complete' | 'incomplete' | undefined;

/**
 * End-of-speech detection that adapts to the room: measures the background level for the first moment,
 * keeps tracking it while you're quiet, and counts as speech only what stands well above it.
 * Feed one RMS per frame, and the turn model's verdict on the current pause once it has one.
 * `pause`: true on the one frame a pause reaches PAUSE_MS (time to ask the model).
 */
export function endpointer(frameMs: number, known?: number) {
  let noise = 0, talked = 0, quiet = 0, total = 0;
  return (rms: number, verdict?: Verdict) => {
    total += frameMs;
    if (total <= CALIBRATE_MS) {                       // nobody talks within 200 ms of pressing the key
      noise = Math.max(noise, rms);
      // Listening again right away (hands-free): you may already be talking, and your voice isn't the room's noise.
      // When those first 200 ms already sound like speech against the level the last recording settled on, keep that.
      if (known !== undefined && total + frameMs > CALIBRATE_MS && noise > Math.max(MIN_SPEECH, known * OVER_NOISE)) noise = known;
      return { spoke: false, speech: false, pause: false, done: false, noise };
    }
    const speech = rms > Math.max(MIN_SPEECH, noise * OVER_NOISE);
    const was = quiet;
    if (speech) { talked += frameMs; quiet = 0; }
    else {
      quiet += frameMs;
      noise += (rms - noise) * (rms < noise ? 0.3 : 0.05);   // settles fast when it gets quieter, slowly when louder
    }
    const spoke = talked >= SPOKE_MS;
    const pause = spoke && was < PAUSE_MS && quiet >= PAUSE_MS;
    const enough = verdict === 'complete' ? DONE_MS : verdict === 'incomplete' ? WAIT_MS : SILENCE_MS;
    return { spoke, speech, pause, done: (spoke && quiet >= enough) || (!spoke && total >= NOTHING_MS) || total >= MAX_MS, noise };
  };
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, rate = RATE): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const str = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return buf;
}

/** The room's background level as the last recording left it: the next one starts from it (endpointer's `known`). */
let roomNoise: number | undefined;

/**
 * A recording in progress: ends by itself when you pause, or when you call stop(). Resolves null if you
 * said nothing. `onLevel` gets 0..1 per frame, for showing that he hears you. `held`: pauses don't end it,
 * only stop() (or the 60 s cap) does: hold-Fn dictation, where you stop by letting go.
 * `quiet`: other apps' sound is turned down while it records (Windows; see quiet() in server/hands.ts), from the
 * start, or with `onSpeech` only once you start talking (hands-free listens all the time: music stays up until then).
 */
export function record(onLevel?: (level: number) => void, held = false, quiet?: { who: string; onSpeech?: boolean }) {
  let stop = () => {};
  let ducked = false;
  const duck = (on: boolean) => {
    if (MAC || !quiet || ducked === on) return;
    ducked = on;
    fetch('/quiet', { method: 'POST', body: JSON.stringify({ who: quiet.who, on }) }).catch(() => {});
  };
  if (quiet && !quiet.onSpeech) duck(true);   // before the mic opens: the room's noise is measured without the music
  // This turn's id: the server writes down what you said at each pause, and /listen?id= picks that up when it ends.
  const id = crypto.randomUUID();
  const done = (async (): Promise<Blob | null> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const ctx = new AudioContext({ sampleRate: RATE });
      const src = ctx.createMediaStreamSource(stream);
      // ponytail: ScriptProcessor is deprecated but tiny; move to an AudioWorklet if Chromium drops it
      const proc = ctx.createScriptProcessor(FRAME, 1, 1), mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(proc).connect(mute).connect(ctx.destination);
      const chunks: Float32Array[] = [];
      const end = endpointer((FRAME / RATE) * 1000, MAC ? undefined : roomNoise);
      let noise: number | undefined;
      let spoke = false, verdict: Verdict, asked = 0, judged = 0;   // judged: how many chunks the verdict heard
      const join = (n: number) => {
        const all = new Float32Array(n * FRAME);
        for (let i = 0; i < n; i++) all.set(chunks[i], i * FRAME);
        return all;
      };
      await new Promise<void>((resolve) => {
        stop = resolve;
        proc.onaudioprocess = (e) => {
          const data = new Float32Array(e.inputBuffer.getChannelData(0));
          chunks.push(data);
          const rms = Math.sqrt(data.reduce((a, s) => a + s * s, 0) / data.length);
          onLevel?.(Math.min(1, rms * 10));
          const r = end(rms, verdict);
          noise = r.noise;
          spoke = r.spoke;
          if (spoke) duck(true);
          if (r.speech) verdict = undefined;   // talking again: that pause's verdict is stale
          if (r.pause && !held && !MAC) {               // a short pause: does that sound finished?
            const n = chunks.length, ask = ++asked;
            fetch(`/turn?id=${id}`, { method: 'POST', body: encodeWav(join(n)) })
              .then((res) => res.json() as Promise<{ complete: number | null }>)
              .then(({ complete }) => {
                if (ask !== asked || complete === null) return;   // a newer pause asked since, or no model
                verdict = complete > 0.5 ? 'complete' : 'incomplete';
                judged = n;
              }, () => {});
          }
          if (r.done && (!held || chunks.length * FRAME >= (HELD_MS / 1000) * RATE)) resolve();
        };
      });
      proc.onaudioprocess = null;
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close();
      if (noise !== undefined) roomNoise = noise;
      if (!spoke) return null;
      // Ended on the model's "finished": exactly the audio it heard, which the server is already writing down.
      return new Blob([encodeWav(join(verdict === 'complete' && judged ? judged : chunks.length))], { type: 'audio/wav' });
    } finally { duck(false); }
  })();
  return { done, stop: () => stop(), id };
}

/**
 * Speaks text as it streams in, a sentence at a time, so he starts talking before the reply is complete.
 * With `clone` (server/tts.py running your cloned voice), each sentence goes to /speak the moment it's
 * finished and they play back in order; any sentence the clone can't do yet is spoken by the system voice.
 */
export class Speaker {
  private pending = '';
  private voice?: SpeechSynthesisVoice;
  private chain = Promise.resolve();
  private queued = 0;              // sentences not yet finished
  private waiting: (() => void)[] = [];
  private audio?: HTMLAudioElement;
  private epoch = 0;               // bumped by stop(): sentences queued before it stay silent
  private started = false;         // this reply has said something already

  constructor(voiceName?: string, private readonly clone = false) {
    // A free Premium or Enhanced download of the same voice (System Settings › Accessibility › Spoken Content) wins.
    const rank = (v: SpeechSynthesisVoice) => (/premium/i.test(v.name) ? 0 : /enhanced/i.test(v.name) ? 1 : 2);
    const pick = () => {
      // Your voice's best download; else any Premium or Enhanced English voice beats a compact one.
      const all = speechSynthesis.getVoices(), mine = all.filter((v) => voiceName && v.name.startsWith(voiceName)).sort((a, b) => rank(a) - rank(b));
      const better = all.filter((v) => v.lang.startsWith('en') && rank(v) < 2).sort((a, b) => rank(a) - rank(b));
      this.voice = mine[0] && rank(mine[0]) < 2 ? mine[0] : better[0] ?? mine[0];
    };
    pick();
    speechSynthesis.addEventListener('voiceschanged', pick);
  }

  /** Sound is coming out right now (his jaw moves); not while a sentence is still being made. */
  get speaking() { return (!!this.audio && !this.audio.paused && !this.audio.ended) || speechSynthesis.speaking; }

  /** Something is still to be said. */
  get busy() { return this.queued > 0; }

  /** Resolves once everything queued so far has been said (or stopped). */
  drained() { return this.queued ? new Promise<void>((r) => this.waiting.push(r)) : Promise.resolve(); }

  /**
   * Feed streamed text; whole sentences are spoken now, the rest waits for more or for flush().
   * The first piece of a reply may end at a comma instead: the clone makes audio about as fast as it plays,
   * so a short opener gets him talking sooner while the rest is made.
   */
  feed(text: string) {
    this.pending += text;
    const opener = !this.clone || this.started ? -1 : this.pending.slice(20).search(/[,;:](?=\s)/);
    const cut = opener >= 0 ? opener + 20 : this.pending.search(/[.!?…](?=\s)[^.!?…]*$/);
    if (cut < 0) return;
    this.say(this.pending.slice(0, cut + 1));
    this.pending = this.pending.slice(cut + 1);
  }

  flush() { this.say(this.pending); this.pending = ''; this.started = false; }

  // ponytail: sentences already sent to the clone still get made (wasted GPU after an interrupt); add a
  // cancel message to server/tts.py if that delays the next reply in practice.
  stop() {
    this.pending = '';
    this.started = false;
    this.epoch++;
    this.audio?.pause();
    speechSynthesis.cancel();
  }

  private say(raw: string) {
    const text = raw.trim();
    if (!text) return;
    this.started = true;
    const epoch = this.epoch;
    const wav = this.clone
      ? fetch('/speak', { method: 'POST', body: JSON.stringify({ text }) }).then((r) => (r.ok ? r.blob() : undefined)).catch(() => undefined)
      : Promise.resolve(undefined);
    this.queued++;
    this.chain = this.chain
      .then(async () => {
        const blob = await wav;
        if (epoch !== this.epoch) return;
        await (blob ? this.play(blob) : Promise.reject(new Error('no clone'))).catch(() => (epoch === this.epoch ? this.system(text) : undefined));
      })
      .finally(() => { if (--this.queued === 0) this.waiting.splice(0).forEach((r) => r()); });
  }

  private play(blob: Blob) {
    const url = URL.createObjectURL(blob);
    return new Promise<void>((resolve, reject) => {
      const a = (this.audio = new Audio(url));
      a.onended = a.onpause = () => resolve();
      a.onerror = () => reject(new Error('audio failed'));
      a.play().catch(reject);
    }).finally(() => URL.revokeObjectURL(url));
  }

  private system(text: string) {
    return new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      if (this.voice) u.voice = this.voice;
      u.onend = u.onerror = () => resolve();
      speechSynthesis.speak(u);
    });
  }
}
