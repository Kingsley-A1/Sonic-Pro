/**
 * Eight sculpted keys in three.js. Pure view: it is told which keys are down
 * and which comes next, and reports which key is under a finger.
 *
 * Light seeps up between the keys. Each strike sends a ripple of it outwards.
 * Draws only while something is moving, and lowers its own resolution if the
 * phone can't keep up, so it never costs the sound anything.
 */
import {
  AddEquation, BoxGeometry, BufferAttribute, CanvasTexture, Color, DirectionalLight, Group, Mesh, CustomBlending, MeshBasicMaterial,
  MeshStandardMaterial, RepeatWrapping, NeutralToneMapping, OneFactor, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Raycaster, Scene,
  ShadowMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, ZeroFactor, type Texture,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Room } from "./rooms.ts";

const W = 1;
const GAP = 0.03;
const H = 0.62;
/** The ivory plate on top of each key. It reaches a little past the wood below, as on a real piano. */
const PLATE = 0.13;
const LIP = 0.045;
const WALL = 0.2;
const TRAVEL = 0.085; // radians
const REST = 0.3; // light between the keys when nothing is played
const RIPPLE_SPEED = 13; // keys per second

type Key = {
  pivot: Group;
  cap: Mesh<RoundedBoxGeometry, MeshStandardMaterial>;
  tint: Color;
  label: Mesh<PlaneGeometry, MeshBasicMaterial>;
  row: number;
  angle: number;
  speed: number;
  target: number;
  glow: number;
  /** Light on the tray under this key. */
  light: number;
};
/** A band of light across a whole row, blended smoothly from key to key. */
type Band = { mesh: Mesh<PlaneGeometry, MeshBasicMaterial>; first: number; power: number };
type Ripple = { from: number; strength: number; age: number };

