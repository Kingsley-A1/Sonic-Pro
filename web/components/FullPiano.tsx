"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { instrument } from "@/lib/instrument";
import type { Letters } from "@/lib/letters";
import { fullName, isBlack, noteName } from "@/lib/music";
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
  const [first, setFirst] = useState(21);
  const view = useRef({ shown, first });
  view.current = { shown, first };

  useEffect(() => instrument.drawn(), []);
  useLayoutEffect(() => {
    const el = bed.current!;
    const fit = () => setShown(Math.min(WHITES, Math.max(8, Math.round(el.clientWidth / 54))));
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    return () => ro.disconnect();
  }, []);

  const scrollTo = useCallback((x: number) => setFirst(Math.round(Math.min(WHITES - view.current.shown, Math.max(0, x)))), []);
  useEffect(() => scrollTo(view.current.first), [shown, scrollTo]);

  // Start each song with its hands in view; otherwise start around middle C.
  useEffect(() => {
    const at = (notes ?? [60, 76]).map(leftOf);
    scrollTo((Math.min(...at) + Math.max(...at) + 1) / 2 - view.current.shown / 2);
  }, [notes, shown, scrollTo]);

  // Z and X move the letters: bring them into view.
  useEffect(() => {
    if (!shifts) return;
    const { first, shown } = view.current;
    const x = leftOf(base);
    if (x < first) scrollTo(x);
    else if (x + 11 > first + shown) scrollTo(x + 11 - shown);
  }, [shifts, scrollTo]);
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
      const { first, shown } = view.current;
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
    const at = view.current.first + u * view.current.shown;
    const black = v < BLACK_DEPTH && KEYS.find((k) => k.black && at >= k.left && at < k.left + BLACK_WIDTH);
    const key = black || KEYS.find((k) => !k.black && k.left === Math.floor(at));
    if (!key) return null;
    return { midi: key.midi, velocity: 0.35 + 0.55 * (black ? v / BLACK_DEPTH : v) };
  }, []);
  usePointers(bed, hitTest);

  const pan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = e.currentTarget.getBoundingClientRect();
    scrollTo(((e.clientX - r.left) / r.width) * WHITES - shown / 2);
  };
  const lowest = KEYS.find((k) => !k.black && k.left >= first - 0.01)!;

  return (
    <div className="stage full">
      {shown < WHITES && (
        <div
          className="map"
          role="slider"
          tabIndex={0}
          aria-label="Move along the keyboard"
          aria-valuemin={0}
          aria-valuemax={WHITES - shown}
          aria-valuenow={Math.round(first)}
          aria-valuetext={`From ${fullName(lowest.midi)}`}
          onPointerDown={pan}
          onPointerMove={pan}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") scrollTo(first + 1);
            if (e.key === "ArrowLeft") scrollTo(first - 1);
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
          <i style={{ left: `${(first / WHITES) * 100}%`, width: `${(shown / WHITES) * 100}%` }} />
        </div>
      )}
      <div className="case">
        <div className="felt" />
        <div className="bed" ref={bed} role="group" aria-label="Piano keys. On a computer keyboard, the letters A to L play and Z and X change octave.">
          <div className="strip" style={{ width: `${(WHITES / shown) * 100}%`, transform: `translateX(${(-first / WHITES) * 100}%)` }}>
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
