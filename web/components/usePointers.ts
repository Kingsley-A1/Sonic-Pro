import { useEffect, useRef, type RefObject } from "react";
import { instrument } from "@/lib/instrument";

export type Hit = { midi: number; velocity: number };

/** Many fingers at once, sliding from key to key. `hitTest` says which key is under a point. */
export function usePointers(
  ref: RefObject<HTMLElement | null>,
  hitTest: (x: number, y: number) => Hit | null,
  chordFor?: (midi: number) => number[] | undefined,
) {
  // Read through a ref, so changing the keys never drops a finger that is already down.
  const latest = useRef({ hitTest, chordFor });
  latest.current = { hitTest, chordFor };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const held = new Map<number, { midi: number; chord?: number[] } | null>();
    let slid = 0;
    const lift = (id: number) => {
      const h = held.get(id);
      if (h) instrument.release(h.midi, h.chord);
    };
    const move = (e: PointerEvent) => {
      const hit = latest.current.hitTest(e.clientX, e.clientY);
      const now = held.get(e.pointerId);
      if (hit?.midi === now?.midi) return;
      lift(e.pointerId);
      if (!hit) return void held.set(e.pointerId, null);
      if (now && ++slid === 3) instrument.did("slide");
      const chord = latest.current.chordFor?.(hit.midi);
      held.set(e.pointerId, { midi: hit.midi, chord });
      instrument.press(hit.midi, hit.velocity, chord);
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      held.set(e.pointerId, null);
      move(e);
    };
    const onMove = (e: PointerEvent) => held.has(e.pointerId) && move(e);
    const onUp = (e: PointerEvent) => {
      lift(e.pointerId);
      held.delete(e.pointerId);
    };
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("contextmenu", stop);
    el.addEventListener("touchstart", stop, { passive: false });
    return () => {
      [...held.keys()].forEach(lift);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("contextmenu", stop);
      el.removeEventListener("touchstart", stop);
    };
  }, [ref]);
}
