import { LAYER_COUNT, type Manifest, type PianoEngine } from "./engine.ts";

const BASE = "/samples/v1";
/** The service worker's store of sounds; same name in public/sw.js. */
const KEPT = "sonic-piano-sounds-v1";

/**
 * Decode at a lower rate where the string has no treble to lose. Decoded audio
 * is 32-bit float, so this is what keeps phones from running out of memory.
 */
export const decodeRate = (midi: number) => (midi < 48 ? 24000 : 32000);

export async function decode(data: ArrayBuffer, midi: number, fallback: BaseAudioContext) {
  try {
    return await new OfflineAudioContext(2, 1, decodeRate(midi)).decodeAudioData(data.slice(0));
  } catch {
    return fallback.decodeAudioData(data);
  }
}

export type Plan = { layers: number[]; parallel: number; thuds: boolean };
type Connection = { saveData?: boolean; effectiveType?: string; type?: string };

/**
 * How much piano to download. Mobile data costs people money, so a phone gets
 * all four strike strengths (11 MB) only when it has the memory and is on Wi-Fi.
 */
export function choosePlan(phone: boolean, memory: number | undefined, c: Connection = {}): Plan {
  if (c.saveData || /2g/.test(c.effectiveType ?? "")) return { layers: [2], parallel: 2, thuds: false }; // 2.7 MB
  const slow = c.effectiveType === "3g";
  const all = !slow && (phone ? (memory ?? 0) >= 8 && c.type === "wifi" : true);
  return { layers: all ? Array.from({ length: LAYER_COUNT }, (_, i) => i) : [1, 3], parallel: slow ? 2 : 6, thuds: true };
}

async function planHere(roots: number[]): Promise<Plan> {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: Connection };
  const plan = choosePlan(matchMedia("(pointer: coarse)").matches, nav.deviceMemory, nav.connection);
  // Sounds already kept on this device are free, whatever today's network is like.
  try {
    const kept = await (await caches.open(KEPT)).keys();
    const names = new Set(kept.map((r) => r.url.split("/").pop()));
    const layers = [0, 1, 2, 3].filter((l) => roots.every((r) => names.has(`${r}-${l}.mp3`)));
    if (layers.length >= plan.layers.length) return { ...plan, layers, parallel: 6 };
  } catch {
    // no cache storage: private browsing or an old browser
  }
  return plan;
}

/** Every file to fetch, most useful first: the middle of the keyboard at normal strength. */
export function loadOrder(roots: number[], layers: number[]) {
  const main = layers.includes(2) ? 2 : layers[0];
  const jobs = roots.flatMap((root) => layers.map((layer) => ({ root, layer })));
  const cost = (j: { root: number; layer: number }) =>
    Math.abs(j.root - 64) + (j.layer === main ? 0 : 60 + 5 * Math.abs(j.layer - main));
  return jobs.sort((a, b) => cost(a) - cost(b));
}

/** No bytes for this long means the connection has died, even if the browser hasn't noticed. */
const STALL = 12_000;
class Gone extends Error {}

/** Download a file, giving up if it stops arriving. Slow is fine; stuck is not. */
export async function download(url: string, stall = STALL): Promise<ArrayBuffer> {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), stall);
  try {
    const r = await fetch(url, { signal: stop.signal });
    if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) throw new Gone(url);
    if (!r.ok || !r.body) throw new Error(`${r.status} ${url}`);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const reader = r.body.getReader();
    for (let p = await reader.read(); !p.done; p = await reader.read()) {
      parts.push(p.value);
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), stall);
    }
    return await new Blob(parts).arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

/** Waits out a bad patch: longer each time, but wakes at once when the network returns. */
export class Patience {
  private tries = 0;
  private waiting: Promise<void> | null = null;
  /** Stop waiting and try now. */
  hurry = () => {};
  private onChange: (stuck: boolean) => void;
  // Written out in full because the tests run this file without a compiler.
  constructor(onChange: (stuck: boolean) => void) {
    this.onChange = onChange;
  }

  ok() {
    if (this.tries) this.onChange(false);
    this.tries = 0;
  }
  wait() {
    return (this.waiting ??= new Promise<void>((done) => {
      this.onChange(true);
      const go = () => {
        clearTimeout(timer);
        globalThis.removeEventListener?.("online", go);
        this.waiting = null;
        done();
      };
      const timer = setTimeout(go, Math.min(30_000, 1000 * 2 ** this.tries++));
      globalThis.addEventListener?.("online", go);
      this.hurry = go;
    }));
  }
  /** Keep at it until it works. */
  async until<T>(job: () => Promise<T>): Promise<T> {
    for (;;) {
      try {
        const result = await job();
        this.ok();
        return result;
      } catch (e) {
        if (e instanceof Gone) throw e;
        await this.wait();
      }
    }
  }
}

/** The starter file: see scripts/make-starter.py. */
const STARTER_ROOTS = [30, 39, 45, 51, 57, 63, 69, 75, 81, 90, 99];
const SLOT = 2.5;
async function loadStarter(engine: PianoEngine, ctx: BaseAudioContext, patience: Patience) {
  const data = await patience.until(() => download(`${BASE}/starter.mp3`));
  const all = await decode(data, 0, ctx);
  const samples = all.getChannelData(0);
  const n = Math.floor(SLOT * all.sampleRate);
  STARTER_ROOTS.forEach((root, i) => {
    const note = ctx.createBuffer(1, n, all.sampleRate);
    note.copyToChannel(samples.subarray(i * n, (i + 1) * n), 0);
    engine.addStarter(root, note);
  });
}

type Watch = {
  /** Resolves when the screen has finished downloading, so sounds don't compete with it. */
  screen: Promise<unknown>;
  onStarter(): void;
  onProgress(done: number, total: number, missing: number): void;
};

/**
 * One small file makes the whole keyboard playable; the full recordings then
 * replace it note by note. Never gives up on a bad network, only on files that
 * don't exist.
 */
export async function loadPiano(engine: PianoEngine, ctx: BaseAudioContext, patience: Patience, watch: Watch) {
  const text = patience.until(() => download(`${BASE}/manifest.json`));
  const starter = loadStarter(engine, ctx, patience);
  const manifest: Manifest = JSON.parse(new TextDecoder().decode(await text));
  engine.setManifest(manifest);
  await starter.then(watch.onStarter, () => {});
  await watch.screen;

  const plan = await planHere(manifest.roots);
  const queue = loadOrder(manifest.roots, plan.layers).map(({ root, layer }) => ({
    root, file: `${root}-${layer}`, add: (b: AudioBuffer) => engine.addNote(root, layer, b),
  }));
  if (plan.thuds) for (const root of manifest.roots) queue.push({ root, file: `r${root}`, add: (b) => engine.addThud(root, b) });
  const total = queue.length;
  let done = 0;
  let missing = 0;
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const { root, file, add } = job;
      try {
        const data = await patience.until(() => download(`${BASE}/${file}.mp3`));
        add(await decode(data, root, ctx));
      } catch {
        missing++;
      }
      watch.onProgress(++done, total, missing);
    }
  };
  await Promise.all(Array.from({ length: plan.parallel }, worker));
}
