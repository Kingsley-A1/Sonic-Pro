/** A few seconds of a song, so people can hear what they are choosing. */
import type { PianoEngine } from "../engine.ts";
import { timer, type Song } from "./song.ts";

export function preview({ ctx, engine }: { ctx: AudioContext; engine: PianoEngine }, song: Song, seconds = 14) {
  const at = timer(song.tempoMap);
  const from = at(song.melody[0][0]);
  const t0 = ctx.currentTime + 0.1;
  const cues = [...song.melody.map((n) => ({ n, v: 0.55 })), ...song.backing.map((n) => ({ n, v: 0.3 }))]
    .map(({ n: [beat, length, ...pitches], v }) => ({ at: at(beat) - from, length: at(beat + length) - at(beat), pitches, v }))
    .filter((c) => c.at >= -0.01 && c.at < seconds)
    .sort((a, z) => a.at - z.at);
  let i = 0;
  const feed = () => {
    const now = ctx.currentTime - t0;
    for (; i < cues.length && cues[i].at < now + 0.3; i++) {
      const c = cues[i];
      const when = Math.max(ctx.currentTime, t0 + c.at);
      const soft = Math.min(1, Math.max(0.35, (seconds - c.at) / 3)); // dies away rather than stopping
      for (const p of c.pitches) engine.noteOn(p, c.v * soft, when, when + Math.max(0.1, c.length));
    }
    if (i === cues.length) clearInterval(id);
  };
  const id = setInterval(feed, 60);
  feed();
  return () => {
    clearInterval(id);
    engine.allOff();
  };
}
