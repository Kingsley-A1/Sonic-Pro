/**
 * The other instruments, made in the browser so they cost no download.
 * Each one responds to strike strength and has its own way of starting and
 * dying away. The engine handles releasing, pedal and voice limits.
 */
export const TONES = [
  { id: "grand", name: "Grand piano" },
  { id: "felt", name: "Felt piano" },
  { id: "electric", name: "Electric piano" },
  { id: "organ", name: "Organ" },
  { id: "strings", name: "Strings" },
  { id: "flute", name: "Flute" },
  { id: "synth", name: "Synth" },
  { id: "logdrum", name: "Log drum" },
] as const;
export type ToneId = (typeof TONES)[number]["id"];

export type Played = {
  sources: AudioScheduledSourceNode[];
  /** How quickly it fades once the key is let go (time constant, seconds). */
  release: number;
};
type Patch = (ctx: BaseAudioContext, f: number, v: number, t: number, out: AudioNode) => Played;

function osc(ctx: BaseAudioContext, type: OscillatorType | PeriodicWave, f: number, detune = 0) {
  const o = ctx.createOscillator();
  if (type instanceof Object) o.setPeriodicWave(type);
  else o.type = type as Exclude<OscillatorType, "custom">;
  o.frequency.value = f;
  o.detune.value = detune;
  return o;
}
function gain(ctx: BaseAudioContext, value = 0) {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}
function filter(ctx: BaseAudioContext, type: BiquadFilterType, f: number, q = 0.7) {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = Math.min(f, ctx.sampleRate * 0.45);
  b.Q.value = q;
  return b;
}
function pan(ctx: BaseAudioContext, x: number) {
  const p = ctx.createStereoPanner();
  p.pan.value = x;
  return p;
}
/** Rise to a peak, then settle towards a level. */
function shape(p: AudioParam, t: number, attack: number, peak: number, settle: number, tau: number) {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setTargetAtTime(settle, t + attack, tau);
}

const caches = new WeakMap<BaseAudioContext, Map<string, PeriodicWave | AudioBuffer>>();
function once<T extends PeriodicWave | AudioBuffer>(ctx: BaseAudioContext, key: string, make: () => T): T {
  let c = caches.get(ctx);
  if (!c) caches.set(ctx, (c = new Map()));
  if (!c.has(key)) c.set(key, make());
  return c.get(key) as T;
}
const wave = (ctx: BaseAudioContext, key: string, harmonics: number[]) =>
  once(ctx, key, () => ctx.createPeriodicWave(new Float32Array(harmonics.length + 1), Float32Array.from([0, ...harmonics])));
const noise = (ctx: BaseAudioContext) =>
  once(ctx, "noise", () => {
    const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  });

const electric: Patch = (ctx, f, v, t, out) => {
  // Two-operator FM: a struck metal tine that barks when hit hard, then rounds off.
  const body = osc(ctx, "sine", f);
  const bark = osc(ctx, "sine", f);
  const tine = osc(ctx, "sine", Math.min(f * 14, 9000));
  const depth = gain(ctx);
  const ring = gain(ctx);
  const amp = gain(ctx);
  const life = 2.4 * (220 / f) ** 0.45;
  shape(depth.gain, t, 0.002, f * (0.4 + 2.2 * v * v), f * 0.25, life * 0.3);
  shape(ring.gain, t, 0.001, 0.12 * v * v, 0, 0.07);
  shape(amp.gain, t, 0.003, 0.1 + 0.42 * v ** 1.4, 0, life);
  bark.connect(depth).connect(body.frequency);
  tine.connect(ring).connect(amp);
  body.connect(amp);
  // Slow left-right drift, as on the classic stage pianos.
  const sway = pan(ctx, 0);
  const lfo = osc(ctx, "sine", 4.6);
  const width = gain(ctx, 0.35);
  lfo.connect(width).connect(sway.pan);
  amp.connect(sway).connect(out);
  return { sources: [body, bark, tine, lfo], release: 0.09 };
};

const organ: Patch = (ctx, f, v, t, out) => {
  // Drawbars, written as harmonics of the note an octave down.
  const pipes = wave(ctx, "organ", [0.55, 0.8, 0.45, 0.5, 0, 0.22, 0, 0.3, 0, 0, 0, 0.12, 0, 0, 0, 0.1]);
  const amp = gain(ctx);
  shape(amp.gain, t, 0.012, 0.2 + 0.1 * v, 0.17 + 0.1 * v, 0.08);
  const sources = [-4, 4].map((cents) => {
    const o = osc(ctx, pipes, f / 2, cents);
    o.connect(pan(ctx, cents / 8)).connect(amp);
    return o;
  });
  amp.connect(out);
  return { sources, release: 0.035 };
};

