/**
 * The guide for new players. One short tip at a time, in the same line that
 * always sits above the keys: it never covers or dims anything, never blocks
 * a tap, and never teaches something the player has already done.
 */
export type Did = "play" | "slide" | "loud" | "song" | "tone" | "record";
export type Tip = { id: Did; text: string; /** Said instead when there is a mouse and keyboard. */ laptop?: string; action?: "song" | "tone" | "record"; label?: string };

const TIPS: (Tip & { after: number })[] = [
  { id: "play", after: 0, text: "Tap any key.", laptop: "Click any key, or play with the letters on your keyboard." },
  { id: "loud", after: 3, text: "Lovely. Now tap close to a key’s front edge: it plays louder.", laptop: "Lovely. Hold Shift with a letter, or click near a key’s front edge, to play louder." },
  { id: "slide", after: 7, text: "Try sliding a finger across the keys.", laptop: "Hold the mouse button and slide across the keys." },
  { id: "song", after: 12, text: "Ready for a real tune? One key lights up and waits for you.", action: "song", label: "Play Ode to Joy" },
  { id: "tone", after: 30, text: "The same keys can be strings, a flute or a log drum.", action: "tone", label: "Change the sound" },
  { id: "record", after: 60, text: "Playing something you like? Keep it.", action: "record", label: "Record" },
];

/** `presses` is how many notes they have played; tips wait until the player is ready for them. */
export function nextTip(done: ReadonlySet<Did>, presses: number): Tip | null {
  const tip = TIPS.find((t) => !done.has(t.id));
  return tip && presses >= tip.after ? tip : null;
}
export const ALL_TIPS = TIPS.map((t) => t.id);
