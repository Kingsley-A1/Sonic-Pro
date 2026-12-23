"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { instrument } from "@/lib/instrument";
import { NOTE_NAMES, SCALES, chordOn, eightNotes, fullName, type ScaleName } from "@/lib/music";
import { SONGS } from "@/lib/songs";
import { FullPiano } from "./FullPiano";
import { useComputerKeys } from "./useComputerKeys";

const EightKeys = dynamic(() => import("./EightKeys"), { ssr: false, loading: () => <div className="stage" /> });

type Mode = "eight" | "full";
const TONICS = [55, 57, 58, 60, 62, 63, 64, 65];

export function Piano() {
  const status = useSyncExternalStore(instrument.watch, instrument.getStatus, instrument.getStatus);
  const [mode, setMode] = useState<Mode>("eight");
  const [tonic, setTonic] = useState(60);
  const [scale, setScale] = useState<ScaleName>("Major");
  const [chords, setChords] = useState(false);
  const [canMidi, setCanMidi] = useState(false);
  const { song } = status;

  useEffect(() => {
    void instrument.load();
    setCanMidi("requestMIDIAccess" in navigator);
    const events = ["pointerdown", "pointerup", "touchend", "keydown"] as const;
    events.forEach((e) => addEventListener(e, instrument.unlock, true));
    return () => events.forEach((e) => removeEventListener(e, instrument.unlock, true));
  }, []);

  const keys = useMemo(() => song?.keys ?? eightNotes(tonic, scale), [song, tonic, scale]);
  const home = song?.tonic ?? tonic;
  const chordFor = useCallback(
    (midi: number) => (chords && !song ? chordOn(midi, tonic, scale) : undefined),
    [chords, song, tonic, scale],
  );
  useComputerKeys(mode === "eight" ? keys : null, chordFor);

  const switchMode = (next: Mode) => {
    if (next === "eight" && song && !song.keys) instrument.choose(null);
    if (next === "eight") instrument.setPedal(false);
    setMode(next);
  };
  const songs = SONGS.filter((s) => mode === "full" || s.keys);

  return (
    <main className="app" data-mode={mode}>
      <header className="bar">
        <h1>Sonic Piano</h1>
        <div className="segmented" role="group" aria-label="Keyboard">
          <button aria-pressed={mode === "eight"} onClick={() => switchMode("eight")}>8 keys</button>
          <button aria-pressed={mode === "full"} onClick={() => switchMode("full")}>88 keys</button>
        </div>
      </header>

      <Message onRetry={() => void instrument.load()} />

      {mode === "eight" ? <EightKeys keys={keys} tonic={home} chordFor={chordFor} /> : <FullPiano song={song} />}

      <footer className="controls">
        <label className="field song">
          <span>Song</span>
          <select
            value={song?.id ?? ""}
            onChange={(e) => instrument.choose(SONGS.find((s) => s.id === e.target.value) ?? null)}
          >
            <option value="">Play freely</option>
            {songs.map((s) => (
              <option key={s.id} value={s.id}>{s.title}</option>
            ))}
          </select>
        </label>

        {song ? (
          <div className="buttons">
            {status.listening ? (
              <button className="button" onClick={() => instrument.choose(song)}>Stop</button>
            ) : (
              <button className="button" onClick={() => instrument.listen()}>Hear it first</button>
            )}
            <button className="button" disabled={status.step === 0 || status.listening} onClick={() => instrument.choose(song)}>
              Start over
            </button>
          </div>
        ) : mode === "eight" ? (
          <>
            <label className="field">
              <span>Key</span>
              <select value={tonic} onChange={(e) => setTonic(Number(e.target.value))}>
                {TONICS.map((t) => <option key={t} value={t}>{NOTE_NAMES[t % 12]}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Scale</span>
              <select value={scale} onChange={(e) => setScale(e.target.value as ScaleName)}>
                {Object.keys(SCALES).map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <button className="button" aria-pressed={chords} onClick={() => setChords(!chords)}>Chords</button>
          </>
        ) : null}

        {mode === "full" && (
          <button className="button" aria-pressed={status.pedal} onClick={() => instrument.setPedal(!status.pedal)}>
            Sustain pedal
          </button>
        )}
        {mode === "full" && canMidi && !song && (
          <button className="button" onClick={() => void instrument.connectMidi()}>Connect MIDI keyboard</button>
        )}
      </footer>
    </main>
  );
}

/** One line that always says what is happening or what to do next. */
function Message({ onRetry }: { onRetry: () => void }) {
  const s = useSyncExternalStore(instrument.watch, instrument.getStatus, instrument.getStatus);
  let text = "Tap a key. Strike nearer its front edge to play louder.";
  if (s.load === "failed") text = "The piano sounds didn’t download. Check your connection.";
  else if (s.load !== "ready") text = `Tuning the piano… ${Math.round(s.progress * 100)}%`;
  else if (s.song && s.finished) text = `You played ${s.song.title}.`;
  else if (s.song && s.listening) text = `Listening to ${s.song.title}`;
  else if (s.song) text = s.step === 0 ? "Press the orange key. It waits for you." : `Next: ${fullName(s.song.steps[s.step].note)}`;
  else if (s.midi) text = s.midi;
  else if (s.progress === 1 && s.missing > 0) text = "Some sounds didn’t download, so a few notes will be less exact.";

  const share = s.song ? s.step / s.song.steps.length : s.load === "loading" ? s.progress : 0;
  return (
    <div className="message">
      <p role="status">
        {text}{" "}
        {s.load === "failed" && <button className="link" onClick={onRetry}>Try again</button>}
        {s.finished && s.song && <button className="link" onClick={() => instrument.choose(s.song)}>Play it again</button>}
      </p>
      <div className="meter" aria-hidden="true"><i style={{ transform: `scaleX(${share})` }} /></div>
    </div>
  );
}
