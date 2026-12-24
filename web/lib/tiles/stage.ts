/**
 * The picture. Reads the song's time and the judge's decisions, and draws them.
 * Everything soft or glowing is painted once into a small image and then only
 * copied, so a frame costs very little on a modest phone.
 */
import type { Chart, Tile } from "./chart.ts";
import { LANE_KEYS, STARS, keyName, multiplier, type Grade } from "./config.ts";
import type { Judge, Outcome } from "./judge.ts";

const IVORY = "#f7f1e4";
const FONT = '"Schibsted Grotesk Variable", system-ui, sans-serif';
/** The light warms and then turns as the combo multiplier climbs. The first comes from the room. */
const LIGHTS = ["#ffb36b", "#ff6d8f", "#a884ff", "#54d9ff"];
const WORDS: Record<Grade, string> = { perfect: "Perfect", great: "Great", good: "Good" };
const SPARKS = 240;

type Sprite = HTMLCanvasElement;
type Hit = { tile: Tile | null; lane: number; y: number; h: number; age: number; grade: Grade };

export class Stage {
  /** For checking smoothness: frames drawn, and how many came late. */
  readonly pace = { frames: 0, late: 0 };
  private g: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private calm: boolean;
  private letters: boolean;
  private lights: string[];
  private dpr = 1;
  private sharpest = 2;
  private recent = 0;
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
  private hits: Hit[] = Array.from({ length: 12 }, () => ({ tile: null, lane: 0, y: 0, h: 0, age: 9, grade: "good" as Grade }));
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
  private starAge = [9, 9, 9];
  private stars = 0;
  private dim = 0;
  private falling = false;
  private lives = 0;
  private lifeAge = 9;

  constructor(canvas: HTMLCanvasElement, options: { light: string; calm: boolean; letters: boolean }) {
    this.canvas = canvas;
    this.g = canvas.getContext("2d", { alpha: false })!;
    this.calm = options.calm;
    this.letters = options.letters;
    this.lights = [options.light, ...LIGHTS.slice(1)];
  }

