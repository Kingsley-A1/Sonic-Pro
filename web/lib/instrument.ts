/**
 * The one live piano. Touch, mouse, computer keys, MIDI and the song guide all
 * come through here; the views listen for events and light their own keys.
 * Notes never pass through React state, so a render can't delay a sound.
 */
import { PianoEngine } from "./engine.ts";
import { Patience, loadPiano } from "./loader.ts";
import { ALL_TIPS, nextTip, type Did, type Tip } from "./coach.ts";
import { MAX_SECONDS, Recorder, toFile, type MicProblem } from "./recorder.ts";
import type { Song } from "./songs.ts";
import { Tape, type Note, type Tune } from "./tape.ts";
import type { ToneId } from "./tones.ts";

export type Take = { url: string; blob: Blob; seconds: number; tune: Tune; voice: boolean; file: File | null };

export type InstrumentEvent =
  | { type: "on"; midi: number; velocity: number }
  | { type: "off"; midi: number }
  | { type: "guide"; midi: number | null };
export type Status = {
  /** Ready once every key has a piano sound. Better recordings keep arriving after that. */
  load: "idle" | "loading" | "ready";
  /** The network has stopped answering; still trying. */
  stuck: boolean;
  progress: number;
  missing: number;
  song: Song | null;
  step: number;
  listening: boolean;
  finished: boolean;
  pedal: boolean;
  midi: string | null;
  tone: ToneId;
  recording: "off" | "starting" | "on" | "saving";
  recordingSince: number;
  take: Take | null;
  micProblem: MicProblem | null;
  playingTune: boolean;
  tip: Tip | null;
};

const LEFT_HAND = 0.3;
/** Notes are handed to the audio clock this far ahead, so a busy screen can't make the rhythm stumble. */
const AHEAD = 0.09;
/** Sound handed to the speaker at a time, in seconds. A device that can't keep up crackles, so it gets the next size. */
const BUFFERS = [0.02, 0.035, 0.05];
const BUFFER_KEY = "sonic-piano:buffer";
type Watched = AudioContext & { playbackStats?: { underrunEvents: number } };
const TIPS_KEY = "sonic-piano:tips";

class Instrument {
  status: Status = {
    load: "idle", stuck: false, progress: 0, missing: 0, song: null, step: 0,
    listening: false, finished: false, pedal: false, midi: null,
    tone: "grand", recording: "off", recordingSince: 0, take: null, micProblem: null, playingTune: false, tip: null,
  };
  private recorder: Recorder | null = null;
  private tape: Tape | null = null;
  private limit: ReturnType<typeof setTimeout> | undefined;
  private done = new Set<Did>();
  private presses = 0;
  private patience = new Patience((stuck) => this.set({ stuck }));
  /** Call when the keys are fully drawn: the sounds wait their turn behind the screen. */
  drawn = () => {};
  private screen = new Promise<void>((ok) => (this.drawn = ok));
  private sounding = () => {};
  private starter = new Promise<void>((ok) => (this.sounding = ok));
  private lastPress = 0;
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

  load() {
    if (this.status.load !== "idle") return;
    this.set({ load: "loading" });
    this.recallTips();
    // iOS: play even when the ring switch is on silent, like any music app.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = "playback";
    const ctx = (this.ctx = new AudioContext({ latencyHint: BUFFERS[this.bufferSize()] }));
    this.watchForGaps(ctx);
    const engine = (this.engine = new PianoEngine(ctx));
    engine.tone = this.status.tone;
    engine.output.connect(ctx.destination);
    document.addEventListener("visibilitychange", this.onVisibility);
    const idle = globalThis.requestIdleCallback ?? ((fn: () => void) => setTimeout(fn, 1500));
    void loadPiano(engine, ctx, this.patience, {
      screen: Promise.race([this.screen, new Promise((ok) => setTimeout(ok, 20_000))]),
      onStarter: () => {
        this.set({ load: "ready" });
        this.sounding();
        idle(() => engine.prepare());
      },
      onProgress: (done, total, missing) => {
        // Nothing on screen shows the steps in between, so don't redraw for them.
        if (done === total) this.set({ load: "ready", progress: 1, missing });
      },
    }).catch(() => {});
  }
  private bufferSize() {
    try {
      return Math.min(BUFFERS.length - 1, Math.max(0, Number(localStorage.getItem(BUFFER_KEY)) || 0));
    } catch {
      return 0;
    }
  }
  /** Where the browser reports gaps in the sound, remember to start with a safer buffer next time. */
  private watchForGaps(ctx: Watched) {
    if (!ctx.playbackStats) return;
    const size = this.bufferSize();
    let before = -1;
    let gaps = 0;
    const timer = setInterval(() => {
      const now = ctx.playbackStats!.underrunEvents;
      // Only gaps someone could have heard: while playing, and not while the page was still starting.
      if (before >= 0 && performance.now() - this.lastPress < 5000 && this.lastPress) gaps += now - before;
      before = now;
      if (gaps < 3) return;
      clearInterval(timer);
      try {
        localStorage.setItem(BUFFER_KEY, String(Math.min(BUFFERS.length - 1, size + 1)));
      } catch {
        // private browsing
      }
    }, 4000);
  }
  /** A good moment for heavy work: the first sound has arrived and nobody is mid-phrase. Never waits for long. */
  async lull() {
    const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
    await Promise.race([this.starter, pause(4000)]);
    for (let i = 0; i < 20 && performance.now() - this.lastPress < 700 && this.lastPress; i++) await pause(300);
  }
  retry = () => this.patience.hurry();