export class KeyScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(17, 1, 0.1, 100);
  private body = new Group();
  private keys: Key[] = [];
  private env: Texture;
  private ray = new Raycaster();
  private labels: string[][] = [];
  private depth = 0;
  private twoRows: boolean | null = null;
  private next = -1;
  private raf = 0;
  private last = 0;
  private slow = 0;
  private sharpness = 2;
  private size = [0, 0];
  private ripples: Ripple[] = [];
  private bands: Band[] = [];
  private halo: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  private sun: DirectionalLight;
  private room: Room;
  private keyColor = new Color();
  private lightColor = new Color();

  constructor(canvas: HTMLCanvasElement, private still: boolean, room: Room) {
    this.room = room;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const pmrem = new PMREMGenerator(this.renderer);
    const room3d = new RoomEnvironment();
    // Two window panes, placed where the polished key tops reflect them towards the player.
    for (const [angle, thick] of [[57.2, 0.42], [60.2, 0.16]]) {
      const a = (angle * Math.PI) / 180;
      const pane = new Mesh(new BoxGeometry(22, thick, 0.1), new MeshBasicMaterial({ color: new Color(16, 15.4, 14.4) }));
      pane.position.set(0, 12 * Math.sin(a), -12 * Math.cos(a));
      pane.rotation.set(a, 0, 0.05);
      room3d.add(pane);
    }
    this.env = pmrem.fromScene(room3d, 0.008).texture;
    room3d.dispose();
    pmrem.dispose();
    this.scene.environment = this.env;

    const sun = (this.sun = new DirectionalLight());
    sun.position.set(-5, 9, 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 5;
    sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 24 });
    this.scene.add(sun, this.body);
    canvas.addEventListener("webglcontextrestored", this.wake);
    this.dress();
  }

  /** Called when even the plainest picture is under about 22 frames a second. */
  onTooSlow = () => {};

  setRoom(room: Room) {
    if (room === this.room) return;
    this.room = room;
    this.dress();
    if (this.twoRows !== null) this.build(this.twoRows, this.depth);
    this.wake();
  }
  private dress() {
    const { room } = this;
    this.renderer.toneMappingExposure = room.exposure;
    this.scene.environmentIntensity = room.fill;
    this.sun.color.set(room.lamp);
    this.sun.intensity = room.lampPower;
    this.keyColor.set(room.key);
    this.lightColor.set(room.light);
  }

  /** Landscape gets one row of eight; portrait gets two rows of four, so keys stay finger-sized. */
  resize(w: number, h: number) {
    if (!w || !h) return;
    this.size = [w, h];
    this.applySize();
    this.camera.aspect = w / h;
    const two = w / h < 1.15;
    const depth = two ? Math.min(3.6, Math.max(2, (4.5 * h) / w / 2 - 0.3)) : Math.min(4.7, Math.max(2.9, (9.4 * h) / w));
    if (two !== this.twoRows || Math.abs(depth - this.depth) > 0.15) this.build(two, depth);
    this.frame();
    // Resizing wipes the canvas; draw now rather than show a blank frame.
    this.renderer.render(this.scene, this.camera);
    this.wake();
  }

  private applySize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.sharpness));
    this.renderer.setSize(this.size[0], this.size[1], false);
  }

  private build(two: boolean, depth: number) {
    this.twoRows = two;
    this.depth = depth;
    this.clear();
    const cols = two ? 4 : 8;
    const rows = two ? 2 : 1;
    const width = cols * (W + GAP) - GAP;
    const rowPitch = depth + WALL;
    const length = rows * rowPitch - WALL;

    // The case: one lacquered tray, built from its floor, sides and bars.
    const lacquer = new MeshStandardMaterial({ color: this.room.case, roughness: this.room.gloss, metalness: 0 });
    if (this.room.wood) {
      lacquer.map = grain();
      lacquer.color.set("#ffffff");
    }
    const part = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new Mesh(new RoundedBoxGeometry(w, h, d, 5, Math.min(0.11, h / 2, d / 2, w / 2)), lacquer);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      this.body.add(m);
    };
    const outW = width + 2 * WALL + 0.1;
    const outL = length + 2 * WALL + 0.1;
    part(outW, 0.3, outL, 0, -0.2, 0);
    for (const s of [-1, 1]) part(WALL, 0.66, outL, s * (outW - WALL) * 0.5, 0, 0);
    part(outW, 1.5, WALL, 0, 0.42, -(outL - WALL) / 2); // the fallboard
    part(outW, 0.56, WALL, 0, -0.05, (outL - WALL) / 2);
    if (two) part(outW, 0.5, WALL * 0.8, 0, -0.08, 0);
    // The strip of felt the keys disappear under.
    for (let row = 0; row < rows; row++) {
      const felt = new Mesh(new BoxGeometry(width + 0.08, 0.07, 0.07), new MeshStandardMaterial({ color: this.room.felt, roughness: 1 }));
      felt.position.set(0, H / 2 + 0.33, -length / 2 + row * rowPitch + 0.01);
      felt.castShadow = felt.receiveShadow = true;
      this.body.add(felt);
    }

    const floor = new Mesh(new PlaneGeometry(60, 60), new ShadowMaterial({ opacity: this.room.shadow }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.36;
    floor.receiveShadow = true;
    this.body.add(floor);

    // The pool of light the whole instrument sits in.
    this.halo = glowPlane(outW * 1.55, outL * (two ? 1.35 : 1.6), softOval());
    this.halo.position.y = -0.35;
    this.body.add(this.halo);
    for (let row = 0; row < rows; row++) {
      const z = -length / 2 + row * rowPitch;
      const band = (d: number, y: number, at: number, power: number, map: Texture | null) => {
        const mesh = glowPlane(width + 0.1, d, map, cols * 6);
        mesh.position.set(0, y, at);
        this.body.add(mesh);
        this.bands.push({ mesh, first: two && row === 0 ? 4 : 0, power });
      };
      band(depth + 0.1, -0.03, z + depth / 2, 1, null);
      band(0.5, two && row === 0 ? 0.18 : 0.08, z + depth + 0.1, 0.22, softSeam());
    }

    const plate = new RoundedBoxGeometry(W, PLATE, depth, 5, 0.04);
    const stem = new RoundedBoxGeometry(W - 0.03, H - PLATE, depth - LIP, 3, 0.02);
    const ivory = ivoryGrain();
    const glow = keyLight();
    for (let i = 0; i < 8; i++) {
      const row = two ? (i < 4 ? 1 : 0) : 0; // low notes nearest the player
      const pivot = new Group();
      const z = -length / 2 + row * rowPitch;
      pivot.position.set((i % cols) * (W + GAP) - width / 2 + W / 2, 0.32, z);
      // No two keys are cut from the same piece: each has its own stretch of grain and a hair's difference in colour.
      const grainHere = ivory.clone();
      grainHere.offset.x = (i * 0.37) % 1;
      const tint = this.keyColor.clone().multiplyScalar(1 - 0.022 * ((i * 5) % 4) / 3);
      const cap = new Mesh(plate, new MeshStandardMaterial({
        color: tint, map: grainHere, roughness: 0.13, envMapIntensity: 1.5,
        emissive: this.lightColor, emissiveMap: glow, emissiveIntensity: 0,
      }));
      cap.position.set(0, (H - PLATE) / 2, depth / 2);
      const under = new Mesh(stem, new MeshStandardMaterial({ color: tint.clone().multiplyScalar(0.8), roughness: 0.5 }));
      under.position.set(0, -PLATE / 2, (depth - LIP) / 2);
      for (const m of [cap, under]) m.castShadow = m.receiveShadow = true;
      const label = new Mesh(new PlaneGeometry(0.62, 0.8525), new MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false }));
      label.rotation.x = -Math.PI / 2;
      label.position.set(0, H / 2 + 0.004, depth - 0.52);
      pivot.add(cap, under, label);
      this.body.add(pivot);
      this.keys.push({ pivot, cap, tint, label, row, angle: 0, speed: 0, target: 0, glow: 0, light: 0 });
    }
    this.paintLabels();
  }

  /** Pull the camera back until the whole case fits, whatever the screen shape. */
  private frame() {
    const cols = this.twoRows ? 4 : 8;
    const hw = (cols * (W + GAP)) / 2 + WALL;
    const hl = (this.twoRows ? this.depth * 2 + WALL : this.depth) / 2 + WALL;
    const dir = new Vector3(0, this.twoRows ? 2.1 : 1.75, 1).normalize();
    const aim = new Vector3();
    this.camera.updateProjectionMatrix();
    const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => (z < 0 ? [-0.36, 1.17] : [-0.36, 0.62]).map((y) => new Vector3(x * hw, y, z * hl))));
    const place = (d: number) => {
      this.camera.position.copy(dir).multiplyScalar(d).add(aim);
      this.camera.lookAt(aim);
      this.camera.updateMatrixWorld();
      const p = corners.map((c) => c.clone().project(this.camera));
      const ys = p.map((c) => c.y);
      return { x: Math.max(...p.map((c) => Math.abs(c.x))), top: Math.max(...ys), bottom: Math.min(...ys) };
    };
    for (let pass = 0; pass < 4; pass++) {
      let lo = 6;
      let hi = 90;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        const b = place(mid);
        if (b.x > 0.95 || (b.top - b.bottom) / 2 > 0.92) lo = mid;
        else hi = mid;
      }
      const b = place(hi);
      aim.z -= ((b.top + b.bottom) / 2) * hi * Math.tan((this.camera.fov * Math.PI) / 360) * 1.1;
      place(hi);
    }
  }

  setLabels(labels: string[][]) {
    this.labels = labels;
    this.paintLabels();
    this.wake();
  }
  private paintLabels() {
    this.keys.forEach((k, i) => {
      if (!this.labels[i]) return;
      const [name, sol, letter] = this.labels[i];
      const c = document.createElement("canvas");
      c.width = 192;
      c.height = 264;
      const top = letter ? 0 : 36; // without a letter, the name keeps its usual place
      const g = c.getContext("2d")!;
      const font = getComputedStyle(document.body).fontFamily;
      g.textAlign = "center";
      g.fillStyle = "#1b1a18";
      g.font = `600 92px ${font}`;
      g.fillText(name, 96, 92 + top);
      g.font = `500 46px ${font}`;
      g.fillStyle = "#565049";
      g.fillText(sol, 96, 146 + top);
      if (letter) {
        // Drawn as a keycap, so it isn't mistaken for the note's name.
        g.strokeStyle = "#8a8278";
        g.lineWidth = 4;
        g.beginPath();
        g.roundRect(66, 176, 60, 60, 13);
        g.stroke();
        g.font = `600 38px ${font}`;
        g.fillText(letter, 96, 219);
      }
      const map = new CanvasTexture(c);
      map.colorSpace = SRGBColorSpace;
      map.anisotropy = 8;
      k.label.material.map?.dispose();
      k.label.material.map = map;
      k.label.material.needsUpdate = true;
    });
  }

  setDown(index: number, velocity: number) {
    const k = this.keys[index];
    if (!k) return;
    k.target = velocity ? TRAVEL : 0;
    k.speed = velocity ? 2 + velocity * 5 : k.speed;
    if (velocity) {
      k.glow = Math.max(k.glow, 0.5);
      this.ripples.push({ from: index, strength: 0.35 + velocity, age: 0 });
      if (this.ripples.length > 12) this.ripples.shift();
    }
    this.wake();
  }
  setNext(index: number) {
    this.next = index;
    this.wake();
  }

  /** Which key is under a point, and how near its front edge (0 back, 1 front). */
  hit(x: number, y: number): { index: number; front: number } | null {
    this.ray.setFromCamera(new Vector2(x, y), this.camera);
    // Where the finger meets the level of the key tops. Plain arithmetic, so the sound never waits for it.
    const { origin, direction } = this.ray.ray;
    const t = (0.32 + H / 2 - origin.y) / direction.y;
    const cols = this.twoRows ? 4 : 8;
    const rows = 8 / cols;
    const pitch = this.depth + WALL;
    const across = (origin.x + t * direction.x) / (W + GAP) + cols / 2;
    // Gaps and front edges belong to the nearest key: a finger on the seam should still play.
    const along = (origin.z + t * direction.z + (rows * pitch - WALL) / 2) / pitch;
    if (across < 0 || across >= cols || along < -0.03 || along >= rows) return null;
    const row = Math.max(0, Math.floor(along));
    const index = Math.floor(across) + (this.twoRows && row === 0 ? 4 : 0);
    return { index, front: Math.min(1, Math.max(0, ((along - row) * pitch) / this.depth)) };
  }

  private awake = 0;
  private wake = () => {
    this.awake = performance.now();
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  };
  private tick = (now: number) => {
    this.adapt(now - this.last);
    const dt = Math.min(0.032, (now - this.last) / 1000);
    this.last = now;
    let moving = false;
    // The next key breathes for a few seconds, then holds a steady light so the screen can rest.
    const breathing = !this.still && now - this.awake < 6000;
    for (const rp of this.ripples) rp.age += dt;
    this.ripples = this.ripples.filter((rp) => rp.age < 1.6);
    let total = 0;
    this.keys.forEach((k, i) => {
      // A stiff, slightly under-damped spring: quick to bottom out, a small bounce on return.
      const steps = 4;
      for (let s = 0; s < steps; s++) {
        k.speed += ((k.target - k.angle) * 1500 - k.speed * 48) * (dt / steps);
        k.angle += k.speed * (dt / steps);
      }
      k.angle = Math.min(TRAVEL * 1.12, k.angle);
      k.pivot.rotation.x = k.angle;

      const isNext = i === this.next;
      const pulse = breathing ? 0.86 + 0.14 * Math.sin(now / 260) : 1;
      const goal = isNext ? pulse : k.target ? 0.5 : 0;
      k.glow += (goal - k.glow) * Math.min(1, dt * (goal > k.glow ? 22 : 9));
      k.cap.material.color.lerpColors(k.tint, this.lightColor, k.glow * 0.25);
      k.cap.material.emissiveIntensity = k.glow * (0.6 + this.room.keyGlow);

      let goalLight = REST + (isNext ? 0.5 : 0) + (k.target ? 0.5 : 0);
      for (const rp of this.ripples) {
        const reach = this.distance(rp.from, i);
        const since = rp.age - reach / RIPPLE_SPEED;
        if (since > 0) goalLight += rp.strength * Math.exp(-reach * 0.35 - since * 3.2);
      }
      k.light += (goalLight - k.light) * Math.min(1, dt * 18);
      total += k.light;
      if (Math.abs(goalLight - k.light) > 0.004) moving = true;
      if (Math.abs(k.target - k.angle) > 1e-4 || Math.abs(k.speed) > 1e-3 || Math.abs(goal - k.glow) > 0.004 || (isNext && breathing)) moving = true;
    });
    if (this.ripples.length) moving = true;
    this.bands.forEach((b) => this.shine(b));
    this.halo?.material.color.copy(this.lightColor).multiplyScalar((total / 8) * this.room.halo);
    this.renderer.render(this.scene, this.camera);
    this.raf = moving ? requestAnimationFrame(this.tick) : 0;
  };

  private shine({ mesh, first, power }: Band) {
    const cols = this.twoRows ? 4 : 8;
    const colors = mesh.geometry.attributes.color as BufferAttribute;
    const across = cols * 6 + 1;
    const { r, g, b } = this.lightColor;
    for (let i = 0; i < across; i++) {
      const x = Math.min(cols - 1, Math.max(0, (i / (across - 1)) * cols - 0.5));
      const left = Math.floor(x);
      const t = x - left;
      const ease = t * t * (3 - 2 * t);
      const a = this.keys[first + left].light;
      const next = this.keys[first + Math.min(cols - 1, left + 1)].light;
      // Levels off as it brightens, so strong light keeps its colour instead of turning yellow.
      const level = (1 - Math.exp(-1.1 * (a + (next - a) * ease))) * this.room.ambience * power;
      colors.setXYZ(i, r * level, g * level, b * level);
      colors.setXYZ(i + across, r * level, g * level, b * level);
    }
    colors.needsUpdate = true;
  }

  /** Steps between two keys as the light travels, across rows as well. */
  private distance(a: number, b: number) {
    if (!this.twoRows) return Math.abs(a - b);
    return Math.hypot((a % 4) - (b % 4), 1.6 * (this.keys[a].row - this.keys[b].row));
  }

  /** Struggling phones get a softer picture instead of a late one. */
  private adapt(frame: number) {
    if (frame > 250) return; // first frame after a pause
    this.slow = frame > 24 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    if (this.slow < 18) return;
    this.slow = 0;
    if (this.sharpness > 1) {
      this.sharpness = Math.max(1, Math.min(devicePixelRatio, this.sharpness) - 0.5);
      this.applySize();
    } else if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.enabled = false;
      this.sun.castShadow = false;
    } else if (frame > 45) setTimeout(() => this.onTooSlow());
  }

  private clear() {
    this.body.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      const m = o.material as MeshStandardMaterial;
      m.map?.dispose();
      m.emissiveMap?.dispose();
      m.dispose();
    });
    this.body.clear();
    this.keys = [];
    this.bands = [];
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = -1;
    this.clear();
    this.env.dispose();
    this.renderer.dispose();
  }
}

