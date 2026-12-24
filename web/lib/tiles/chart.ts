/** Turns a song into tiles for one level. The same song always gives the same tiles. */
import { HOLD_FROM, LANE_REST, LEAD_IN, LEVELS, type Level } from "./config.ts";
import { timer, type Song } from "./song.ts";

/** A sound at a moment in the song. */
export type Sound = { at: number; length: number; pitches: number[] };
export type Tile = {
  id: number;
  at: number;
  lane: number;
  type: "tap" | "hold";
  /** Seconds a hold must be kept down; 0 for a tap. */
  hold: number;
  /** True for each half of two tiles that land together. */
  double: boolean;
  /** What a hit plays. */
  sound: Sound;
  /** Quick notes too close together to be tiles of their own. They follow when this tile is hit. */
  tail: Sound[];
  /** 0 to 1: how strongly the bar leans on this note. */
  weight: number;
};
export type Chart = {
  level: Level;
  lanes: number;
  tiles: Tile[];
  intro: Sound[];
  backing: Sound[];
  /** Beat times, for things that pulse with the music. */
  beats: number[];
  start: number; // negative: the first tile needs room to fall
  end: number;
};

type Strong = Sound & { weight: number };

export function makeChart(song: Song, level: Level): Chart {
  const rules = LEVELS[level];
  const at = timer(song.tempoMap);
  const { beats, first } = song.meter;
  const sound = ([beat, length, ...pitches]: Song["melody"][number]): Sound => ({ at: at(beat), length: at(beat + length) - at(beat), pitches });
  const weigh = (beat: number) => {
    const inBar = (((beat - first) % beats) + beats) % beats;
    const near = (x: number) => Math.abs(x - Math.round(x)) < 0.02;
    if (inBar < 0.02 || beats - inBar < 0.02) return 1;
    if (near(inBar)) return 0.7;
    if (near(inBar * 2)) return 0.4;
    return near(inBar * 4) ? 0.2 : 0.1;
  };
  const melody: Strong[] = song.melody.map((n) => ({ ...sound(n), weight: weigh(n[0]) }));
  const backing = song.backing.map(sound);

  // Strong and long notes claim their place first; the rest join if there is room.
  const kept = new Set<number>();
  const times: number[] = [];
  melody
    .map((n, i) => ({ i, rank: n.weight + Math.min(0.6, n.length * 0.5) + (i === 0 ? 9 : 0) }))
    .sort((a, z) => z.rank - a.rank || a.i - z.i)
    .forEach(({ i }) => {
      const t = melody[i].at;
      const p = place(times, t);
      if ((p > 0 && t - times[p - 1] < rules.gap - 0.001) || (p < times.length && times[p] - t < rules.gap - 0.001)) return;
      times.splice(p, 0, t);
      kept.add(i);
    });

  const main: (Strong & { tail: Sound[] })[] = [];
  melody.forEach((n, i) => {
    if (kept.has(i)) main.push({ ...n, tail: [] });
    else main.at(-1)!.tail.push(n);
  });

  const lanes = chooseLanes(main, rules.lanes);
  const tiles: Tile[] = [];
  const free = new Array<number>(rules.lanes).fill(-Infinity);
  main.forEach((n, i) => {
    const next = main[i + 1]?.at ?? Infinity;
    const lane = lanes[i];
    const room = Math.min(n.length, next - n.at - LANE_REST);
    const hold = rules.holds && !n.tail.length && room >= HOLD_FROM ? room : 0;
    const { tail, weight } = n;
    const tile: Tile = {
      id: tiles.length, at: n.at, lane, type: hold ? "hold" : "tap", hold, double: false,
      sound: { at: n.at, length: tail.length ? Math.min(n.length, tail[0].at - n.at) : n.length, pitches: n.pitches }, tail, weight,
    };
    tiles.push(tile);
    // Two hands together on the strongest long notes.
    if (rules.doubles && weight === 1 && n.length >= 0.4 && !tail.length) {
      const other = (lane + rules.lanes / 2) % rules.lanes;
      const under = harmony(backing, n);
      if (under && free[other] < n.at) {
        tile.double = true;
        tiles.push({ ...tile, id: tiles.length, lane: other, sound: { ...tile.sound, pitches: [under] }, tail: [] });
        free[other] = n.at + hold + LANE_REST;
      }
    }
    free[lane] = n.at + hold + LANE_REST;
  });

  const lastSound = Math.max(...[...melody, ...backing].map((n) => n.at + n.length));
  const beatTimes: number[] = [];
  for (let b = first % 1; at(b) < lastSound; b++) beatTimes.push(at(b));
  const opens = Math.min(tiles[0].at - rules.travel, 0);
  return {
    level, lanes: rules.lanes, tiles, intro: song.intro.map(sound), backing, beats: beatTimes,
    start: opens - LEAD_IN, end: lastSound + 0.8,
  };
}

