import { useEffect, useRef, useState } from "react";
import { instrument } from "@/lib/instrument";
import type { Room } from "@/lib/rooms";
import { makeChart } from "@/lib/tiles/chart";
import { LEVELS } from "@/lib/tiles/config";
import { Game, type Phase, type Result } from "@/lib/tiles/game";
import { Stage } from "@/lib/tiles/stage";
import type { Settings } from "@/lib/tiles/store";
import { Stars } from "./bits";
import type { Choice } from "./Tiles";

type Props = {
  choice: Choice; settings: Settings; room: Room; laptop: boolean; teaching: boolean; slid: boolean;
  /** Returns true if it beat the player's best. */
  onResult: (r: Result) => boolean; onNext: () => void; onClose: () => void;
};

export function Play({ choice, settings, room, laptop, teaching, slid, onResult, onNext, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [phase, setPhase] = useState<Phase>("ready");
  const [end, setEnd] = useState<{ result: Result; best: boolean } | null>(null);
  const [round, setRound] = useState(0);
  const [hint, setHint] = useState(teaching);
  const report = useRef(onResult);
  report.current = onResult;
  const [slideHint, setSlideHint] = useState(false);
  const lanes = LEVELS[settings.level].lanes;
  const keys = settings.keys[lanes];

  useEffect(() => {
    const el = canvas.current!;
    let gone = false;
    let tidy = () => {};
    setEnd(null);
    void instrument.stage().then((audio) => {
      if (gone) return;
      const calm = settings.calm || matchMedia("(prefers-reduced-motion: reduce)").matches;
      const stage = new Stage(el, { light: room.light, calm, letters: laptop ? keys.map((k) => k.label) : null });
      const chart = makeChart(choice.song, settings.level);
      let wait: ReturnType<typeof setTimeout>;
      const g = new Game(audio, stage, chart, {
        mode: choice.mode, rate: choice.rate, speed: settings.speed, noFail: settings.noFail || teaching, backing: settings.backing, offset: settings.offset,
      }, (p) => {
        setPhase(p);
        if (p !== "finished" && p !== "failed") return;
        const { result } = g;
        const best = report.current(result);
        wait = setTimeout(() => setEnd({ result, best }), p === "finished" ? 1100 : 700); // let the last note and the lights land
      });
      game.current = g;
      (window as { sonicTiles?: object }).sonicTiles = { game: g, stage, chart };

      // The first slide anyone meets comes with a word of help.
      const watch = !slid && chart.tiles.some((t) => t.steps.length) ? setInterval(() => setSlideHint(g.slideNear && !g.judge.slid), 150) : undefined;

      /** Each finger: the lane it pressed, which it will release, and the lane it is over now. */
      const fingers = new Map<number, { pressed: number; over: number }>();
      const stampOf = (e: Event) => (Math.abs(performance.now() - e.timeStamp) < 250 ? e.timeStamp : performance.now());
      const down = (e: PointerEvent) => {
        const lane = stage.laneAt(e.offsetX);
        if (lane < 0) return;
        fingers.set(e.pointerId, { pressed: lane, over: lane });
        g.press(lane, stampOf(e), e.offsetY);
        try {
          el.setPointerCapture(e.pointerId); // keep a drag that strays off the edge
        } catch {
          // the finger is already gone; the tap still counts
        }
      };
      const move = (e: PointerEvent) => {
        const finger = fingers.get(e.pointerId);
        if (!finger) return;
        const lane = stage.laneAt(e.offsetX);
        if (lane < 0 || lane === finger.over) return;
        g.move(finger.over, lane, stampOf(e));
        finger.over = lane;
      };
      const up = (e: PointerEvent) => {
        const finger = fingers.get(e.pointerId);
        if (!finger) return;
        fingers.delete(e.pointerId);
        g.release(finger.pressed, stampOf(e));
        if (finger.over !== finger.pressed) stage.lift(finger.over);
      };
      const codes = keys.map((k) => k.code);
      const keyDown = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const lane = codes.indexOf(e.code);
        if (e.code === "Escape" && (g.phase === "playing" || g.phase === "paused")) g.pause(); // a second Escape must not lose the song
        else if (g.phase !== "playing" || lane < 0) return; // Space and the arrows do their usual job on the buttons
        else if (!e.repeat) g.press(lane, stampOf(e));
        e.preventDefault();
      };
      const keyUp = (e: KeyboardEvent) => {
        const lane = codes.indexOf(e.code);
        if (lane >= 0) g.release(lane, stampOf(e));
      };
      const still = (e: Event) => e.preventDefault();
      const size = new ResizeObserver(() => (stage.resize(), g.refresh()));
      size.observe(el);
      el.addEventListener("pointerdown", down);
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
      el.addEventListener("touchstart", still, { passive: false }); // no zoom, no magnifier
      el.addEventListener("contextmenu", still);
      addEventListener("keydown", keyDown);
      addEventListener("keyup", keyUp);
      tidy = () => {
        clearTimeout(wait);
        clearInterval(watch);
        size.disconnect();
        el.removeEventListener("pointerdown", down);
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
        el.removeEventListener("touchstart", still);
        el.removeEventListener("contextmenu", still);
        removeEventListener("keydown", keyDown);
        removeEventListener("keyup", keyUp);
        g.close();
      };
      g.play();
    });
    return () => {
      gone = true;
      tidy();
    };
    // A new round is a new game; changing settings can't happen while playing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choice, round]);
  useEffect(() => {
    const id = setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(id);
  }, []);
  const again = () => setRound((n) => n + 1);

  // Android's Back button pauses, then goes back to the songs. Without this it would leave the app mid-song.
  const back = useRef(() => {});
  back.current = () => (phase === "playing" ? game.current?.pause() : onClose());
  useEffect(() => {
    const { CloseWatcher } = window as { CloseWatcher?: new () => { onclose: (() => void) | null; destroy(): void } };
    if (!CloseWatcher) return;
    const w = new CloseWatcher();
    w.onclose = () => back.current();
    return () => {
      w.onclose = null;
      w.destroy();
    };
  }, [phase]);

  return (
    <div className="playing">
      <canvas ref={canvas} aria-label={`${choice.entry.title}: tiles falling in ${lanes} lanes`} />
      {phase === "playing" && (
        <button className="pause" onClick={() => game.current?.pause()} aria-label="Pause">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z" /></svg>
        </button>
      )}
      {slideHint && !hint && phase === "playing" && (
        <p className="hint stay">{laptop ? "Arrows: press the first key, then roll across the keys along the ribbon" : "Arrows: press, then drag along the ribbon"}</p>
      )}
      {hint && phase === "playing" && (
        <p className="hint">
          {laptop ? <>Press {keys.map((k) => <kbd key={k.code}>{k.label}</kbd>)} as each tile meets the line</> : "Tap each tile as it meets the line"}
        </p>
      )}
      {phase === "paused" && (
        <Over label="Paused">
          <h2>Paused</h2>
          <button className="play" autoFocus onClick={() => { instrument.unlock(); game.current?.play(); }}>Continue</button>
          <button className="button" onClick={again}>Start over</button>
          <button className="button" onClick={onClose}>Songs</button>
        </Over>
      )}
      {end && <End {...end} title={choice.entry.title} failed={phase === "failed"} onAgain={again} onNext={onNext} onClose={onClose} />}
    </div>
  );
}

/** A panel over the field. Fingers still playing when it appears must not press its buttons. */
function Over({ label, className = "", children }: { label: string; className?: string; children: React.ReactNode }) {
  const guard = useRef({ shown: 0, last: 0 });
  useEffect(() => void (guard.current.shown = guard.current.last = performance.now()), []);
  /** Wait for the tapping to stop, but never for long. */
  const settle = (e: React.MouseEvent) => {
    const now = performance.now();
    const { shown, last } = guard.current;
    if (now - last < 400 && now - shown < 1800) e.stopPropagation();
    guard.current.last = now;
  };
  return (
    <div className={`over ${className}`} role="dialog" aria-label={label} onClickCapture={settle}>
      {children}
    </div>
  );
}

function End({ result: r, best, title, failed, onAgain, onNext, onClose }: { result: Result; best: boolean; title: string; failed: boolean; onAgain: () => void; onNext: () => void; onClose: () => void }) {
  const { counts, score, best: combo } = r.tally;
  const percent = Math.floor(r.accuracy * 100);
  const endless = r.mode === "endless";
  return (
    <Over className="end" label="Result">
      <p>{title}</p>
      {endless ? <h2>{r.laps ? `${r.laps} ${r.laps === 1 ? "round" : "rounds"} finished` : "Good run"}</h2> : failed ? <h2>Out of lives</h2> : <Stars n={r.stars} big />}
      <p className="score">{score.toLocaleString()}</p>
      {best && <p className="new">Your best yet</p>}
      <dl>
        {!endless && <div><dt>{failed ? "Song points" : "Accuracy"}</dt><dd>{percent}%</dd></div>}
        <div><dt>Best combo</dt><dd>{combo}</dd></div>
        <div><dt>Perfect</dt><dd>{counts.perfect}</dd></div>
        <div><dt>Great</dt><dd>{counts.great}</dd></div>
        <div><dt>Good</dt><dd>{counts.good}</dd></div>
        <div><dt>Missed</dt><dd>{counts.miss}</dd></div>
      </dl>
      <button className="play" autoFocus onClick={failed ? onAgain : onNext}>{failed ? "Try again" : "Next song"}</button>
      <button className="button" onClick={failed ? onNext : onAgain}>{failed ? "Next song" : "Play again"}</button>
      <button className="button" onClick={onClose}>Songs</button>
    </Over>
  );
}