/** Light rising from inside a key: strongest at the player's end, gone before the back. */
const keyLight = () =>
  painted(4, 128, (g) => {
    const up = g.createLinearGradient(0, 128, 0, 0);
    for (let i = 0; i <= 8; i++) {
      const v = Math.round(255 * (1 - i / 8) ** 1.7);
      up.addColorStop(i / 8, `rgb(${v},${v},${v})`);
    }
    g.fillStyle = up;
    g.fillRect(0, 0, 4, 128);
  });

/** Ivory: fine lines running the length of the key, a few broader bands, and tiny pores. */
function ivoryGrain() {
  const t = painted(512, 512, (g) => {
    g.fillStyle = "#fffefb";
    g.fillRect(0, 0, 512, 512);
    let seed = 23;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const line = (x: number, width: number, colour: string, bend: number) => {
      const phase = rand() * 6;
      g.strokeStyle = colour;
      g.lineWidth = width;
      // Drawn on both sides, so the pattern joins up with itself.
      for (const side of [-512, 0, 512]) {
        g.beginPath();
        for (let y = 0; y <= 512; y += 16) g.lineTo(x + side + Math.sin((y / 512) * 2 * Math.PI + phase) * bend, y);
        g.stroke();
      }
    };
    for (let i = 0; i < 16; i++) line(rand() * 512, 14 + rand() * 40, `rgba(196,176,140,${0.008 + rand() * 0.014})`, 14);
    for (let i = 0; i < 170; i++) line(rand() * 512, 0.7 + rand() * 1.3, rand() > 0.35 ? `rgba(150,128,92,${0.01 + rand() * 0.024})` : `rgba(255,255,255,${0.1 + rand() * 0.2})`, 5);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(120,100,70,${0.02 + rand() * 0.04})`;
      g.fillRect(rand() * 512, rand() * 512, 1, 2 + rand() * 7);
    }
    // The far end sits in the shade of the fallboard; a soft window reflection crosses the middle.
    const shade = g.createLinearGradient(0, 0, 0, 512);
    for (const [at, dark] of [[0, 0.62], [0.05, 0.4], [0.16, 0.2], [0.34, 0.09], [0.6, 0.02], [1, 0.05]]) shade.addColorStop(at, `rgba(58,42,30,${dark})`);
    g.fillStyle = shade;
    g.fillRect(0, 0, 512, 512);
  });
  t.wrapS = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * A flat patch of light. It adds colour but leaves transparency alone, so it
 * also glows over the page behind the canvas.
 */
function glowPlane(w: number, d: number, map: Texture | null = null, across = 1) {
  const shape = new PlaneGeometry(w, d, across, 1);
  if (across > 1) shape.setAttribute("color", new BufferAttribute(new Float32Array(shape.attributes.position.count * 3), 3));
  const m = new Mesh(
    shape,
    new MeshBasicMaterial({
      map, vertexColors: across > 1, transparent: true, depthWrite: false, toneMapped: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
      blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}
function painted(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d")!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
function fade(g: CanvasGradient) {
  // Eased stops: a plain two-stop gradient leaves a visible edge.
  for (let i = 0; i <= 10; i++) {
    const x = i / 10;
    const v = Math.round(255 * (1 - x) ** 2 * (1 + 2 * x));
    g.addColorStop(x, `rgb(${v},${v},${v})`);
  }
  return g;
}
const softOval = () =>
  painted(256, 256, (g) => {
    g.fillStyle = fade(g.createRadialGradient(128, 128, 20, 128, 128, 128));
    g.fillRect(0, 0, 256, 256);
  });
const softSeam = () =>
  painted(4, 64, (g) => {
    g.fillStyle = fade(g.createLinearGradient(0, 32, 0, 0));
    g.fillRect(0, 0, 4, 32);
    g.fillStyle = fade(g.createLinearGradient(0, 32, 0, 64));
    g.fillRect(0, 32, 4, 32);
  });
/** Walnut: long wavering grain lines, drawn once. */
function grain() {
  const t = painted(512, 512, (g) => {
    g.fillStyle = "#7a4826";
    g.fillRect(0, 0, 512, 512);
    let seed = 11;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 260; i++) {
      const y = rand() * 512;
      const bend = 6 + rand() * 16;
      const phase = rand() * 6;
      g.strokeStyle = rand() > 0.45 ? `rgba(24,11,5,${0.12 + rand() * 0.3})` : `rgba(150,92,52,${0.06 + rand() * 0.16})`;
      g.lineWidth = 0.6 + rand() * 2.4;
      g.beginPath();
      for (let x = 0; x <= 512; x += 16) g.lineTo(x, y + Math.sin(x / 90 + phase + y / 60) * bend);
      g.stroke();
    }
  });
  return t;
}
