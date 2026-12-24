/**
 * Builds the song library from the source files.
 *   node --experimental-strip-types scripts/songs/import.ts
 * Downloads are kept in .songs-cache, so a second run needs no network.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { makeChart, stats } from "../../lib/tiles/chart.ts";
import { checkSong, timer, type Notes, type Rights, type Song } from "../../lib/tiles/song.ts";
import { LIBRARY, type Pick } from "./library.ts";
import { readMidi, type Midi, type RawNote } from "./midi.ts";

const CACHE = ".songs-cache";
const OUT = "public/songs";
const HYMNAL = "OpenHymnal2026.11";
const CHECKED = "2026-12-24";
/** Nigeria, the EU and the UK protect music until 70 years after the composer's death. */
const FREE_IF_DIED_BY = new Date(CHECKED).getFullYear() - 71;
const SHORTEST = 60;
const LONGEST = 115;

mkdirSync(CACHE, { recursive: true });
function fetchTo(url: string, name: string) {
  const path = `${CACHE}/${name}`;
  if (!existsSync(path)) execFileSync("curl", ["-sfL", "-m", "60", "--retry", "2", "-o", path, url]);
  return path;
}
const strip = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const slug = (s: string) => s.normalize("NFD").replace(/[^\w\s-]/g, "").toLowerCase().trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-");

/** Throws if anyone who shaped the music died too recently, or is alive. */
function mustBeFree(people: string) {
  for (const [, , died] of people.matchAll(/(\d{4})\??\s*[-–]\s*(\d{4})?/g)) {
    if (!died || Number(died) > FREE_IF_DIED_BY) throw new Error(`still protected: ${people.trim()}`);
  }
}

type Source = { title: string; composer: string; rights: Rights; midi: Midi; voices: "hymn" | "song" | "piano" };

