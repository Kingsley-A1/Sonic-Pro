"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { instrument } from "@/lib/instrument";
import type { Letters } from "@/lib/letters";
import { fullName, isBlack, noteName } from "@/lib/music";
import { useGlide } from "./useGlide";
import { usePointers } from "./usePointers";

const FIRST = 21;
const LAST = 108;
const WHITES = 52;
/** Black keys sit off-centre between their neighbours, in fractions of a white key. */
const NUDGE: Record<number, number> = { 1: -0.1, 3: 0.1, 6: -0.13, 8: 0, 10: 0.13 };
const BLACK_WIDTH = 0.58;
const BLACK_DEPTH = 0.63;

type Key = { midi: number; black: boolean; left: number };
const KEYS: Key[] = [];
for (let midi = FIRST, white = 0; midi <= LAST; midi++) {
  if (isBlack(midi)) KEYS.push({ midi, black: true, left: white - BLACK_WIDTH / 2 + NUDGE[midi % 12] });
  else KEYS.push({ midi, black: false, left: white++ });
}
const leftOf = (midi: number) => KEYS[midi - FIRST].left;

type Props = {
  notes: number[] | null;
  /** The C that the letter A plays. */
  base: number;
  /** Changes when the player moves the letters with Z or X. */
  shifts: number;
  setBase: (midi: number) => void;
  /** A song is choosing where the letters go. */
  following: boolean;
  letters: Letters | null;
};

