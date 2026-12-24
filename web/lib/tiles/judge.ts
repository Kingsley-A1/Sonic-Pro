/** The rules: what a press means, and what it is worth. Knows nothing of screens, sound or clocks. */
import type { Chart, Step, Tile } from "./chart.ts";
import { HOLD_POINTS, HOLD_SLACK, LEVELS, POINTS, SLIDE_AHEAD, SLIDE_POINTS, SLIDE_SLACK, multiplier, starsFor, type Grade } from "./config.ts";

export type Outcome =
  | { kind: "hit"; tile: Tile; grade: Grade; off: number }
  | { kind: "wrong"; lane: number }
  | { kind: "miss"; tile: Tile }
  /** The finger moved along a slide. */
  | { kind: "along"; tile: Tile; lane: number }
  /** A note along a slide was reached. */
  | { kind: "step"; tile: Tile; step: Step }
  /** A hold or slide is over, and this much of it was played. */
  | { kind: "held"; tile: Tile; share: number };

/** A slide under the finger: how far along the finger is, and how many of its notes have been played. */
export type Slide = { tile: Tile; way: number; finger: number; reach: number; done: number };

export type Tally = {
  score: number;
  combo: number;
  best: number;
  lives: number;
  counts: Record<Grade | "miss", number>;
  wrong: number;
  /** 0 to 1, of everything the whole song offers. */
  earned: number;
};

/** Shared by every frame in which nothing happened. */
const NOTHING: Outcome[] = [];

export class Judge {
  readonly chart: Chart;
  readonly tally: Tally;
  /** What each tile has come to: undefined until it is played or missed. */
  readonly fate: (Grade | "miss" | undefined)[];
  /** Tiles being held down now, by lane. */
  readonly holding: (Tile | null)[];
  /** The slide being followed now. */
  slide: Slide | null = null;
  /** Slides followed to their end: how many, and which ones this time round. */
  slid = 0;
  readonly whole = new Set<number>();
  private lanes: Tile[][];
  private next: number[];
  private base = 0;
  private most: number;
  private windows: Record<Grade, number>;
  private reach: number;
  /** Misses found while handling a press, told at the next tick. */
  private late: Tile[] = [];

  constructor(chart: Chart, lives: number = LEVELS[chart.level].lives) {
    this.chart = chart;
    this.windows = LEVELS[chart.level].windows;
    this.reach = Math.max(LEVELS[chart.level].reach, this.windows.good);
    this.fate = new Array(chart.tiles.length);
    this.holding = new Array(chart.lanes).fill(null);
    this.lanes = Array.from({ length: chart.lanes }, (_, l) => chart.tiles.filter((t) => t.lane === l));
    this.next = new Array(chart.lanes).fill(0);
    this.most = chart.tiles.reduce((s, t) => s + POINTS.perfect + (t.hold ? HOLD_POINTS : 0) + t.steps.length * SLIDE_POINTS, 0);
    this.tally = { score: 0, combo: 0, best: 0, lives, counts: { perfect: 0, great: 0, good: 0, miss: 0 }, wrong: 0, earned: 0 };
  }

  /** `at` is the moment in the song when the finger landed, and `touched` the tile it landed on, if it did. */
  press(lane: number, at: number, touched = -1): Outcome {
    // On a keyboard a slide is a roll across the keys: pressing the next one carries it on.
    const s = this.slide;
    if (s) {
      const to = (lane - s.tile.lane) * s.way;
      const from = to > 1 ? s.tile.steps[to - 2] : s.tile;
      if (to > s.reach && to <= s.tile.steps.length && at >= from.at - this.windows.good) return this.follow(s, lane, to);
    }
    let tile = this.lanes[lane][this.next[lane]];
    const after = this.lanes[lane][this.next[lane] + 1];
    // Two tiles close together: a finger on the second, or nearer to it in time, means the second.
    if (after && at > tile.at && (touched === after.id || (touched !== tile.id && Math.abs(at - after.at) < at - tile.at))) {
      this.late.push(tile);
      this.next[lane]++;
      tile = after;
    }
    const off = tile ? at - tile.at : Infinity;
    if (off > this.reach + 1e-9 || off < -(tile?.id === touched ? this.reach : this.windows.good) - 1e-9) {
      this.tally.combo = 0;
      this.tally.wrong++;
      return { kind: "wrong", lane };
    }
    const grade = (["perfect", "great", "good"] as const).find((g) => Math.abs(off) <= this.windows[g] + 1e-9) ?? "good";
    this.next[lane]++;
    this.fate[tile.id] = grade;
    const t = this.tally;
    t.counts[grade]++;
    t.best = Math.max(t.best, ++t.combo);
    this.award(POINTS[grade]);
    if (tile.hold) this.holding[lane] = tile;
    if (tile.steps.length) this.slide = { tile, way: Math.sign(tile.steps[0].lane - lane), finger: lane, reach: 0, done: 0 };
    return { kind: "hit", tile, grade, off };
  }

