/** Which letter on a computer keyboard plays which note. Two rows, laid out like piano keys. */
const EIGHT = "ASDFGHJK";
const FULL = "AWSEDFTGYHUJKOLP;'";
const CODES: Record<string, string> = { ";": "Semicolon", "'": "Quote" };
const codeOf = (letter: string) => CODES[letter] ?? `Key${letter}`;

/** The highest note the letters reach above their first note. */
export const REACH = FULL.length - 1;
const TOP = 108;

export type Letters = { notes: Map<string, number>; label: (midi: number) => string | undefined };
function pair(letters: string, noteAt: (i: number) => number | undefined): Letters {
  const notes = new Map<string, number>();
  const labels = new Map<number, string>();
  [...letters].forEach((letter, i) => {
    const midi = noteAt(i);
    if (midi === undefined || midi > TOP) return;
    notes.set(codeOf(letter), midi);
    labels.set(midi, letter);
  });
  return { notes, label: (midi) => labels.get(midi) };
}

export function eightLetters(keys: number[]): Letters {
  const l = pair(EIGHT, (i) => keys[i]);
  keys.forEach((midi, i) => l.notes.set(`Digit${i + 1}`, midi));
  return l;
}
/** `base` is the C that the letter A plays. */
export const fullLetters = (base: number): Letters => pair(FULL, (i) => base + i);

/** Keep the letters still if they already reach the note; otherwise move to the C that reaches the most of the tune. */
export function baseFor(note: number, tune: number[], base: number) {
  const reaches = (b: number, n: number) => n >= b && n <= b + REACH;
  if (reaches(base, note)) return base;
  const options = [24, 36, 48, 60, 72, 84, 96].filter((b) => reaches(b, note));
  const count = (b: number) => tune.filter((n) => reaches(b, n)).length;
  return options.sort((a, b) => count(b) - count(a))[0] ?? base;
}
