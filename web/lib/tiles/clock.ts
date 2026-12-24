/**
 * Song time. The audio clock is the truth, but on many phones it moves in
 * steps of up to a tenth of a second. Tiles that followed it would jump, so the
 * page's own smooth clock carries the song, and is steered towards the audio
 * clock too gently for an eye to notice.
 */
const STEER = 0.02; // at most 2% faster or slower while putting itself right
const LOST = 0.15; // further out than this, the audio really did stop: go straight there
const WINDOW = 300; // ms
export type Times = { audio: () => number; page: () => number };

export class Clock {
  rate = 1;
  private times: Times;
  private anchor = 0; // audio time when the song was at `song`
  private song = 0;
  private stopped: number | null = 0;
  /** Audio seconds minus page seconds. */
  private lead = 0;
  /** The highest lead seen in each of the last few windows of time. */
  private peaks: number[] = [];
  private since = 0;
  private last = 0;
  private settling = 0;

  constructor(times: Times) {
    this.times = times;
    this.lead = times.audio() - times.page() / 1000;
  }

  /** Call once a frame. */
  sync() {
    const page = this.times.page();
    const seen = this.times.audio() - page / 1000;
    const passed = Math.min(0.1, Math.max(0, (page - this.last) / 1000));
    this.last = page;
    // A clock that moves in steps is only right just after each one, so the highest reading is the true one.
    const { peaks } = this;
    if (!peaks.length || page - this.since > WINDOW) {
      this.since = page;
      peaks.push(seen);
      if (peaks.length > 4) peaks.shift();
    } else peaks[peaks.length - 1] = Math.max(peaks[peaks.length - 1], seen);
    const off = Math.max(...peaks) - this.lead;
    if (page < this.settling) this.lead += Math.max(0, off); // nothing is on screen yet
    else if (Math.abs(off) > LOST) this.lead += off;
    else this.lead += Math.max(-STEER * passed, Math.min(STEER * passed, off));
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
    const page = this.times.page();
    const seen = this.times.audio() - page / 1000;
    // What was learned before a pause still holds, unless the audio was stopped in between.
    if (!this.peaks.length || Math.abs(seen - this.lead) > LOST) {
      this.lead = seen;
      this.settling = page + 500;
    }
    this.peaks = [];
    this.last = page;
    this.rate = rate;
    this.song = song;
    this.anchor = this.audioAt(page) + inSeconds;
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