let hymns: Map<number, { abc: string; people: string; mid: string }> | null = null;
function fromHymnal(id: number): Source {
  if (!hymns) {
    const abc = readFileSync(fetchTo(`https://openhymnal.org/${HYMNAL}.abc`, "hymnal.abc"), "latin1");
    const zip = fetchTo(`https://openhymnal.org/${HYMNAL}-midi.zip`, "hymnal.zip");
    if (!existsSync(`${CACHE}/hymnal`)) execFileSync("unzip", ["-qo", zip, "-d", `${CACHE}/hymnal`]);
    const mids = new Map(readdirSync(`${CACHE}/hymnal`).map((f) => [parseInt(f, 10), f]));
    // Each hymn's people are named above its number, at the end of the one before.
    const parts = abc.split(/^X:/m);
    hymns = new Map(
      parts.slice(1).map((t, i) => {
        const people = parts[i].slice(parts[i].lastIndexOf("%OHSCRIP"));
        // A few carry no number of their own, only the one in the page heading.
        const n = Number(/^%%header "\D*(\d+)\D*"/.exec(parts[i].slice(parts[i].lastIndexOf("%%header")))?.[1] ?? parseInt(t, 10));
        return [n, { abc: t, people, mid: mids.get(n) ?? "" }];
      }),
    );
  }
  const h = hymns.get(id);
  if (!h?.mid) throw new Error("no such hymn");
  const field = (re: RegExp, from = h.abc) => [...from.matchAll(re)].map((m) => m[1].trim()).join(" ");
  const notice = field(/^C: *(copyright.*)$/gim);
  if (!/^copyright: *(words and music|music.*?)?,? *public domain/i.test(notice) || /setting:? *copyright/i.test(notice)) throw new Error(`not public domain: ${notice}`);
  const people = [field(/^%OHCOMPOSER (.*)$/gm, h.people), field(/^%OHARRANGER (.*)$/gm, h.people)];
  mustBeFree(people.join(" "));
  const named = people[0].split(";").map((p) => p.trim().replace(/^([^,(]+), ([^(]+?) *(\(.*)?$/, "$2 $1 $3").trim()).join(" and ");
  return {
    title: (/^T: *(.*)$/m.exec(h.abc)?.[1] ?? "").split(/ \(|  /)[0].trim(),
    composer: tidy(named),
    rights: {
      composition: "public-domain", licence: "PD", licenceUrl: null, sourceUrl: `https://openhymnal.org/${HYMNAL}.abc`,
      credit: `Open Hymnal Project, hymn ${id}`, changes: "Melody and harmony adapted for tiles", checkedOn: CHECKED,
    },
    midi: readMidi(readFileSync(`${CACHE}/hymnal/${h.mid}`)),
    voices: "hymn",
  };
}

const LICENCES: Record<string, [Rights["licence"], string | null]> = {
  "Public Domain": ["PD", null],
  "Creative Commons Attribution 2.5": ["CC BY 2.5", "https://creativecommons.org/licenses/by/2.5/"],
  "Creative Commons Attribution 3.0": ["CC BY 3.0", "https://creativecommons.org/licenses/by/3.0/"],
  "Creative Commons Attribution 4.0": ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"],
};
function fromMutopia(id: number): Source {
  const url = `https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=${id}`;
  const html = readFileSync(fetchTo(url, `mutopia-${id}.html`), "utf8");
  const text = strip(html);
  const mid = /href="([^"]+\.mid)"/.exec(html)?.[1];
  if (!mid) throw new Error("no single MIDI file");
  const terms = /Copyright: (.*?) Last updated/.exec(text)?.[1].trim() ?? "not stated";
  const licence = Object.keys(LICENCES).find((l) => l === terms);
  if (!licence) throw new Error(`licence not accepted: ${terms}`);
  const composer = /<title>.*, by (.*?)<\/title>/.exec(html)?.[1] ?? "Traditional";
  mustBeFree(composer);
  const arranger = /[Aa]rr\. [^|]{0,60}/.exec(text)?.[0] ?? "";
  mustBeFree(arranger);
  const by = /Maintainer: (.{2,80}?)(?: \S+ ?\(at\)| \S+@| https?:| Disclaimer| \()/.exec(text)?.[1].trim();
  const [code, link] = LICENCES[licence];
  if (code !== "PD" && !by) throw new Error("no name to credit");
  return {
    title: "", composer: composer.trim(),
    rights: {
      composition: "public-domain", licence: code, licenceUrl: link, sourceUrl: url,
      credit: `Mutopia Project${by ? `, typeset by ${by}` : ""}`, changes: "Shortened and adapted for tiles", checkedOn: CHECKED,
    },
    midi: readMidi(readFileSync(fetchTo(new URL(mid, url).href, `mutopia-${id}.mid`))),
    voices: /Instrument\(s\):.{0,30}Voice/.test(text) ? "song" : "piano",
  };
}

function tidy(name: string) {
  if (!name || /unknown|none/i.test(name)) return "Traditional";
  if (/^(English|French|German|Dutch|Welsh|Irish|American|African-American|Basque|Bohemian|Silesian|Hebrew|Latin)$/.test(name)) return `Traditional, ${name}`;
  return (name[0].toUpperCase() + name.slice(1)).replace(/(\d{4})-(\d{4})/g, "$1–$2");
}
const round = (x: number) => Math.round(x * 1000) / 1000;
const mean = (t: RawNote[]) => t.reduce((s, n) => s + n.pitch, 0) / t.length;

/** The tune: the highest line of its part. Notes tucked under one that is still sounding belong to the harmony. */
function split(midi: Midi, voices: Source["voices"]) {
  const tracks = midi.tracks.map((t) => [...t].sort((a, z) => a.beat - z.beat || z.pitch - a.pitch));
  const lead = voices === "piano" ? tracks.reduce((a, t) => (t.length >= tracks[0].length * 0.25 && mean(t) > mean(a) ? t : a)) : tracks[0];
  const melody: RawNote[][] = [];
  const rest: RawNote[] = tracks.filter((t) => t !== lead).flat();
  let top: RawNote | null = null;
  for (let i = 0; i < lead.length; ) {
    let j = i;
    while (j < lead.length && lead[j].beat === lead[i].beat) j++;
    const chord = lead.slice(i, j);
    i = j;
    if (top && top.beat + top.length > chord[0].beat + 0.02 && top.pitch > chord[0].pitch) rest.push(...chord);
    else {
      top = chord[0];
      melody.push(chord.slice(0, 3));
      rest.push(...chord.slice(3));
    }
  }
  return { melody, rest: rest.sort((a, z) => a.beat - z.beat || a.pitch - z.pitch) };
}

/** Where the tune rests but the piano plays on, the piano's top line becomes the tune. */
function fillRests(melody: RawNote[][], rest: RawNote[], seconds: (beat: number) => number) {
  for (let i = melody.length - 2; i >= 0; i--) {
    const from = melody[i][0].beat + melody[i][0].length;
    const to = melody[i + 1][0].beat;
    if (seconds(to) - seconds(from) < 1.6) continue;
    const found = new Map<number, RawNote>();
    for (const n of rest) {
      if (n.beat >= from - 0.01 && n.beat < to - 0.2 && n.pitch >= 55 && n.pitch > (found.get(n.beat)?.pitch ?? 0)) found.set(n.beat, n);
    }
    const line = [...found.values()].sort((a, z) => a.beat - z.beat);
    line.forEach((n) => rest.splice(rest.indexOf(n), 1));
    melody.splice(i + 1, 0, ...line.map((n) => [n]));
  }
}

/** Bar lines fall where long notes and low notes begin. Finds the pickup without being told. */
function firstBar(melody: RawNote[][], rest: RawNote[], beats: number) {
  let best = 0;
  let score = -1;
  for (let at = 0; at < beats; at += 0.5) {
    const on = (b: number) => Math.abs(((((b - at) % beats) + beats) % beats)) < 0.01;
    const s =
      melody.reduce((t, c) => t + (on(c[0].beat) ? Math.min(2, c[0].length) : 0), 0) +
      rest.reduce((t, n) => t + (on(n.beat) && n.pitch < 55 ? Math.min(2, n.length) * 0.5 : 0), 0);
    if (s > score * 1.02) [best, score] = [at, s];
  }
  return best;
}

/** A hymn repeats the same verse; find how long one is. */
function verseLength(melody: RawNote[][], from: number) {
  const m = melody.filter((c) => c[0].beat >= from);
  const key = (c: RawNote[], base: number) => `${(c[0].beat - base).toFixed(1)}:${c[0].pitch}`;
  for (let i = 12; i < m.length - 8; i++) {
    const n = Math.min(i, m.length - i, 40);
    let same = 0;
    for (let k = 0; k < n; k++) if (key(m[i + k], m[i][0].beat) === key(m[k], m[0][0].beat)) same++;
    if (same / n > 0.93 && m[i][0].beat - from > 12) return m[i][0].beat - m[0][0].beat;
  }
  return null;
}

function build(pick: Pick): Song {
  const src = pick.from === "hymnal" ? fromHymnal(pick.id) : fromMutopia(pick.id);
  const { midi } = src;
  // Only for scores that don't state a speed: their files play at a meaningless 60.
  if (pick.bpm) midi.tempo = [{ beat: 0, bpm: pick.bpm }];
  let { melody, rest } = split(midi, src.voices);
  let intro: RawNote[][] = [];
  const beats = Math.max(1, midi.meter[0]?.beats ?? 4);
  const seconds = timer(tempoMap(midi, 0));

  let start = melody[0][0].beat;
  let end = Infinity;
  if (src.voices === "hymn") {
    // The hymnal plays the closing line alone first: a ready-made introduction.
    const sung = rest[0].beat;
    if (sung > start + 2) {
      intro = melody.filter((c) => c[0].beat < sung);
      melody = melody.filter((c) => c[0].beat >= sung);
    }
    start = melody[0][0].beat;
    const verse = verseLength(melody, start);
    if (verse) {
      const one = seconds(start + verse) - seconds(start);
      end = start + verse * Math.max(1, Math.min(3, Math.round(75 / one)));
    }
  }
  fillRests(melody, rest, seconds);
  // Singers wait through long piano introductions; players shouldn't have to.
  const early = seconds(melody[0][0].beat) - 4;
  rest = rest.filter((n) => seconds(n.beat) >= early);

  const last = Math.min(end, melody.at(-1)![0].beat + melody.at(-1)![0].length);
  if (seconds(last) - seconds(start) > LONGEST) {
    // End on the longest note, or before the longest rest, that arrives in good time.
    let best = -1;
    melody.forEach((c, i) => {
      const t = seconds(c[0].beat) - seconds(start);
      if (t < SHORTEST || t > LONGEST) return;
      const gap = Math.min(4, (melody[i + 1]?.[0].beat ?? c[0].beat + 4) - c[0].beat) + (t / LONGEST) * 0.4;
      if (gap > best) [best, end] = [gap, (melody[i + 1]?.[0].beat ?? Infinity) - 0.01];
    });
  }
  melody = melody.filter((c) => c[0].beat < end - 0.01);
  rest = rest.filter((n) => n.beat < end - 0.01);
  // Nothing rings on past the end.
  for (const n of [...melody.flat(), ...rest]) n.length = Math.min(n.length, Math.max(0.25, end - n.beat));

  {
    // A single verse, or a very short dance, is played twice.
    const stop = Math.max(...melody.flat().map((n) => n.beat + n.length));
    if (seconds(stop) - seconds(start) < 45) {
      const again = (n: RawNote) => ({ ...n, beat: n.beat + Math.ceil((stop - start) * 2) / 2 });
      melody = [...melody, ...melody.map((c) => c.map(again))];
      rest = [...rest, ...rest.map(again)].sort((a, z) => a.beat - z.beat);
    }
  }

  const lead = Math.min(intro[0]?.[0].beat ?? Infinity, melody[0][0].beat, rest[0]?.beat ?? Infinity);
  const bar = firstBar(melody, rest, beats);
  // The song starts at beat 0; the tune comes in no earlier than beat 2.
  let shift = Math.max(0, 2 - (melody[0][0].beat - lead)) - lead;
  shift = Math.ceil(shift * 2) / 2;
  const put = (c: RawNote[]): Notes => [round(c[0].beat + shift), round(Math.max(...c.map((n) => n.length))), ...new Set(c.map((n) => n.pitch))] as Notes;

  // Backing notes that start and stop together are kept as one chord.
  const chords = new Map<string, RawNote[]>();
  for (const n of rest) {
    const k = `${n.beat}:${round(n.length)}`;
    chords.set(k, [...(chords.get(k) ?? []), n]);
  }
  const id = slug(pick.title ?? src.title);
  if (process.env.VERBOSE) console.log(id, "bpm", tempoMap(midi, shift, last).map((t) => Math.round(t.bpm)).slice(0, 5).join(","), "beats", beats, "first", bar, "intro", intro.length, "tracks", midi.tracks.length, "notes", melody.length);
  return checkSong({
    schemaVersion: 1, id, title: pick.title ?? src.title, composer: pick.composer ?? src.composer, rights: src.rights,
    tempoMap: tempoMap(midi, shift, last), meter: { beats: round(beats), first: round((((bar + shift) % beats) + beats) % beats) },
    recommendedPreset: `core:${pick.tone ?? "grand"}`,
    intro: intro.map(put), melody: melody.map(put), backing: [...chords.values()].map(put),
  });
}

function tempoMap(midi: Midi, shift: number, last = Infinity): Song["tempoMap"] {
  const out: Song["tempoMap"] = [];
  for (const { beat, bpm } of midi.tempo.length ? midi.tempo : [{ beat: 0, bpm: 100 }]) {
    if (beat > last) break;
    const at = beat === 0 ? 0 : round(Math.max(0, beat + shift));
    if (out.at(-1)?.beat === at) out.pop();
    if (out.at(-1)?.bpm.toFixed(1) !== bpm.toFixed(1)) out.push({ beat: at, bpm: round(bpm) });
  }
  if (out[0].beat > 0) out.unshift({ beat: 0, bpm: out[0].bpm });
  return out;
}

/** Sixteen steps of the tune's shape, drawn as the song's picture. */
function shape(song: Song) {
  const tops = song.melody.slice(0, 24).map((n) => n[2]);
  const lo = Math.min(...tops);
  const span = Math.max(1, Math.max(...tops) - lo);
  return tops.map((p) => Math.round(((p - lo) / span) * 9)).join("");
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const index: object[] = [];
const seen = new Set<string>();
const failed: string[] = [];
let bytes = 0;
for (const pick of LIBRARY) {
  try {
    const song = build(pick);
    if (seen.has(song.id)) throw new Error(`second song called ${song.id}`);
    const levels = (["easy", "normal", "hard", "expert"] as const).map((l) => stats(makeChart(song, l)));
    seen.add(song.id);
    const json = JSON.stringify(song);
    const file = `${song.id}.${createHash("sha256").update(json).digest("hex").slice(0, 8)}.json`;
    writeFileSync(`${OUT}/${file}`, json);
    bytes += json.length;
    index.push({
      id: song.id, title: song.title, composer: song.composer, category: pick.category, file, seconds: Math.round(levels[0].seconds),
      pace: levels.map((l) => Math.round(l.perSecond * 10) / 10), shape: shape(song),
      credit: song.rights.credit, licence: song.rights.licence, licenceUrl: song.rights.licenceUrl, source: song.rights.sourceUrl,
    });
  } catch (e) {
    failed.push(`${pick.from} ${pick.id} ${pick.title ?? ""}: ${(e as Error).message}`);
  }
}
writeFileSync("lib/tiles/catalogue.json", `[\n${index.map((x) => JSON.stringify(x)).join(",\n")}\n]\n`);
console.log(`${index.length} songs, ${Math.round(bytes / 1024)} KB`);
if (failed.length) console.log(`\nLeft out:\n${failed.join("\n")}`);