function place(times: number[], t: number) {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** A note of the chord that is sounding, moved close under the tune. */
function harmony(backing: Sound[], n: Sound) {
  const top = n.pitches[0];
  const chord = backing.filter((b) => Math.abs(b.at - n.at) < 0.03).flatMap((b) => b.pitches);
  const near = chord.map((p) => {
    while (p < top - 12) p += 12;
    while (p >= top) p -= 12;
    return p;
  }).filter((p) => top - p >= 3 && !n.pitches.includes(p) && p >= 21);
  return near.length ? Math.max(...near) : null;
}

/** The tune's shape becomes the hands' shape: up goes right, down goes left. Finds the smoothest way through the whole song. */
function chooseLanes(notes: Sound[], lanes: number) {
  const n = notes.length;
  const pitch = notes.map((x) => x.pitches[0]);
  const cost = Array.from({ length: n }, () => new Float64Array(lanes));
  const from = Array.from({ length: n }, () => new Uint8Array(lanes));
  for (let i = 0; i < n; i++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = Math.max(0, i - 7); k < Math.min(n, i + 8); k++) {
      lo = Math.min(lo, pitch[k]);
      hi = Math.max(hi, pitch[k]);
    }
    const ideal = hi > lo ? ((pitch[i] - lo) / (hi - lo)) * (lanes - 1) : (lanes - 1) / 2;
    for (let l = 0; l < lanes; l++) {
      const here = 0.35 * Math.abs(l - ideal);
      if (!i) {
        cost[i][l] = here;
        continue;
      }
      const step = pitch[i] - pitch[i - 1];
      const quick = notes[i].at - notes[i - 1].at < 0.3;
      let best = Infinity;
      for (let p = 0; p < lanes; p++) {
        const d = l - p;
        let c: number;
        if (step === 0) c = d === 0 ? (quick ? 1.6 : 0.5) : 0.4 + 0.3 * Math.abs(d); // fast repeats alternate, as fingers do
        else {
          const want = Math.sign(step) * (Math.abs(step) <= 4 ? 1 : lanes === 8 && Math.abs(step) > 7 ? 3 : 2);
          c = d === 0 ? 2.6 : Math.sign(d) === Math.sign(step) ? 0.5 * Math.abs(d - want) : 2.2 + 0.2 * Math.abs(d);
        }
        if (cost[i - 1][p] + c < best) [best, from[i][l]] = [cost[i - 1][p] + c, p];
      }
      cost[i][l] = best + here;
    }
  }
  const out = new Array<number>(n);
  let l = cost[n - 1].indexOf(Math.min(...cost[n - 1]));
  for (let i = n - 1; i >= 0; i--) {
    out[i] = l;
    l = from[i][l];
  }
  return out;
}

export function stats(c: Chart) {
  const span = c.tiles.at(-1)!.at - c.tiles[0].at;
  return { seconds: c.end, tiles: c.tiles.length, perSecond: c.tiles.length / Math.max(1, span) };
}

/** What a chart must never do. Returns the first problem found. */
export function checkChart(c: Chart): string | null {
  const free = new Array<number>(c.lanes).fill(-Infinity);
  for (const [i, t] of c.tiles.entries()) {
    if (!(t.lane >= 0 && t.lane < c.lanes)) return `tile ${i} is outside the lanes`;
    if (i && t.at < c.tiles[i - 1].at) return `tile ${i} is out of order`;
    if (t.at < free[t.lane]) return `tile ${i} overlaps the one before it`;
    if (c.tiles.filter((o) => Math.abs(o.at - t.at) < 0.001).length > 2) return `more than two tiles at once at ${t.at.toFixed(2)}`;
    free[t.lane] = t.at + t.hold + 0.05;
  }
  return null;
}
