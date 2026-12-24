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
 *  - the pedal holds the dampers up, and the open strings ring in sympathy
 */
import { PATCHES, TRIM, type ToneId } from "./tones.ts";

export type Manifest = { roots: number[]; levels: number[][] };

export const LAYER_COUNT = 4;
/** Strike strength (0..1) at which each recorded layer is played unaltered. */
const LAYER_CENTRE = [0.2, 0.45, 0.7, 0.95];
const FIRST_UNDAMPED = 90;
const MAX_VOICES = 40;

type Recording = { root: number; layer: number; buffer: AudioBuffer };
type Voice = {
  midi: number;
  sources: AudioScheduledSourceNode[];
  gain: GainNode;
  start: number;
  level: number;
  released: boolean;
  /** Fade time once the key is let go; null for strings that have no damper. */
  release: number | null;
  struck: boolean;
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
  /** Everything that sounds, before it is fitted to the speaker. */
  private mix: GainNode;
  private manifest: Manifest | null = null;
  private target: number[][] = [];
  private notes: Recording[] = [];
  /** Small stand-ins, used only until a proper recording near the same pitch arrives. */
  private starters: Recording[] = [];
  private thuds = new Map<number, AudioBuffer>();
  private voices = new Set<Voice>();
  private held = new Set<number>();
  private pedal = false;
  private strings: ConvolverNode | null = null;
  /** Opens and closes the way to the open strings. Switching it at once would tick. */
  private lid: GainNode | null = null;
  private closing: ReturnType<typeof setTimeout> | undefined;
  tone: ToneId = "grand";

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.9;
    this.output = ctx.createGain();

    const room = ctx.createConvolver();
    room.buffer = makeRoom(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.2;
    // Always stereo: a bus that flips between one and two channels can tick inside the reverb.
    this.bus.channelCount = 2;
    this.bus.channelCountMode = "explicit";
    const mix = (this.mix = ctx.createGain());
    this.bus.connect(mix);
    this.bus.connect(room).connect(wet).connect(mix);

    // Many notes at once add up to more than a speaker can play, and cut-off peaks crackle.
    // So listen to how full the sound is and turn it down to fit, like a hand on the volume.
    // Not a DynamicsCompressor: its look-ahead would make every key answer later.
    const rectify = ctx.createWaveShaper();
    rectify.curve = curve((x) => Math.abs(x));
    const smooth = ctx.createBiquadFilter();
    smooth.type = "lowpass";
    smooth.frequency.value = 9;
    smooth.Q.value = -6; // dB; settles without overshooting
    const ease = ctx.createWaveShaper();
    ease.curve = curve(easeOff);
    const listen = ctx.createGain();
    listen.channelCount = 1;
    listen.channelCountMode = "explicit";
    listen.gain.value = 1 / ROOMY;
    const level = ctx.createGain();
    mix.connect(listen).connect(rectify).connect(smooth).connect(ease).connect(level.gain);

    // What still pokes out in the first instants of a big chord is rounded, never cut.
    const fit = ctx.createGain();
    fit.gain.value = 1 / ROOMY;
    const round = ctx.createWaveShaper();
    round.curve = curve((x) => shoulder(x * ROOMY));
    mix.connect(level).connect(fit).connect(round).connect(this.output);
  }

  /** Work out the open-string resonance. Takes a moment on a phone, so call it while nothing is happening. */
  prepare() {
    if (this.strings) return this.strings;
    this.strings = this.ctx.createConvolver();
    this.strings.buffer = makeSympathy(this.ctx);
    const halo = this.ctx.createGain();
    halo.gain.value = 0.22;
    this.lid = this.ctx.createGain();
    this.lid.gain.value = 0;
    this.lid.connect(this.strings);
    this.strings.connect(halo).connect(this.mix);
    return this.strings;
  }

  setManifest(m: Manifest) {
    this.manifest = m;
    this.target = smoothLevels(m.levels);
  }
  addNote(root: number, layer: number, buffer: AudioBuffer) {
    onsetOf(buffer); // measured now, so the first strike doesn't pay for it
    this.notes.push({ root, layer, buffer });
  }
  addStarter(root: number, buffer: AudioBuffer) {
    onsetOf(buffer);
    this.starters.push({ root, layer: 2, buffer });
  }
  addThud(root: number, buffer: AudioBuffer) {
    this.thuds.set(root, buffer);
  }
  get voiceCount() {
    return this.voices.size;
  }

  /** With `until`, the note lets itself go at that time and nobody has to release it. */
  noteOn(midi: number, velocity: number, when = this.ctx.currentTime, until?: number) {
    const v = clamp(velocity, 0.05, 1);
    const gain = this.ctx.createGain();
    // Before any recording has arrived, the built-in electric piano answers. A key is never silent.
    const waiting = !this.manifest || !(this.notes.length || this.starters.length);
    const tone = waiting && !PATCHES[this.tone] ? "electric" : this.tone;
    const patch = PATCHES[tone];
    const made = patch ? this.playPatch(patch, tone, midi, v, when, gain) : this.playString(midi, v, when, gain);
    if (!made) return;

    // Same string struck again: the hammer stops the old vibration.
    for (const old of this.voices) if (old.midi === midi) this.damp(old, when, 0.035);
    if (until === undefined) this.held.add(midi);
    gain.connect(this.bus);
    const voice: Voice = { midi, gain, start: when, released: false, struck: !patch, ...made };
    voice.sources[0].onended = () => {
      this.voices.delete(voice);
      gain.disconnect();
    };
    this.voices.add(voice);
    if (until !== undefined && voice.release !== null) this.damp(voice, Math.max(until, when + 0.06), voice.release);
    if (this.voices.size > MAX_VOICES) this.steal(when);
  }

  private playPatch(patch: NonNullable<(typeof PATCHES)[ToneId]>, tone: ToneId, midi: number, v: number, when: number, out: GainNode) {
    out.gain.value = TRIM[tone] ?? 1;
    const { sources, release } = patch(this.ctx, 440 * 2 ** ((midi - 69) / 12), v, when, out);
    for (const s of sources) {
      s.start(when);
      s.stop(when + 30); // nothing rings for ever, even with a stuck key
    }
    return { sources, release, level: 0.1 + 0.2 * v };
  }

  private playString(midi: number, strike: number, when: number, out: GainNode) {
    const m = this.manifest;
    const felt = this.tone === "felt";
    // A strip of felt between hammer and string: every strike lands softer and rounder.
    const v = felt ? 0.08 + strike * 0.45 : strike;
    const pick = this.pick(midi, v);
    if (!m || !pick) return null;
    const { ctx } = this;
    const level = levelAt(this.target[nearestIndex(m.roots, midi)], v) + (felt ? 4 : 0);
    const recorded = m.levels[nearestIndex(m.roots, pick.root)][pick.layer];
    out.gain.value = dbToGain(level - recorded);
    const src = ctx.createBufferSource();
    src.buffer = pick.buffer;
    src.playbackRate.value = 2 ** ((midi - pick.root) / 12);
    src.start(when, onsetOf(pick.buffer));

    const f = 440 * 2 ** ((midi - 69) / 12);
    const cutoff = felt ? Math.max(1500, f * 3) : brightness(f, LAYER_CENTRE[pick.layer] - v);
    if (cutoff) {
      const soften = ctx.createBiquadFilter();
      soften.type = "lowpass";
      soften.frequency.value = Math.min(cutoff, ctx.sampleRate * 0.45);
      soften.Q.value = -3; // dB; gentle knee
      src.connect(soften).connect(out);
    } else src.connect(out);
    return { sources: [src], release: midi >= FIRST_UNDAMPED ? null : damperTime(midi), level: dbToGain(level) };
  }

  noteOff(midi: number, when = this.ctx.currentTime) {
    this.held.delete(midi);
    if (this.pedal) return;
    for (const v of this.voices) {
      if (v.midi !== midi || v.released || v.release === null) continue;
      this.damp(v, Math.max(when, v.start + 0.06), v.release);
      if (v.struck) this.thud(midi, v, when);
    }
  }

  setPedal(down: boolean, when = this.ctx.currentTime) {
    if (this.pedal === down) return;
    this.pedal = down;
    // Connected only while the pedal is down, so it costs nothing the rest of the time.
    this.prepare();
    const lid = this.lid!;
    clearTimeout(this.closing);
    lid.gain.setTargetAtTime(down ? 1 : 0, when, 0.02);
    if (down) return void this.bus.connect(lid);
    this.closing = setTimeout(() => this.bus.disconnect(lid), 1000 * (when - this.ctx.currentTime) + 250);
    for (const v of this.voices) {
      if (!this.held.has(v.midi) && !v.released && v.release !== null) this.damp(v, when, v.release);
    }
  }

  allOff() {
    this.setPedal(false);
    this.held.clear();
    // A quick fade also silences notes that were told in advance when to stop.
    for (const v of this.voices) this.damp(v, this.ctx.currentTime, v.released ? 0.035 : 0.08);
  }

  private damp(v: Voice, when: number, tau: number) {
    if (v.released && tau > 0.04) return;
    v.released = true;
    v.gain.gain.setTargetAtTime(0, when, tau);
    for (const s of v.sources) s.stop(when + tau * 8);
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
    gain.gain.value = (this.tone === "felt" ? 0.09 : 0.03) * Math.exp(-(when - v.start) / 3); // recorded hot; about 30 dB down is realistic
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

  /** Best loaded recording: nearest pitch, then the strike just above this one, which can be softened to fit. */
  private pick(midi: number, v: number) {
    let best: Recording | null = null;
    let cost = Infinity;
    for (const n of this.notes) {
      const c = Math.abs(n.root - midi) + layerCost(LAYER_CENTRE[n.layer] - v);
      if (c < cost) [best, cost] = [n, c];
    }
    if (best && Math.abs(best.root - midi) <= 3) return best;
    for (const n of this.starters) {
      const c = Math.abs(n.root - midi) + 1;
      if (c < cost) [best, cost] = [n, c];
    }
    return best;
  }
}

/** Too bright can be filtered; too dull cannot be fixed. */
const layerCost = (above: number) => (above > -0.06 ? Math.abs(above) : -above * 3) * 0.4;

/** Low-pass cutoff that makes a harder recording pass for a softer strike, or null if it already fits. */
export function brightness(f: number, above: number): number | null {
  return above < 0.04 ? null : Math.max(f * 2, 9000 * 2 ** (-above * 6));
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

/** A warm wooden room: a few early echoes, then decaying noise that loses its treble. Seeded, so renders repeat. */
function makeRoom(ctx: BaseAudioContext) {
  const rate = ctx.sampleRate;
  const n = Math.floor(rate * 1.9);
  const buf = ctx.createBuffer(2, n, rate);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const echoes = [[0.011, 0.017, 0.029, 0.041], [0.013, 0.021, 0.026, 0.047]];
  const pre = Math.floor(0.02 * rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / (n - pre);
      lp += (rand() - lp) * (0.42 * (1 - t) ** 2 + 0.04);
      d[i] = lp * Math.min(1, t * 40) * Math.exp(-6.5 * t);
    }
    echoes[ch].forEach((at, i) => (d[Math.floor(at * rate)] += 0.5 * 0.7 ** i));
  }
  return buf;
}

/** What the undamped strings answer with when the pedal is down: every string from A1 to C6, faintly ringing. */
function makeSympathy(ctx: BaseAudioContext) {
  const rate = ctx.sampleRate;
  const n = Math.floor(rate * 2.2);
  const buf = ctx.createBuffer(2, n, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let midi = 33; midi <= 84; midi++) {
      // A decaying sine by recurrence: two multiplies a sample, so this is quick on a phone.
      const w = (2 * Math.PI * 440 * 2 ** ((midi - 69 + (ch ? 0.02 : -0.02)) / 12)) / rate;
      const r = Math.exp(-1 / (rate * (0.9 - (midi - 33) * 0.01)));
      const a = 2 * r * Math.cos(w);
      let y1 = Math.sin(w * (midi * 7 + ch * 3)) * 0.02;
      let y2 = Math.sin(w * (midi * 7 + ch * 3 - 1)) * 0.02;
      for (let i = 0; i < n; i++) {
        const y = a * y1 - r * r * y2;
        d[i] += y;
        y2 = y1;
        y1 = y;
      }
    }
    const fade = Math.floor(rate * 0.03);
    for (let i = 0; i < fade; i++) d[i] *= i / fade;
  }
  return buf;
}

/** How many times over full level the sound may go before a curve runs out. */
const ROOMY = 6;
/** Average loudness that is left alone. One note, or a gentle chord, stays under it. */
const COMFORT = 0.1;
/** How much to turn down (0 = nothing) for an average loudness, itself scaled by ROOMY. */
export function easeOff(x: number) {
  const over = (Math.abs(x) * ROOMY) / COMFORT;
  return over <= 1 ? 0 : over ** -0.8 - 1;
}
/** Straight line up to 0.6, then a smooth shoulder that never passes 1. */
export function shoulder(x: number) {
  const a = Math.abs(x);
  return Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.38 * Math.tanh((a - 0.6) / 0.38));
}
function curve(f: (x: number) => number) {
  const n = 8193;
  return Float32Array.from({ length: n }, (_, i) => f((i / (n - 1)) * 2 - 1));
}
