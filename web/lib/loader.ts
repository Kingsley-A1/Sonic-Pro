import { LAYER_COUNT, type Manifest, type PianoEngine } from "./engine.ts";

const BASE = "/samples/v1";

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

/** Phones get two strike strengths (about 5 MB); computers and big-memory phones get all four (about 11 MB). */
export function chooseLayers(): number[] {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const phone = matchMedia("(pointer: coarse)").matches;
  if (nav.connection?.saveData || (phone && (nav.deviceMemory ?? 4) < 8)) return [1, 3];
  return Array.from({ length: LAYER_COUNT }, (_, i) => i);
}

/** Every file to fetch, most useful first: the middle of the keyboard at normal strength. */
export function loadOrder(roots: number[], layers: number[]) {
  const main = layers.includes(2) ? 2 : layers[0];
  const jobs = roots.flatMap((root) => layers.map((layer) => ({ root, layer })));
  const cost = (j: { root: number; layer: number }) =>
    Math.abs(j.root - 64) + (j.layer === main ? 0 : 60 + 5 * Math.abs(j.layer - main));
  return jobs.sort((a, b) => cost(a) - cost(b));
}

async function get(url: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return r;
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise((ok) => setTimeout(ok, 600 * 2 ** attempt));
    }
  }
}

/** Calls onProgress after each file. Playable once the first ten or so have landed. */
export async function loadPiano(
  engine: PianoEngine,
  ctx: BaseAudioContext,
  layers: number[],
  onProgress: (done: number, total: number, failed: number) => void,
) {
  const manifest: Manifest = await (await get(`${BASE}/manifest.json`)).json();
  engine.setManifest(manifest);
  const queue: (() => Promise<void>)[] = loadOrder(manifest.roots, layers).map(({ root, layer }) => async () => {
    const data = await (await get(`${BASE}/${root}-${layer}.mp3`)).arrayBuffer();
    engine.addNote(root, layer, await decode(data, root, ctx));
  });
  for (const root of manifest.roots) {
    queue.push(async () => engine.addThud(root, await decode(await (await get(`${BASE}/r${root}.mp3`)).arrayBuffer(), root, ctx)));
  }
  const total = queue.length;
  let done = 0;
  let failed = 0;
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        await job();
      } catch {
        failed++;
      }
      onProgress(++done, total, failed);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}
