import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { checkChart, makeChart, stats, type Chart } from "../lib/tiles/chart.ts";
import { Clock, Pacer } from "../lib/tiles/clock.ts";
import { Focus } from "../lib/tiles/focus.ts";
import { LANE_KEYS, LEVELS, LEVEL_IDS, SLIDE_SLACK, changeKey, laneKey, type Level } from "../lib/tiles/config.ts";
import { Judge } from "../lib/tiles/judge.ts";
import { checkSong, timer, type Song } from "../lib/tiles/song.ts";

const songs: Song[] = readdirSync("public/songs").map((f) => checkSong(JSON.parse(readFileSync(`public/songs/${f}`, "utf8"))));
const catalogue: { id: string; file: string; licence: string; licenceUrl: string | null; credit: string }[] = JSON.parse(readFileSync("lib/tiles/catalogue.json", "utf8"));
const song = songs.find((s) => s.id === "amazing-grace")!;

/** Plays a chart with a given error, looking at the clock only `fps` times a second. */
function play(chart: Chart, off = 0, fps = 60) {
  const j = new Judge(chart, Infinity);
  const inputs = chart.tiles.flatMap((t) => [
    { at: t.at + off, lane: t.lane, down: true },
    ...t.steps.map((s) => ({ at: s.at + off, lane: s.lane, down: true })),
    ...(t.hold ? [{ at: t.at + t.hold, lane: t.lane, down: false }] : []),
  ]).sort((a, z) => a.at - z.at);
  let i = 0;
  for (let t = chart.start; t < chart.end + 1; t += 1 / fps) {
    for (; i < inputs.length && inputs[i].at <= t; i++) {
      if (inputs[i].down) j.press(inputs[i].lane, inputs[i].at);
      else j.release(inputs[i].lane, inputs[i].at);
    }
    j.tick(t);
  }
  return j;
}

test("the library is 240 songs, each listed once with its file, licence and credit", () => {
  assert.equal(songs.length, 240);
  assert.equal(new Set(catalogue.map((c) => c.id)).size, 240);
  for (const c of catalogue) {
    assert.ok(readdirSync("public/songs").includes(c.file), c.file);
    assert.ok(c.credit);
    if (c.licence !== "PD") assert.ok(c.licenceUrl, c.id);
  }
});

test("every song makes fair tiles at every level, and perfect play scores 100%", () => {
  for (const s of songs) {
    for (const level of LEVEL_IDS) {
      const c = makeChart(s, level);
      assert.equal(checkChart(c), null, `${s.id} ${level}`);
      assert.ok(c.tiles[0].at - c.start >= c.travel, `${s.id} ${level}: first tile has no room to fall`);
      const j = play(c);
      assert.equal(j.accuracy.toFixed(9), "1.000000000", `${s.id} ${level}`);
      assert.equal(j.stars, 3);
      assert.equal(j.tally.counts.miss + j.tally.wrong, 0);
    }
  }
});

test("no note of the tune is lost: every one is in a tile or follows one", () => {
  for (const s of songs) {
    for (const level of LEVEL_IDS) {
      const n = makeChart(s, level).tiles.filter((t, i, all) => !(t.double && all[i - 1]?.double && all[i - 1].at === t.at)).flatMap((t) => [t, ...t.steps]).reduce((x, t) => x + 1 + t.tail.length, 0);
      assert.equal(n, s.melody.length, `${s.id} ${level}`);
    }
  }
});

test("harder levels have more tiles, or as many", () => {
  for (const s of songs) {
    const n = LEVEL_IDS.map((l) => stats(makeChart(s, l)).tiles);
    assert.ok(n[0] <= n[1] && n[1] <= n[2] && n[2] <= n[3] * 1.05, `${s.id} ${n}`);
  }
});

test("timing windows hold at their edges", () => {
  for (const level of ["easy", "normal", "hard"] as Level[]) {
    const { windows } = LEVELS[level];
    const c = makeChart(song, level);
    const at = (off: number) => {
      const r = new Judge(c).press(c.tiles[0].lane, c.tiles[0].at + off);
      return r.kind === "hit" ? r.grade : r.kind;
    };
    for (const side of [1, -1]) {
      assert.equal(at(side * windows.perfect), "perfect");
      assert.equal(at(side * (windows.perfect + 0.001)), "great");
      assert.equal(at(side * (windows.great + 0.001)), "good");
    }
    // Too early is wrong, unless the finger is on the tile itself. Late still counts while the tile is there.
    const { reach } = LEVELS[level];
    assert.equal(at(-windows.good - 0.001), "wrong");
    assert.equal(at(windows.good + 0.001), "good");
    assert.equal(at(reach + 0.001), "wrong");
    const touch = (off: number) => new Judge(c).press(c.tiles[0].lane, c.tiles[0].at + off, 0).kind;
    assert.deepEqual([touch(-reach), touch(-reach - 0.001)], ["hit", "wrong"]);
  }
});

