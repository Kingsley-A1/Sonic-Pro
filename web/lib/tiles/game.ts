/** One performance: the clock, the rules, the sound and the picture, kept in step. */
import type { PianoEngine } from "../engine.ts";
import type { Chart, Sound } from "./chart.ts";
import { Clock, Pacer } from "./clock.ts";
import { AHEAD, ENDLESS_STEP, LEAD_IN, PUMP_MS, RESUME, type Level } from "./config.ts";
import { Judge, type Outcome, type Tally } from "./judge.ts";
import type { Stage } from "./stage.ts";

export type Mode = "song" | "practice" | "endless";
export type Phase = "ready" | "playing" | "paused" | "failed" | "finished";
export type Options = {
  mode: Mode;
  /** Practice can slow the music down. */
  rate: number;
  /** How quickly tiles travel, without touching the music. */
  speed: number;
  noFail: boolean;
  backing: number;
  /** Seconds this player's taps arrive late, from calibration. */
  offset: number;
};
export type Result = { level: Level; mode: Mode; tally: Tally; accuracy: number; stars: number; laps: number; counted: boolean; slid: boolean };

const MELODY = 0.6;
const BACKING = 0.34;
/** How long the lights go on moving after the music stops, in ms. */
const SETTLE = 4000;

type Cue = Sound & { velocity: number };

export class Game {
  phase: Phase = "ready";
  readonly judge: Judge;
  laps = 0;
  private chart: Chart;
  private clock: Clock;
  private ctx: AudioContext;
  private engine: PianoEngine;
  private stage: Stage;
  private options: Options;
  private onPhase: (phase: Phase) => void;
  private cues: Cue[];
  private nextCue = 0;
  /** Runs of quick notes set going by a hit. */
  private tails: Cue[] = [];
  private pump: ReturnType<typeof setInterval> | undefined;
  private frame = 0;
  private awake = 0;
  private pacer = new Pacer();
  /** The device's own sound delay, smoothed: phones report it with a wobble the tiles would otherwise copy. */
  private delay = 0;
  private average = 0;
  /** After a pause the picture winds back to where the music resumes, rather than jumping. */
  private glide = 0;
  private glided = 1;
  private lastFrame = 0;
  private start: number;
  private travel: number;
  private pausedAt = 0;
  private lock: { release(): Promise<void> } | null = null;

  constructor(audio: { ctx: AudioContext; engine: PianoEngine }, stage: Stage, chart: Chart, options: Options, onPhase: (phase: Phase) => void) {
    this.ctx = audio.ctx;
    this.engine = audio.engine;
    this.stage = stage;
    this.chart = chart;
    this.options = options;
    this.onPhase = onPhase;
    this.clock = new Clock({ audio: () => this.ctx.currentTime, page: () => performance.now() });
    this.judge = new Judge(chart, options.noFail || options.mode === "practice" ? Infinity : undefined);
    this.travel = chart.travel / options.speed;
    this.start = Math.min(chart.start, chart.tiles[0].at - this.travel - LEAD_IN);
    const soft = (at: number) => (at > chart.fade ? 1 - (at - chart.fade) / (chart.end - chart.fade) : 1);
    this.cues = [
      ...chart.intro.map((s) => ({ ...s, velocity: MELODY * 0.85 })),
      ...chart.backing.map((s) => ({ ...s, velocity: BACKING * options.backing * soft(s.at) })),
    ].filter((c) => c.velocity > 0).sort((a, z) => a.at - z.at);
    stage.open(chart, this.judge, this.travel);
  }

  /** Audio already on its way to the ear, plus how late this player's taps land. */
  private get lag() {
    return (this.delay + this.options.offset) * this.clock.rate;
  }
  private get reported() {
    return Math.min(0.3, Math.max(0, this.ctx.outputLatency || this.ctx.baseLatency || 0));
  }

