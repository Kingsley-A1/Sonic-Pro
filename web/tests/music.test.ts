import assert from "node:assert/strict";
import { test } from "node:test";
import { levelAt, smoothLevels } from "../lib/engine.ts";
import { REACH, baseFor, eightLetters, fullLetters } from "../lib/letters.ts";
import { loadOrder } from "../lib/loader.ts";
import { chordOn, eightNotes } from "../lib/music.ts";
import { SONGS, parseNote } from "../lib/songs.ts";

test("note names map to MIDI numbers", () => {
  assert.equal(parseNote("A4"), 69);
  assert.equal(parseNote("C4"), 60);
  assert.equal(parseNote("F#4"), 66);
  assert.throws(() => parseNote("H4"));
});

test("eight-key songs only ask for keys that are on screen", () => {
  for (const song of SONGS.filter((s) => s.keys)) {
    assert.equal(song.keys!.length, 8, song.title);
    for (const s of song.steps) assert.ok(song.keys!.includes(s.note), `${song.title}: ${s.note}`);
  }
});

test("every song stays on an 88-key piano and has whole bars", () => {
  const perBar: Record<string, number> = { ode: 4, grace: 3, twinkle: 4 };
  for (const song of SONGS) {
    for (const s of song.steps) for (const n of [s.note, ...(s.left ?? []).map((l) => l[0])]) assert.ok(n >= 21 && n <= 108);
  }
  const beats = (id: string) => SONGS.find((s) => s.id === id)!.steps.reduce((a, s) => a + s.beats, 0);
  assert.equal((beats("ode") - 3 + 2) % perBar.ode, 0);
  assert.equal((beats("twinkle") - 3 + 2) % perBar.twinkle, 0);
});

test("scales and chords stay in key", () => {
  assert.deepEqual(eightNotes(60, "Major"), [60, 62, 64, 65, 67, 69, 71, 72]);
  assert.deepEqual(eightNotes(60, "Pentatonic"), [60, 62, 64, 67, 69, 72, 74, 76]);
  assert.deepEqual(chordOn(62, 60, "Major"), [50, 62, 65, 69]); // D minor
  assert.deepEqual(chordOn(71, 60, "Major"), [59, 71, 74, 77]); // B diminished
  assert.deepEqual(chordOn(57, 57, "Minor"), [45, 57, 60, 64]); // A minor
});

test("harder strikes are always louder", () => {
  const levels = [-28, -22, -19, -14];
  let last = -Infinity;
  for (let v = 0.05; v <= 1; v += 0.05) {
    const l = levelAt(levels, v);
    assert.ok(l > last || v > 0.95);
    last = l;
  }
});

test("smoothing evens out a note that sticks out", () => {
  const out = smoothLevels([[-20], [-20], [-30], [-20], [-20]]);
  assert.ok(Math.abs(out[2][0] + 20) < 3);
});

test("the middle of the keyboard loads first", () => {
  const first = loadOrder([21, 60, 63, 66, 108], [1, 3]).slice(0, 3);
  assert.ok(first.every((j) => j.layer === 1 && j.root >= 60 && j.root <= 66));
});

test("computer letters sit where piano keys would", () => {
  const l = fullLetters(60);
  assert.equal(l.label(60), "A");
  assert.equal(l.label(61), "W");
  assert.equal(l.label(69), "H");
  assert.equal(l.notes.get("Semicolon"), 76);
  assert.equal(eightLetters([60, 62, 64, 65, 67, 69, 71, 72]).notes.get("Digit8"), 72);
  assert.ok(Math.max(...fullLetters(96).notes.values()) <= 108);
});

test("every note of every song can be played from the letters", () => {
  for (const song of SONGS) {
    const tune = song.steps.map((s) => s.note);
    let base = 60;
    for (const note of tune) {
      base = baseFor(note, tune, base);
      assert.ok(note >= base && note <= base + REACH, song.title);
    }
  }
});
