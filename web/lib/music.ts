export const NOTE_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const SOLFA = ["do", "", "re", "me", "mi", "fa", "", "sol", "le", "la", "te", "ti"];

export const noteName = (midi: number) => NOTE_NAMES[midi % 12];
export const fullName = (midi: number) => `${noteName(midi)}${Math.floor(midi / 12) - 1}`;
export const solfa = (midi: number, tonic: number) => SOLFA[(((midi - tonic) % 12) + 12) % 12];
export const isBlack = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12);

export const SCALES = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Pentatonic: [0, 2, 4, 7, 9],
} as const;
export type ScaleName = keyof typeof SCALES;

/** Eight rising notes of a scale from a tonic. */
export function eightNotes(tonic: number, scale: ScaleName): number[] {
  const s = SCALES[scale];
  return Array.from({ length: 8 }, (_, i) => tonic + s[i % s.length] + 12 * Math.floor(i / s.length));
}

/** A chord built on one of the eight notes from the scale itself, so any two keys agree. */
export function chordOn(note: number, tonic: number, scale: ScaleName): number[] {
  // Pentatonic borrows the major scale for harmony.
  const s = scale === "Minor" ? SCALES.Minor : SCALES.Major;
  const pc = (((note - tonic) % 12) + 12) % 12;
  const i = s.indexOf(pc as never);
  const at = (d: number) => s[d % 7] + 12 * Math.floor(d / 7) - s[i];
  return [note - 12, note, note + at(i + 2), note + at(i + 4)];
}
