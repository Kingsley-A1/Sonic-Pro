/** The rules: what a press means, and what it is worth. Knows nothing of screens, sound or clocks. */
import type { Chart, Tile } from "./chart.ts";
import { HOLD_POINTS, HOLD_SLACK, LEVELS, POINTS, multiplier, starsFor, type Grade } from "./config.ts";

export type Outcome =
  | { kind: "hit"; tile: Tile; grade: Grade; off: number }
  | { kind: "wrong"; lane: number }
  | { kind: "miss"; tile: Tile }
  | { kind: "held"; tile: Tile; share: number };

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
  private lanes: Tile[][];
  private next: number[];
  private base = 0;
  private most: number;
  private windows: Record<Grade, number>;

  constructor(chart: Chart, lives: number = LEVELS[chart.level].lives) {
    this.chart = chart;
    this.windows = LEVELS[chart.level].windows;
    this.fate = new Array(chart.tiles.length);
    this.holding = new Array(chart.lanes).fill(null);
    this.lanes = Array.from({ length: chart.lanes }, (_, l) => chart.tiles.filter((t) => t.lane === l));
    this.next = new Array(chart.lanes).fill(0);
    this.most = chart.tiles.reduce((s, t) => s + POINTS.perfect + (t.hold ? HOLD_POINTS : 0), 0);
    this.tally = { score: 0, combo: 0, best: 0, lives, counts: { perfect: 0, great: 0, good: 0, miss: 0 }, wrong: 0, earned: 0 };
  }

  /** `at` is the moment in the song when the finger landed. */
  press(lane: number, at: number): Outcome {
    const tile = this.lanes[lane][this.next[lane]];
    const off = tile ? at - tile.at : Infinity;
    if (Math.abs(off) > this.windows.good + 1e-9) {
      this.tally.combo = 0;
      this.tally.wrong++;
      return { kind: "wrong", lane };
    }
    const grade = (["perfect", "great", "good"] as const).find((g) => Math.abs(off) <= this.windows[g] + 1e-9)!;
    this.next[lane]++;
    this.fate[tile.id] = grade;
    const t = this.tally;
    t.counts[grade]++;
    t.best = Math.max(t.best, ++t.combo);
    this.award(POINTS[grade]);
    if (tile.hold) this.holding[lane] = tile;
    return { kind: "hit", tile, grade, off };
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
    for (let lane = 0; lane < this.lanes.length; lane++) {
      const tiles = this.lanes[lane];
      for (let t = tiles[this.next[lane]]; t && at - t.at > this.windows.good; t = tiles[this.next[lane]]) {
        this.next[lane]++;
        this.fate[t.id] = "miss";
        this.tally.counts.miss++;
        this.tally.combo = 0;
        this.tally.lives--;
        note({ kind: "miss", tile: t });
      }
    }
    return out;
  }

  /** Lay the same tiles out again, keeping score, combo and lives. */
  again() {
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
