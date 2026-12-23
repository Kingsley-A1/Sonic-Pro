"use client";

import { useEffect, useRef, useState } from "react";
import { instrument } from "@/lib/instrument";

/**
 * The starlit ceiling. Three star layers are painted once and then only faded
 * by the compositor, so the twinkle uses next to no battery.
 */
export function Sky() {
  const layers = useRef<(HTMLCanvasElement | null)[]>([]);
  const [shot, setShot] = useState(0);

  useEffect(() => {
    const paint = () => {
      let seed = 42;
      const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      layers.current.forEach((c, layer) => {
        if (!c) return;
        const scale = Math.min(devicePixelRatio, 2);
        const w = (c.width = Math.round(c.clientWidth * scale));
        const h = (c.height = Math.round(c.clientHeight * scale));
        const g = c.getContext("2d")!;
        const count = Math.round((c.clientWidth * c.clientHeight) / [1100, 2000, 4200][layer]);
        for (let i = 0; i < count; i++) {
          // Thickest at the top, thinning out towards the piano.
          const y = rand() ** 1.7;
          const x = rand();
          // Keep clear of the title and the switch.
          const inHeader = y * c.clientHeight < 62 && (x * c.clientWidth < 150 || (1 - x) * c.clientWidth < 200);
          const r = (0.4 + rand() ** 5 * 1.2) * scale;
          g.globalAlpha = (1 - y) * (0.35 + rand() * 0.65);
          g.fillStyle = rand() > 0.75 ? "#ffd9ae" : "#e6eeff";
          if (inHeader) continue;
          g.beginPath();
          g.arc(x * w, y * h, r, 0, 7);
          g.fill();
        }
      });
    };
    paint();
    addEventListener("resize", paint);
    return () => removeEventListener("resize", paint);
  }, []);

  // Finish a song and a star falls.
  useEffect(() => {
    let was = false;
    return instrument.watch(() => {
      const { finished } = instrument.getStatus();
      if (finished && !was) setShot((n) => n + 1);
      was = finished;
    });
  }, []);

  return (
    <div className="sky" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <canvas key={i} ref={(c) => void (layers.current[i] = c)} />
      ))}
      {shot > 0 && <i key={shot} className="shooting" />}
    </div>
  );
}