const strings: Patch = (ctx, f, v, t, out) => {
  const amp = gain(ctx);
  const tame = filter(ctx, "lowpass", 700 + 2600 * v + f, 0.4);
  shape(amp.gain, t, 0.32 - 0.22 * v, 0.05 + 0.13 * v, 0.045 + 0.11 * v, 0.6);
  const bow = osc(ctx, "sine", 5.2);
  const wobble = gain(ctx);
  wobble.gain.setValueAtTime(0, t);
  wobble.gain.linearRampToValueAtTime(7, t + 0.9);
  bow.connect(wobble);
  const players = [-9, 2, 10].map((cents, i) => {
    const o = osc(ctx, "sawtooth", f, cents);
    wobble.connect(o.detune);
    o.connect(pan(ctx, [-0.6, 0, 0.6][i])).connect(tame);
    return o;
  });
  tame.connect(amp).connect(out);
  return { sources: [...players, bow], release: 0.3 };
};

const flute: Patch = (ctx, f, v, t, out) => {
  const pipe = osc(ctx, wave(ctx, "flute", [1, 0.32, 0.14, 0.05, 0.02]), f);
  const amp = gain(ctx);
  shape(amp.gain, t, 0.07, 0.12 + 0.3 * v, 0.1 + 0.26 * v, 0.2);
  // Vibrato arrives a moment after the note, as a player's does.
  const breath = osc(ctx, "sine", 5.1);
  const depth = gain(ctx);
  depth.gain.setValueAtTime(0, t + 0.25);
  depth.gain.linearRampToValueAtTime(11, t + 0.9);
  breath.connect(depth).connect(pipe.detune);
  const air = ctx.createBufferSource();
  air.buffer = noise(ctx);
  air.loop = true;
  const band = filter(ctx, "bandpass", f * 2, 1.4);
  const puff = gain(ctx);
  shape(puff.gain, t, 0.03, 0.1 * (0.4 + v), 0.018, 0.06);
  air.connect(band).connect(puff).connect(out);
  pipe.connect(amp).connect(out);
  return { sources: [pipe, breath, air], release: 0.07 };
};

const synth: Patch = (ctx, f, v, t, out) => {
  const amp = gain(ctx);
  const sweep = filter(ctx, "lowpass", 400, 3);
  const top = Math.min(11000, f * 2 + 900 + 6500 * v * v);
  sweep.frequency.setValueAtTime(top, t);
  sweep.frequency.setTargetAtTime(Math.max(500, f * 1.6), t, 0.28);
  shape(amp.gain, t, 0.006, 0.07 + 0.15 * v, 0.05 + 0.08 * v, 0.5);
  const sources = [-8, 8].map((cents) => {
    const o = osc(ctx, "sawtooth", f, cents);
    o.connect(pan(ctx, cents / 12)).connect(sweep);
    return o;
  });
  sweep.connect(amp).connect(out);
  return { sources, release: 0.12 };
};

const logdrum: Patch = (ctx, f, v, t, out) => {
  // The amapiano bass: a sine that drops into its note, driven until phone speakers can hear it.
  let low = f;
  while (low > 175) low /= 2;
  const o = osc(ctx, "sine", low);
  o.frequency.setValueAtTime(low * (1.5 + v), t);
  o.frequency.setTargetAtTime(low, t, 0.022);
  const push = gain(ctx);
  shape(push.gain, t, 0.002, 1 + 3.2 * v, 0.2, 0.3);
  const drive = ctx.createWaveShaper();
  drive.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 4));
  const amp = gain(ctx);
  shape(amp.gain, t, 0.002, 0.2 + 0.4 * v, 0, 0.42);
  const scale = gain(ctx, 0.25);
  o.connect(push).connect(scale).connect(drive).connect(amp).connect(out);
  return { sources: [o], release: 0.05 };
};

export const PATCHES: Partial<Record<ToneId, Patch>> = { electric, organ, strings, flute, synth, logdrum };

/** Matched by measured level against the grand, so changing tone never jumps in volume. */
export const TRIM: Partial<Record<ToneId, number>> = {
  electric: 0.6, organ: 0.68, strings: 1.05, flute: 0.52, synth: 1, logdrum: 0.55,
};