  open(chart: Chart, judge: Judge, travel: number) {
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
    if (!w || !h || !this.chart) return;
    this.dpr = Math.min(this.sharpest, devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    [this.w, this.h] = [w, h];
    const css = getComputedStyle(this.canvas);
    this.top = parseFloat(css.getPropertyValue("--safe-top")) || 0;
    const { lanes } = this.chart;
    const wide = lanes === 4 ? Math.min(w, Math.max(340, h * 0.66), 560) : Math.min(w, 960);
    this.lane = Math.floor(wide / lanes);
    this.x0 = Math.round((w - this.lane * lanes) / 2);
    this.beside = this.x0 >= 130;
    this.hitY = Math.round(h * 0.8);
    this.floor = h - this.hitY;
    const base = Math.min(h * 0.19, Math.max(64, this.lane * 1.45));
    this.head = base * 0.62;
    this.pps = (this.hitY + base) / this.travel;
    // Close neighbours in a lane get shorter tiles, so there is always a gap to see.
    const { tiles } = this.chart;
    this.heights = new Float32Array(tiles.length);
    const next = new Array<number>(lanes).fill(Infinity);
    for (let i = tiles.length - 1; i >= 0; i--) {
      const t = tiles[i];
      this.heights[i] = t.hold ? Math.max(base * 0.8, t.hold * this.pps) : Math.min(base, Math.max(34, (next[t.lane] - t.at) * this.pps - 7));
      next[t.lane] = t.at;
    }
    this.paint();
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
      this.pop = 0;
      const was = this.tier;
      this.tier = [1, 2, 3, 4].indexOf(multiplier(this.judge!.tally.combo));
      if (this.tier > was) {
        this.banner = { text: `×${this.tier + 1}`, age: 0 };
        this.sweep = 0;
      }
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
    } else if (o.share === 1) {
      this.burst(o.tile, "perfect", 40);
      this.press(o.tile.lane, 0.8);
      this.lit[o.tile.lane] = 1;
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
    this.hits[this.hitAt] = { tile, lane: tile.lane, y: Number.isFinite(y) ? Math.min(this.hitY + 30, y) : this.hitY, h, age: 0, grade };
    this.hitAt = (this.hitAt + 1) % this.hits.length;
    this.throw(tile.lane, grade === "perfect" ? 18 : grade === "great" ? 8 : 0);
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

  draw(t: number) {
    const { g, chart, judge } = this;
    if (!chart || !judge || !this.back) return;
    const now = performance.now();
    const dt = this.lastFrame ? Math.min(0.05, (now - this.lastFrame) / 1000) : 1 / 60;
    if (this.lastFrame) {
      this.pace.frames++;
      if (now - this.lastFrame > 25) {
        this.pace.late++;
        this.recent++;
      }
      // A phone that can't keep up gets a slightly softer picture rather than a jerky one.
      if (this.pace.frames % 45 === 0) {
        if (this.recent > 15 && this.dpr > 1) {
          this.sharpest = Math.max(1, this.dpr - 0.5);
          this.resize();
        }
        this.recent = 0;
      }
    }
    this.lastFrame = now;
    if (t < this.lastT - 0.5) this.first = 0; // wound back after a pause
    this.lastT = t;
    const { hitY, lane, x0, w, h } = this;
    const right = x0 + lane * chart.lanes;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // The room, lit from the line. It breathes with the beat and leans into the combo's colour.
    g.globalCompositeOperation = "copy";
    g.drawImage(this.back, 0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    this.mix += (this.tier - this.mix) * Math.min(1, dt * 5);
    const beat = this.beatAt(t);
    const lower = Math.floor(this.mix);
    const part = this.mix - lower;
    const power = (0.5 + 0.12 * lower + (this.calm ? 0 : 0.22 * beat)) * (1 - this.dim);
    this.stamp(this.wash[lower], 0, 0, w, h, power * (1 - part));
    if (part > 0.01) this.stamp(this.wash[Math.min(3, lower + 1)], 0, 0, w, h, power * part);
    const light = Math.round(this.mix);

    if (!this.calm) {
      for (const d of this.dust) {
        d.y -= dt * (0.012 + 0.03 * this.mix) * d.z;
        if (d.y < 0) [d.x, d.y] = [Math.random(), 1];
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

    this.drawStrings(dt, now, chart.lanes);

    // Light up the lane that was struck.
    g.globalCompositeOperation = "lighter";
    for (let l = 0; l < chart.lanes; l++) {
      const held = judge.holding[l];
      if (held) this.lit[l] = Math.max(this.lit[l], 0.75);
      if (this.lit[l] > 0.01) this.stamp(this.beam[light], x0 + l * lane, 0, lane, hitY, this.lit[l] * 0.8);
      if (!held) this.lit[l] *= Math.exp(-dt * 7);
      this.shake[l] = Math.max(0, this.shake[l] - dt * 4);
    }
    g.globalCompositeOperation = "source-over";

    this.drawTiles(t, dt, light, now);
    this.drawLine(light, beat);
    this.drawKeys(light);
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

  /** The lanes are strung like a piano. Playing one sets its strings moving. */
  private drawStrings(dt: number, now: number, lanes: number) {
    const { g, hitY, lane, x0 } = this;
    g.lineWidth = 1.25;
    for (let i = 0; i <= lanes; i++) {
      const a = this.pluck[i];
      const x = x0 + i * lane;
      const sway = this.calm ? 0 : a * 9 * Math.sin(now * 0.085 + i);
      g.strokeStyle = "#fff";
      g.globalAlpha = 0.11 + 0.5 * a;
      g.beginPath();
      g.moveTo(x, 0);
      if (a > 0.02) g.quadraticCurveTo(x + sway * 2, hitY / 2, x, hitY);
      else g.lineTo(x, hitY);
      g.stroke();
      this.pluck[i] = a * Math.exp(-dt * 6);
    }
    g.globalAlpha = 1;
  }

  private drawTiles(t: number, dt: number, light: number, now: number) {
    const { g, chart, judge, hitY, lane, x0, pps } = this;
    const { tiles } = chart!;
    const { fate } = judge!;
    const inset = lane > 70 ? 4 : 2.5;
    while (this.first < tiles.length && tiles[this.first].at + tiles[this.first].hold < t - 1.2) this.first++;
    for (let i = this.first; i < tiles.length; i++) {
      const tile = tiles[i];
      const y = hitY - (tile.at - t) * pps;
      if (y < 0) break;
      const what = fate[i];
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
        const slim = wide * 0.52;
        const solid = g.globalAlpha;
        g.globalAlpha = solid * (held ? 0.95 : 0.6);
        g.fillStyle = held ? this.lights[light] : "#d9cfbf";
        g.beginPath();
        g.roundRect(x + (wide - slim) / 2, bottom - tall, slim, Math.max(4, tall - front + 10), [slim / 2, slim / 2, 0, 0]);
        g.fill();
        g.globalAlpha = solid;
        this.slab(held ? this.tileFlash : this.tileArt, x, bottom - front, wide, front);
        g.fillStyle = "#1d2430";
        g.beginPath();
        g.roundRect(x + wide / 2 - 11, bottom - front / 2 - 5, 22, 5, 2.5);
        g.fill();
      } else {
        this.slab(this.tileArt, x, bottom - tall, wide, tall);
        if (tile.double) {
          g.fillStyle = "#1d2430";
          for (const dx of [-7, 7]) {
            g.beginPath();
            g.arc(x + wide / 2 + dx, bottom - 27, 4, 0, 7);
            g.fill();
          }
        }
      }
      if (!what || held) {
        // The lip catches the light as it nears the line.
        const near = Math.max(0, 1 - Math.abs(tile.at - t) / 0.45);
        this.stamp(this.lips[light], x, bottom - 9, wide, 9, 0.55 + 0.45 * near);
        if (near > 0.05 && !what) {
          g.globalCompositeOperation = "lighter";
          this.stamp(this.glow[light], x - 14, bottom - 34, wide + 28, 62, near * near * 0.6);
          g.globalCompositeOperation = "source-over";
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
    g.globalAlpha = 1;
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
  private drawKeys(light: number) {
    const { g, hitY, lane, x0, floor } = this;
    for (let l = 0; l < this.chart!.lanes; l++) {
      const x = x0 + l * lane + 1.5;
      const dip = this.down[l] ? 5 : 0;
      this.stamp(this.keyArt, x, hitY + 5 + dip, lane - 3, floor + 8, 1);
      if (this.lit[l] > 0.02 || this.down[l]) this.stamp(this.keyLight[light], x, hitY + 5 + dip, lane - 3, floor + 8, Math.max(this.lit[l], this.down[l] * 0.45));
      if (this.letters) {
        g.fillStyle = "#4c4740";
        g.font = `650 17px ${FONT}`;
        g.textAlign = "center";
        g.fillText(keyName(LANE_KEYS[this.chart!.lanes as 4 | 8][l]), x + lane / 2 - 1.5, hitY + floor * 0.62 + dip);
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
      if (age < 0.15) {
        // Struck: squeezed towards the line, turned to light, gone.
        const k = age / 0.15;
        const wide = (lane - 8) * (1 + 0.08 * k);
        const tall = hit.h * (1 - 0.35 * k);
        g.globalAlpha = 1 - k * k;
        this.slab(this.tileFlash, cx - wide / 2, hit.y - tall, wide, tall);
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
        g.globalAlpha = (1 - k) * 0.8;
        g.strokeStyle = this.lights[light];
        g.lineWidth = 3.5 * (1 - k) + 0.5;
        g.beginPath();
        g.ellipse(cx, hitY, r, r * 0.34, 0, 0, 7);
        g.stroke();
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
    g.textAlign = "center";
    const kick = (age: number, by: number) => (this.calm ? 1 : 1 + by * Math.exp(-age * 16));
    if (combo >= 3) this.write(String(combo), x, y, size * kick(this.pop, 0.3), 750, "#fff", 1);
    if (this.word.age < 0.6) {
      const { text, age } = this.word;
      const colour = text === "Miss" ? "#ff9c94" : text === "Perfect" ? this.lights[this.tier] : "#e9e4da";
      this.write(text, x, y + (this.beside ? 36 : 25), (this.beside ? 24 : 19) * kick(age, 0.22), 700, colour, Math.min(1, (0.6 - age) * 5));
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
      this.write(text, bx, by, text.length > 3 ? big * 0.45 : big, 800, "#fff", Math.min(1, (0.9 - age) * 3));
    }
  }
  private write(text: string, x: number, y: number, size: number, weight: number, colour: string, alpha: number) {
    const { g } = this;
    if (alpha <= 0) return;
    g.globalAlpha = alpha;
    g.fillStyle = colour;
    // One font size, scaled by the canvas: changing the font each frame is slow.
    g.font = `${weight} 60px ${FONT}`;
    g.save();
    g.translate(x, y);
    g.scale(size / 60, size / 60);
    g.fillText(text, 0, 0);
    g.restore();
    g.globalAlpha = 1;
  }

  private drawTop(dt: number, judge: Judge, light: number) {
    const { g, w } = this;
    const { score, earned, lives } = judge.tally;
    const wide = Math.min(this.lane * this.chart!.lanes, w) - 32;
    const x = (w - wide) / 2;
    const y = this.top + 8;
    if (!this.beside) this.stamp(this.veil, 0, 0, w, this.top + 172, 1);
    // How much of the song's points are in hand, with the three stars along the way.
    this.shown += (earned - this.shown) * Math.min(1, dt * 9);
    g.fillStyle = "#fff";
    g.globalAlpha = 0.16;
    g.beginPath();
    g.roundRect(x, y, wide, 5, 2.5);
    g.fill();
    g.globalAlpha = 1;
    if (this.shown > 0.004) {
      g.fillStyle = this.lights[light];
      g.beginPath();
      g.roundRect(x, y, wide * this.shown, 5, 2.5);
      g.fill();
    }
    const reached = STARS.filter((s) => earned >= s - 1e-9).length;
    if (reached > this.stars) {
      this.starAge[reached - 1] = 0;
      this.sweep = 0;
    }
    this.stars = reached;
    STARS.forEach((s, i) => {
      this.starAge[i] += dt;
      const got = i < reached;
      const size = 9 * (got && !this.calm ? 1 + 1.1 * Math.exp(-this.starAge[i] * 6) : 1);
      if (got && this.starAge[i] < 0.8) {
        g.globalCompositeOperation = "lighter";
        this.stamp(this.glow[light], x + wide * s - 45, y - 42, 90, 90, 0.8 - this.starAge[i]);
        g.globalCompositeOperation = "source-over";
      }
      star(g, x + wide * s, y + 2.5, size);
      g.fillStyle = got ? "#fff" : "#4a505c";
      g.fill();
    });
    g.textAlign = "center";
    if (this.beside) this.write(String(score), this.x0 - Math.min(150, this.x0 / 2), this.h * 0.44, Math.min(44, this.x0 * 0.24), 750, "#fff", 1);
    else this.write(String(score), w / 2, y + 42, 27, 700, "#fff", 1);
    if (Number.isFinite(lives)) {
      this.lifeAge += dt;
      const total = this.lives + (this.lifeAge < 0.5 ? 1 : 0);
      for (let i = 0; i < total; i++) {
        const gone = i >= this.lives;
        const lx = x + wide - 9 - i * 21;
        heart(g, lx, y + 36, gone ? 8 + this.lifeAge * 26 : 8);
        g.globalAlpha = gone ? Math.max(0, 1 - this.lifeAge * 2) : 1;
        g.fillStyle = this.lives === 1 || gone ? "#ff7d74" : "#f3ede2";
        g.fill();
        g.globalAlpha = 1;
      }
    }
  }

  // ---- painted once per size ----

  private paint() {
    const { dpr, w, h, lane, x0, hitY } = this;
    const lanes = this.chart!.lanes;
    const make = (cw: number, ch: number, scale: number, paint: (g: CanvasRenderingContext2D) => void) => {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(cw * scale));
      c.height = Math.max(1, Math.round(ch * scale));
      const g = c.getContext("2d")!;
      g.scale(scale, scale);
      paint(g);
      return c;
    };
    this.back = make(w, h, dpr, (g) => {
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#070a12");
      sky.addColorStop(0.7, "#101522");
      sky.addColorStop(1, "#0a0c13");
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);
      const field = g.createLinearGradient(0, 0, 0, hitY);
      field.addColorStop(0, "rgb(255 255 255 / 0)");
      field.addColorStop(1, "rgb(255 255 255 / 0.05)");
      g.fillStyle = field;
      g.fillRect(x0, 0, lane * lanes, hitY);
      g.fillStyle = "#06080d";
      g.fillRect(x0, hitY, lane * lanes, h - hitY);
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
        r.addColorStop(0.55, tint(c, 0.12));
        r.addColorStop(1, tint(c, 0.62));
        g.fillStyle = r;
        g.fillRect(0, 0, 16, 256);
      }),
    );
    this.wash = this.lights.map((c) =>
      make(160, 240, 1, (g) => {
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
    this.veil = make(16, 128, 1, (g) => {
      const r = g.createLinearGradient(0, 0, 0, 128);
      r.addColorStop(0, "#070a12");
      r.addColorStop(0.68, "#070a12f0");
      r.addColorStop(1, "#070a1200");
      g.fillStyle = r;
      g.fillRect(0, 0, 16, 128);
    });
    this.lips = this.lights.map((c) =>
      make(lane - 8, 40, dpr, (g) => {
        g.beginPath();
        g.roundRect(0, 0, lane - 8, 40, [0, 0, Math.min(11, lane * 0.13), Math.min(11, lane * 0.13)]);
        g.fillStyle = c;
        g.fill();
      }),
    );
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
