/**
 * Remembers what was played as notes, not sound. A whole tune is then small
 * enough to travel inside a link, and plays back on the listener's own piano.
 */
import { TONES, type ToneId } from "./tones.ts";

/** Seconds from the start of the tune. */
export type Note = { at: number; midi: number; velocity: number; length: number };
export type Tune = { tone: ToneId; notes: Note[] };

/** Longer tunes make links that chat apps cut off. */
export const MAX_LINK_NOTES = 500;
const TICK = 0.01;
const VERSION = 1;

export class Tape {
  private open = new Map<number, Note>();
  private ringing: Note[] = [];
  private notes: Note[] = [];
  private pedal = false;
  private start: number;

  constructor(start: number, pedal = false) {
    this.start = start;
    this.pedal = pedal;
  }
  noteOn(midi: number, velocity: number, t: number) {
    this.noteOff(midi, t);
    const note = { at: Math.max(0, t - this.start), midi, velocity, length: 0 };
    this.open.set(midi, note);
    this.notes.push(note);
  }
  noteOff(midi: number, t: number) {
    const note = this.open.get(midi);
    if (!note) return;
    this.open.delete(midi);
    // With the pedal down the string keeps ringing, so the note lasts until the pedal lifts.
    if (this.pedal) this.ringing.push(note);
    else this.end(note, t);
  }
  setPedal(down: boolean, t: number) {
    this.pedal = down;
    if (!down) this.ringing.splice(0).forEach((n) => this.end(n, t));
  }
  private end(n: Note, t: number) {
    n.length = Math.max(0.05, t - this.start - n.at);
  }
  releaseAll(t: number) {
    [...this.open.keys()].forEach((m) => this.noteOff(m, t));
    this.ringing.splice(0).forEach((n) => this.end(n, t));
  }
  finish(t: number): Note[] {
    this.releaseAll(t);
    const notes = this.notes.sort((a, b) => a.at - b.at);
    const lead = Math.max(0, (notes[0]?.at ?? 0) - 0.1);
    return notes.map((n) => ({ ...n, at: n.at - lead }));
  }
}

export function encodeTune(tune: Tune): string {
  const bytes = [VERSION, TONES.findIndex((t) => t.id === tune.tone)];
  const number = (n: number) => {
    for (; n > 127; n = Math.floor(n / 128)) bytes.push((n % 128) + 128);
    bytes.push(n);
  };
  let last = 0;
  for (const n of tune.notes) {
    const at = Math.round(n.at / TICK);
    number(Math.max(0, at - last));
    last = Math.max(last, at);
    bytes.push(n.midi, Math.round(n.velocity * 127));
    number(Math.round(n.length / TICK));
  }
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Reads a tune from a link. Links can be cut short or edited, so anything odd gives null, never an error. */
export function decodeTune(text: string): Tune | null {
  try {
    if (text.length > 8000) return null;
    const bytes = Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    let i = 0;
    const byte = () => {
      if (i >= bytes.length) throw new Error("short");
      return bytes[i++];
    };
    const number = () => {
      let n = 0;
      for (let scale = 1, k = 0; k < 4; k++, scale *= 128) {
        const b = byte();
        n += (b & 127) * scale;
        if (b < 128) return n;
      }
      throw new Error("long");
    };
    if (byte() !== VERSION) return null;
    const tone = TONES[byte()]?.id;
    if (!tone) return null;
    const notes: Note[] = [];
    let at = 0;
    while (i < bytes.length) {
      at += number();
      const midi = byte();
      const velocity = byte() / 127;
      const length = number() * TICK;
      if (midi < 21 || midi > 108 || velocity > 1 || at * TICK > 600 || length > 60) return null;
      notes.push({ at: at * TICK, midi, velocity, length });
    }
    return notes.length && notes.length <= MAX_LINK_NOTES ? { tone, notes } : null;
  } catch {
    return null;
  }
}
