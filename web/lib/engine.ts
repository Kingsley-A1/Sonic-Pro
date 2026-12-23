/**
 * Sampled grand piano on the raw Web Audio API.
 *
 * Works on any BaseAudioContext, so the same code plays live and renders
 * offline for measurement. Knows nothing about React or the UI.
 *
 * What makes it behave like a piano rather than an organ:
 *  - each strike picks a recording made at that strength, so loud notes are
 *    brighter, not just louder
 *  - a held note keeps dying away by itself; nothing sustains forever
 *  - letting go drops a felt damper (fast in the treble, slower in the bass)
 *  - the top strings have no dampers, as on a real grand
 *  - the pedal holds the dampers up
 */
export type Manifest = { roots: number[]; levels: number[][] };

export const LAYER_COUNT = 4;
/** Strike strength (0..1) at which each recorded layer is played unaltered. */
const LAYER_CENTRE = [0.2, 0.45, 0.7, 0.95];
const FIRST_UNDAMPED = 90;
const MAX_VOICES = 48;

type Voice = {
  midi: number;
  src: AudioBufferSourceNode;
  gain: GainNode;
  start: number;
  level: number;
  released: boolean;
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const dbToGain = (db: number) => 10 ** (db / 20);

/** Interpolate the per-layer levels at a strike strength; softer than layer 0 extrapolates down. */
export function levelAt(levels: number[], velocity: number): number {
  const c = LAYER_CENTRE;
  if (velocity <= c[0]) return levels[0] - ((c[0] - velocity) / c[0]) * 10;
  for (let i = 1; i < c.length; i++) {
    if (velocity <= c[i]) {
      const t = (velocity - c[i - 1]) / (c[i] - c[i - 1]);
      return levels[i - 1] + t * (levels[i] - levels[i - 1]);
    }
  }
  return levels[c.length - 1];
}

/** Average each root with its neighbours so no single recording jumps out. */
export function smoothLevels(levels: number[][]): number[][] {
  return levels.map((row, i) =>
    row.map((_, layer) => {
      const near = levels.slice(Math.max(0, i - 2), i + 3).map((r) => r[layer]);
      return near.reduce((a, b) => a + b, 0) / near.length;
    }),
  );
}

export class PianoEngine {
  readonly output: GainNode;
  private ctx: BaseAudioContext;
  private bus: GainNode;
  private manifest: Manifest | null = null;
  private target: number[][] = [];
  private notes = new Map<string, AudioBuffer>();
  private thuds = new Map<number, AudioBuffer>();
  private voices = new Set<Voice>();
  private held = new Set<number>();
  private pedal = false;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.9;
    this.output = ctx.createGain();

    const room = ctx.createConvolver();
    room.buffer = makeRoom(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.16;
    // Soft clip instead of a DynamicsCompressor, whose look-ahead adds latency.
    const clip = ctx.createWaveShaper();
    clip.curve = softClip();
    this.bus.connect(clip);
    this.bus.connect(room).connect(wet).connect(clip);
    clip.connect(this.output);
  }

  setManifest(m: Manifest) {
    this.manifest = m;
    this.target = smoothLevels(m.levels);
  }
  addNote(root: number, layer: number, buffer: AudioBuffer) {
    this.notes.set(`${root}-${layer}`, buffer);
  }
  addThud(root: number, buffer: AudioBuffer) {
    this.thuds.set(root, buffer);
  }
  get voiceCount() {
    return this.voices.size;
  }

  noteOn(midi: number, velocity: number, when = this.ctx.currentTime) {
    const m = this.manifest;
    if (!m) return;
    const v = clamp(velocity, 0.05, 1);
    const pick = this.pick(midi, v);
    if (!pick) return;

    // Same string struck again: the hammer stops the old vibration.
    for (const voice of this.voices) if (voice.midi === midi) this.damp(voice, when, 0.035);
    this.held.add(midi);

    const { ctx } = this;
    const i = nearestIndex(m.roots, midi);
    const level = levelAt(this.target[i], v);
    const recorded = m.levels[nearestIndex(m.roots, pick.root)][pick.layer];
    const gain = ctx.createGain();
    gain.gain.value = dbToGain(level - recorded);
    const src = ctx.createBufferSource();
    src.buffer = pick.buffer;
    src.playbackRate.value = 2 ** ((midi - pick.root) / 12);
    src.connect(gain).connect(this.bus);
    src.start(when, onsetOf(pick.buffer));

    const voice: Voice = { midi, src, gain, start: when, level: dbToGain(level), released: false };
    src.onended = () => {
      this.voices.delete(voice);
      gain.disconnect();
    };
    this.voices.add(voice);
    if (this.voices.size > MAX_VOICES) this.steal(when);
  }

  noteOff(midi: number, when = this.ctx.currentTime) {
    this.held.delete(midi);
    if (this.pedal || midi >= FIRST_UNDAMPED) return;
    for (const v of this.voices) {
      if (v.midi !== midi || v.released) continue;
      this.damp(v, Math.max(when, v.start + 0.06), damperTime(midi));
      this.thud(midi, v, when);
    }
  }

  setPedal(down: boolean, when = this.ctx.currentTime) {
    if (this.pedal === down) return;
    this.pedal = down;
    if (down) return;
    for (const v of this.voices) {
      if (!this.held.has(v.midi) && !v.released && v.midi < FIRST_UNDAMPED) this.damp(v, when, damperTime(v.midi));
    }
  }

  allOff() {
    this.pedal = false;
    this.held.clear();
    for (const v of this.voices) if (!v.released) this.damp(v, this.ctx.currentTime, 0.08);
  }

  private damp(v: Voice, when: number, tau: number) {
    if (v.released && tau > 0.04) return;
    v.released = true;
    v.gain.gain.setTargetAtTime(0, when, tau);
    v.src.stop(when + tau * 8);
  }

  /** The quiet knock of the key and damper returning. */
  private thud(midi: number, v: Voice, when: number) {
    const roots = this.manifest!.roots;
    const root = roots[nearestIndex(roots, midi)];
    const buffer = this.thuds.get(root);
    if (!buffer) return;
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    src.buffer = buffer;
    gain.gain.value = 0.03 * Math.exp(-(when - v.start) / 3); // recorded hot; about 30 dB down is realistic
    src.connect(gain).connect(this.bus);
    src.onended = () => gain.disconnect();
    src.start(when);
  }

  /** Drop the voice least likely to be missed: released first, then the quietest and oldest. */
  private steal(when: number) {
    let worst: Voice | null = null;
    let score = Infinity;
    for (const v of this.voices) {
      const s = v.level * Math.exp(-(when - v.start) / 2) * (v.released ? 0.01 : 1);
      if (s < score) [worst, score] = [v, s];
    }
    if (worst) {
      this.damp(worst, when, 0.02);
      this.voices.delete(worst);
    }
  }

  /** Best loaded recording for this note. Nearest pitch wins, then nearest strength. */
  private pick(midi: number, v: number) {
    let best: { root: number; layer: number; buffer: AudioBuffer } | null = null;
    let cost = Infinity;
    for (const [id, buffer] of this.notes) {
      const [root, layer] = id.split("-").map(Number);
      const c = Math.abs(root - midi) + Math.abs(LAYER_CENTRE[layer] - v);
      if (c < cost) [best, cost] = [{ root, layer, buffer }, c];
    }
    return best;
  }
}

const damperTime = (midi: number) => 0.13 - 0.09 * clamp((midi - 21) / 68, 0, 1);

function nearestIndex(roots: number[], midi: number) {
  let best = 0;
  for (let i = 1; i < roots.length; i++) if (Math.abs(roots[i] - midi) < Math.abs(roots[best] - midi)) best = i;
  return best;
}

/** MP3 decoders differ in how much silence they leave in front. Measure it so every browser is equally quick. */
const onsets = new WeakMap<AudioBuffer, number>();
function onsetOf(buffer: AudioBuffer) {
  const known = onsets.get(buffer);
  if (known !== undefined) return known;
  const d = buffer.getChannelData(0);
  const n = Math.min(d.length, Math.floor(buffer.sampleRate * 0.12));
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  let i = 0;
  while (i < n && Math.abs(d[i]) < peak * 0.02) i++;
  const t = Math.max(0, i / buffer.sampleRate - 0.001);
  onsets.set(buffer, t);
  return t;
}

/** A small, warm room: decaying noise that loses its treble as it fades. Seeded, so renders repeat. */
function makeRoom(ctx: BaseAudioContext) {
  const secs = 1.5;
  const n = Math.floor(ctx.sampleRate * secs);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const pre = Math.floor(0.012 * ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / (n - pre);
      lp += (rand() - lp) * (0.45 * (1 - t) + 0.05);
      d[i] = lp * Math.exp(-6.5 * t);
    }
  }
  return buf;
}

/** Straight line up to 0.7, then a smooth shoulder that never passes 1. */
function softClip() {
  const n = 4097;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    c[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25));
  }
  return c;
}
