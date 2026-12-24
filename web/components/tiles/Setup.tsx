import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { instrument } from "@/lib/instrument";
import { LEVELS, LEVEL_IDS } from "@/lib/tiles/config";
import type { Mode } from "@/lib/tiles/game";
import { by, loadSong, type Entry } from "@/lib/tiles/library";
import { preview } from "@/lib/tiles/preview";
import type { Song } from "@/lib/tiles/song";
import { bestKey, type Progress, type Settings } from "@/lib/tiles/store";
import { TONES } from "@/lib/tones";
import { Art, Pick, Sheet, Stars } from "./bits";
import type { Choice } from "./Tiles";

type Props = { entry: Entry; settings: Settings; best: Progress["best"]; set: (s: Partial<Settings>) => void; onPlay: (c: Choice) => void; onClose: () => void };

const ABOUT: Record<Mode, string> = { song: "", practice: "No lives, and as slow as you like. Scores aren’t kept.", endless: "The song comes round again, a little faster each time." };

const turned = (fn: () => void) => (addEventListener("resize", fn), () => removeEventListener("resize", fn));

/** Choose how to play. The song starts softly while you decide. */
export function Setup({ entry, settings, best, set, onPlay, onClose }: Props) {
  const status = useSyncExternalStore(instrument.watch, instrument.getStatus, instrument.getStatus);
  const [mode, setMode] = useState<Mode>("song");
  const [rate, setRate] = useState(0.75);
  const [song, setSong] = useState<Song | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const stop = useRef(() => {});
  const { level } = settings;

  useEffect(() => {
    let gone = false;
    setFailed(false);
    Promise.all([loadSong(entry), instrument.stage()]).then(
      ([s, audio]) => {
        if (gone) return;
        setSong(s);
        stop.current = preview(audio, s);
      },
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      stop.current();
    };
  }, [entry, tries]);

  const small = useSyncExternalStore(turned, () => innerWidth < 344, () => false);
  const narrow = level === "expert" && small; // eight lanes need room for a fingertip each
  const pace = entry.pace[LEVEL_IDS.indexOf(level)];
  const mine = best[bestKey(entry.id, level, mode)];
  return (
    <Sheet label={entry.title} onClose={onClose}>
      <header>
        <Art shape={entry.shape} />
        <div>
          <h2>{entry.title}</h2>
          <p>{by(entry)}</p>
        </div>
        <button className="close" onClick={onClose} aria-label="Back to songs">
          <svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <Pick label="Level" value={level} options={LEVEL_IDS.map((l) => [l, LEVELS[l].name])} onPick={(l) => set({ level: l })} />
      <p className="best">
        <Stars n={mine?.stars ?? 0} />
        {mine && mode !== "practice" ? `Your best: ${mine.score.toLocaleString()}` : `${pace} ${pace === 1 ? "tile" : "tiles"} a second, ${LEVELS[level].lanes} lanes`}
      </p>
      <Pick label="Way to play" value={mode} options={[["song", "Song"], ["practice", "Practice"], ["endless", "Endless"]]} onPick={setMode} />
      {narrow && <p className="about">Expert has eight lanes. Turn your phone sideways to play it.</p>}
      {mode !== "song" && <p className="about">{ABOUT[mode]}</p>}
      {mode === "practice" && <Pick label="Music speed" value={rate} options={[[0.5, "Half speed"], [0.75, "Three quarters"], [1, "Full speed"]]} onPick={setRate} />}
      <div className="tones" role="group" aria-label="Sound">
        {TONES.map((t) => (
          <button key={t.id} className="button" aria-pressed={status.tone === t.id} onClick={() => instrument.setTone(t.id)}>{t.name}</button>
        ))}
      </div>
      {failed ? (
        <p className="about">This song didn’t download. <button className="link" onClick={() => setTries((n) => n + 1)}>Try again</button></p>
      ) : (
        <button className="play" autoFocus disabled={!song || narrow} onClick={() => { stop.current(); onPlay({ entry, song: song!, mode, rate: mode === "practice" ? rate : 1 }); }}>
          {song ? "Play" : "Getting the song…"}
        </button>
      )}
    </Sheet>
  );
}
