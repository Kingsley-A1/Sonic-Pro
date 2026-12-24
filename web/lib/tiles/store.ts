/**
 * Everything the game remembers goes through this one interface, so an account
 * can take over later without the game noticing. For now it stays on the device.
 */
import { LANE_KEYS, type LaneKeys, type Level } from "./config.ts";
import type { Mode } from "./game.ts";

export type Saved = {
  schemaVersion: 1;
  id: string;
  at: string;
  song: string;
  level: Level;
  mode: Mode;
  score: number;
  accuracy: number;
  stars: number;
  combo: number;
};
export type Settings = { level: Level; speed: number; noFail: boolean; backing: number; offset: number; calm: boolean; keys: LaneKeys };
export type Progress = { settings: Settings; best: Record<string, Saved>; loved: string[]; last: string | null; learned: boolean; slid: boolean };

export interface ProgressStore {
  load(): Promise<Progress>;
  save(change: Partial<Progress>): Promise<void>;
}

export const FRESH: Progress = {
  settings: { level: "easy", speed: 1, noFail: false, backing: 1, offset: 0, calm: false, keys: LANE_KEYS }, best: {}, loved: [], last: null, learned: false, slid: false,
};
export const bestKey = (song: string, level: Level, mode: Mode = "song") => (mode === "endless" ? `${song}/${level}/endless` : `${song}/${level}`);

export class DeviceStore implements ProgressStore {
  private db: Promise<IDBDatabase> | null = null;
  private open() {
    return (this.db ??= new Promise((ok, no) => {
      const r = indexedDB.open("sonic-piano", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("tiles");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    }));
  }
  async load() {
    try {
      const store = (await this.open()).transaction("tiles").objectStore("tiles");
      const get = (key: string) =>
        new Promise<unknown>((ok, no) => {
          const r = store.get(key);
          r.onsuccess = () => ok(r.result);
          r.onerror = () => no(r.error);
        });
      const keys = Object.keys(FRESH) as (keyof Progress)[];
      const found = await Promise.all(keys.map(get));
      const out = Object.fromEntries(keys.map((k, i) => [k, found[i] ?? FRESH[k]])) as Progress;
      return { ...out, settings: { ...FRESH.settings, ...out.settings } };
    } catch {
      return FRESH; // private browsing: play on, remember nothing
    }
  }
  async save(change: Partial<Progress>) {
    try {
      const store = (await this.open()).transaction("tiles", "readwrite").objectStore("tiles");
      for (const [k, v] of Object.entries(change)) store.put(v, k);
    } catch {
      // storage full or blocked; the game goes on
    }
  }
}
