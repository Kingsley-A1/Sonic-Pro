/**
 * Tunes for the "follow the light" guide. All are public domain.
 * Each step is one key for the player, plus an optional left hand that the
 * piano adds itself when the player gets the note right.
 */
export type Step = { note: number; beats: number; left?: [midi: number, afterBeats: number][] };
export type Song = {
  id: string;
  title: string;
  by: string;
  tonic: number;
  bpm: number;
  /** The eight keys it needs, or null when it needs the full piano. */
  keys: number[] | null;
  steps: Step[];
};

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function parseNote(s: string): number {
  const m = /^([A-G])(#|b)?(\d)$/.exec(s);
  if (!m) throw new Error(`Bad note "${s}"`);
  return PC[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12 * (Number(m[3]) + 1);
}

/** "E4 F4:0.5 G4:2/C3,G3@1": note, beats (default 1), left hand with optional @delay. */
function tune(text: string): Step[] {
  return text.trim().split(/\s+/).map((token) => {
    const [right, left] = token.split("/");
    const [note, beats] = right.split(":");
    return {
      note: parseNote(note),
      beats: beats ? Number(beats) : 1,
      left: left?.split(",").map((l) => {
        const [n, at] = l.split("@");
        return [parseNote(n), at ? Number(at) : 0] as [number, number];
      }),
    };
  });
}
const keys = (s: string) => s.split(" ").map(parseNote);

const C = "/C3,G3@1,E3@2,G3@3";
const G = "/G2,D3@1,B2@2,D3@3";
const ODE_A = `E4${C} E4 F4 G4 G4${G} F4 E4 D4 C4${C} C4 D4 E4`;

const g = "/G2,D3@1,B3@2";
const c = "/C3,G3@1,E3@2";
const d = "/D3,A3@1,F#3@2";

const BACH = [
  "C4 E4 G4 C5 E5", "C4 D4 A4 D5 F5", "B3 D4 G4 D5 F5", "C4 E4 G4 C5 E5",
  "C4 E4 A4 E5 A5", "C4 D4 F#4 A4 D5", "B3 D4 G4 D5 G5", "B3 C4 E4 G4 C5",
  "A3 C4 E4 G4 C5", "D3 A3 D4 F#4 C5", "G3 B3 D4 G4 B4",
];
const bachBar = (bar: string) => {
  const [a, b, x, y, z] = bar.split(" ");
  const half = [a, b, x, y, z, x, y, z].map((n) => `${n}:0.25`).join(" ");
  return `${half} ${half}`;
};

export const SONGS: Song[] = [
  {
    id: "ode", title: "Ode to Joy", by: "Beethoven", tonic: 60, bpm: 104,
    keys: keys("G3 A3 B3 C4 D4 E4 F4 G4"),
    steps: tune(`
      ${ODE_A} E4:1.5${G} D4:0.5 D4:2
      ${ODE_A} D4:1.5${G} C4:0.5 C4:2/C3,G3,E3
      D4${G} D4 E4 C4 D4${G} E4:0.5 F4:0.5 E4 C4
      D4${G} E4:0.5 F4:0.5 E4 D4 C4/A2,E3 D4/D3,A3 G3:2/G2,D3
      ${ODE_A} D4:1.5${G} C4:0.5 C4:3/C3,G3,C2`),
  },
  {
    id: "grace", title: "Amazing Grace", by: "Traditional", tonic: 67, bpm: 84,
    keys: keys("D4 E4 F#4 G4 A4 B4 C5 D5"),
    steps: tune(`
      D4 G4:2${g} B4:0.5 G4:0.5 B4:2${g} A4 G4:2${c} E4 D4:2${g}
      D4 G4:2${g} B4:0.5 G4:0.5 B4:2${g} A4 D5:5${d}
      B4 D5:2${g} B4:0.5 G4:0.5 B4:2${g} A4 G4:2${c} E4 D4:2${g}
      D4 G4:2${g} B4:0.5 G4:0.5 B4:2${d} A4 G4:4/G2,D3@1,B3@2`),
  },
  {
    id: "twinkle", title: "Twinkle, Twinkle", by: "Traditional", tonic: 60, bpm: 100,
    keys: keys("C4 D4 E4 F4 G4 A4 B4 C5"),
    steps: tune(`
      C4/C3,G3@1 C4 G4/E3,G3@1 G4 A4/F3,C4@1 A4 G4:2/E3,G3@1
      F4/D3,A3@1 F4 E4/C3,G3@1 E4 D4/G2,F3@1 D4 C4:2/C3,G3@1
      G4/C3,E3@1 G4 F4/D3,B3@1 F4 E4/C3,G3@1 E4 D4:2/G2,B3@1
      G4/C3,E3@1 G4 F4/D3,B3@1 F4 E4/C3,G3@1 E4 D4:2/G2,B3@1
      C4/C3,G3@1 C4 G4/E3,G3@1 G4 A4/F3,C4@1 A4 G4:2/E3,G3@1
      F4/D3,A3@1 F4 E4/C3,G3@1 E4 D4/G2,F3@1 D4 C4:3/C2,G3,E3`),
  },
  {
    id: "elise", title: "Für Elise (opening)", by: "Beethoven", tonic: 69, bpm: 66,
    keys: null,
    steps: tune(`
      E5:0.25 D#5:0.25 E5:0.25 D#5:0.25 E5:0.25 B4:0.25 D5:0.25 C5:0.25
      A4:0.75/A2,E3@0.25,A3@0.5 C4:0.25 E4:0.25 A4:0.25 B4:0.75/E2,E3@0.25,G#3@0.5
      E4:0.25 G#4:0.25 B4:0.25 C5:0.75/A2,E3@0.25,A3@0.5
      E4:0.25 E5:0.25 D#5:0.25 E5:0.25 D#5:0.25 E5:0.25 B4:0.25 D5:0.25 C5:0.25
      A4:0.75/A2,E3@0.25,A3@0.5 C4:0.25 E4:0.25 A4:0.25 B4:0.75/E2,E3@0.25,G#3@0.5
      E4:0.25 C5:0.25 B4:0.25 A4:2/A2,E3@0.25,A3@0.5`),
  },
  {
    id: "prelude", title: "Prelude in C (opening)", by: "J. S. Bach", tonic: 60, bpm: 66,
    keys: null,
    steps: tune(`${BACH.map(bachBar).join(" ")} C4:3/C3,E4,G4`),
  },
];