  /** Hand the piano over to the tiles game. Everything else falls silent first. */
  async stage() {
    this.setPedal(false);
    this.choose(null);
    this.load();
    await this.starter;
    await this.ctx!.resume();
    return { ctx: this.ctx!, engine: this.engine! };
  }

  /** Out of sight: let go of every key and rest the audio, which otherwise drains the battery. */
  private onVisibility = () => {
    const { recording, listening, playingTune } = this.status;
    if (!document.hidden) return this.unlock();
    if (recording !== "off" || listening || playingTune) return;
    this.engine?.allOff();
    if (this.status.pedal) this.set({ pedal: false });
    setTimeout(() => document.hidden && this.status.recording === "off" && void this.ctx?.suspend(), 400);
  };

  /** Browsers keep audio off until the visitor touches the page. */
  unlock = () => {
    if (this.ctx && this.ctx.state !== "running") void this.ctx.resume();
  };

  /** A person pressed a key. */
  press(midi: number, velocity: number, chord?: number[]) {
    this.unlock();
    for (const n of chord ?? [midi]) this.sound(n, n === midi ? velocity : velocity * 0.75);
    this.presses++;
    this.lastPress = performance.now();
    if (velocity > 0.75) this.did("loud");
    this.did("play");
    this.emit({ type: "on", midi, velocity });
    const { song, step, listening } = this.status;
    if (song && !listening && song.steps[step]?.note === midi) this.advance(song, step, velocity);
  }
  release(midi: number, chord?: number[]) {
    const off = () => {
      for (const n of chord ?? [midi]) this.hush(n);
    };
    // The very first tap unlocks audio only as the finger lifts, so let that note ring briefly.
    if (this.ctx && this.ctx.state !== "running") this.later(off, 700);
    else off();
    this.emit({ type: "off", midi });
  }

  setPedal(pedal: boolean) {
    if (pedal === this.status.pedal) return;
    this.engine?.setPedal(pedal);
    this.tape?.setPedal(pedal, this.now);
    this.set({ pedal });
  }

  setTone(tone: ToneId) {
    this.silence();
    if (this.engine) this.engine.tone = tone;
    if (this.status.pedal) this.engine?.setPedal(true);
    this.did("tone");
    this.set({ tone });
  }

  private get now() {
    return this.ctx?.currentTime ?? 0;
  }
  /** Every sounded note goes through these two, so the tape misses nothing. */
  private sound(midi: number, velocity: number, when = this.now) {
    this.engine?.noteOn(midi, velocity, when);
    this.tape?.noteOn(midi, velocity, when);
  }
  private silence() {
    this.engine?.allOff();
    this.tape?.releaseAll(this.now);
  }
  private hush(midi: number, when = this.now) {
    this.engine?.noteOff(midi, when);
    this.tape?.noteOff(midi, when);
  }

  // ---- guide for new players ----

  did(what: Did) {
    if (!this.done.has(what)) {
      this.done.add(what);
      try {
        localStorage.setItem(TIPS_KEY, [...this.done].join());
      } catch {
        // private browsing: tips simply return next time
      }
    }
    this.refreshTip();
  }
  skipTips() {
    ALL_TIPS.forEach((t) => this.done.add(t));
    this.did("play");
  }
  private recallTips() {
    try {
      (localStorage.getItem(TIPS_KEY) ?? "").split(",").forEach((t) => t && this.done.add(t as Did));
    } catch {
      // storage unavailable
    }
    this.refreshTip();
  }
  private refreshTip() {
    const tip = nextTip(this.done, this.presses);
    if (tip?.id !== this.status.tip?.id) this.set({ tip });
  }

  // ---- recording ----

