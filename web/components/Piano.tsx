"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SERVER_STATUS, getApp, install, keepApp, keepForOffline, startApp, watchApp } from "@/lib/app";
import { instrument, type Status } from "@/lib/instrument";
import { baseFor, eightLetters, fullLetters, type Letters } from "@/lib/letters";
import { NOTE_NAMES, SCALES, chordOn, eightNotes, fullName, type ScaleName } from "@/lib/music";
import { ROOMS, type Room } from "@/lib/rooms";
import { shareLink, type Shared } from "@/lib/share";
import { SONGS } from "@/lib/songs";
import { decodeTune, type Tune } from "@/lib/tape";
import { TONES } from "@/lib/tones";
import { EightKeys } from "./EightKeys";
import { FullPiano } from "./FullPiano";
import { Icon, type IconName } from "./Icon";
import { RecordPanel } from "./RecordPanel";
import { Sky } from "./Sky";
import { useComputerKeys } from "./useComputerKeys";

const loadTiles = () => import("./tiles/Tiles");
const Tiles = dynamic(
  () =>
    loadTiles().catch(() => ({
      default: (_: { room: Room; laptop: boolean }) => (
        <p className="tiles-wait">Tiles didn’t download. <button className="link" onClick={() => location.reload()}>Try again</button></p>
      ),
    })),
  { ssr: false, loading: () => <p className="tiles-wait">Laying out the tiles…</p> },
);

type Mode = "eight" | "full" | "tiles";
type Tab = IconName;
const TABS: { id: Tab; name: string }[] = [
  { id: "songs", name: "Songs" },
  { id: "sound", name: "Sound" },
  { id: "keys", name: "Keys" },
  { id: "room", name: "Room" },
  { id: "record", name: "Record" },
  { id: "share", name: "Share" },
];
const TONICS = [55, 57, 58, 60, 62, 63, 64, 65];
const SAID: Record<Shared, string> = {
  shared: "Sent.",
  copied: "Link copied. Paste it anywhere.",
  saved: "Saved to your downloads.",
  cancelled: "",
  failed: "That didn’t work. Copy the address from your browser instead.",
};
const ROOM_KEY = "sonic-piano:room";

