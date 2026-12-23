/**
 * Eight sculpted keys in three.js. Pure view: it is told which keys are down
 * and which comes next, and reports which key is under a finger.
 * Draws only while something is moving, to spare phone batteries.
 */
import {
  BoxGeometry, CanvasTexture, Color, DirectionalLight, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Raycaster, Scene,
  ShadowMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, type Texture,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const W = 1;
const GAP = 0.09;
const H = 0.62;
const WALL = 0.24;
const TRAVEL = 0.13; // radians
const WHITE = new Color("#f4f3ee");
const ORANGE = new Color("#ff5a1f");

type Key = {
  pivot: Group;
  cap: Mesh<RoundedBoxGeometry, MeshStandardMaterial>;
  label: Mesh<PlaneGeometry, MeshBasicMaterial>;
  row: number;
  angle: number;
  speed: number;
  target: number;
  glow: number;
};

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

  constructor(canvas: HTMLCanvasElement, private still: boolean) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const pmrem = new PMREMGenerator(this.renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.55;

    const sun = new DirectionalLight("#fff6ea", 2.6);
    sun.position.set(-5, 9, 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 5;
    sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 24 });
    this.scene.add(sun, this.body);
    canvas.addEventListener("webglcontextrestored", this.wake);
  }

  /** Landscape gets one row of eight; portrait gets two rows of four, so keys stay finger-sized. */
  resize(w: number, h: number) {
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const two = w / h < 1.15;
    const depth = two ? Math.min(3.1, Math.max(2, (4.6 * h) / w / 2 - 0.5)) : Math.min(4, Math.max(2.9, (8.6 * h) / w));
    if (two !== this.twoRows || Math.abs(depth - this.depth) > 0.15) this.build(two, depth);
    this.frame();
    // Resizing wipes the canvas; draw now rather than show a blank frame.
    this.renderer.render(this.scene, this.camera);
    this.wake();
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
    const lacquer = new MeshStandardMaterial({ color: ORANGE, roughness: 0.42, metalness: 0 });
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
    part(outW, 0.66, WALL, 0, 0, -(outL - WALL) / 2);
    part(outW, 0.4, WALL, 0, -0.13, (outL - WALL) / 2);
    if (two) part(outW, 0.5, WALL * 0.8, 0, -0.08, 0);

    const floor = new Mesh(new PlaneGeometry(60, 60), new ShadowMaterial({ opacity: 0.26 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.36;
    floor.receiveShadow = true;
    this.body.add(floor);

    const shape = new RoundedBoxGeometry(W, H, depth, 6, 0.13);
    dish(shape, depth);
    for (let i = 0; i < 8; i++) {
      const row = two ? (i < 4 ? 1 : 0) : 0; // low notes nearest the player
      const pivot = new Group();
      const z = -length / 2 + row * rowPitch;
      pivot.position.set((i % cols) * (W + GAP) - width / 2 + W / 2, 0.32, z);
      const cap = new Mesh(shape, new MeshStandardMaterial({ color: WHITE, roughness: 0.34, emissive: ORANGE, emissiveIntensity: 0 }));
      cap.position.set(0, 0, depth / 2);
      cap.castShadow = cap.receiveShadow = true;
      const label = new Mesh(new PlaneGeometry(0.8, 0.8), new MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false }));
      label.rotation.x = -Math.PI / 2;
      label.position.set(0, H / 2 + 0.004, depth - 0.62);
      pivot.add(cap, label);
      this.body.add(pivot);
      this.keys.push({ pivot, cap, label, row, angle: 0, speed: 0, target: 0, glow: 0 });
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
    const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [-0.36, 0.62].map((y) => new Vector3(x * hw, y, z * hl))));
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
      const [name, sol] = this.labels[i];
      const c = document.createElement("canvas");
      c.width = c.height = 192;
      const g = c.getContext("2d")!;
      const font = getComputedStyle(document.body).fontFamily;
      g.textAlign = "center";
      g.fillStyle = "#1c2321";
      g.font = `600 92px ${font}`;
      g.fillText(name, 96, 92);
      g.font = `500 46px ${font}`;
      g.fillStyle = "#4b5653";
      g.fillText(sol, 96, 156);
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
    if (velocity) k.glow = Math.max(k.glow, 0.5);
    this.wake();
  }
  setNext(index: number) {
    this.next = index;
    this.wake();
  }

  /** Which key is under a point, and how near its front edge (0 back, 1 front). */
  hit(x: number, y: number): { index: number; front: number } | null {
    this.ray.setFromCamera(new Vector2(x, y), this.camera);
    const [hit] = this.ray.intersectObjects(this.keys.map((k) => k.cap));
    if (!hit) return null;
    const index = this.keys.findIndex((k) => k.cap === hit.object);
    const z = hit.object.worldToLocal(hit.point.clone()).z;
    return { index, front: Math.min(1, Math.max(0, z / this.depth + 0.5)) };
  }

  private wake = () => {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  };
  private tick = (now: number) => {
    const dt = Math.min(0.032, (now - this.last) / 1000);
    this.last = now;
    let moving = false;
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
      const pulse = this.still ? 1 : 0.86 + 0.14 * Math.sin(now / 260);
      const goal = isNext ? pulse : k.target ? 0.5 : 0;
      k.glow += (goal - k.glow) * Math.min(1, dt * (goal > k.glow ? 22 : 9));
      k.cap.material.color.lerpColors(WHITE, ORANGE, k.glow);
      k.cap.material.emissiveIntensity = k.glow * 0.12;
      if (Math.abs(k.target - k.angle) > 1e-4 || Math.abs(k.speed) > 1e-3 || Math.abs(goal - k.glow) > 0.004 || (isNext && !this.still)) moving = true;
    });
    this.renderer.render(this.scene, this.camera);
    this.raf = moving ? requestAnimationFrame(this.tick) : 0;
  };

  private clear() {
    this.body.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      (o.material as MeshBasicMaterial).map?.dispose();
      (o.material as MeshBasicMaterial).dispose();
    });
    this.body.clear();
    this.keys = [];
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = -1;
    this.clear();
    this.env.dispose();
    this.renderer.dispose();
  }
}

/** Press a shallow finger dish into the top of the key. */
function dish(g: BoxGeometry, depth: number) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < H * 0.3) continue;
    const x = p.getX(i) / (W / 2);
    const z = p.getZ(i) / (depth / 2);
    p.setY(i, p.getY(i) - 0.03 * Math.max(0, 1 - x * x) * Math.max(0, 1 - z ** 6));
  }
  g.computeVertexNormals();
}
