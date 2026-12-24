/**
 * Song time. The audio clock is the truth, but it moves in steps, so the
 * page's own smooth clock carries it between them.
 */
export type Times = { audio: () => number; page: () => number };

export class Clock {
  rate = 1;
  private times: Times;
  private anchor = 0; // audio time when the song was at `song`
  private song = 0;
  private stopped: number | null = 0;
  /** Audio seconds minus page seconds, smoothed. */
  private lead = 0;

  constructor(times: Times) {
    this.times = times;
    this.lead = times.audio() - times.page() / 1000;
  }

  /** Call once a frame. */
  sync() {
    const seen = this.times.audio() - this.times.page() / 1000;
    const off = seen - this.lead;
    // A big jump is real (the audio stopped and started); a small one is the clock's own step.
    this.lead = Math.abs(off) > 0.08 ? seen : this.lead + off * 0.01;
  }
  /** Audio time at a moment on the page's clock, such as an event's timestamp. */
  audioAt(pageMs: number) {
    return pageMs / 1000 + this.lead;
  }
  songAt(pageMs: number) {
    return this.stopped ?? this.song + (this.audioAt(pageMs) - this.anchor) * this.rate;
  }
  now() {
    return this.songAt(this.times.page());
  }
  /** When a moment in the song is due on the audio clock. */
  due(song: number) {
    return this.anchor + (song - this.song) / this.rate;
  }
  start(song: number, rate = this.rate, inSeconds = 0) {
    this.lead = this.times.audio() - this.times.page() / 1000;
    this.rate = rate;
    this.song = song;
    this.anchor = this.times.audio() + inSeconds;
    this.stopped = null;
  }
  /** Change place and speed without a gap: `song` becomes the time at exactly the moment `from` was due. */
  jump(from: number, song: number, rate: number) {
    this.anchor = this.due(from);
    this.song = song;
    this.rate = rate;
  }
  stop() {
    this.stopped = this.now();
    return this.stopped;
  }
  get running() {
    return this.stopped === null;
  }
}

/**
 * Even steps from one picture to the next. Browsers report frame times with a
 * little noise; tiles moved by those times shiver, so this counts whole screen
 * refreshes instead and lets the noise average out.
 */
export class Pacer {
  /** Milliseconds between refreshes, learned from the screen. */
  period = 1000 / 60;
  private at = 0;
  private last = 0;

  next(ms: number) {
    const gap = ms - this.last;
    this.last = ms;
    if (gap <= 0 || gap > 100) return (this.at = ms);
    if (gap < this.period * 1.5) this.period += (gap - this.period) * 0.08;
    this.at += Math.max(1, Math.round(gap / this.period)) * this.period;
    const off = ms - this.at;
    this.at = Math.abs(off) > this.period * 0.6 ? ms : this.at + off * 0.08;
    return this.at;
  }
}