export function Piano() {
  const status = useSyncExternalStore(instrument.watch, instrument.getStatus, instrument.getStatus);
  const app = useSyncExternalStore(watchApp, getApp, () => SERVER_STATUS);
  const [mode, setMode] = useState<Mode>("eight");
  const [tab, setTab] = useState<Tab>("songs");
  const [tonic, setTonic] = useState(60);
  const [scale, setScale] = useState<ScaleName>("Major");
  const [chords, setChords] = useState(false);
  const [room, setRoom] = useState<Room>(ROOMS[0]);
  const [gift, setGift] = useState<Tune | null>(null);
  const [said, setSaid] = useState("");
  const [canMidi, setCanMidi] = useState(false);
  /** A mouse or trackpad is the main pointer, so there is almost certainly a keyboard to play on. */
  const [laptop, setLaptop] = useState(false);
  /** The C that the letter A plays on the 88 keys. */
  const [base, setBase] = useState(60);
  /** Counts presses of Z and X, so the view follows those and nothing else. */
  const [shifts, setShifts] = useState(0);
  const { song } = status;
  const allLoaded = status.progress === 1 && status.missing === 0;

  useEffect(() => {
    instrument.load();
    startApp();
    setLaptop(matchMedia("(hover: hover) and (pointer: fine)").matches);
    setCanMidi("requestMIDIAccess" in navigator);
    const saved = ROOMS.find((r) => r.id === document.documentElement.dataset.room);
    if (saved) setRoom(saved);
    const openLink = () => {
      const tune = decodeTune(/^#t=([\w-]+)$/.exec(location.hash)?.[1] ?? "");
      if (!tune) return;
      history.replaceState(null, "", location.pathname);
      setGift(tune);
      setMode("full");
    };
    openLink();
    const events = ["pointerdown", "pointerup", "touchend", "keydown"] as const;
    events.forEach((e) => addEventListener(e, instrument.unlock, true));
    addEventListener("hashchange", openLink);
    return () => {
      events.forEach((e) => removeEventListener(e, instrument.unlock, true));
      removeEventListener("hashchange", openLink);
    };
  }, []);
  useEffect(() => {
    if (status.load === "ready") keepApp();
  }, [status.load]);
  useEffect(() => {
    // The tiles come along too, so all three ways to play work offline.
    if (allLoaded) void loadTiles().then((t) => t.keepSome()).catch(() => {}).then(keepForOffline);
  }, [allLoaded]);
  useEffect(() => {
    document.documentElement.dataset.room = room.id;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", room.bar);
  }, [room]);
  useEffect(() => {
    if (!said) return;
    const id = setTimeout(() => setSaid(""), 4000);
    return () => clearTimeout(id);
  }, [said]);

  const keys = useMemo(() => song?.keys ?? eightNotes(tonic, scale), [song, tonic, scale]);
  const inView = useMemo(() => song?.steps.map((s) => s.note) ?? gift?.notes.map((n) => n.midi) ?? null, [song, gift]);
  const chordFor = useCallback(
    (midi: number) => (chords && !song ? chordOn(midi, tonic, scale) : undefined),
    [chords, song, tonic, scale],
  );
  const letters = useMemo(() => (mode === "eight" ? eightLetters(keys) : fullLetters(base)), [mode, keys, base]);
  const shift = (octaves: 1 | -1) => {
    setBase((b) => Math.min(96, Math.max(24, b + 12 * octaves)));
    setShifts((n) => n + 1);
  };
  useComputerKeys({ off: mode === "tiles", letters, chordFor, shift: mode === "full" ? shift : undefined });
  // In a song, the letters follow the tune.
  const nextNote = song?.steps[status.step]?.note;
  useEffect(() => {
    if (song && nextNote !== undefined) setBase((b) => baseFor(nextNote, song.steps.map((s) => s.note), b));
  }, [song, nextNote]);

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    if (status.playingTune) instrument.stopTune();
    if (next === "tiles") setGift(null);
    if (next === "eight") {
      if (song && !song.keys) instrument.choose(null);
      instrument.setPedal(false);
      setGift(null);
    }
    setMode(next);
  };
  const choose = (id: string | null) => {
    setGift(null);
    instrument.choose(SONGS.find((s) => s.id === id) ?? null);
  };
  const pickRoom = (r: Room) => {
    setRoom(r);
    try {
      localStorage.setItem(ROOM_KEY, r.id);
    } catch {
      // private browsing
    }
  };
  const say = (r: Shared) => setSaid(SAID[r]);

  const panels: Record<Tab, React.ReactNode> = {
    songs: song ? (
      <>
        {status.listening ? (
          <button className="button" onClick={() => instrument.choose(song)}>Stop</button>
        ) : (
          <button className="button" onClick={() => void instrument.listen()}>Hear it first</button>
        )}
        <button className="button" disabled={status.step === 0 || status.listening} onClick={() => instrument.choose(song)}>Start over</button>
        <button className="button" onClick={() => choose(null)}>Other songs</button>
      </>
    ) : (
      SONGS.filter((s) => mode === "full" || s.keys).map((s) => (
        <button key={s.id} className="button" onClick={() => choose(s.id)}>{s.title}</button>
      ))
    ),
    sound: TONES.map((t) => (
      <button key={t.id} className="button" aria-pressed={status.tone === t.id} onClick={() => instrument.setTone(t.id)}>{t.name}</button>
    )),
    keys:
      mode === "full" ? (
        <>
          <button className="button" aria-pressed={status.pedal} onClick={() => instrument.setPedal(!status.pedal)}>Sustain pedal</button>
          {canMidi && <button className="button" onClick={() => void instrument.connectMidi()}>Connect MIDI keyboard</button>}
          {laptop && <p className="note"><kbd>Z</kbd> <kbd>X</kbd> change octave, <kbd>Space</kbd> holds the pedal, <kbd>Shift</kbd> plays louder</p>}
        </>
      ) : song ? (
        <p className="note">These eight keys are set for {song.title}.</p>
      ) : (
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
      ),
    room: ROOMS.map((r) => (
      <button key={r.id} className="button" aria-pressed={room.id === r.id} onClick={() => pickRoom(r)}>
        <i className="swatch" style={{ background: `linear-gradient(135deg, ${r.case} 50%, ${r.light} 50%)` }} /> {r.name}
      </button>
    )),
    record: <RecordPanel status={status} say={say} />,
    share: (
      <>
        <button className="button" onClick={async () => say(await shareLink(location.origin, "A real grand piano in your pocket"))}>Share Sonic Piano</button>
        {app.install === "ready" && <button className="button" onClick={() => void install()}>Install app</button>}
        {app.install === "ios" && <p className="note">To install: tap Share in Safari, then Add to Home Screen.</p>}
        {app.offline && <p className="note">Ready to play offline.</p>}
        <a className="note" href="/samples/v1/CREDITS.txt">Piano recordings by Alexander Holm</a>
      </>
    ),
  };

  return (
    <main className="app" data-mode={mode}>
      {room.id === "starlight" && <Sky />}
      <header className="bar">
        <h1>Sonic Piano</h1>
        <div className="segmented" role="group" aria-label="Keyboard">
          <button aria-pressed={mode === "eight"} onClick={() => switchMode("eight")}>8 keys</button>
          <button aria-pressed={mode === "full"} onClick={() => switchMode("full")}>88 keys</button>
          <button aria-pressed={mode === "tiles"} onClick={() => switchMode("tiles")}>Tiles</button>
        </div>
      </header>

      {mode === "tiles" ? (
        <Tiles room={room} laptop={laptop} />
      ) : (
        <>
          <section className="controls" aria-label="Controls">
            <Tabs tab={tab} setTab={setTab} recording={status.recording === "on"} />
            <div className="panel" id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`} key={tab}>
              <div>{panels[tab]}</div>
            </div>
          </section>
          <Message
            status={status}
            said={said}
            gift={gift}
            letters={laptop ? letters : null}
            onAct={(action) => {
              if (action === "song") {
                choose("ode");
                setTab("songs");
              } else setTab(action === "tone" ? "sound" : "record");
            }}
          />

          {mode === "eight" ? (
            <EightKeys keys={keys} tonic={song?.tonic ?? tonic} room={room} invite={status.tip?.id === "play" && !song} chordFor={chordFor} letters={laptop ? letters : null} />
          ) : (
            <FullPiano notes={inView} base={base} shifts={shifts} setBase={setBase} following={!!song} letters={laptop ? letters : null} />
          )}
        </>
      )}
    </main>
  );
}

function Tabs({ tab, setTab, recording }: { tab: Tab; setTab: (t: Tab) => void; recording: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  const step = (e: React.KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    const i = (TABS.findIndex((t) => t.id === tab) + by + TABS.length) % TABS.length;
    setTab(TABS[i].id);
    (list.current!.children[i] as HTMLElement).focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label="Controls" ref={list} onKeyDown={step}>
      {TABS.map((t) => (
        <button
          key={t.id}
          id={`tab-${t.id}`}
          role="tab"
          aria-selected={tab === t.id}
          aria-controls="panel"
          tabIndex={tab === t.id ? 0 : -1}
          className={t.id === "record" && recording ? "live" : undefined}
          onClick={() => setTab(t.id)}
        >
          <Icon name={t.id} />
          {t.name}
        </button>
      ))}
    </div>
  );
}

type MessageProps = { status: Status; said: string; gift: Tune | null; letters: Letters | null; onAct: (action: "song" | "tone" | "record") => void };

/** One line that says what is happening or what to try next, and stays quiet otherwise. */
function Message({ status: s, said, gift, letters, onAct }: MessageProps) {
  let text = "";
  let action: [string, () => void] | null = null;
  let skip = false;
  let late = false;
  let press: string | undefined;
  if (said) text = said;
  else if (s.micProblem === "blocked") text = "The microphone is blocked. Allow it in your browser’s site settings, or record without your voice.";
  else if (s.micProblem) text = "No microphone found. You can still record the piano.";
  else if (s.playingTune) {
    text = "Playing…";
    action = ["Stop", () => instrument.stopTune()];
  } else if (s.song && s.finished) {
    text = `You played ${s.song.title}.`;
    action = ["Play it again", () => instrument.choose(s.song)];
  } else if (s.song && s.listening) text = `Listening to ${s.song.title}`;
  else if (s.song) {
    const { note } = s.song.steps[s.step];
    press = letters?.label(note);
    if (press) text = s.step === 0 ? `${s.song.title}: click the lit key, or on your keyboard press` : `Next: ${fullName(note)}, press`;
    else text = s.step === 0 ? `${s.song.title}: press the lit key. It waits for you.` : `Next: ${fullName(note)}`;
  }
  else if (gift) {
    text = "Someone played this for you.";
    action = ["Listen", () => void instrument.playTune(gift)];
  } else if (s.load !== "ready" && s.stuck) {
    text = "No connection yet. Play this electric piano while the grand waits.";
    action = ["Try again", instrument.retry];
  } else if (s.load !== "ready") {
    text = "The grand piano is on its way. Play while you wait.";
    late = true;
  } else if (s.midi) text = s.midi;
  else if (s.progress === 1 && s.missing > 0) text = "Some sounds didn’t download, so a few notes will be less exact.";
  else if (s.tip) {
    text = (letters && s.tip.laptop) || s.tip.text;
    skip = true;
    const { action: what, label } = s.tip;
    if (what && label) action = [label, () => onAct(what)];
  }

  const share = s.song ? s.step / s.song.steps.length : 0;
  return (
    <div className="message">
      <p role="status" className={late ? "late" : undefined}>
        {text}{" "}
        {press && <kbd>{press}</kbd>}
        {action && <button className="link" onClick={action[1]}>{action[0]}</button>}
        {skip && <button className="link quiet" onClick={() => instrument.skipTips()}>Hide tips</button>}
      </p>
      <div className="meter" aria-hidden="true"><i style={{ transform: `scaleX(${share})` }} /></div>
    </div>
  );
}