  /** A finger already down crossed into another lane. */
  move(from: number, to: number): Outcome | null {
    const s = this.slide;
    if (!s || from !== s.finger) return null;
    return this.follow(s, to, (to - s.tile.lane) * s.way);
  }
  private follow(s: Slide, lane: number, to: number): Outcome {
    s.finger = lane;
    s.reach = Math.max(s.reach, Math.min(to, s.tile.steps.length));
    return { kind: "along", tile: s.tile, lane };
  }

  release(lane: number, at: number): Outcome | null {
    const tile = this.holding[lane];
    return tile && this.endHold(tile, at);
  }

  /** Let time pass. Returns whatever it decided. */
  tick(at: number): Outcome[] {
    let out = NOTHING;
    const note = (o: Outcome) => (out === NOTHING ? (out = [o]) : out.push(o));
    for (let lane = 0; lane < this.lanes.length; lane++) {
      const held = this.holding[lane];
      if (held && at >= held.at + held.hold) note(this.endHold(held, at));
    }
    for (let s = this.slide; s; ) {
      const { steps } = s.tile;
      const step = steps[s.done];
      if (s.reach > s.done && at >= step.at - SLIDE_AHEAD) {
        this.tally.best = Math.max(this.tally.best, ++this.tally.combo);
        this.award(SLIDE_POINTS);
        note({ kind: "step", tile: s.tile, step });
        if (++s.done < steps.length) continue;
        this.slid++;
        this.whole.add(s.tile.id);
      } else if (at <= step.at + SLIDE_SLACK) break;
      note({ kind: "held", tile: s.tile, share: s.done / steps.length });
      s = this.slide = null;
    }
    for (let lane = 0; lane < this.lanes.length; lane++) {
      const tiles = this.lanes[lane];
      for (let t = tiles[this.next[lane]]; t && at - t.at > this.reach; t = tiles[this.next[lane]]) {
        this.next[lane]++;
        this.late.push(t);
      }
    }
    for (const t of this.late.splice(0)) {
      this.fate[t.id] = "miss";
      this.tally.counts.miss++;
      this.tally.combo = 0;
      this.tally.lives--;
      note({ kind: "miss", tile: t });
    }
    return out;
  }

  /** Lay the same tiles out again, keeping score, combo and lives. */
  again() {
    this.slide = null;
    this.late = [];
    this.whole.clear();
    this.next.fill(0);
    this.fate.fill(undefined);
    this.base = 0;
    this.tally.earned = 0;
  }

  get accuracy() {
    return this.base / this.most;
  }
  get stars() {
    return starsFor(this.accuracy);
  }

  private endHold(tile: Tile, at: number): Outcome {
    this.holding[tile.lane] = null;
    const kept = at + HOLD_SLACK >= tile.at + tile.hold ? 1 : Math.max(0, (at - tile.at) / tile.hold);
    this.award(HOLD_POINTS * kept);
    return { kind: "held", tile, share: kept };
  }
  private award(points: number) {
    this.base += points;
    this.tally.earned = this.base / this.most;
    this.tally.score += Math.round(points * multiplier(this.tally.combo));
  }
}
