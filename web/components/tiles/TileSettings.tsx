import { useEffect, useRef, useState } from "react";
import { instrument } from "@/lib/instrument";
import { Clock } from "@/lib/tiles/clock";
import { SONGS } from "@/lib/tiles/library";
import type { Settings } from "@/lib/tiles/store";
import { Pick, Sheet } from "./bits";

type Props = { settings: Settings; set: (s: Partial<Settings>) => void; onClose: () => void };

export function TileSettings({ settings, set, onClose }: Props) {
  const [page, setPage] = useState<"main" | "timing" | "credits">("main");
  return (
    <Sheet label="Tiles settings" onClose={onClose}>
      <header>
        <div><h2>{{ main: "Settings", timing: "Match your timing", credits: "Credits" }[page]}</h2></div>
        <button className="close" onClick={page === "main" ? onClose : () => setPage("main")} aria-label={page === "main" ? "Close" : "Back"}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={page === "main" ? "m6 6 12 12M18 6 6 18" : "m14.500 5-7 7 7 7"} /></svg>
        </button>
      </header>
      {page === "main" && (
        <>
          <h3>Tile speed</h3>
          <Pick label="Tile speed" value={settings.speed} options={[[0.75, "Slow"], [1, "Normal"], [1.25, "Fast"], [1.5, "Faster"]]} onPick={(speed) => set({ speed })} />
          <h3>Accompaniment</h3>
          <Pick label="Accompaniment" value={settings.backing} options={[[0, "Off"], [0.7, "Soft"], [1, "Full"]]} onPick={(backing) => set({ backing })} />
          <label className="switch"><span>Never run out of lives</span><input type="checkbox" checked={settings.noFail} onChange={(e) => set({ noFail: e.target.checked })} /></label>
          <label className="switch"><span>Fewer effects</span><input type="checkbox" checked={settings.calm} onChange={(e) => set({ calm: e.target.checked })} /></label>
          <button className="button wide" onClick={() => setPage("timing")}>Match your timing <span>{settings.offset ? `${settings.offset > 0 ? "+" : ""}${Math.round(settings.offset * 1000)} ms` : "Not set"}</span></button>
          <button className="button wide" onClick={() => setPage("credits")}>Credits <span>{SONGS.length} songs</span></button>
        </>
      )}
      {page === "timing" && <Timing offset={settings.offset} onDone={(offset) => set({ offset })} />}
      {page === "credits" && (
        <ul className="credits">
          <li>Piano recordings by Alexander Holm (<a href="/samples/v1/CREDITS.txt">details</a>).</li>
          {SONGS.map((s) => (
            <li key={s.id}>
              <strong>{s.title}</strong>, {s.composer}. <a href={s.source} target="_blank" rel="noreferrer">{s.credit}</a>,{" "}
              {s.licenceUrl ? <a href={s.licenceUrl} target="_blank" rel="noreferrer">{s.licence}</a> : "public domain"}. Shortened and adapted for tiles.
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

const TAPS = 12;
const BEAT = 0.65;

/** Tap along to a steady beat; the middle result is how late this phone and this finger are. */
function Timing({ offset, onDone }: { offset: number; onDone: (offset: number) => void }) {
  const pad = useRef<HTMLButtonElement>(null);
  const [count, setCount] = useState(0);
  const [found, setFound] = useState<number | null | "unsteady">(null);
  const [round, setRound] = useState(0);
  const save = useRef(onDone);
  save.current = onDone;

  useEffect(() => {
    let gone = false;
    let tidy = () => {};
    setCount(0);
    setFound(null);
    void instrument.stage().then(({ ctx, engine }) => {
      if (gone) return;
      const t0 = ctx.currentTime + 0.8;
      // The game's own clock, so what is measured here is exactly what is put right there.
      const clock = new Clock({ audio: () => ctx.currentTime, page: () => performance.now() });
      const lag = Math.min(0.3, ctx.outputLatency || ctx.baseLatency || 0);
      let next = 0;
      const id = setInterval(() => {
        clock.sync();
        for (; t0 + next * BEAT < ctx.currentTime + 0.2; next++) {
          const when = t0 + next * BEAT;
          engine.noteOn(next % 4 ? 72 : 79, 0.6, when, when + 0.15);
        }
      }, 16);
      const offs: number[] = [];
      const tap = (e: Event) => {
        if (e instanceof KeyboardEvent && (e.repeat || (e.code !== "Space" && e.code !== "Enter"))) return;
        e.preventDefault();
        pad.current?.animate([{ scale: 0.94 }, { scale: 1 }], 180);
        const at = clock.audioAt(e.timeStamp) - lag - t0;
        offs.push(at - Math.round(at / BEAT) * BEAT);
        setCount(offs.length);
        if (offs.length < TAPS) return;
        const kept = offs.slice(3).sort((a, z) => a - z); // the first few are finding the beat
        const middle = kept[kept.length >> 1];
        const near = kept.filter((o) => Math.abs(o - middle) < 0.06).length;
        if (near < 6 || Math.abs(middle) > 0.25) setFound("unsteady");
        else {
          const value = Math.round(middle * 1000) / 1000;
          setFound(value);
          save.current(value);
        }
        tidy();
      };
      const el = pad.current!;
      el.addEventListener("pointerdown", tap);
      el.addEventListener("keydown", tap);
      tidy = () => {
        clearInterval(id);
        el.removeEventListener("pointerdown", tap);
        el.removeEventListener("keydown", tap);
      };
    });
    return () => {
      gone = true;
      tidy();
    };
  }, [round]);

  return (
    <>
      <p className="about">Tap the pad on every note you hear. The phone’s own speaker or wired earphones work best: Bluetooth always plays your taps late.</p>
      <button className="pad" ref={pad} disabled={found !== null}>{found === null ? `${count} of ${TAPS}` : found === "unsteady" ? "Not steady enough" : "Saved"}</button>
      {typeof found === "number" && <p className="about">You tap {Math.abs(Math.round(found * 1000))} ms {found < 0 ? "early" : "late"}. Tiles now allow for it.</p>}
      {found !== null && <button className="button wide" onClick={() => setRound((n) => n + 1)}>Do it again</button>}
      {offset !== 0 && <button className="button wide" onClick={() => onDone(0)}>Go back to no adjustment</button>}
    </>
  );
}
