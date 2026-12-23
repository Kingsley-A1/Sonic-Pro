"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { instrument } from "@/lib/instrument";
import { fullName, noteName, solfa } from "@/lib/music";
import type { Room } from "@/lib/rooms";
import { KeyScene } from "@/lib/scene";
import { usePointers } from "./usePointers";

type Props = { keys: number[]; tonic: number; room: Room; invite: boolean; chordFor: (midi: number) => number[] | undefined };

export default function EightKeys({ keys, tonic, room, invite, chordFor }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<KeyScene | null>(null);
  const [broken, setBroken] = useState(false);
  const first = useRef(room);

  useEffect(() => {
    let s: KeyScene;
    try {
      s = new KeyScene(canvas.current!, matchMedia("(prefers-reduced-motion: reduce)").matches, first.current);
    } catch {
      setBroken(true); // no WebGL: the plain buttons below take over
      return;
    }
    scene.current = s;
    const ro = new ResizeObserver(() => s.resize(stage.current!.clientWidth, stage.current!.clientHeight));
    ro.observe(stage.current!);
    return () => {
      ro.disconnect();
      s.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => scene.current?.setRoom(room), [room]);

  useEffect(() => {
    const index = (midi: number | null) => (midi === null ? -1 : keys.indexOf(midi));
    scene.current?.setLabels(keys.map((k) => [noteName(k), solfa(k, tonic)]));
    const { song, step, listening } = instrument.status;
    // A newcomer's first key glows softly until it is touched.
    scene.current?.setNext(invite ? 0 : index(song && !listening ? (song.steps[step]?.note ?? null) : null));
    return instrument.subscribe((e) => {
      if (e.type === "guide") scene.current?.setNext(index(e.midi));
      else scene.current?.setDown(index(e.midi), e.type === "on" ? e.velocity : 0);
    });
  }, [keys, tonic, invite]);

  const hitTest = useCallback(
    (x: number, y: number) => {
      const r = canvas.current!.getBoundingClientRect();
      const hit = scene.current?.hit(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
      return hit ? { midi: keys[hit.index], velocity: 0.38 + 0.52 * hit.front } : null;
    },
    [keys],
  );
  usePointers(canvas, hitTest, chordFor);

  return (
    <div className="stage eight" ref={stage}>
      <canvas ref={canvas} aria-hidden="true" hidden={broken} />
      <div className={broken ? "plain-keys" : "sr-only"} role="group" aria-label="Eight keys">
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