  play() {
    if (this.phase === "playing") return;
    const from = this.phase === "paused" ? Math.max(this.start, this.pausedAt - RESUME * this.clock.rate) : this.start;
    this.clock.start(from, this.phase === "paused" ? this.clock.rate : this.options.rate, 0.05);
    if (this.phase === "paused") [this.glide, this.glided] = [this.pausedAt - from, 0];
    if (this.phase === "ready" || Math.abs(this.reported - this.delay) > 0.1) this.delay = this.average = this.reported;
    this.set("playing");
    this.pump = setInterval(this.feed, PUMP_MS);
    this.feed();
    document.addEventListener("visibilitychange", this.interrupt);
    addEventListener("blur", this.letGo);
    this.ctx.addEventListener("statechange", this.interrupt);
    navigator.mediaDevices?.addEventListener?.("devicechange", this.pause);
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.draw);
    const { wakeLock } = navigator as { wakeLock?: { request(kind: "screen"): Promise<{ release(): Promise<void> }> } };
    wakeLock?.request("screen").then((l) => (this.phase === "playing" ? (this.lock = l) : void l.release())).catch(() => {});
  }

  pause = () => {
    if (this.phase !== "playing") return;
    this.pausedAt = this.clock.stop();
    this.letGo();
    this.quiet();
    // Anything already handed to the audio clock was cut short, so hand it over again.
    while (this.nextCue > 0 && this.cues[this.nextCue - 1].at >= this.pausedAt) this.nextCue--;
    this.set("paused");
  };
  private interrupt = () => {
    if (document.hidden || this.ctx.state !== "running") this.pause();
  };

  close() {
    this.quiet();
    cancelAnimationFrame(this.frame);
  }
  private quiet() {
    clearInterval(this.pump);
    document.removeEventListener("visibilitychange", this.interrupt);
    removeEventListener("blur", this.letGo);
    this.ctx.removeEventListener("statechange", this.interrupt);
    navigator.mediaDevices?.removeEventListener?.("devicechange", this.pause);
    this.engine.allOff();
    void this.lock?.release().catch(() => {});
    this.lock = null;
  }
  private set(phase: Phase) {
    this.phase = phase;
    this.awake = performance.now() + SETTLE;
    this.onPhase(phase);
  }

  get result(): Result {
    const { judge, options, chart, laps } = this;
    return {
      level: chart.level, mode: options.mode, tally: judge.tally, accuracy: judge.accuracy, stars: judge.stars, laps, slid: judge.slid > 0,
      counted: options.mode !== "practice",
    };
  }

  // ---- the player ----

  /** `stamp` is when the finger landed, which may be earlier than now, and `y` how far down the screen. */
  press(lane: number, stamp: number, y?: number) {
    if (this.phase !== "playing") return;
    const at = this.clock.songAt(stamp) - this.lag;
    this.settle(this.judge.tick(at));
    if (this.phase !== "playing") return;
    const r = this.judge.press(lane, at, y === undefined ? -1 : this.stage.tileAt(lane, y));
    if (r.kind === "hit") {
      const { sound, tail, weight, hold } = r.tile;
      const now = this.ctx.currentTime;
      const v = MELODY + 0.12 * weight + (r.grade === "perfect" ? 0.05 : 0);
      const until = hold ? undefined : now + Math.max(0.2, sound.length / this.clock.rate);
      sound.pitches.forEach((p, i) => this.engine.noteOn(p, i ? v * 0.8 : v, now, until));
      if (tail.length) this.tails.push(...tail.map((t) => ({ ...t, velocity: v * 0.85 })));
    } else if (r.kind === "wrong") this.thud();
    this.stage.show(r, lane, y);
    this.settle(this.judge.tick(at));
  }
  /** A finger that is already down has crossed into another lane. */
  move(from: number, to: number, stamp: number) {
    if (this.phase !== "playing") return;
    const at = this.clock.songAt(stamp) - this.lag;
    this.settle(this.judge.tick(at));
    const r = this.judge.move(from, to);
    if (!r) return;
    this.stage.lift(from);
    this.stage.show(r, to);
    this.settle(this.judge.tick(at));
  }
  /** Is the first slide of the song about to arrive, or under way? */
  get slideNear() {
    const first = this.chart.tiles.find((t) => t.steps.length);
    const now = this.clock.now();
    return this.phase === "playing" && !!first && now > first.at - this.travel && now < first.end + 0.3;
  }
  release(lane: number, stamp: number) {
    this.stage.lift(lane);
    if (this.phase !== "playing") return;
    const r = this.judge.release(lane, this.clock.songAt(stamp) - this.lag);
    if (r) this.settle([r]);
  }
  private letGo = () => {
    for (let l = 0; l < this.chart.lanes; l++) this.release(l, performance.now());
  };

  private settle(outcomes: Outcome[]) {
    for (const o of outcomes) {
      if (o.kind === "step") {
        const { sound, tail } = o.step;
        this.sound({ ...sound, velocity: MELODY + 0.04 }, this.behind);
        if (tail.length) this.tails.push(...tail.map((t) => ({ ...t, velocity: MELODY * 0.85 })));
      }
      if (o.kind === "held" && o.tile.hold) for (const p of o.tile.sound.pitches) this.engine.noteOff(p);
      this.stage.show(o);
    }
    if (this.judge.tally.lives <= 0 && this.phase === "playing") {
      this.clock.stop();
      this.quiet();
      this.stage.fall();
      this.set("failed");
    }
  }

  /** A wrong tap is a soft knock on wood, never a wrong note. */
  private thud() {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(62, t + 0.06);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.11);
    o.connect(g).connect(this.engine.output);
    o.start(t);
    o.stop(t + 0.12);
    o.onended = () => g.disconnect();
  }

  // ---- the music ----

  private feed = () => {
    if (this.phase !== "playing") return;
    const upTo = this.clock.now() + AHEAD * this.clock.rate;
    while (this.nextCue < this.cues.length && this.cues[this.nextCue].at <= upTo) this.sound(this.cues[this.nextCue++]);
    if (this.tails.length) {
      this.tails = this.tails.filter((t) => t.at > upTo || (this.sound(t, this.behind), false));
    }
  };
  /**
   * How late the player's own notes run, in seconds. People play to what they hear, so with Bluetooth
   * a hit sounds a little after the backing. Notes that follow a hit keep the same distance.
   */
  private get behind() {
    return this.lag / this.clock.rate;
  }
  private sound(c: Cue, late = 0) {
    const now = this.ctx.currentTime;
    const due = this.clock.due(c.at) + late;
    if (due < now - 0.12) return; // the moment has gone
    const when = Math.max(now, due);
    for (const p of c.pitches) this.engine.noteOn(p, c.velocity, when, when + Math.max(0.12, c.length / this.clock.rate));
  }

  // ---- the picture ----

  /** Draw again after the screen changed size, even if the picture had come to rest. */
  refresh() {
    this.awake = Math.max(this.awake, performance.now() + 300);
    if (!this.frame) this.frame = requestAnimationFrame(this.draw);
  }
  private draw = (stamp: number) => {
    // Once a paused or finished picture has settled it stands still, and stops using the battery.
    this.frame = this.phase === "playing" || stamp < this.awake ? requestAnimationFrame(this.draw) : 0;
    if (this.phase === "playing") {
      this.clock.sync();
      // Phones report their sound delay with a wobble. Follow its average, and never faster than an eye could miss.
      this.average += (this.reported - this.average) * 0.02;
      this.delay += Math.max(-0.0002, Math.min(0.0002, this.average - this.delay));
      const heard = this.clock.now() - this.lag;
      this.settle(this.judge.tick(heard));
      if (heard >= this.chart.end) this.lap();
    }
    // Tiles are placed for the moment this picture will be seen: the next refresh.
    const shown = this.pacer.next(stamp);
    this.glided = Math.min(1, this.glided + Math.min(0.05, (shown - this.lastFrame) / 1000) / 0.6);
    const k = this.glided;
    const back = this.glide * (1 - k * k * (3 - 2 * k)); // sets off and arrives gently
    this.lastFrame = shown;
    this.stage.draw(this.clock.songAt(shown + this.pacer.period) - this.lag + back, shown);
  };
  private lap() {
    if (this.options.mode !== "endless") {
      this.clock.stop();
      this.quiet();
      this.stage.finale();
      return this.set("finished");
    }
    this.laps++;
    this.clock.jump(this.chart.end, this.start, this.clock.rate * ENDLESS_STEP);
    this.nextCue = 0;
    this.tails = [];
    this.judge.again();
    this.stage.announce("Faster");
  }
}
