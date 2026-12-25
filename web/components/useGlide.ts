import { useCallback, useEffect, useRef, useState } from "react";

/** How long the view takes to close most of a gap, in seconds: under a finger, and on its own. */
const FOLLOW = 0.03;
const TRAVEL = 0.1;

/**
 * Moves the keyboard view. The position lives outside React and is drawn straight
 * to the page once a frame, so dragging never waits for 88 keys to render.
 * It can rest only on a whole key; in between it may be anywhere.
 */
export function useGlide(start: number, draw: (at: number) => void) {
  /** Where the view last came to rest. */
  const [rest, setRest] = useState(start);
  const view = useRef({ now: start, goal: start, pull: TRAVEL, held: false, raf: 0, last: 0 });
  const paint = useRef(draw);
  paint.current = draw;

  const tick = useCallback((time: number) => {
    const v = view.current;
    const dt = Math.min(0.05, Math.max(0, (time - v.last) / 1000));
    v.last = time;
    v.now += (v.goal - v.now) * (1 - Math.exp(-dt / v.pull));
    const there = Math.abs(v.goal - v.now) < 0.004;
    if (there) v.now = v.goal;
    paint.current(v.now);
    v.raf = there ? 0 : requestAnimationFrame(tick);
    if (there && !v.held) setRest(v.goal);
  }, []);

  const go = useCallback((goal: number, how: "jump" | "travel" | "follow" = "travel") => {
    const v = view.current;
    v.held = how === "follow";
    v.goal = v.held ? goal : Math.round(goal);
    v.pull = v.held ? FOLLOW : TRAVEL;
    if (how === "jump" || (how === "travel" && matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      cancelAnimationFrame(v.raf);
      v.raf = 0;
      v.now = v.goal;
      paint.current(v.now);
      setRest(v.goal);
    } else if (!v.raf) {
      v.last = performance.now();
      v.raf = requestAnimationFrame(tick);
    }
  }, [tick]);

  useEffect(() => () => {
    cancelAnimationFrame(view.current.raf);
    view.current.raf = 0;
  }, []);

  return { view, rest, go };
}
