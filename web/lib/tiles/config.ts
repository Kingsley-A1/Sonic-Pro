/** Every number that decides how the game feels, in one place. Times are in seconds. */
export type Level = "easy" | "normal" | "hard" | "expert";
export type Grade = "perfect" | "great" | "good";

export const LEVELS: Record<Level, {
  name: string;
  lanes: 4 | 8;
  /** How long a tile takes to fall to the line: at least and at most. In between, the song decides. */
  travel: [number, number];
  /** How many tiles are in view when the song is in full flow. */
  ahead: number;
  lives: number;
  holds: boolean;
  doubles: boolean;
  slides: boolean;
  windows: Record<Grade, number>;
  /** A finger on the tile itself counts this early, and any press counts this late: the tile is still there to be hit. */
  reach: number;
  /** Tiles are never closer together than this; quicker notes ride along with the tile before them. */
  gap: number;
}> = {
  easy: { name: "Easy", lanes: 4, travel: [1.2, 1.9], ahead: 3.1, lives: 5, holds: false, doubles: false, slides: false, windows: { perfect: 0.085, great: 0.15, good: 0.24 }, reach: 0.42, gap: 0.42 },
  normal: { name: "Normal", lanes: 4, travel: [1.05, 1.75], ahead: 3, lives: 3, holds: true, doubles: false, slides: true, windows: { perfect: 0.06, great: 0.11, good: 0.18 }, reach: 0.34, gap: 0.27 },
  hard: { name: "Hard", lanes: 4, travel: [0.9, 1.5], ahead: 3, lives: 3, holds: true, doubles: true, slides: true, windows: { perfect: 0.05, great: 0.09, good: 0.14 }, reach: 0.26, gap: 0.19 },
  expert: { name: "Expert", lanes: 8, travel: [0.9, 1.5], ahead: 3, lives: 1, holds: true, doubles: true, slides: true, windows: { perfect: 0.05, great: 0.09, good: 0.14 }, reach: 0.22, gap: 0.14 },
};
export const LEVEL_IDS = Object.keys(LEVELS) as Level[];

export const POINTS: Record<Grade, number> = { perfect: 100, great: 70, good: 40 };
/** Keeping a hold down to its end is worth this much more. */
export const HOLD_POINTS = 50;
/** Letting go this close to the end still counts as the whole hold. */
export const HOLD_SLACK = 0.18;
/** Each note reached along a slide. */
export const SLIDE_POINTS = 50;
/** A finger may trail a slide by this much before the slide is lost. */
export const SLIDE_SLACK = 0.16;
/** A slide's notes are handed to the audio clock this early, so they sound exactly on time. */
export const SLIDE_AHEAD = 0.05;
/** Notes of a run further apart than this are tiles of their own. */
export const SLIDE_STEP = 0.42;
/** Plain tiles between one slide and the next, so slides stay a treat. */
export const SLIDE_REST = 4;
export const MULTIPLIERS: [combo: number, times: number][] = [[50, 4], [25, 3], [10, 2], [0, 1]];
export const STARS = [0.6, 0.8, 0.95];

/** A note at least this long becomes a hold. */
export const HOLD_FROM = 0.95;
/** Room between the end of a hold and the next tile in its lane. */
export const LANE_REST = 0.12;

/** The most music heard before the first tile and after the last one. */
export const OPENING = 5;
export const CLOSING = 6;
export const LEAD_IN = 0.7; // stillness before the first tile appears
export const RESUME = 1.8; // the song winds back this far after a pause
export const ENDLESS_STEP = 1.05; // each time round is this much faster

export const PUMP_MS = 25; // how often the backing is topped up
export const AHEAD = 0.12; // how far ahead it is handed to the audio clock

/** A key by its place on the keyboard, and what is printed on it. */
export type LaneKey = { code: string; label: string };
export type LaneKeys = Record<4 | 8, LaneKey[]>;
const row = (letters: string) => [...letters].map((label) => ({ code: label === ";" ? "Semicolon" : `Key${label}`, label }));
export const LANE_KEYS: LaneKeys = { 4: row("DFJK"), 8: row("ASDFJKL;") };

const NAMES: Record<string, string> = { Space: "Space", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Backspace: "⌫" };
/** The key that was pressed, or null for keys that must keep their own job. */
export function laneKey(e: { code: string; key: string }): LaneKey | null {
  if (NAMES[e.code]) return { code: e.code, label: NAMES[e.code] };
  if (!e.code || [...e.key].length !== 1) return null; // Escape, Tab, Enter, Shift, F5…
  return { code: e.code, label: e.key.toUpperCase() };
}
/** Give a lane a new key. A key already in use changes places, so no lane is ever left without one. */
export function changeKey(keys: LaneKey[], lane: number, key: LaneKey) {
  const other = keys.findIndex((k) => k.code === key.code);
  return keys.map((k, i) => (i === lane ? key : i === other ? keys[lane] : k));
}

export const multiplier = (combo: number) => MULTIPLIERS.find(([from]) => combo >= from)![1];
export const starsFor = (accuracy: number) => STARS.filter((s) => accuracy >= s - 1e-9).length;
