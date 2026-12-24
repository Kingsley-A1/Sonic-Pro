import { useEffect, useRef, useState } from "react";
import { instrument } from "@/lib/instrument";
import type { Room } from "@/lib/rooms";
import { makeChart } from "@/lib/tiles/chart";
import { LANE_KEYS, LEVELS, keyName } from "@/lib/tiles/config";
import { Game, type Phase, type Result } from "@/lib/tiles/game";
import { Stage } from "@/lib/tiles/stage";
import type { Settings } from "@/lib/tiles/store";
import { Stars } from "./bits";
import type { Choice } from "./Tiles";

type Props = {
  choice: Choice; settings: Settings; room: Room; laptop: boolean; teaching: boolean;
  /** Returns true if it beat the player's best. */
  onResult: (r: Result) => boolean; onNext: () => void; onClose: () => void;
};

export function Play({ choice, settings, room, laptop, teaching, onResult, onNext, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [phase, setPhase] = useState<Phase>("ready");
  const [end, setEnd] = useState<{ result: Result; best: boolean } | null>(null);
  const [round, setRound] = useState(0);
  const [hint, setHint] = useState(teaching);
  const report = useRef(onResult);
  report.current = onResult;
  const lanes = LEVELS[settings.level].lanes;

  useEffect(() => {
    const el = canvas.current!;
    let gone = false;
    let tidy = () => {};
    setEnd(null);
    void instrument.stage().then((audio) => {
      if (gone) return;
      const calm = settings.calm || matchMedia("(prefers-reduced-motion: reduce)").matches;
      const stage = new Stage(el, { light: room.light, calm, letters: laptop });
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

      const fingers = new Map<number | string, number>();
      const stampOf = (e: Event) => (Math.abs(performance.now() - e.timeStamp) < 250 ? e.timeStamp : performance.now());
      const down = (e: PointerEvent) => {
        const lane = stage.laneAt(e.offsetX);
        if (lane < 0) return;
        fingers.set(e.pointerId, lane);
        g.press(lane, stampOf(e));
      };
      const up = (e: PointerEvent) => {
        const lane = fingers.get(e.pointerId);
        if (lane === undefined) return;
        fingers.delete(e.pointerId);
        g.release(lane, stampOf(e));
      };
      const codes = LANE_KEYS[chart.lanes as 4 | 8];
      const keyDown = (e: KeyboardEvent) => {
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
        const lane = codes.indexOf(e.code);
        if (lane >= 0) g.press(lane, stampOf(e));
        else if (e.code === "Escape") g.pause();
        else return;
        e.preventDefault();
      };
      const keyUp = (e: KeyboardEvent) => {
        const lane = codes.indexOf(e.code);
        if (lane >= 0) g.release(lane, stampOf(e));
      };
      const still = (e: Event) => e.preventDefault();
      const size = new ResizeObserver(() => stage.resize());
      size.observe(el);
      el.addEventListener("pointerdown", down);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
      el.addEventListener("touchstart", still, { passive: false }); // no zoom, no magnifier
      el.addEventListener("contextmenu", still);
      addEventListener("keydown", keyDown);
      addEventListener("keyup", keyUp);
      tidy = () => {
        clearTimeout(wait);
        size.disconnect();
        el.removeEventListener("pointerdown", down);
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

  return (
    <div className="playing">
      <canvas ref={canvas} aria-label={`${choice.entry.title}: tiles falling in ${lanes} lanes`} />
      {phase === "playing" && (
        <button className="pause" onClick={() => game.current?.pause()} aria-label="Pause">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z" /></svg>
        </button>
      )}
      {hint && phase === "playing" && (
        <p className="hint">
          {laptop ? <>Press {LANE_KEYS[lanes].map((k) => <kbd key={k}>{keyName(k)}</kbd>)} as each tile touches the line</> : "Tap a lane as its tile touches the line"}
        </p>
      )}
      {phase === "paused" && (
        <div className="over" role="dialog" aria-label="Paused">
          <h2>Paused</h2>
          <button className="play" autoFocus onClick={() => { instrument.unlock(); game.current?.play(); }}>Continue</button>
          <button className="button" onClick={again}>Start over</button>
          <button className="button" onClick={onClose}>Songs</button>
        </div>
      )}
      {end && <End {...end} title={choice.entry.title} failed={phase === "failed"} onAgain={again} onNext={onNext} onClose={onClose} />}
    </div>
  );
}

function End({ result: r, best, title, failed, onAgain, onNext, onClose }: { result: Result; best: boolean; title: string; failed: boolean; onAgain: () => void; onNext: () => void; onClose: () => void }) {
  const { counts, score, best: combo } = r.tally;
  const percent = Math.floor(r.accuracy * 100);
  const endless = r.mode === "endless";
  return (
    <div className="over end" role="dialog" aria-label="Result">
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
    </div>
  );
}
