import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_TIPS, nextTip, type Did } from "../lib/coach.ts";
import { brightness } from "../lib/engine.ts";
import { encodeWav } from "../lib/recorder.ts";
import { MAX_LINK_NOTES, Tape, decodeTune, encodeTune, type Note } from "../lib/tape.ts";

test("a tune survives the trip through a link", () => {
  const notes: Note[] = Array.from({ length: MAX_LINK_NOTES }, (_, i) => ({ at: i * 0.21, midi: 21 + (i % 88), velocity: 0.6, length: 0.4 + (i % 9) }));
  const text = encodeTune({ tone: "strings", notes });
  assert.match(text, /^[\w-]+$/);
  assert.ok(text.length < 4000, `${text.length}`);
  const back = decodeTune(text)!;
  assert.equal(back.tone, "strings");
  back.notes.forEach((n, i) => {
    assert.equal(n.midi, notes[i].midi);
    assert.ok(Math.abs(n.at - notes[i].at) < 0.011 && Math.abs(n.length - notes[i].length) < 0.011);
  });
});

test("damaged or hostile links are refused quietly", () => {
  const good = encodeTune({ tone: "grand", notes: [{ at: 0, midi: 60, velocity: 0.5, length: 1 }] });
  for (const bad of ["", "%%%", "AQ", good.slice(0, -2), "Ag" + good.slice(2), "A".repeat(9000), btoa("\x01\x63"), btoa("\x01\x00\x00\xff\x10\x10")]) {
    assert.equal(decodeTune(bad), null, bad.slice(0, 20));
  }
});

test("the pedal lengthens notes on tape", () => {
  const t = new Tape(10);
  t.setPedal(true, 10);
  t.noteOn(60, 0.5, 10.1);
  t.noteOff(60, 10.2);
  t.setPedal(false, 12);
  const [n] = t.finish(13);
  assert.ok(Math.abs(n.length - 1.9) < 1e-9);
});

test("silence before the first note is trimmed", () => {
  const t = new Tape(0);
  t.noteOn(60, 0.5, 8);
  assert.ok(Math.abs(t.finish(9)[0].at - 0.1) < 1e-9);
});

test("tips come one at a time, only when ready, and never repeat", () => {
  assert.equal(nextTip(new Set(), 0)?.id, "play");
  assert.equal(nextTip(new Set<Did>(["play"]), 1), null);
  assert.equal(nextTip(new Set<Did>(["play"]), 3)?.id, "loud");
  assert.equal(nextTip(new Set<Did>(["play", "loud", "slide", "song"]), 30)?.id, "tone");
  assert.equal(nextTip(new Set(ALL_TIPS), 999), null);
});

test("softer strikes get a duller filter, and matching ones none", () => {
  assert.equal(brightness(261, 0), null);
  assert.ok(brightness(261, 0.4)! < brightness(261, 0.1)!);
  assert.ok(brightness(4000, 0.5)! >= 8000);
});

test("WAV files have a correct header", () => {
  const v = new DataView(encodeWav([new Float32Array(10), new Float32Array(10)], 44100));
  assert.equal(v.byteLength, 84);
  assert.equal(v.getUint32(40, true), 40);
  assert.equal(v.getUint16(22, true), 2);
});