test("one press plays one tile; two fingers play a double", () => {
  const c = songs.map((s) => makeChart(s, "hard")).find((x) => x.tiles.some((t) => t.double))!;
  const [a, b] = c.tiles.filter((t) => t.double);
  assert.equal(a.at, b.at);
  const j = new Judge(c, Infinity);
  j.tick(a.at - 0.05);
  j.press(a.lane, a.at);
  assert.equal(j.fate[a.id], "perfect");
  assert.equal(j.fate[b.id], undefined);
  j.press(b.lane, b.at);
  assert.equal(j.fate[b.id], "perfect");
});

test("a missed tile costs a life and the combo; a wrong tap costs only the combo", () => {
  const c = makeChart(song, "normal");
  const j = new Judge(c);
  j.press(c.tiles[0].lane, c.tiles[0].at);
  assert.equal(j.tally.combo, 1);
  assert.equal(j.press((c.tiles[0].lane + 2) % 4, c.tiles[0].at + 0.01).kind, "wrong");
  assert.deepEqual([j.tally.combo, j.tally.lives], [0, 3]);
  j.tick(c.tiles[1].at + LEVELS.normal.reach - 0.001);
  assert.equal(j.tally.counts.miss, 0);
  j.tick(c.tiles[1].at + LEVELS.normal.reach + 0.001);
  assert.deepEqual([j.tally.combo, j.tally.lives, j.tally.counts.miss], [0, 2, 1]);
});

test("with two tiles close together in a lane, the press goes to the one the player means", () => {
  const c = songs.map((s) => makeChart(s, "normal")).find((x) => x.tiles.some((t, i) => x.tiles[i + 1]?.lane === t.lane && x.tiles[i + 1].at - t.at < 0.34 && !t.hold && !t.steps.length && !x.tiles[i + 1].steps.length))!;
  const i = c.tiles.findIndex((t, k) => c.tiles[k + 1]?.lane === t.lane && c.tiles[k + 1].at - t.at < 0.34 && !t.hold && !t.steps.length && !c.tiles[k + 1].steps.length);
  const [a, b] = [c.tiles[i], c.tiles[i + 1]];
  const at = (when: number, touched?: number) => {
    const j = new Judge(c, Infinity);
    j.tick(a.at - 0.01);
    j.press(a.lane, when, touched);
    j.tick(when);
    return [j.fate[a.id], j.fate[b.id]];
  };
  assert.deepEqual(at(b.at - 0.01), ["miss", "perfect"]); // on the second one's beat
  assert.deepEqual(at(a.at + 0.02), ["perfect", undefined]);
  assert.equal(at(b.at - 0.05, a.id)[1], undefined); // the finger is on the first
});

test("letting a hold go early keeps the strike and part of the hold", () => {
  const c = makeChart(song, "normal");
  const t = c.tiles.find((x) => x.hold)!;
  const j = new Judge(c, Infinity);
  j.tick(t.at - 0.1);
  j.press(t.lane, t.at);
  const lives = j.tally.lives;
  const r = j.release(t.lane, t.at + t.hold / 2);
  assert.ok(r?.kind === "held" && Math.abs(r.share - 0.5) < 0.01);
  assert.equal(j.tally.combo, 1);
  assert.equal(j.tally.lives, lives);
});

test("twenty frames a second judges the same as sixty", () => {
  const c = makeChart(song, "hard");
  for (const off of [0, 0.03, -0.06, 0.1]) assert.deepEqual(play(c, off, 20).tally, play(c, off, 60).tally);
});

test("bad songs are refused with a reason", () => {
  const bad = (change: Partial<Song>) => () => checkSong({ ...structuredClone(song), ...change });
  assert.throws(bad({ rights: { ...song.rights, licence: "CC BY-NC 4.0" as "PD" } }), /licence not accepted/);
  assert.throws(bad({ rights: undefined }), /missing rights/);
  assert.throws(bad({ melody: [[1, 1, 60], ...song.melody] }), /before beat 2/);
  assert.throws(bad({ melody: [...song.melody, [4, 1, 60]] }), /out of order/);
  assert.throws(bad({ schemaVersion: 2 as 1 }), /unknown format/);
});

test("beats become seconds across a change of tempo", () => {
  const at = timer([{ beat: 0, bpm: 60 }, { beat: 4, bpm: 120 }]);
  assert.deepEqual([0, 4, 6].map(at), [0, 4, 5]);
});

