# Sonic Piano (Next.js)

A sampled grand piano with two keyboards: eight 3D keys and the full eighty-eight.
The live app is the static one in the repository root.

```bash
npm install
npm run dev        # http://localhost:3000
npm test && npm run typecheck && npm run build
```

| File | Job |
| --- | --- |
| `lib/engine.ts` | The piano: strike strengths, decay, dampers, pedal, room. No UI, no React. |
| `lib/tones.ts` | The six instruments made in the browser. Add one here. |
| `lib/loader.ts` | Downloads and decodes recordings, middle of the keyboard first. |
| `lib/instrument.ts` | The one live instrument. Every input goes through `press` / `release`; also runs the song guide. |
| `lib/scene.ts` | The eight 3D keys (three.js). Only draws and reports touches. |
| `lib/rooms.ts` | Lighting for each room. Its page colours are in `app/globals.css`. |
| `lib/tape.ts` | Remembers notes played, and packs a tune into a link. |
| `lib/recorder.ts` | Records piano and voice to a file. |
| `lib/coach.ts` | The tips, and when each one appears. |
| `lib/app.ts`, `public/sw.js` | Installing and playing offline (production builds only). |
| `lib/songs.ts` | Songs as short text. Add one here; the tests check it fits the keys. |
| `components/` | Screen layout, the 88-key view, touch and computer-key input. |

Notes go straight from the touch handler to the audio engine. Don't route them through React state: a slow render would delay the sound.

`tools/prepare-samples.py` rebuilds `public/samples/v1`. If the files change, use a new folder (`v2`), because browsers cache them for a year.

Piano recordings: Salamander Grand Piano V3 by Alexander Holm, CC BY 3.0. See `public/samples/v1/CREDITS.txt`.
