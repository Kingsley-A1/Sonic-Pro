"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Room } from "@/lib/rooms";
import type { Song } from "@/lib/tiles/song";
import { CATEGORIES, FIRST, SONGS, by, find, type Entry } from "@/lib/tiles/library";
import type { Mode, Result } from "@/lib/tiles/game";
import { DeviceStore, FRESH, bestKey, type Progress, type ProgressStore, type Settings } from "@/lib/tiles/store";
import { Art, Heart, Stars } from "./bits";
import { Play } from "./Play";
import { Setup } from "./Setup";
import { TileSettings } from "./TileSettings";
import "./tiles.css";

const store: ProgressStore = new DeviceStore();
export type Choice = { entry: Entry; song: Song; mode: Mode; rate: number };

/** The third way to play: tiles fall in time and every hit sounds the song's own note. */
export default function Tiles({ room, laptop }: { room: Room; laptop: boolean }) {
  const [progress, setProgress] = useState<Progress>(FRESH);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [open, setOpen] = useState<Entry | null>(null);
  const [settings, setSettings] = useState(false);
  const [playing, setPlaying] = useState<Choice | null>(null);

  useEffect(() => {
    void store.load().then(setProgress);
  }, []);
  const save = useCallback((change: Partial<Progress>) => {
    setProgress((p) => ({ ...p, ...change }));
    void store.save(change);
  }, []);
  const set = (s: Partial<Settings>) => save({ settings: { ...progress.settings, ...s } });
  const love = (id: string) => save({ loved: progress.loved.includes(id) ? progress.loved.filter((x) => x !== id) : [...progress.loved, id] });

  const list = useMemo(() => find(query, category, progress.loved), [query, category, progress.loved]);
  const hero = SONGS.find((s) => s.id === progress.last) ?? FIRST;
  const starsOf = (id: string) => Math.max(0, ...(["easy", "normal", "hard", "expert"] as const).map((l) => progress.best[bestKey(id, l)]?.stars ?? 0));

  const finish = (choice: Choice, r: Result) => {
    const key = bestKey(choice.entry.id, r.level, r.mode);
    const old = progress.best[key];
    const better = r.counted && (!old || r.tally.score > old.score);
    const change: Partial<Progress> = { learned: true, slid: progress.slid || r.slid };
    if (better) {
      change.best = {
        ...progress.best,
        [key]: {
          schemaVersion: 1, id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, at: new Date().toISOString(), song: choice.entry.id, level: r.level, mode: r.mode,
          score: r.tally.score, accuracy: Math.max(r.accuracy, old?.accuracy ?? 0), stars: Math.max(r.stars, old?.stars ?? 0), combo: Math.max(r.tally.best, old?.combo ?? 0),
        },
      };
    }
    save(change);
    return better && !!old;
  };

  const begin = (choice: Choice) => {
    save({ last: choice.entry.id });
    setOpen(null);
    setPlaying(choice);
  };
  const next = () => {
    const from = list.length ? list : SONGS;
    const entry = from[(from.findIndex((s) => s.id === playing!.entry.id) + 1) % from.length];
    setPlaying(null);
    setOpen(entry);
  };

  return (
    <section className="tiles" aria-label="Tiles">
      <button className="hero" onClick={() => setOpen(hero)}>
        <Art shape={hero.shape} />
        <span>
          <small>{progress.last ? "Play again" : "Start here"}</small>
          <strong>{hero.title}</strong>
          <span>{by(hero)}</span>
        </span>
        <i className="go" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24"><path d="M8 5.200v13.600L19 12z" fill="currentColor" /></svg></i>
      </button>

      <div className="find">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${SONGS.length} songs`} aria-label="Search songs" enterKeyHint="search" />
        <button className="button square" onClick={() => setSettings(true)} aria-label="Tiles settings">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.500" /><circle cx="8" cy="17" r="2.500" /></svg>
        </button>
      </div>
      <div className="chips" role="group" aria-label="Kinds of song">
        {[null, ...CATEGORIES, "Loved"].map((c) => (
          <button key={c ?? "All"} className="button" aria-pressed={category === c} onClick={() => setCategory(c)}>{c ?? "All"}</button>
        ))}
      </div>

      <ul className="songs">
        {list.map((s) => (
          <li key={s.id}>
            <button className="song" onClick={() => setOpen(s)}>
              <Art shape={s.shape} />
              <span>
                <strong>{s.title}</strong>
                <span>{by(s)}</span>
              </span>
              <Stars n={starsOf(s.id)} />
            </button>
            <Heart on={progress.loved.includes(s.id)} title={s.title} onClick={() => love(s.id)} />
          </li>
        ))}
        {!list.length && (
          <li className="none">
            {category === "Loved" && !query ? "Tap the heart beside a song to keep it here." : `No song matches “${query}”.`}
            {query && <button className="link" onClick={() => { setQuery(""); setCategory(null); }}>Show all songs</button>}
          </li>
        )}
      </ul>

      {open && <Setup key={open.id} entry={open} settings={progress.settings} best={progress.best} set={set} onPlay={begin} onClose={() => setOpen(null)} />}
      {settings && <TileSettings laptop={laptop} settings={progress.settings} set={set} onClose={() => setSettings(false)} />}
      {playing && (
        <Play
          choice={playing} settings={progress.settings} room={room} laptop={laptop} teaching={!progress.learned} slid={progress.slid}
          onResult={(r) => finish(playing, r)} onNext={next} onClose={() => setPlaying(null)}
        />
      )}
    </section>
  );
}

/** Fetched ahead of time, so the first song starts at once and works offline. */
export { keepSome } from "@/lib/tiles/library";
