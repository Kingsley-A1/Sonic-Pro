"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { instrument } from "@/lib/instrument";
import type { Letters } from "@/lib/letters";
import { fullName, noteName, solfa } from "@/lib/music";
import type { Room } from "@/lib/rooms";
import type { KeyScene } from "@/lib/scene";
import { usePointers } from "./usePointers";

type Props = { keys: number[]; tonic: number; room: Room; invite: boolean; chordFor: (midi: number) => number[] | undefined; letters: Letters | null };

/** Set for the rest of this visit if the phone can't draw 3D quickly enough. */
let tooSlow = false;

/** The 3D code is the biggest download, so keep asking for it while people play the flat keys. */
async function fetchScene(gone: () => boolean) {
  for (let wait = 2000; !gone(); wait = Math.min(30_000, wait * 2)) {
    try {
      return (await import("@/lib/scene")).KeyScene;
    } catch {
      await new Promise<void>((ok) => {
        const id = setTimeout(ok, wait);
        addEventListener("online", () => (clearTimeout(id), ok()), { once: true });
      });
    }
  }
  return null;
}

/**
 * Eight keys, twice over: flat ones that arrive with the page and can be played
 * at once, and the 3D ones that take their place when they have downloaded.
 */
export function EightKeys({ keys, tonic, room, invite, chordFor, letters }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const flat = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<KeyScene | null>(null);
  const latest = useRef(room);
  latest.current = room;

  useEffect(() => {
    let gone = false;
    let s: KeyScene | null = null;
    let ro: ResizeObserver | null = null;
    const finish = () => {
      ro?.disconnect();
      s?.dispose();
      s = null;
    };
    void (async () => {
      if (tooSlow) return instrument.drawn();
      const Scene = await fetchScene(() => gone);
      await instrument.lull();
      if (gone || !Scene) return;
      try {
        s = new Scene(canvas.current!, matchMedia("(prefers-reduced-motion: reduce)").matches, latest.current);
        ro = new ResizeObserver(() => s?.resize(stage.current!.clientWidth, stage.current!.clientHeight));
        ro.observe(stage.current!);
        // A piano that answers late is worse than a flat one.
        s.onTooSlow = () => {
          tooSlow = true;
          finish();
          setScene(null);
        };
        setScene(s);
      } catch {
        // no WebGL: the flat keys stay
      }
      instrument.drawn();
    })();
    return () => {
      gone = true;
      finish();
    };
  }, []);

  useEffect(() => scene?.setRoom(room), [scene, room]);
  useEffect(() => {
    const paint = () => scene?.setLabels(keys.map((k) => [noteName(k), solfa(k, tonic), letters?.label(k) ?? ""]));
    paint();
    if (document.fonts.status !== "loaded") void document.fonts.ready.then(paint);
  }, [scene, keys, tonic, letters]);

  useEffect(() => {
    const els = [...(flat.current?.children ?? [])];
    const index = (midi: number | null) => (midi === null ? -1 : keys.indexOf(midi));
    const next = (i: number) => {
      scene?.setNext(i);
      els.forEach((el, n) => el.classList.toggle("next", n === i));
    };
    const { song, step, listening } = instrument.status;
    // A newcomer's first key glows softly until it is touched.
    next(invite ? 0 : index(song && !listening ? (song.steps[step]?.note ?? null) : null));
    return instrument.subscribe((e) => {
      const i = index(e.midi);
      if (e.type === "guide") return next(i);
      scene?.setDown(i, e.type === "on" ? e.velocity : 0);
      els[i]?.classList.toggle("down", e.type === "on");
    });
  }, [scene, keys, invite]);

  const hitTest = useCallback(
    (x: number, y: number) => {
      let hit: { index: number; front: number } | null = null;
      if (scene) {
        const r = canvas.current!.getBoundingClientRect();
        hit = scene.hit(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
      } else {
        [...(flat.current?.children ?? [])].forEach((el, index) => {
          const r = el.getBoundingClientRect();
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) hit = { index, front: (y - r.top) / r.height };
        });
      }
      return hit ? { midi: keys[hit.index], velocity: 0.38 + 0.52 * hit.front } : null;
    },
    [scene, keys],
  );
  usePointers(stage, hitTest, chordFor);

  return (
    <div className="stage eight" ref={stage} data-3d={scene ? "" : undefined}>
      {!scene && (
        <div className="flat" ref={flat} aria-hidden="true">
          {keys.map((k) => (
            <div key={k}>
              <b>{noteName(k)}</b>
              <span>{solfa(k, tonic)}</span>
              {letters && <kbd>{letters.label(k)}</kbd>}
            </div>
          ))}
        </div>
      )}
      <canvas ref={canvas} aria-hidden="true" />
      <div className="sr-only" role="group" aria-label="Eight keys">
        {keys.map((k) => (
          <button
            key={k}
            onClick={() => {
              const chord = chordFor(k);
              instrument.press(k, 0.6, chord);
              setTimeout(() => instrument.release(k, chord), 500);
            }}
          >
            {fullName(k)}
          </button>
        ))}
      </div>
    </div>
  );
}
