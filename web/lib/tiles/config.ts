/** Every number that decides how the game feels, in one place. Times are in seconds. */
export type Level = "easy" | "normal" | "hard" | "expert";
export type Grade = "perfect" | "great" | "good";

export const LEVELS: Record<Level, {
  name: string;
  lanes: 4 | 8;
  /** How long a tile takes to fall to the line. */
  travel: number;
  lives: number;
  holds: boolean;
  doubles: boolean;
  windows: Record<Grade, number>;
  /** Tiles are never closer together than this; quicker notes ride along with the tile before them. */
  gap: number;
}> = {
  easy: { name: "Easy", lanes: 4, travel: 2.4, lives: 5, holds: false, doubles: false, windows: { perfect: 0.07, great: 0.13, good: 0.2 }, gap: 0.42 },
  normal: { name: "Normal", lanes: 4, travel: 1.8, lives: 3, holds: true, doubles: false, windows: { perfect: 0.05, great: 0.095, good: 0.15 }, gap: 0.27 },
  hard: { name: "Hard", lanes: 4, travel: 1.3, lives: 3, holds: true, doubles: true, windows: { perfect: 0.04, great: 0.075, good: 0.115 }, gap: 0.19 },
  expert: { name: "Expert", lanes: 8, travel: 1.3, lives: 1, holds: true, doubles: true, windows: { perfect: 0.04, great: 0.075, good: 0.115 }, gap: 0.14 },
};
export const LEVEL_IDS = Object.keys(LEVELS) as Level[];

export const POINTS: Record<Grade, number> = { perfect: 100, great: 70, good: 40 };
/** Keeping a hold down to its end is worth this much more. */
export const HOLD_POINTS = 50;
/** Letting go this close to the end still counts as the whole hold. */
export const HOLD_SLACK = 0.18;
export const MULTIPLIERS: [combo: number, times: number][] = [[50, 4], [25, 3], [10, 2], [0, 1]];
export const STARS = [0.6, 0.8, 0.95];

/** A note at least this long becomes a hold. */
export const HOLD_FROM = 0.95;
/** Room between the end of a hold and the next tile in its lane. */
export const LANE_REST = 0.12;

export const LEAD_IN = 0.7; // stillness before the first tile appears
export const RESUME = 1.8; // the song winds back this far after a pause
export const ENDLESS_STEP = 1.05; // each time round is this much faster

export const PUMP_MS = 25; // how often the backing is topped up
export const AHEAD = 0.12; // how far ahead it is handed to the audio clock

export const LANE_KEYS: Record<4 | 8, string[]> = {
  4: ["KeyD", "KeyF", "KeyJ", "KeyK"],
  8: ["KeyA", "KeyS", "KeyD", "KeyF", "KeyJ", "KeyK", "KeyL", "Semicolon"],
};
export const keyName = (code: string) => (code === "Semicolon" ? ";" : code.replace("Key", ""));

export const multiplier = (combo: number) => MULTIPLIERS.find(([from]) => combo >= from)![1];
export const starsFor = (accuracy: number) => STARS.filter((s) => accuracy >= s - 1e-9).length;
