/** A song is data: a melody the player performs and a backing the app plays. Never a recording. */
export type Notes = [beat: number, length: number, ...pitches: number[]];
export type Rights = {
  composition: "public-domain";
  licence: "PD" | "CC0" | "CC BY 2.5" | "CC BY 3.0" | "CC BY 4.0";
  licenceUrl: string | null;
  sourceUrl: string;
  credit: string;
  changes: string;
  checkedOn: string;
};
export type Song = {
  schemaVersion: 1;
  id: string;
  title: string;
  composer: string;
  rights: Rights;
  tempoMap: { beat: number; bpm: number }[];
  /** Beats in a bar, and where the first bar line falls. */
  meter: { beats: number; first: number };
  recommendedPreset: string;
  /** Played by the app before the player comes in. */
  intro: Notes[];
  /** What the player performs, top line first. Tiles for every level are made from this. */
  melody: Notes[];
  backing: Notes[];
};

/** Fails with a plain reason, so a bad file can never half-play. */
export function checkSong(x: unknown): Song {
  const s = x as Song;
  const bad = (why: string) => new Error(`${s?.id ?? "song"}: ${why}`);
  if (!s || s.schemaVersion !== 1) throw bad("unknown format");
  const { rights: r } = s;
  if (!r?.licence || !r.sourceUrl || !r.credit || !r.checkedOn || !r.composition) throw bad("missing rights");
  if (!/^(PD|CC0|CC BY [\d.]+)$/.test(r.licence)) throw bad(`licence not accepted: ${r.licence}`);
  if (r.licence.startsWith("CC BY") && !r.licenceUrl) throw bad("missing licence link");
  if (!s.tempoMap?.length || s.tempoMap[0].beat !== 0 || s.tempoMap.some((t) => !(t.bpm >= 10 && t.bpm <= 600))) throw bad("tempo out of range");
  if (!(s.meter?.beats > 0)) throw bad("missing metre");
  if (!(s.melody?.length >= 16)) throw bad("melody too short");
  for (const part of [s.intro, s.melody, s.backing]) {
    let last = 0;
    for (const [beat, length, ...pitches] of part) {
      if (!(beat >= last)) throw bad(`notes out of order at beat ${beat}`);
      if (!(length > 0)) throw bad(`empty note at beat ${beat}`);
      if (!pitches.length || pitches.some((p) => !(p >= 21 && p <= 108))) throw bad(`note off the keyboard at beat ${beat}`);
      last = beat;
    }
  }
  if (s.melody[0][0] < 2) throw bad("melody starts before beat 2");
  s.melody.forEach(([beat], i) => {
    if (i && beat <= s.melody[i - 1][0]) throw bad(`two melody notes at beat ${beat}`);
  });
  return s;
}

/** Beats to seconds, following every tempo change. */
export function timer(tempoMap: Song["tempoMap"]) {
  const marks: { beat: number; at: number; spb: number }[] = [];
  for (const { beat, bpm } of tempoMap) {
    const m = marks.at(-1);
    marks.push({ beat, at: m ? m.at + (beat - m.beat) * m.spb : 0, spb: 60 / bpm });
  }
  return (beat: number) => {
    let i = marks.length - 1;
    while (i > 0 && marks[i].beat > beat) i--;
    return marks[i].at + (beat - marks[i].beat) * marks[i].spb;
  };
}
