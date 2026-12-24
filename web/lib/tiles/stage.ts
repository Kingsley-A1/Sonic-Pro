/**
 * The picture. Reads the song's time and the judge's decisions, and draws them.
 * Everything soft or glowing is painted once into a small image and then only
 * copied, so a frame costs very little on a modest phone.
 */
import type { Chart, Tile } from "./chart.ts";
import { STARS, multiplier, type Grade } from "./config.ts";
import { Focus } from "./focus.ts";
import type { Judge, Outcome } from "./judge.ts";

const IVORY = "#f7f1e4";
const FONT = '"Schibsted Grotesk Variable", system-ui, sans-serif';
/** The light warms and then turns as the combo multiplier climbs. The first comes from the room. */
const LIGHTS = ["#ffb36b", "#ff6d8f", "#a884ff", "#54d9ff"];
const WORDS: Record<Grade, string> = { perfect: "Perfect", great: "Great", good: "Good" };
const SPARKS = 240;
/** The room is all soft light, so it is mixed small and enlarged once. */
const ROOM = 6;
/** What was learned about this device while playing one song is kept for the next. */
const focus = new Focus();

type Sprite = HTMLCanvasElement;
type Hit = { lane: number; y: number; h: number; age: number; grade: Grade };

export class Stage {
  /** For checking smoothness: frames drawn, and how many came late. */
  readonly pace = { frames: 0, late: 0 };
  private g: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private calm: boolean;
  /** What is printed on each lane's key, on a laptop. */
  private letters: string[] | null;
  private lights: string[];
  private dpr = 1;
  private w = 0;
  private h = 0;
  private x0 = 0;
  private lane = 0;
  private hitY = 0;
  private floor = 0;
  /** Height of the solid front of a hold. */
  private head = 0;
  /** Room beside the lanes for the score, so nothing has to sit over them. */
  private beside = false;
  private top = 0;
  private pps = 1;
  private chart: Chart | null = null;
  private judge: Judge | null = null;
  private travel = 1;
  private heights: Float32Array = new Float32Array(0);
  private first = 0;
  private lastT = 0;
  private lastFrame = 0;

  // Painted once.
  private back!: Sprite;
  private room!: Sprite;
  private roomInk!: CanvasRenderingContext2D;
  private wholeTile!: Sprite;
  private tails: Sprite[] = [];
  private rings: Sprite[] = [];
  private hum!: Sprite;
  private dash!: Sprite;
  private dots!: Sprite;
  /** Which way a slide goes: right, then left. */
  private arrows: Sprite[] = [];
  /** The round turns of a slide: waiting, then one for each light. */
  private beads: Sprite[] = [];
  private starArt: Sprite[] = [];
  private heartArt: Sprite[] = [];
  /** Digits in the combo's size and in the score's. */
  private digits: Sprite[] = [];
  private points: Sprite[] = [];
  /** Real pixels per unit in painted type. */
  private type = 1;
  private digitWide: number[] = [];
  private words = new Map<string, Sprite>();
  private fresh = false;
  private base = 0;
  private tileArt!: Sprite;
  private tileFlash!: Sprite;
  private keyArt!: Sprite;
  private glow: Sprite[] = [];
  private beam: Sprite[] = [];
  private wash: Sprite[] = [];
  private lips: Sprite[] = [];
  private keyLight: Sprite[] = [];
  private veil!: Sprite;