test("song time stays smooth and true when the audio clock moves in steps", () => {
  let page = 0;
  const audio = () => 5 + Math.floor(page / 1000 / 0.0213) * 0.0213; // a phone with a slow audio clock
  const clock = new Clock({ audio, page: () => page });
  clock.start(-2);
  let last = clock.now();
  let worst = 0;
  for (let i = 0; i < 60 * 300; i++) {
    page += 1000 / 60;
    clock.sync();
    const t = clock.now();
    if (i > 120) worst = Math.max(worst, Math.abs(t - last - 1 / 60));
    last = t;
  }
  assert.ok(worst < 0.0015, `unsteady by ${worst}`);
  assert.ok(Math.abs(last - (-2 + 300)) < 0.022, `drifted to ${last}`);
});

test("ten pauses leave the song where it was", () => {
  let page = 0;
  const clock = new Clock({ audio: () => page / 1000, page: () => page });
  clock.start(0);
  for (let i = 0; i < 10; i++) {
    page += 1000;
    const at = clock.stop();
    page += 700;
    assert.equal(clock.now(), at);
    clock.start(at);
  }
  assert.ok(Math.abs(clock.now() - 10) < 1e-6);
});

test("a faster lap begins without a gap", () => {
  let page = 0;
  const clock = new Clock({ audio: () => page / 1000, page: () => page });
  clock.start(0);
  page = 10_004;
  clock.jump(10, -2, 1.05);
  assert.ok(Math.abs(clock.now() - (-2 + 0.004 * 1.05)) < 1e-9);
  assert.ok(Math.abs(clock.due(-2) - 10) < 1e-9);
});

test("a frame's place in time ignores the browser's noise, at any refresh rate", () => {
  for (const hz of [30, 60, 90, 120]) {
    const pacer = new Pacer();
    const seen: number[] = [];
    for (let i = 1; i < 600; i++) seen.push(pacer.next(1000 + (i * 1000) / hz + (i % 3) - 1)); // up to 1 ms out either way
    const steps = seen.slice(200).map((t, i, all) => (i ? t - all[i - 1] : 1000 / hz)).map((d) => Math.abs(d - 1000 / hz));
    assert.ok(Math.max(...steps) < 0.35, `${hz}: ${Math.max(...steps)}`);
    assert.ok(Math.abs(seen.at(-1)! - (1000 + (599 * 1000) / hz)) < 2);
  }
});
test("tiles never jump, even when a phone's audio clock is coarse and uneven", () => {
  let page = 0;
  let seen = 0;
  let next = 0;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const audio = () => {
    if (page / 1000 >= next) [seen, next] = [page / 1000, page / 1000 + 0.055 + random() * 0.11];
    return 3 + seen;
  };
  const clock = new Clock({ audio, page: () => page });
  clock.start(0);
  let before = 0;
  for (page = 0; page < 60_000; page += 1000 / 60) {
    clock.sync();
    const now = clock.now();
    if (page > 600) {
      const speed = (now - before) / (1 / 60);
      assert.ok(speed > 0.975 && speed < 1.025, `speed ${speed.toFixed(3)} at ${Math.round(page)} ms`);
      assert.ok(Math.abs(now - page / 1000) < 0.06, `out by ${(now - page / 1000).toFixed(3)} s`);
    }
    before = now;
  }
});

test("a missed frame moves tiles two steps, and a long stop starts afresh", () => {
  const pacer = new Pacer();
  let t = 0;
  for (let i = 0; i < 100; i++) pacer.next((t += 1000 / 60));
  const a = pacer.next((t += 1000 / 60));
  assert.ok(Math.abs(pacer.next((t += 2000 / 60)) - a - 2000 / 60) < 0.1);
  assert.equal(pacer.next((t += 5000)), t);
});
test("sharpness: slow phones soften and stay soft, battery savers and fast phones stay sharp", () => {
  const run = (cost: (dpr: number, i: number) => number) => {
    const f = new Focus();
    for (let i = 0; i < 900; i++) f.frame(cost(Math.min(f.sharpest, 2), i), f.sharpest);
    return f.sharpest;
  };
  assert.equal(run(() => 16.7), 2);
  assert.equal(run(() => 33.3), 2); // held to 30 a second whatever is drawn
  assert.equal(run((d) => 10 + 12 * d * d), 1);
  assert.equal(run((d, i) => (i === 400 ? 180 : 10 + 12 * d * d)), 1); // one freeze later changes nothing
  assert.equal(run((d) => Math.max(16.7, 7 * d * d)), 1.5);
});