  async record(withVoice: boolean) {
    if (!this.ctx || !this.engine || this.status.recording !== "off") return;
    this.unlock();
    this.forgetTake();
    this.set({ recording: "starting", micProblem: null });
    this.recorder = new Recorder(this.ctx, this.engine.output);
    let micProblem: MicProblem | null;
    try {
      micProblem = await this.recorder.start(withVoice);
    } catch {
      micProblem = "missing";
    }
    if (micProblem) return this.set({ recording: "off", micProblem });
    this.tape = new Tape(this.now, this.status.pedal);
    this.voiceTake = withVoice;
    this.did("record");
    this.set({ recording: "on", recordingSince: performance.now() });
    this.limit = setTimeout(() => void this.stopRecording(), MAX_SECONDS * 1000);
  }
  private voiceTake = false;
  async stopRecording() {
    if (this.status.recording !== "on" || !this.recorder || !this.tape) return;
    clearTimeout(this.limit);
    const seconds = (performance.now() - this.status.recordingSince) / 1000;
    const notes = this.tape.finish(this.now);
    this.tape = null;
    this.set({ recording: "saving" });
    const blob = await this.recorder.stop();
    this.recorder = null;
    const take: Take = {
      url: URL.createObjectURL(blob), blob, seconds, tune: { tone: this.status.tone, notes }, voice: this.voiceTake, file: null,
    };
    this.set({ recording: "off", take });
    // Prepare the file now: phones only allow sharing within a moment of the tap.
    const stamp = new Date().toLocaleString("sv").slice(0, 16).replace(":", ".");
    const file = await toFile(blob, `Sonic Piano ${stamp}`).catch(() => null);
    if (file && this.status.take === take) this.set({ take: { ...take, file } });
  }
  forgetTake() {
    if (this.status.take) URL.revokeObjectURL(this.status.take.url);
    this.set({ take: null });
  }

  // ---- song guide ----

  choose(song: Song | null) {
    this.stopTimers();
    if (song) this.did("song");
    this.set({ song, step: 0, listening: false, finished: false, playingTune: false });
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
    const beat = 60 / song.bpm;
    const t0 = this.now;
    for (const [midi, at] of song.steps[step].left ?? []) {
      this.playNote({ at: at * beat, midi, velocity, length: beat * 1.6 }, t0, false);
    }
  }

  /** Sound a note at an exact moment on the audio clock, and light its key when it is heard. */
  private playNote(n: Note, t0: number, light = true, then?: () => void) {
    const on = t0 + n.at;
    const off = on + n.length;
    this.at(on - AHEAD, () => this.sound(n.midi, n.velocity, Math.max(this.now, on)));
    this.at(off - AHEAD, () => this.hush(n.midi, Math.max(this.now, off)));
    if (!light) return;
    this.at(on, () => {
      this.lit.add(n.midi);
      this.emit({ type: "on", midi: n.midi, velocity: n.velocity });
      then?.();
    });
    this.at(off, () => {
      this.lit.delete(n.midi);
      this.emit({ type: "off", midi: n.midi });
    });
  }
  private lit = new Set<number>();

  /** The piano plays the song itself, lighting the keys. */
  async listen() {
    const { song } = this.status;
    if (!song) return;
    this.stopTimers();
    this.set({ listening: true, step: 0, finished: false });
    this.emit({ type: "guide", midi: null });
    await this.ctx?.resume();
    if (!this.status.listening) return;
    const beat = 60 / song.bpm;
    const t0 = this.now + 0.3;
    let at = 0;
    song.steps.forEach(({ note, beats, left }, i) => {
      // Lean gently into the middle of the tune, and onto the notes the left hand supports.
      const velocity = 0.46 + 0.14 * Math.sin((i / song.steps.length) * Math.PI) + (left ? 0.05 : 0);
      this.playNote({ at, midi: note, velocity, length: beats * beat * 0.94 }, t0, true, () => this.set({ step: i + 1 }));
      for (const [midi, after] of left ?? []) {
        this.playNote({ at: at + after * beat, midi, velocity: LEFT_HAND, length: beat * 1.6 }, t0, false);
      }
      at += beats * beat;
    });
    this.at(t0 + at + 0.6, () => this.choose(song));
  }

  /** Play a tune that arrived in a link or was just recorded. */
  async playTune(tune: Tune) {
    this.choose(null);
    if (tune.tone !== this.status.tone) this.setTone(tune.tone);
    this.set({ playingTune: true });
    await this.ctx?.resume();
    if (!this.status.playingTune) return;
    const t0 = this.now + 0.3;
    tune.notes.forEach((n) => this.playNote(n, t0));
    const end = Math.max(...tune.notes.map((n) => n.at + n.length));
    this.at(t0 + end + 0.4, () => this.set({ playingTune: false }));
  }
  stopTune() {
    this.stopTimers();
    this.set({ playingTune: false });
  }

  /** Run something when the audio clock reaches a time. */
  private at(time: number, fn: () => void) {
    this.later(fn, (time - this.now) * 1000);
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
    this.silence();
    this.lit.forEach((midi) => this.emit({ type: "off", midi }));
    this.lit.clear();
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
