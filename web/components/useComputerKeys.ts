import { useEffect, useRef } from "react";
import { instrument } from "@/lib/instrument";
import type { Letters } from "@/lib/letters";

type Options = { off?: boolean; letters: Letters; chordFor: (midi: number) => number[] | undefined; shift?: (octaves: 1 | -1) => void };

/** Letters play notes, Shift strikes harder, Space is the pedal, Z and X move an octave. Uses physical positions, so any layout works. */
export function useComputerKeys(options: Options) {
  // Read through a ref, so moving the letters never cuts off a note that is being held.
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const down = new Map<string, { midi: number; chord?: number[] }>();
    const release = (code: string) => {
      const held = down.get(code);
      if (!held) return;
      instrument.release(held.midi, held.chord);
      down.delete(code);
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.("select, input")) return;
      const { off, letters, chordFor, shift } = latest.current;
      if (off) return;
      if (e.code === "Space" && !(e.target as Element).closest?.("button")) {
        e.preventDefault();
        if (!e.repeat) instrument.setPedal(true);
        return;
      }
      if (shift && !e.repeat && (e.code === "KeyZ" || e.code === "KeyX")) return shift(e.code === "KeyX" ? 1 : -1);
      const midi = letters.notes.get(e.code);
      if (midi === undefined || e.repeat || down.has(e.code)) return;
      // Playing now, not using the last button clicked: drop its outline, and let Space be the pedal.
      (document.activeElement as HTMLElement | null)?.blur();
      const chord = chordFor(midi);
      down.set(e.code, { midi, chord });
      instrument.press(midi, e.shiftKey ? 0.9 : 0.58 + Math.random() * 0.06, chord);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && !(e.target as Element).closest?.("button")) instrument.setPedal(false);
      release(e.code);
    };
    const releaseAll = () => [...down.keys()].forEach(release);
    addEventListener("keydown", onDown);
    addEventListener("keyup", onUp);
    addEventListener("blur", releaseAll);
    return () => {
      releaseAll();
      removeEventListener("keydown", onDown);
      removeEventListener("keyup", onUp);
      removeEventListener("blur", releaseAll);
    };
  }, []);
}