export function FullPiano({ notes, base, shifts, setBase, following, letters }: Props) {
  const bed = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<number, HTMLElement>());
  const [shown, setShown] = useState(15);
  const width = useRef(shown);
  width.current = shown;
  const strip = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLElement>(null);
  /** The leftmost white key in view: `view` is where it is this instant, `first` where it last came to rest. */
  const { view, rest: first, go } = useGlide(21, (at) => {
    strip.current!.style.transform = `translateX(${(-at / WHITES) * 100}%)`;
    if (frame.current) frame.current.style.transform = `translateX(${(at / width.current) * 100}%)`;
  });

  useEffect(() => instrument.drawn(), []);
  useLayoutEffect(() => {
    const el = bed.current!;
    const fit = () => setShown(Math.min(WHITES, Math.max(8, Math.round(el.clientWidth / 54))));
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    return () => ro.disconnect();
  }, []);

  const scrollTo = useCallback(
    (x: number, how?: "jump" | "travel" | "follow") => go(Math.min(WHITES - width.current, Math.max(0, x)), how),
    [go],
  );

  // Start each song with its hands in view; otherwise start around middle C.
  const placed = useRef(0);
  useLayoutEffect(() => {
    const at = (notes ?? [60, 76]).map(leftOf);
    // Glide between songs, but never while the screen itself is changing size.
    scrollTo((Math.min(...at) + Math.max(...at) + 1) / 2 - shown / 2, placed.current === shown ? "travel" : "jump");
    placed.current = shown;
  }, [notes, shown, scrollTo]);

  // Z and X move the letters: bring them into view.
  useEffect(() => {
    if (!shifts) return;
    const first = view.current.goal;
    const shown = width.current;
    const x = leftOf(base);
    if (x < first) scrollTo(x);
    else if (x + 11 > first + shown) scrollTo(x + 11 - shown);
  }, [shifts, scrollTo]); // only when Z or X is pressed
  // Moving along the keyboard takes the letters with it.
  useEffect(() => {
    if (following || !letters) return;
    const x = leftOf(base);
    const fits = x >= first && x + Math.min(7, shown) <= first + shown;
    const c = KEYS.find((k) => k.midi % 12 === 0 && k.left >= first && k.midi <= 96);
    if (!fits && c) setBase(c.midi);
  }, [first, shown]); // only when the view moves

  useEffect(() => {
    const light = (midi: number | null) => {
      els.current.forEach((el, m) => el.classList.toggle("next", m === midi));
      if (midi === null) return;
      const first = view.current.goal;
      const shown = width.current;
      const x = leftOf(midi);
      if (x < first || x + 1 > first + shown) scrollTo(x + 0.5 - shown / 2);
    };
    const { song, step, listening } = instrument.status;
    light(song && !listening ? (song.steps[step]?.note ?? null) : null);
    return instrument.subscribe((e) => {
      if (e.type === "guide") light(e.midi);
      else els.current.get(e.midi)?.classList.toggle("down", e.type === "on");
    });
  }, [scrollTo]);

  const hitTest = useCallback((x: number, y: number) => {
    const r = bed.current!.getBoundingClientRect();
    const u = (x - r.left) / r.width;
    const v = (y - r.top) / r.height;
    if (u < 0 || u >= 1 || v < 0 || v > 1) return null;
    const at = view.current.now + u * width.current;
    const black = v < BLACK_DEPTH && KEYS.find((k) => k.black && at >= k.left && at < k.left + BLACK_WIDTH);
    const key = black || KEYS.find((k) => !k.black && k.left === Math.floor(at));
    if (!key) return null;
    return { midi: key.midi, velocity: 0.35 + 0.55 * (black ? v / BLACK_DEPTH : v) };
  }, []);
  usePointers(bed, hitTest);

  /** Where on the frame it was taken hold of, in white keys. */
  const grip = useRef<number | null>(null);
  const pan = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - r.left) / r.width) * WHITES;
    if (e.type === "pointerdown") {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const inside = at - view.current.now;
      // Taken by the frame, it stays under the finger. Elsewhere, the view travels to the spot.
      if (inside >= 0 && inside <= shown) grip.current = inside;
      else {
        grip.current = shown / 2;
        scrollTo(at - shown / 2);
      }
    } else if (grip.current === null) return;
    else if (e.type === "pointermove") scrollTo(at - grip.current, "follow");
    else {
      // Come to rest on a whole key, so none is left half hidden.
      grip.current = null;
      scrollTo(view.current.goal);
    }
  };
  // A trackpad or mouse wheel moves it too.
  const map = useRef<HTMLDivElement>(null);
  const partial = shown < WHITES;
  useEffect(() => {
    const el = map.current;
    if (!el) return;
    let settle = 0;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return; // zooming the page
      e.preventDefault();
      if (grip.current !== null) return;
      const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      scrollTo(view.current.goal + (e.deltaMode ? by : by / 50), "follow");
      clearTimeout(settle);
      settle = window.setTimeout(() => grip.current === null && scrollTo(view.current.goal), 140);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      clearTimeout(settle);
      el.removeEventListener("wheel", wheel);
    };
  }, [partial, scrollTo, view]);
  const lowest = KEYS.find((k) => !k.black && k.left >= first - 0.01)!;

  return (
    <div className="stage full">
      {partial && (
        <div
          className="map"
          ref={map}
          role="slider"
          tabIndex={0}
          aria-label="Move along the keyboard"
          aria-valuemin={0}
          aria-valuemax={WHITES - shown}
          aria-valuenow={Math.round(first)}
          aria-valuetext={`From ${fullName(lowest.midi)}`}
          onPointerDown={pan}
          onPointerMove={pan}
          onPointerUp={pan}
          onPointerCancel={pan}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") scrollTo(view.current.goal + 1);
            if (e.key === "ArrowLeft") scrollTo(view.current.goal - 1);
            if (e.key === "Home") scrollTo(0);
            if (e.key === "End") scrollTo(WHITES);
          }}
        >
          <svg viewBox={`0 0 ${WHITES} 4`} preserveAspectRatio="none" aria-hidden="true">
            {KEYS.map((k) => (
              <rect
                key={k.midi}
                x={k.left + (k.black ? 0 : 0.05)}
                width={k.black ? BLACK_WIDTH : 0.9}
                height={k.black ? 2.5 : 4}
                className={k.black ? "b" : "w"}
              />
            )).sort((a, b) => Number(a.props.className === "b") - Number(b.props.className === "b"))}
          </svg>
          <i ref={frame} style={{ width: `${(shown / WHITES) * 100}%` }} />
        </div>
      )}
      <div className="case">
        <div className="felt" />
        <div className="bed" ref={bed} role="group" aria-label="Piano keys. On a computer keyboard, the letters A to L play and Z and X change octave.">
          <div className="strip" ref={strip} style={{ width: `${(WHITES / shown) * 100}%` }}>
            {KEYS.map((k) => (
              <div
                key={k.midi}
                ref={(el) => {
                  if (el) els.current.set(k.midi, el);
                }}
                className={k.black ? "key black" : "key white"}
                style={{ left: `${(k.left / WHITES) * 100}%`, width: `${((k.black ? BLACK_WIDTH : 1) / WHITES) * 100}%` }}
              >
                {letters?.label(k.midi) && <kbd aria-hidden="true">{letters.label(k.midi)}</kbd>}
                {!k.black && <span>{k.midi % 12 === 0 ? fullName(k.midi) : noteName(k.midi)}</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
