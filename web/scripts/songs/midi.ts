/** Just enough of a MIDI reader: notes per track, tempo and metre, in beats. */
export type RawNote = { beat: number; length: number; pitch: number };
export type Midi = { tracks: RawNote[][]; tempo: { beat: number; bpm: number }[]; meter: { beat: number; beats: number }[] };

export function readMidi(b: Buffer): Midi {
  if (b.toString("latin1", 0, 4) !== "MThd") throw new Error("not a MIDI file");
  const division = b.readUInt16BE(12);
  const tracks: RawNote[][] = [];
  const tempo: Midi["tempo"] = [];
  const meter: Midi["meter"] = [];
  let p = 8 + b.readUInt32BE(4);
  while (p + 8 <= b.length) {
    const kind = b.toString("latin1", p, p + 4);
    const end = p + 8 + b.readUInt32BE(p + 4);
    let q = p + 8;
    p = end;
    if (kind !== "MTrk") continue;
    const varint = () => {
      let v = 0;
      for (;;) {
        const c = b[q++];
        v = (v << 7) | (c & 127);
        if (c < 128) return v;
      }
    };
    const notes: RawNote[] = [];
    const open = new Map<number, RawNote[]>();
    let tick = 0;
    let status = 0;
    while (q < end) {
      tick += varint();
      // ABC files start every note one tick late.
      const beat = Math.round((tick / division) * 96) / 96;
      if (b[q] & 128) status = b[q++];
      if (status === 0xff) {
        const type = b[q++];
        const size = varint();
        if (type === 0x51) tempo.push({ beat, bpm: 60_000_000 / b.readUIntBE(q, 3) });
        if (type === 0x58) meter.push({ beat, beats: (b[q] * 4) / 2 ** b[q + 1] });
        q += size;
      } else if (status === 0xf0 || status === 0xf7) q += varint();
      else {
        const type = status >> 4;
        const drum = (status & 15) === 9;
        const pitch = b[q++];
        const velocity = type === 12 || type === 13 ? 0 : b[q++];
        if (drum || (type !== 8 && type !== 9)) continue;
        if (type === 9 && velocity) {
          const n = { beat, length: 0, pitch };
          notes.push(n);
          open.set(pitch, [...(open.get(pitch) ?? []), n]);
        } else {
          const n = open.get(pitch)?.shift();
          if (n) n.length = beat - n.beat;
        }
      }
    }
    if (notes.length) tracks.push(notes.filter((n) => n.length > 0));
  }
  tempo.sort((a, z) => a.beat - z.beat);
  meter.sort((a, z) => a.beat - z.beat);
  return { tracks: tracks.filter((t) => t.length), tempo, meter };
}
