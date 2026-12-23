import { useEffect } from "react";
import { instrument } from "@/lib/instrument";

const EIGHT = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK"];
/** Two rows laid out like piano keys, starting from C4. */
const FULL = ["KeyA", "KeyW", "KeyS", "KeyE", "KeyD", "KeyF", "KeyT", "KeyG", "KeyY", "KeyH", "KeyU", "KeyJ", "KeyK", "KeyO", "KeyL", "KeyP", "Semicolon", "Quote"];

/** Letters play notes, Shift strikes harder, Space is the pedal. Uses physical positions, so any layout works. */
export function useComputerKeys(eight: number[] | null, chordFor: (midi: number) => number[] | undefined) {
  useEffect(() => {
    const down = new Map<string, { midi: number; chord?: number[] }>();
    const midiFor = (code: string) => {
      if (eight) return eight[/^Digit[1-8]$/.test(code) ? Number(code[5]) - 1 : EIGHT.indexOf(code)];
      const i = FULL.indexOf(code);
      return i < 0 ? undefined : 60 + i;
    };
    const release = (code: string) => {
      const held = down.get(code);
      if (!held) return;
      instrument.release(held.midi, held.chord);
      down.delete(code);
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.("select, input")) return;
      if (e.code === "Space" && !(e.target as Element).closest?.("button")) {
        e.preventDefault();
        if (!e.repeat) instrument.setPedal(true);
        return;
      }
      const midi = midiFor(e.code);
      if (midi === undefined || e.repeat || down.has(e.code)) return;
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
  }, [eight, chordFor]);
}