const sliding = songs.map((s) => makeChart(s, "hard")).find((c) => c.tiles.some((t) => t.steps.length === 3))!;
const ribbon = sliding.tiles.find((t) => t.steps.length === 3)!;
/** A finger that lands on the slide, then is wherever `path` puts it. */
function drag(path: [at: number, lane: number][], until = ribbon.end + 1) {
  const j = new Judge(sliding, Infinity);
  j.tick(ribbon.at - 0.05);
  j.press(ribbon.lane, ribbon.at);
  const seen: string[] = [];
  let lane = ribbon.lane;
  let i = 0;
  for (let t = ribbon.at; t < until; t += 1 / 60) {
    for (; i < path.length && path[i][0] <= t; i++) {
      j.move(lane, path[i][1]);
      lane = path[i][1];
    }
    for (const o of j.tick(t)) if ((o.kind === "step" || o.kind === "held") && o.tile === ribbon) seen.push(o.kind === "held" ? `end ${o.share.toFixed(2)}` : "step");
  }
  return { seen, slid: j.slid, lives: j.tally.lives };
}
test("a slide plays each note as the finger reaches it, early, late or in one quick swipe", () => {
  const all = { seen: ["step", "step", "step", "end 1.00"], slid: 1, lives: Infinity };
  for (const off of [-0.08, 0, SLIDE_SLACK - 0.03]) assert.deepEqual(drag(ribbon.steps.map((s) => [s.at + off, s.lane])), all);
  assert.deepEqual(drag([[ribbon.at + 0.05, ribbon.steps[2].lane]]), all);
});
test("leaving a slide part way keeps what was played and costs no life", () => {
  assert.deepEqual(drag([[ribbon.steps[0].at, ribbon.steps[0].lane]]).seen, ["step", "end 0.33"]);
  assert.deepEqual(drag([]).seen, ["end 0.00"]);
  const other = new Judge(sliding, 3);
  other.tick(ribbon.at - 0.05);
  const lives = other.tally.lives;
  other.press(ribbon.lane, ribbon.at);
  assert.equal(other.move(ribbon.lane + 9, ribbon.steps[0].lane), null); // a different finger
  other.tick(ribbon.steps[0].at + SLIDE_SLACK + 0.001);
  assert.equal(other.slide, null);
  assert.equal(other.tally.lives, lives);
});
test("slides are found across the library, never on Easy, and stay a treat", () => {
  for (const level of LEVEL_IDS) {
    const charts = songs.map((s) => makeChart(s, level));
    const having = charts.filter((c) => c.tiles.some((t) => t.steps.length)).length;
    console.log(`${level}: slides in ${having} of 240 songs`);
    if (level === "easy") assert.equal(having, 0);
    else assert.ok(having > 60);
    for (const c of charts) assert.ok(c.tiles.filter((t) => t.steps.length).length <= c.tiles.length / 4);
  }
});
test("a lane's key can be changed; a key in use changes places; keys with a job are refused", () => {
  const four = LANE_KEYS[4];
  assert.deepEqual(changeKey(four, 0, { code: "KeyS", label: "S" }).map((k) => k.label), ["S", "F", "J", "K"]);
  assert.deepEqual(changeKey(four, 0, four[3]).map((k) => k.label), ["K", "F", "J", "D"]);
  assert.deepEqual(changeKey(four, 1, four[1]), four);
  assert.deepEqual(laneKey({ code: "KeyQ", key: "a" }), { code: "KeyQ", label: "A" }); // a French keyboard
  assert.equal(laneKey({ code: "Space", key: " " })!.label, "Space");
  for (const key of ["Escape", "Tab", "Enter", "Shift", "F5"]) assert.equal(laneKey({ code: key, key }), null);
});

test("no song keeps a player waiting, before the first tile or after the last", () => {
  for (const s of songs) {
    for (const level of LEVEL_IDS) {
      const c = makeChart(s, level);
      const heard = Math.min(...[...c.intro, ...c.backing].map((n) => n.at));
      const last = Math.max(...c.tiles.map((t) => t.end));
      assert.ok(c.tiles[0].at - c.start <= 5.8, `${s.id} ${level}: first tile after ${(c.tiles[0].at - c.start).toFixed(1)} s`);
      assert.ok(heard >= c.start, `${s.id} ${level}: music before the start`);
      assert.ok(c.end - last <= 6.81, `${s.id} ${level}: ${(c.end - last).toFixed(1)} s after the last tile`);
      assert.ok(c.fade === Infinity || c.fade >= last, `${s.id} ${level}: fades while tiles are left`);
    }
  }
});
