// Voice: record from the mic until you stop talking (-> WAV for server/voice.ts), and speak his replies
// with the system's text-to-speech. Both stay on this Mac.

const RATE = 16_000;          // whisper.cpp wants 16 kHz mono
const FRAME = 1024;           // 64 ms per check
const MIN_SPEECH = 0.012;     // RMS floor for "talking", however quiet the room
const OVER_NOISE = 3;         // ...and this many times the room's own noise level
const SPOKE_MS = 250;         // this much talking before a pause can end it (a cough isn't a question)
const SILENCE_MS = 1000;      // this long quiet after you've spoken -> done
const CALIBRATE_MS = 200;     // the room's own noise, measured right after the mic opens
const NOTHING_MS = 6000;      // never started talking -> give up
const MAX_MS = 60_000;

/**
 * End-of-speech detection that adapts to the room: measures the background level for the first moment,
 * keeps tracking it while you're quiet, and counts as speech only what stands well above it.
 * Feed one RMS per frame. asking: he waits for a yes or no, so a short word counts, and a shorter pause ends it.
 */
export function endpointer(frameMs: number, asking = () => false) {
  let noise = 0, peak = 0, talked = 0, quiet = 0, total = 0;
  return (rms: number) => {
    total += frameMs;
    if (total <= CALIBRATE_MS) {                       // nobody talks within 200 ms of pressing the key
      noise = Math.max(noise, rms);
      return { spoke: false, done: false };
    }
    const short = asking();
    peak = Math.max(peak, rms);   // music or chatter that comes and goes is far below your own voice: it isn't you, still talking
    const speech = rms > Math.max(MIN_SPEECH, noise * (short ? 2 : OVER_NOISE), peak * 0.25);
    if (speech) { talked += frameMs; quiet = 0; }
    else {
      quiet += frameMs;
      noise += (rms - noise) * (rms < noise ? 0.3 : 0.05);   // settles fast when it gets quieter, slowly when louder
    }
    const spoke = talked >= (short ? 120 : SPOKE_MS);
    return { spoke, done: (spoke && quiet >= (short ? 600 : SILENCE_MS)) || (!spoke && total >= NOTHING_MS) || total >= MAX_MS };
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

/**
 * A recording in progress: ends by itself when you pause, or when you call stop(). Resolves null if you
 * said nothing. `onLevel` gets 0..1 per frame, for showing that he hears you, and whether you've started talking. `held`: pauses don't end it,
 * only stop() (or the 60 s cap) does: hold-Fn dictation, where you stop by letting go.
 */
export function record(onLevel?: (level: number, spoke: boolean) => void, held = false, asking?: () => boolean) {
  let stopped = false, stop = () => { stopped = true; };   // let go before the mic opened: it closes again at once
  const done = (async (): Promise<Blob | null> => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    const ctx = new AudioContext({ sampleRate: RATE });
    const src = ctx.createMediaStreamSource(stream);
    // ponytail: ScriptProcessor is deprecated but tiny; move to an AudioWorklet if Chromium drops it
    const proc = ctx.createScriptProcessor(FRAME, 1, 1), mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(proc).connect(mute).connect(ctx.destination);
    const chunks: Float32Array[] = [];
    const end = endpointer((FRAME / RATE) * 1000, asking);
    let spoke = false;
    await new Promise<void>((resolve) => {
      stop = resolve;
      if (stopped) return resolve();
      proc.onaudioprocess = (e) => {
        const data = new Float32Array(e.inputBuffer.getChannelData(0));
        chunks.push(data);
        const rms = Math.sqrt(data.reduce((a, s) => a + s * s, 0) / data.length);
        const r = end(rms);
        spoke = r.spoke;
        onLevel?.(Math.min(1, rms * 10), spoke);
        if (r.done && (!held || chunks.length * FRAME >= (MAX_MS / 1000) * RATE)) resolve();
      };
    });
    proc.onaudioprocess = null;
    stream.getTracks().forEach((t) => t.stop());
    await ctx.close();
    if (!spoke) return null;
    const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
    chunks.reduce((at, c) => (all.set(c, at), at + c.length), 0);
    return new Blob([encodeWav(all)], { type: 'audio/wav' });
  })();
  return { done, stop: () => stop() };
}

/** Whether what the mic heard while he was talking is his own voice: nearly all of it is in what he was saying. */
export function ownVoice(heard: string, said: string): boolean {
  const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const his = new Set(words(said)), w = words(heard);
  return w.length > 0 && w.filter((x) => his.has(x)).length / w.length >= 0.7;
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
  said = '';                       // the last of what he said out loud, to know his own voice by (ownVoice)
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
    this.said = `${this.said} ${text}`.slice(-1000);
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
