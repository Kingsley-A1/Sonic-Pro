/**
 * The one live piano. Touch, mouse, computer keys, MIDI and the song guide all
 * come through here; the views listen for events and light their own keys.
 * Notes never pass through React state, so a render can't delay a sound.
 */
import { PianoEngine } from "./engine.ts";
import { chooseLayers, loadPiano } from "./loader.ts";
import type { Song } from "./songs.ts";

export type InstrumentEvent =
  | { type: "on"; midi: number; velocity: number }
  | { type: "off"; midi: number }
  | { type: "guide"; midi: number | null };
export type Status = {
  load: "idle" | "loading" | "ready" | "failed";
  progress: number;
  missing: number;
  song: Song | null;
  step: number;
  listening: boolean;
  finished: boolean;
  pedal: boolean;
  midi: string | null;
};

const PLAYABLE_AFTER = 10;
const LEFT_HAND = 0.3;

class Instrument {
  status: Status = {
    load: "idle", progress: 0, missing: 0, song: null, step: 0,
    listening: false, finished: false, pedal: false, midi: null,
  };
  private ctx: AudioContext | null = null;
  private engine: PianoEngine | null = null;
  private listeners = new Set<(e: InstrumentEvent) => void>();
  private watchers = new Set<() => void>();
  private timers = new Set<ReturnType<typeof setTimeout>>();

  subscribe = (fn: (e: InstrumentEvent) => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  watch = (fn: () => void) => {
    this.watchers.add(fn);
    return () => void this.watchers.delete(fn);
  };
  getStatus = () => this.status;
  private emit(e: InstrumentEvent) {
    this.listeners.forEach((fn) => fn(e));
  }
  private set(patch: Partial<Status>) {
    this.status = { ...this.status, ...patch };
    this.watchers.forEach((fn) => fn());
  }

  async load() {
    if (this.status.load === "loading" || this.status.load === "ready") return;
    this.set({ load: "loading", progress: 0, missing: 0 });
    // iOS: play even when the ring switch is on silent, like any music app.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = "playback";
    this.ctx ??= new AudioContext({ latencyHint: "interactive" });
    if (!this.engine) {
      this.engine = new PianoEngine(this.ctx);
      this.engine.output.connect(this.ctx.destination);
    }
    try {
      await loadPiano(this.engine, this.ctx, chooseLayers(), (done, total, failed) => {
        const playable = done - failed >= PLAYABLE_AFTER;
        this.set({ progress: done / total, missing: failed, load: playable ? "ready" : "loading" });
      });
      if ((this.status.load as Status["load"]) !== "ready") this.set({ load: "failed" });
    } catch {
      this.set({ load: "failed" });
    }
  }

  /** Browsers keep audio off until the visitor touches the page. */
  unlock = () => {
    if (this.ctx && this.ctx.state !== "running") void this.ctx.resume();
  };

  /** A person pressed a key. */
  press(midi: number, velocity: number, chord?: number[]) {
    this.unlock();
    for (const n of chord ?? [midi]) this.engine?.noteOn(n, n === midi ? velocity : velocity * 0.75);
    this.emit({ type: "on", midi, velocity });
    const { song, step, listening } = this.status;
    if (song && !listening && song.steps[step]?.note === midi) this.advance(song, step, velocity);
  }
  release(midi: number, chord?: number[]) {
    const off = () => {
      for (const n of chord ?? [midi]) this.engine?.noteOff(n);
    };
    // The very first tap unlocks audio only as the finger lifts, so let that note ring briefly.
    if (this.ctx && this.ctx.state !== "running") this.later(off, 700);
    else off();
    this.emit({ type: "off", midi });
  }

  setPedal(pedal: boolean) {
    this.engine?.setPedal(pedal);
    this.set({ pedal });
  }

  // ---- song guide ----

  choose(song: Song | null) {
    this.stopTimers();
    this.set({ song, step: 0, listening: false, finished: false });
    this.emit({ type: "guide", midi: song?.steps[0].note ?? null });
  }

  private advance(song: Song, step: number, velocity: number) {
    this.playLeft(song, step, Math.min(LEFT_HAND, velocity * 0.6));
    const next = step + 1;
    const finished = next === song.steps.length;
    this.set({ step: next, finished });
    this.emit({ type: "guide", midi: finished ? null : song.steps[next].note });
  }

  private playLeft(song: Song, step: number, velocity: number) {
    const beat = 60000 / song.bpm;
    for (const [midi, at] of song.steps[step].left ?? []) {
      this.later(() => {
        this.engine?.noteOn(midi, velocity);
        this.later(() => this.engine?.noteOff(midi), beat * 1.6);
      }, at * beat);
    }
  }

  /** The piano plays the song itself, lighting the keys. */
  listen() {
    const { song } = this.status;
    if (!song) return;
    this.unlock();
    this.stopTimers();
    this.set({ listening: true, step: 0, finished: false });
    this.emit({ type: "guide", midi: null });
    const beat = 60000 / song.bpm;
    let t = 250;
    song.steps.forEach(({ note, beats }, i) => {
      const velocity = 0.5 + 0.1 * Math.sin((i / song.steps.length) * Math.PI) + (Number.isInteger(t) ? 0 : 0.02);
      this.later(() => {
        this.engine?.noteOn(note, velocity);
        this.emit({ type: "on", midi: note, velocity });
        this.playLeft(song, i, LEFT_HAND);
        this.set({ step: i + 1 });
      }, t);
      this.later(() => {
        this.engine?.noteOff(note);
        this.emit({ type: "off", midi: note });
      }, t + beats * beat * 0.94);
      t += beats * beat;
    });
    this.later(() => this.choose(song), t + 600);
  }

  private later(fn: () => void, ms: number) {
    if (ms <= 0) return fn();
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }
  private stopTimers() {
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.engine?.allOff();
    if (this.status.listening) this.status.song?.steps.forEach((s) => this.emit({ type: "off", midi: s.note }));
    if (this.status.pedal) this.engine?.setPedal(true);
  }

  // ---- real keyboards ----

  async connectMidi() {
    try {
      const access = await navigator.requestMIDIAccess();
      const attach = () => {
        const inputs = [...access.inputs.values()].filter((i) => i.state === "connected");
        inputs.forEach((i) => (i.onmidimessage = this.onMidi));
        this.set({ midi: inputs[0]?.name ?? "No keyboard found. Plug one in." });
      };
      access.onstatechange = attach;
      attach();
    } catch {
      this.set({ midi: "This browser blocked MIDI access." });
    }
  }
  private onMidi = (e: MIDIMessageEvent) => {
    const [status, a, b] = e.data ?? [];
    const kind = status & 0xf0;
    if (kind === 0x90 && b > 0) this.press(a, b / 127);
    else if (kind === 0x80 || kind === 0x90) this.release(a);
    else if (kind === 0xb0 && a === 64) this.setPedal(b >= 64);
  };
}

export const instrument = new Instrument();