  // Things in motion.
  private hits: Hit[] = Array.from({ length: 12 }, () => ({ lane: 0, y: 0, h: 0, age: 9, grade: "good" as Grade }));
  private hitAt = 0;
  private lit = new Float32Array(8);
  private down = new Uint8Array(8);
  private shake = new Float32Array(8);
  private pluck = new Float32Array(9);
  private spark = { n: 0, x: new Float32Array(SPARKS), y: new Float32Array(SPARKS), vx: new Float32Array(SPARKS), vy: new Float32Array(SPARKS), life: new Float32Array(SPARKS), size: new Float32Array(SPARKS), hue: new Uint8Array(SPARKS) };
  private dust = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.7 }));
  private word = { text: "", age: 9 };
  private pop = 9;
  private banner = { text: "", age: 9 };
  private sweep = 9;
  private tier = 0;
  private mix = 0;
  private shown = 0;
  private rolled = 0;
  private dip = new Float32Array(8);
  private near = new Float32Array(48);
  private starAge = [9, 9, 9];
  private stars = 0;
  private dim = 0;
  private falling = false;
  private lives = 0;
  private lifeAge = 9;

  constructor(canvas: HTMLCanvasElement, options: { light: string; calm: boolean; letters: string[] | null }) {
    this.canvas = canvas;
    this.g = canvas.getContext("2d", { alpha: false })!;
    this.calm = options.calm;
    this.letters = options.letters;
    this.lights = [options.light, ...LIGHTS.slice(1)];
  }

  open(chart: Chart, judge: Judge, travel: number) {
    focus.begin();
    this.chart = chart;
    this.judge = judge;
    this.travel = travel;
    this.first = 0;
    this.lastT = -Infinity;
    this.lives = judge.tally.lives;
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h || !this.chart || (w === this.w && h === this.h)) return;
    [this.w, this.h] = [w, h];
    this.focus();
    const css = getComputedStyle(this.canvas);
    this.top = parseFloat(css.getPropertyValue("--safe-top")) || 0;
    const { lanes } = this.chart;
    const wide = lanes === 4 ? Math.min(w, Math.max(340, h * 0.66), 560) : Math.min(w, 960);
    this.lane = Math.floor(wide / lanes);
    this.x0 = Math.round((w - this.lane * lanes) / 2);
    this.beside = this.x0 >= 130;
    this.hitY = Math.round(h * 0.8);
    this.floor = h - this.hitY;
    const base = (this.base = Math.round(Math.min(h * 0.19, Math.max(64, this.lane * 1.45))));
    this.head = base * 0.62;
    this.pps = (this.hitY + base) / this.travel;
    // Close neighbours in a lane get shorter tiles, so there is always a gap to see.
    const { tiles } = this.chart;
    this.heights = new Float32Array(tiles.length);
    const next = new Array<number>(lanes).fill(Infinity);
    for (let i = tiles.length - 1; i >= 0; i--) {
      const t = tiles[i];
      for (const s of t.steps) next[s.lane] = s.at - (this.lane * 0.22) / this.pps;
      this.heights[i] = t.steps.length ? this.head : t.hold ? Math.max(base * 0.8, t.hold * this.pps) : Math.min(base, Math.max(34, (next[t.lane] - t.at) * this.pps - 7));
      next[t.lane] = t.at;
    }
    this.paint();
  }

  /** Set how many real pixels the picture has. The painted pieces stay as they are. */
  private focus() {
    this.dpr = Math.min(focus.sharpest, devicePixelRatio || 1);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  laneAt(x: number) {
    const l = Math.floor((x - this.x0) / this.lane);
    return this.chart && l >= 0 && l < this.chart.lanes ? l : -1;
  }

  // ---- what happened ----

  show(o: Outcome, lane = 0) {
    if (o.kind === "hit") {
      const { tile, grade } = o;
      this.press(tile.lane, 1);
      if (!tile.hold) this.burst(tile, grade);
      else this.throw(tile.lane, grade === "perfect" ? 10 : 5);
      this.say(WORDS[grade]);
      this.climb();
    } else if (o.kind === "along") {
      this.press(lane, 0.45);
    } else if (o.kind === "step") {
      const l = o.step.lane;
      this.lit[l] = 1;
      this.pluck[l] = this.pluck[l + 1] = 0.8;
      this.flare(l, "great", this.hitY, 0);
      this.throw(l, 12);
      this.climb();
    } else if (o.kind === "wrong") {
      this.press(lane, 0.25);
      this.tier = 0;
    } else if (o.kind === "miss") {
      this.shake[o.tile.lane] = 1;
      this.tier = 0;
      this.say("Miss");
      if (this.judge!.tally.lives < this.lives) {
        this.lives = this.judge!.tally.lives;
        this.lifeAge = 0;
      }
    } else if (o.share === 1 && o.tile.steps.length) {
      this.throw(o.tile.steps.at(-1)!.lane, 26);
      this.say("Perfect");
    } else if (o.share === 1) {
      this.burst(o.tile, "perfect", 40);
      this.press(o.tile.lane, 0.8);
      this.lit[o.tile.lane] = 1;
    }
  }
  /** The combo went up; perhaps the multiplier did too. */
  private climb() {
    this.pop = 0;
    const was = this.tier;
    this.tier = [1, 2, 3, 4].indexOf(multiplier(this.judge!.tally.combo));
    if (this.tier > was) {
      this.banner = { text: `×${this.tier + 1}`, age: 0 };
      this.sweep = 0;
    }
  }
  private press(lane: number, strength: number) {
    this.down[lane] = 1;
    this.lit[lane] = Math.max(this.lit[lane], strength);
    this.pluck[lane] = this.pluck[lane + 1] = strength;
  }
  lift(lane: number) {
    this.down[lane] = 0;
  }
  private say(text: string) {
    this.word = { text, age: 0 };
  }
  announce(text: string) {
    this.banner = { text, age: 0 };
    this.sweep = 0;
    this.first = 0;
    this.lastT = -Infinity;
  }
  fall() {
    this.falling = true;
  }
  finale() {
    this.sweep = 0;
    if (this.calm) return;
    for (let i = 0; i < this.chart!.lanes; i++) this.throw(i, 26);
  }

  private burst(tile: Tile, grade: Grade, h = this.heights[tile.id]) {
    const y = this.hitY - (tile.at - this.lastT) * this.pps;
    this.flare(tile.lane, grade, Number.isFinite(y) ? Math.min(this.hitY + 30, y) : this.hitY, h);
    this.throw(tile.lane, grade === "perfect" ? 18 : grade === "great" ? 8 : 0);
  }
  private flare(lane: number, grade: Grade, y: number, h: number) {
    const hit = this.hits[this.hitAt];
    hit.lane = lane;
    hit.y = y;
    hit.h = h;
    hit.age = 0;
    hit.grade = grade;
    this.hitAt = (this.hitAt + 1) % this.hits.length;
  }
  private throw(lane: number, count: number) {
    if (this.calm) return;
    const s = this.spark;
    const x = this.x0 + (lane + 0.5) * this.lane;
    for (let i = 0; i < count; i++) {
      const k = s.n++ % SPARKS;
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const v = 160 + Math.random() * 430;
      s.x[k] = x + (Math.random() - 0.5) * this.lane * 0.8;
      s.y[k] = this.hitY - 4;
      s.vx[k] = Math.cos(a) * v * 0.7;
      s.vy[k] = Math.sin(a) * v;
      s.life[k] = 0.35 + Math.random() * 0.45;
      s.size[k] = 5 + Math.random() * 13;
      s.hue[k] = this.tier;
    }
  }

  // ---- every frame ----

  /** `t` is the song's time and `now` the page's, both for the moment this picture is seen. */
  draw(t: number, now: number) {
    const { g, chart, judge } = this;
    if (!chart || !judge || !this.back) return;
    const gap = this.lastFrame ? now - this.lastFrame : 1000 / 60;
    const dt = Math.min(0.05, Math.max(0, gap / 1000));
    if (this.lastFrame) {
      this.pace.frames++;
      if (gap > 25) this.pace.late++;
      if (focus.frame(gap, this.dpr)) this.focus();
    }
    this.lastFrame = now;
    if (t < this.lastT) this.first = 0; // winding back after a pause
    this.lastT = t;
    const { hitY, lane, x0, w, h } = this;
    const right = x0 + lane * chart.lanes;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.textAlign = "center";
    if (this.fresh) this.warm();

    // The room, lit from the line. It breathes with the beat and leans into the combo's colour.
    this.mix += (this.tier - this.mix) * Math.min(1, dt * 5);
    const beat = this.beatAt(t);
    const lower = Math.floor(this.mix);
    const part = this.mix - lower;
    const power = (0.5 + 0.12 * this.mix + (this.calm ? 0 : 0.22 * beat)) * (1 - this.dim);
    const r = this.roomInk;
    r.globalCompositeOperation = "copy";
    r.globalAlpha = 1;
    r.drawImage(this.back, 0, 0);
    r.globalCompositeOperation = "lighter";
    r.globalAlpha = Math.min(1, power * (1 - part));
    r.drawImage(this.wash[lower], 0, 0);
    if (part > 0.01) {
      r.globalAlpha = Math.min(1, power * part);
      r.drawImage(this.wash[Math.min(3, lower + 1)], 0, 0);
    }
    g.drawImage(this.room, 0, 0, w, h);
    const light = Math.round(this.mix);

    if (!this.calm) {
      g.globalCompositeOperation = "lighter";
      for (const d of this.dust) {
        d.y -= dt * (0.012 + 0.03 * this.mix) * d.z;
        if (d.y < 0) {
          d.x = Math.random();
          d.y = 1;
        }
        const s = 5 + 9 * d.z;
        this.stamp(this.glow[light], d.x * w, d.y * h, s, s, 0.22 * d.z);
      }
    }

    // Beats run down the lanes, which is what makes the floor seem to move.
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#fff";
    const speed = this.pps;
    for (let i = this.beatIndex; i < chart.beats.length; i++) {
      const y = hitY - (chart.beats[i] - t) * speed;
      if (y < 0) break;
      g.globalAlpha = 0.05 * Math.min(1, y / 120);
      g.fillRect(x0, y, right - x0, 1.5);
    }
    g.globalAlpha = 1;

    this.drawStrings(dt, chart.lanes);

    // Light up the lane that was struck.
    g.globalCompositeOperation = "lighter";
    for (let l = 0; l < chart.lanes; l++) {
      const held = judge.holding[l];
      if (held) this.lit[l] = Math.max(this.lit[l], 0.75);
      if (this.lit[l] > 0.01) this.stamp(this.beam[light], x0 + l * lane, hitY * 0.4, lane, hitY * 0.6, this.lit[l] * 0.8);
      if (!held) this.lit[l] *= Math.exp(-dt * 7);
      this.shake[l] = Math.max(0, this.shake[l] - dt * 4);
    }
    g.globalCompositeOperation = "source-over";

    this.drawTiles(t, dt, light, now);
    this.drawLine(light, beat);
    this.drawKeys(dt, light);
    this.drawHits(dt, light);
    this.drawSparks(dt);
    this.drawSweep(dt, light);
    this.drawTop(dt, judge, light);
    this.drawScore(dt, judge);

    if (this.falling) {
      this.dim = Math.min(0.72, this.dim + dt * 1.6);
      g.globalAlpha = this.dim;
      g.fillStyle = "#05070b";
      g.fillRect(0, 0, w, h);
      g.globalAlpha = 1;
    }
  }

  private stamp(s: Sprite, x: number, y: number, w: number, h: number, alpha: number) {
    if (alpha <= 0.004) return;
    this.g.globalAlpha = Math.min(1, alpha);
    this.g.drawImage(s, x, y, w, h);
    this.g.globalAlpha = 1;
  }

  private beatIndex = 0;
  /** 1 on the beat, falling to 0 before the next. */
  private beatAt(t: number) {
    const { beats } = this.chart!;
    if (this.beatIndex && beats[this.beatIndex - 1] > t) this.beatIndex = 0;
    while (this.beatIndex < beats.length && beats[this.beatIndex] <= t) this.beatIndex++;
    const from = beats[this.beatIndex - 1];
    return from === undefined ? 0 : Math.exp(-(t - from) * 5);
  }

  /** The lanes are strung like a piano. A struck string blurs into the shape it swings through. */
  private drawStrings(dt: number, lanes: number) {
    const { g, hitY, lane, x0 } = this;
    g.fillStyle = "#fff";
    for (let i = 0; i <= lanes; i++) {
      const a = this.pluck[i];
      const x = x0 + i * lane;
      g.globalAlpha = 0.11 + 0.3 * a;
      g.fillRect(x - 0.6, 0, 1.2, hitY);
      if (a > 0.02 && !this.calm) this.stamp(this.hum, x - 13 * a, 0, 26 * a, hitY, 0.75 * a);
      this.pluck[i] = a * Math.exp(-dt * 5);
    }
    g.globalAlpha = 1;
  }

  private drawTiles(t: number, dt: number, light: number, now: number) {
    const { g, chart, judge, hitY, lane, x0, pps } = this;
    const { tiles } = chart!;
    const { fate } = judge!;
    const inset = lane > 70 ? 4 : 2.5;
    let glows = 0; // drawn together at the end: switching how light is mixed is slow
    while (this.first < tiles.length && tiles[this.first].end < t - 1.2) this.first++;
    for (let i = this.first; i < tiles.length; i++) {
      const tile = tiles[i];
      const y = hitY - (tile.at - t) * pps;
      if (y < 0) break;
      const what = fate[i];
      if (tile.steps.length) {
        this.drawRibbon(tile, t, dt, light);
        if (what) continue; // its first tile has been played or missed
      }
      const held = judge!.holding[tile.lane] === tile;
      if (what && what !== "miss" && !(tile.hold && (held || t < tile.at + tile.hold))) continue;
      const jolt = this.calm ? 0 : Math.sin(now * 0.09) * 5 * this.shake[tile.lane];
      const x = x0 + tile.lane * lane + inset + jolt;
      const wide = lane - inset * 2;
      const height = this.heights[i];
      let bottom = y;
      let tall = height;
      if (held) {
        // Pinned to the line, burning down from the bottom.
        bottom = hitY;
        tall = Math.max(10, height - (y - hitY));
        if (!this.calm && Math.random() < dt * 40) this.throw(tile.lane, 1);
      }
      g.globalAlpha = what === "miss" ? Math.max(0, 0.32 - (t - tile.at) * 0.3) : what && !held ? 0.3 : 1;
      if (g.globalAlpha <= 0) continue;
      if (tile.hold) {
        // A solid front to strike, and a slim tail to stay on until it runs out.
        const front = Math.min(tall, this.head);
        const slim = Math.round(wide * 0.52);
        const solid = g.globalAlpha;
        const top = bottom - tall;
        const join = Math.round((top + slim / 2) * this.dpr) / this.dpr;
        const tx = x + (wide - slim) / 2;
        g.globalAlpha = solid * (held ? 0.95 : 0.6);
        if (bottom - front > top) {
          g.drawImage(this.tails[held ? light : 4], tx, join - slim / 2, slim, slim / 2);
          g.fillStyle = held ? this.lights[light] : "#d9cfbf";
          if (bottom - front + 8 > join) g.fillRect(tx, join, slim, bottom - front + 8 - join);
        }
        g.globalAlpha = solid;
        this.slab(held ? this.tileFlash : this.tileArt, x, bottom - front, wide, front);
        if (front > 20) g.drawImage(this.dash, x + wide / 2 - 11, bottom - front / 2 - 5, 22, 5);
      } else {
        if (tall === this.base) g.drawImage(this.wholeTile, x, bottom - tall, wide, tall);
        else this.slab(this.tileArt, x, bottom - tall, wide, tall);
        if (tile.steps.length) g.drawImage(this.arrows[tile.steps[0].lane > tile.lane ? 0 : 1], x + wide / 2 - 13, bottom - tall / 2 - 11, 26, 18);
        if (tile.double) g.drawImage(this.dots, x + wide / 2 - 11, bottom - 31, 22, 8);
      }
      if (!what || held) {
        // The lip catches the light as it nears the line.
        const near = Math.max(0, 1 - Math.abs(tile.at - t) / 0.45);
        this.stamp(this.lips[light], x, bottom - 9, wide, 9, 0.55 + 0.45 * near);
        if (near > 0.05 && !what && glows < 48) {
          this.near[glows++] = x;
          this.near[glows++] = bottom;
          this.near[glows++] = near * near * 0.6;
        }
      }
      if (tile.double && tiles[i + 1]?.at === tile.at && !what && !fate[i + 1]) {
        const other = x0 + tiles[i + 1].lane * lane + inset;
        const a = Math.min(x, other) + wide;
        g.globalAlpha = 0.8;
        g.fillStyle = this.lights[light];
        g.fillRect(a, bottom - 7, Math.max(x, other) - a, 4);
      }
    }
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < glows; i += 3) this.stamp(this.glow[light], this.near[i] - 14, this.near[i + 1] - 34, lane - inset * 2 + 28, 62, this.near[i + 2]);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
  }

  /**
   * The path of a slide. Where it crosses the line is where the finger should
   * be, so it can simply be followed. Straight pieces are turned rectangles,
   * which cost no more than any other tile.
   */
  private drawRibbon(tile: Tile, t: number, dt: number, light: number) {
    const { g, hitY, lane, x0, pps } = this;
    const judge = this.judge!;
    const now = judge.slide?.tile === tile ? judge.slide : null;
    const what = judge.fate[tile.id];
    if (judge.whole.has(tile.id)) return; // played to its end
    const lost = !!what && !now;
    const { steps } = tile;
    const thick = Math.min(30, lane * 0.36);
    const ink = now ? this.lights[light] : "#a69d8f";
    const alpha = lost ? Math.max(0, 0.3 - Math.max(0, t - tile.at) * 0.2) : 1;
    if (alpha <= 0) return;
    const mid = (l: number) => x0 + (l + 0.5) * lane;
    // Start from the line once the slide is being followed: what is behind has been used up.
    let ax = mid(tile.lane);
    let at = tile.at;
    for (let k = 0; k < steps.length; k++) {
      const s = steps[k];
      const bx = mid(s.lane);
      if (now && s.at <= t) {
        ax = bx;
        at = s.at;
        continue;
      }
      if (now && at < t) {
        ax += ((bx - ax) * (t - at)) / (s.at - at);
        at = t;
      }
      // Until it is played, the ribbon comes out of the middle of its first tile.
      const ay = hitY - (at - t) * pps - (k || now ? 0 : this.head / 2);
      const by = hitY - (s.at - t) * pps;
      if (ay < 0) break;
      const dx = bx - ax;
      const dy = by - ay;
      const long = Math.hypot(dx, dy);
      g.globalAlpha = alpha;
      if (long > 0.5) {
        const c = (dy / long) * this.dpr;
        const n = (dx / long) * this.dpr;
        g.setTransform(c, -n, n, c, ax * this.dpr, ay * this.dpr); // "down" now runs along the piece
        g.fillStyle = ink;
        g.fillRect(-thick / 2, 0, thick, long);
        g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      }
      ax = bx;
      at = s.at;
    }
    const r = thick * 0.78;
    for (const s of steps) {
      const y = hitY - (s.at - t) * pps;
      if (y > -r && !(now && s.at <= t)) g.drawImage(this.beads[now ? light + 1 : 0], mid(s.lane) - r, y - r, r * 2, r * 2);
    }
    g.globalAlpha = 1;
    if (now) {
      // A ball of light rides the line, showing where to be.
      const x = this.along(tile, t);
      g.globalCompositeOperation = "lighter";
      this.stamp(this.glow[light], x - lane * 0.75, hitY - lane * 0.75, lane * 1.5, lane * 1.5, 0.95);
      g.globalCompositeOperation = "source-over";
      const r = thick * 0.62;
      this.stamp(this.beads[light + 1], x - r, hitY - r, r * 2, r * 2, 1);
      if (!this.calm && Math.random() < dt * 60) this.throw((x - x0) / lane - 0.5, 1);
    }
  }
  /** Where along the line a slide's path is now. */
  private along(tile: Tile, t: number) {
    let from: { at: number; lane: number } = tile;
    for (const s of tile.steps) {
      if (t < s.at) {
        const k = Math.max(0, (t - from.at) / (s.at - from.at));
        return this.x0 + (from.lane + (s.lane - from.lane) * k + 0.5) * this.lane;
      }
      from = s;
    }
    return this.x0 + (from.lane + 0.5) * this.lane;
  }

  /** Draw a tile of any height from one picture, keeping its corners true. */
  private slab(art: Sprite, x: number, y: number, w: number, h: number) {
    const { g } = this;
    const cap = Math.min(16, h / 2);
    const s = art.height / 96; // the picture is 96 tall in page units
    g.drawImage(art, 0, 0, art.width, 16 * s, x, y, w, cap);
    if (h > cap * 2) g.drawImage(art, 0, 16 * s, art.width, 64 * s, x, y + cap - 0.3, w, h - cap * 2 + 0.6);
    g.drawImage(art, 0, 80 * s, art.width, 16 * s, x, y + h - cap, w, cap);
  }

  private drawLine(light: number, beat: number) {
    const { g, hitY, lane, x0 } = this;
    const wide = lane * this.chart!.lanes;
    g.globalCompositeOperation = "lighter";
    this.stamp(this.glow[light], x0 - 30, hitY - 26, wide + 60, 54, 0.4 + (this.calm ? 0 : 0.25 * beat));
    g.globalCompositeOperation = "source-over";
    g.fillStyle = this.lights[light];
    g.fillRect(x0, hitY, wide, 4);
  }

  /** The keys the tiles land on. They go down under the finger. */
  private drawKeys(dt: number, light: number) {
    const { g, hitY, lane, x0, floor } = this;
    g.fillStyle = "#06080d";
    g.fillRect(x0, hitY + 4, lane * this.chart!.lanes, floor);
    for (let l = 0; l < this.chart!.lanes; l++) {
      const x = x0 + l * lane + 1.5;
      // Down at once, up a little slower, like a real key.
      this.dip[l] += (this.down[l] * 6 - this.dip[l]) * Math.min(1, dt * (this.down[l] ? 55 : 20));
      const dip = Math.round(this.dip[l] * this.dpr) / this.dpr; // whole pixels stay crisp and copy quickest
      this.stamp(this.keyArt, x, hitY + 5 + dip, lane - 3, floor + 8, 1);
      if (this.lit[l] > 0.02 || this.down[l]) this.stamp(this.keyLight[light], x, hitY + 5 + dip, lane - 3, floor + 8, Math.max(this.lit[l], this.down[l] * 0.45));
      if (this.letters) {
        this.write(this.letters[l], x + lane / 2 - 1.5, hitY + floor * 0.62 + dip, 17, "#4c4740", 1);
      }
    }
  }

  private drawHits(dt: number, light: number) {
    const { g, lane, x0, hitY } = this;
    for (const hit of this.hits) {
      if (hit.age > 0.42) continue;
      hit.age += dt;
      const { age } = hit;
      const cx = x0 + (hit.lane + 0.5) * lane;
      if (age < 0.15 && hit.h) {
        // Struck: squeezed towards the line, turned to light, gone.
        const k = age / 0.15;
        const wide = (lane - 8) * (1 + 0.08 * k);
        const tall = hit.h * (1 - 0.35 * k);
        g.globalAlpha = 1 - k * k;
        g.drawImage(this.tileFlash, cx - wide / 2, hit.y - tall, wide, tall); // in one piece, so no joins show as it fades
        g.globalCompositeOperation = "lighter";
        this.stamp(this.lips[light], cx - wide / 2, hit.y - tall, wide, tall, (1 - k) * 0.7);
        g.globalCompositeOperation = "source-over";
      }
      if (hit.grade !== "good" && !this.calm) {
        const k = Math.min(1, age / 0.42);
        const ease = 1 - (1 - k) ** 3;
        const r = lane * (0.25 + 0.75 * ease);
        g.globalCompositeOperation = "lighter";
        this.stamp(this.glow[light], cx - r * 1.5, hitY - r * 0.75, r * 3, r * 1.5, (1 - k) * 0.9);
        this.stamp(this.rings[light], cx - r * 1.04, hitY - r * 0.38, r * 2.08, r * 0.76, (1 - k) * 0.9);
        g.globalCompositeOperation = "source-over";
      }
    }
    g.globalAlpha = 1;
  }

  private drawSparks(dt: number) {
    const { g, spark: s } = this;
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < SPARKS; i++) {
      if (s.life[i] <= 0) continue;
      s.life[i] -= dt;
      s.vy[i] += 720 * dt;
      s.x[i] += s.vx[i] * dt;
      s.y[i] += s.vy[i] * dt;
      const z = s.size[i];
      this.stamp(this.glow[s.hue[i]], s.x[i] - z / 2, s.y[i] - z / 2, z, z, Math.min(1, s.life[i] * 3.5));
    }
    g.globalCompositeOperation = "source-over";
  }

  /** A band of light runs up the strings when the multiplier rises. */
  private drawSweep(dt: number, light: number) {
    if (this.sweep > 0.7 || this.calm) return;
    this.sweep += dt;
    const k = Math.min(1, this.sweep / 0.7);
    const y = this.hitY * (1 - k * 1.25);
    const { g } = this;
    g.globalCompositeOperation = "lighter";
    this.stamp(this.glow[light], this.x0 - this.lane, y - 90, this.lane * (this.chart!.lanes + 2), 220, (1 - k) * 0.95);
    g.globalCompositeOperation = "source-over";
  }

  /** Combo and judgement: beside the lanes where there is room, otherwise in the clear band above them. */
  private drawScore(dt: number, judge: Judge) {
    const { g, w } = this;
    const { combo } = judge.tally;
    this.word.age += dt;
    this.pop += dt;
    this.banner.age += dt;
    const right = this.x0 + this.lane * this.chart!.lanes;
    const x = this.beside ? right + Math.min(150, (w - right) / 2) : w / 2;
    const y = this.beside ? this.h * 0.44 : this.top + 100;
    const size = this.beside ? 72 : 46;
    const kick = (age: number, by: number) => (this.calm ? 1 : 1 + by * Math.exp(-age * 16));
    if (combo >= 3) this.number(combo, x, y, size * kick(this.pop, 0.3), false);
    if (this.word.age < 0.6) {
      const { text, age } = this.word;
      const colour = text === "Miss" ? "#ff9c94" : text === "Perfect" ? this.lights[this.tier] : "#e9e4da";
      this.write(text, x, y + (this.beside ? 36 : 25), (this.beside ? 24 : 19) * kick(age, 0.22), colour, Math.min(1, (0.6 - age) * 5));
    }
    // The multiplier arrives large, in the middle, and is gone in under a second.
    const { text, age } = this.banner;
    if (age < 0.9) {
      const big = Math.min(this.beside ? 90 : 150, this.lane * 1.5) * (this.calm ? 1 : 0.8 + 0.2 * Math.min(1, age * 9) + 0.5 * Math.exp(-age * 13));
      g.globalCompositeOperation = "lighter";
      const bx = this.beside ? x : w / 2;
      const by = this.h * (this.beside ? 0.27 : 0.4);
      this.stamp(this.glow[this.tier], bx - big * 1.4, by - big * 1.15, big * 2.8, big * 1.7, (0.9 - age) * 0.7);
      g.globalCompositeOperation = "source-over";
      this.write(text, bx, by, text.length > 3 ? big * 0.45 : big, "#fff", Math.min(1, (0.9 - age) * 3));
    }
  }
  /** Words are painted once each and then only enlarged and faded. */
  private write(text: string, x: number, y: number, size: number, colour: string, alpha: number) {
    if (alpha <= 0) return;
    const art = this.sprite(text, colour);
    const k = size / 60;
    const wide = (art.width / this.type) * k;
    this.stamp(art, x - wide / 2, y - 60 * k, wide, 80 * k, alpha);
  }
  private sprite(text: string, colour: string) {
    const key = text + colour;
    let art = this.words.get(key);
    if (!art) this.words.set(key, (art = this.letterpress(text, colour)));
    return art;
  }
  private letterpress(text: string, colour: string, scale = this.type) {
    const { g } = this;
    g.font = `750 60px ${FONT}`;
    const wide = g.measureText(text).width;
    return this.make(wide + 8, 80, scale, (c) => {
      c.font = g.font;
      c.fillStyle = colour;
      c.fillText(text, 4, 60);
    });
  }
  /** `level` gives every digit the same width, so a rolling score doesn't wobble. */
  private number(value: number, x: number, y: number, size: number, level: boolean) {
    const { g, digitWide } = this;
    const digits = level ? this.points : this.digits;
    const k = size / 60;
    let wide = 0;
    let rest = value;
    do {
      wide += level ? digitWide[0] : digitWide[rest % 10];
      rest = Math.floor(rest / 10);
    } while (rest);
    let at = x + (wide * k) / 2;
    rest = value;
    do {
      const d = rest % 10;
      const step = (level ? digitWide[0] : digitWide[d]) * k;
      at -= step;
      const own = (digitWide[d] + 8) * k;
      g.drawImage(digits[d], at + (step - own) / 2, y - 60 * k, own, 80 * k);
      rest = Math.floor(rest / 10);
    } while (rest);
  }

  private drawTop(dt: number, judge: Judge, light: number) {
    const { g, w } = this;
    const { score, earned, lives } = judge.tally;
    const wide = Math.min(this.lane * this.chart!.lanes, w) - 32;
    const x = (w - wide) / 2;
    const y = this.top + 8;
    if (!this.beside) {
      // Solid behind the score, then a short fade: solid paint costs far less than see-through.
      const solid = this.top + 112;
      g.fillStyle = "#070a12";
      g.fillRect(0, 0, w, solid);
      g.drawImage(this.veil, 0, solid, w, 60);
    }
    // How much of the song's points are in hand, with the three stars along the way.
    this.shown += (earned - this.shown) * Math.min(1, dt * 9);
    g.fillStyle = "#fff";
    g.globalAlpha = 0.16;
    g.fillRect(x, y, wide, 5);
    g.globalAlpha = 1;
    if (this.shown > 0.004) {
      g.fillStyle = this.lights[light];
      g.fillRect(x, y, wide * this.shown, 5);
    }
    let reached = 0;
    while (reached < STARS.length && earned >= STARS[reached] - 1e-9) reached++;
    if (reached > this.stars) {
      this.starAge[reached - 1] = 0;
      this.sweep = 0;
    }
    this.stars = reached;
    for (let i = 0; i < STARS.length; i++) {
      this.starAge[i] += dt;
      const age = this.starAge[i];
      const got = i < reached;
      const cx = x + wide * STARS[i];
      const size = 10 * (got && !this.calm ? 1 + 1.1 * Math.exp(-age * 6) : 1);
      if (got && age < 0.8) {
        g.globalCompositeOperation = "lighter";
        this.stamp(this.glow[light], cx - 45, y - 42, 90, 90, 0.8 - age);
        g.globalCompositeOperation = "source-over";
      }
      g.drawImage(this.starArt[got ? 1 : 0], cx - size, y + 2.5 - size, size * 2, size * 2);
    }
    this.rolled = score - this.rolled < 1 ? score : this.rolled + (score - this.rolled) * Math.min(1, dt * 14);
    const points = Math.round(this.rolled);
    if (this.beside) this.number(points, this.x0 - Math.min(150, this.x0 / 2), this.h * 0.44, Math.min(44, this.x0 * 0.24), true);
    else this.number(points, w / 2, y + 42, 27, true);
    if (Number.isFinite(lives)) {
      this.lifeAge += dt;
      const total = this.lives + (this.lifeAge < 0.5 ? 1 : 0);
      for (let i = 0; i < total; i++) {
        const gone = i >= this.lives;
        const lx = x + wide - 9 - i * 21;
        const r = (gone ? 8 + this.lifeAge * 26 : 8) * 1.5;
        this.stamp(this.heartArt[this.lives === 1 || gone ? 1 : 0], lx - r, y + 36 - r, r * 2, r * 2, gone ? Math.max(0, 1 - this.lifeAge * 2) : 1);
      }
    }
  }

  // ---- painted once per size ----

  private get fine() {
    return Math.min(2, devicePixelRatio || 1);
  }
  private make(cw: number, ch: number, scale: number, paint: (g: CanvasRenderingContext2D) => void) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(cw * scale));
    c.height = Math.max(1, Math.round(ch * scale));
    const g = c.getContext("2d")!;
    g.scale(scale, scale);
    paint(g);
    return c;
  }
  /** Show every piece to the graphics chip once, under the first picture, so none arrives late in the song. */
  private warm() {
    this.fresh = false;
    let i = 0;
    for (const s of [this.wholeTile, this.tileArt, this.tileFlash, this.keyArt, this.veil, this.hum, this.dash, this.dots, ...this.arrows, ...this.beads, ...this.glow, ...this.beam, ...this.lips, ...this.keyLight, ...this.tails, ...this.rings, ...this.starArt, ...this.heartArt, ...this.digits, ...this.points, ...this.words.values()]) this.g.drawImage(s, (i++ % 30) * 8, 0, 8, 8);
  }

  private paint() {
    const { w, h, lane, x0, hitY } = this;
    const dpr = this.fine;
    const lanes = this.chart!.lanes;
    const make = this.make;
    const small = (paint: (g: CanvasRenderingContext2D) => void) => make(w / ROOM, h / ROOM, 1, (g) => (g.scale(1 / ROOM, 1 / ROOM), paint(g)));
    this.room = small(() => {});
    this.roomInk = this.room.getContext("2d")!;
    this.roomInk.setTransform(1, 0, 0, 1, 0, 0);
    this.back = small((g) => {
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#070a12");
      sky.addColorStop(0.7, "#101522");
      sky.addColorStop(1, "#0a0c13");
      g.fillStyle = sky;
      g.fillRect(-9, -9, w + 18, h + 18);
      const field = g.createLinearGradient(0, 0, 0, hitY);
      field.addColorStop(0, "rgb(255 255 255 / 0)");
      field.addColorStop(1, "rgb(255 255 255 / 0.05)");
      g.fillStyle = field;
      g.fillRect(x0, 0, lane * lanes, hitY);
    });
    const tile = (from: string, to: string, edge: string) =>
      make(lane - 8, 96, dpr, (g) => {
        const r = Math.min(11, lane * 0.13);
        g.beginPath();
        g.roundRect(0, 0, lane - 8, 96, r);
        g.clip();
        const body = g.createLinearGradient(0, 0, 0, 96);
        body.addColorStop(0, from);
        body.addColorStop(1, to);
        g.fillStyle = body;
        g.fillRect(0, 0, lane - 8, 96);
        g.fillStyle = edge;
        g.fillRect(0, 0, lane - 8, 2);
      });
    this.tileArt = tile("#fffdf8", "#ebe2d2", "#ffffff");
    this.tileFlash = tile("#ffffff", "#ffffff", "#ffffff");
    this.wholeTile = make(lane - 8, this.base, dpr, (g) => {
      const { height, width } = this.tileArt;
      const cap = 16 * dpr;
      g.drawImage(this.tileArt, 0, 0, width, cap, 0, 0, lane - 8, 16);
      g.drawImage(this.tileArt, 0, cap, width, height - cap * 2, 0, 16, lane - 8, this.base - 32);
      g.drawImage(this.tileArt, 0, height - cap, width, cap, 0, this.base - 16, lane - 8, 16);
    });
    const slim = Math.round((lane - 8) * 0.52);
    this.tails = [...this.lights, "#d9cfbf"].map((c) =>
      make(slim, slim / 2, dpr, (g) => {
        g.fillStyle = c;
        g.arc(slim / 2, slim / 2, slim / 2, 0, 7);
        g.fill();
      }),
    );
    this.rings = this.lights.map((c) =>
      make(208, 76, dpr, (g) => {
        g.strokeStyle = c;
        g.lineWidth = 3.5;
        g.ellipse(104, 38, 100, 34, 0, 0, 7);
        g.stroke();
      }),
    );
    this.hum = make(26, 300, 1, (g) => {
      const across = g.createLinearGradient(0, 0, 26, 0);
      for (const [at, a] of [[0, 0.75], [0.12, 0.5], [0.5, 0.12], [0.88, 0.5], [1, 0.75]]) across.addColorStop(at, `rgb(255 255 255 / ${a})`);
      g.fillStyle = across;
      g.moveTo(13, 0);
      g.quadraticCurveTo(39, 150, 13, 300);
      g.quadraticCurveTo(-13, 150, 13, 0);
      g.fill();
    });
    this.dash = make(22, 5, dpr, (g) => {
      g.fillStyle = "#1d2430";
      g.roundRect(0, 0, 22, 5, 2.5);
      g.fill();
    });
    this.dots = make(22, 8, dpr, (g) => {
      g.fillStyle = "#1d2430";
      g.arc(4, 4, 4, 0, 7);
      g.arc(18, 4, 4, 0, 7);
      g.fill();
    });
    this.arrows = [1, -1].map((way) =>
      make(26, 18, dpr, (g) => {
        g.translate(13, 9);
        g.scale(way, 1);
        g.strokeStyle = "#1d2430";
        g.lineWidth = 3.2;
        g.lineCap = g.lineJoin = "round";
        for (const x of [-8, 1]) {
          g.moveTo(x, -6);
          g.lineTo(x + 6, 0);
          g.lineTo(x, 6);
        }
        g.stroke();
      }),
    );
    this.beads = ["#e6ddcd", ...this.lights].map((c, i) =>
      make(44, 44, dpr, (g) => {
        g.fillStyle = c;
        g.arc(22, 22, 21, 0, 7);
        g.fill();
        g.beginPath();
        g.fillStyle = i ? "#ffffff" : "#1d2430";
        g.arc(22, 22, i ? 10 : 5, 0, 7);
        g.fill();
      }),
    );
    this.starArt = ["#4a505c", "#ffffff"].map((c) => make(40, 40, dpr, (g) => (star(g, 20, 20, 18), (g.fillStyle = c), g.fill())));
    this.heartArt = ["#f3ede2", "#ff7d74"].map((c) => make(36, 36, dpr, (g) => (heart(g, 18, 18, 12), (g.fillStyle = c), g.fill())));
    this.words.clear();
    this.g.font = `750 60px ${FONT}`;
    this.digitWide = [];
    this.type = (dpr * (this.beside ? 80 : 56)) / 60;
    this.points = [..."0123456789"].map((d) => this.letterpress(d, "#fff", (dpr * (this.beside ? 44 : 27)) / 60));
    this.digits = [..."0123456789"].map((d) => {
      this.digitWide.push(this.g.measureText(d).width);
      return this.letterpress(d, "#fff");
    });
    for (const c of this.lights) this.sprite("Perfect", c);
    for (const word of ["Great", "Good"]) this.sprite(word, "#e9e4da");
    this.sprite("Miss", "#ff9c94");
    if (this.letters) for (const k of this.letters) this.sprite(k, "#4c4740");
    for (const word of ["×2", "×3", "×4", "Faster"]) this.sprite(word, "#fff");
    this.keyArt = make(lane - 3, this.floor + 8, dpr, (g) => {
      const body = g.createLinearGradient(0, 0, 0, this.floor);
      body.addColorStop(0, "#a8a193");
      body.addColorStop(0.16, "#d8d0c0");
      body.addColorStop(1, IVORY);
      g.fillStyle = body;
      g.beginPath();
      g.roundRect(0, 0, lane - 3, this.floor + 8, [0, 0, 8, 8]);
      g.fill();
    });
    const tint = (hex: string, a: number) => hex + Math.round(a * 255).toString(16).padStart(2, "0");
    this.glow = this.lights.map((c) =>
      make(96, 96, 1, (g) => {
        const r = g.createRadialGradient(48, 48, 0, 48, 48, 48);
        r.addColorStop(0, "#ffffffe6");
        r.addColorStop(0.14, tint(c, 0.85));
        r.addColorStop(0.45, tint(c, 0.25));
        r.addColorStop(1, tint(c, 0));
        g.fillStyle = r;
        g.fillRect(0, 0, 96, 96);
      }),
    );
    this.beam = this.lights.map((c) =>
      make(16, 256, 1, (g) => {
        const r = g.createLinearGradient(0, 0, 0, 256);
        r.addColorStop(0, tint(c, 0));
        r.addColorStop(0.3, tint(c, 0.12));
        r.addColorStop(1, tint(c, 0.62));
        g.fillStyle = r;
        g.fillRect(0, 0, 16, 256);
      }),
    );
    this.wash = this.lights.map((c) =>
      make(w / ROOM, h / ROOM, 1, (g) => {
        g.scale(w / ROOM / 160, h / ROOM / 240);
        const r = g.createRadialGradient(80, 194, 0, 80, 194, 170);
        r.addColorStop(0, tint(c, 0.5));
        r.addColorStop(0.4, tint(c, 0.17));
        r.addColorStop(1, tint(c, 0));
        g.fillStyle = r;
        g.fillRect(0, 0, 160, 240);
        const top = g.createLinearGradient(0, 0, 0, 90);
        top.addColorStop(0, tint(c, 0.16));
        top.addColorStop(1, tint(c, 0));
        g.fillStyle = top;
        g.fillRect(0, 0, 160, 90);
      }),
    );
    this.keyLight = this.lights.map((c) =>
      make(16, 128, 1, (g) => {
        const r = g.createLinearGradient(0, 0, 0, 128);
        r.addColorStop(0, tint(c, 1));
        r.addColorStop(1, tint(c, 0.08));
        g.fillStyle = r;
        g.fillRect(0, 0, 16, 128);
      }),
    );
    this.veil = make(16, 60, 1, (g) => {
      const r = g.createLinearGradient(0, 0, 0, 60);
      r.addColorStop(0, "#070a12");
      r.addColorStop(0.4, "#070a12b8");
      r.addColorStop(1, "#070a1200");
      g.fillStyle = r;
      g.fillRect(0, 0, 16, 60);
    });
    this.lips = this.lights.map((c) =>
      make(lane - 8, 40, dpr, (g) => {
        g.beginPath();
        g.roundRect(0, 0, lane - 8, 40, [0, 0, Math.min(11, lane * 0.13), Math.min(11, lane * 0.13)]);
        g.fillStyle = c;
        g.fill();
      }),
    );
    this.fresh = true;
  }
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 5) * Math.PI - Math.PI / 2;
    const k = i % 2 ? r * 0.48 : r;
    g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  g.closePath();
}
function heart(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  g.moveTo(x, y + r * 0.85);
  g.bezierCurveTo(x - r * 1.5, y - r * 0.25, x - r * 0.6, y - r * 1.15, x, y - r * 0.35);
  g.bezierCurveTo(x + r * 0.6, y - r * 1.15, x + r * 1.5, y - r * 0.25, x, y + r * 0.85);
  g.closePath();
}
