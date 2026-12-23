# Sonic Piano (Next.js)

A sampled grand piano with two keyboards: eight 3D keys and the full eighty-eight.
The live static app in the repository root is untouched.

```bash
npm install
npm run dev        # http://localhost:3000
npm test && npm run typecheck && npm run build
```

| File | Job |
| --- | --- |
| `lib/engine.ts` | The piano: strike strengths, decay, dampers, pedal, room. No UI, no React. |
| `lib/loader.ts` | Downloads and decodes recordings, middle of the keyboard first. |
| `lib/instrument.ts` | The one live instrument. Every input goes through `press` / `release`; also runs the song guide. |
| `lib/scene.ts` | The eight 3D keys (three.js). Only draws and reports touches. |
| `lib/songs.ts` | Songs as short text. Add one here; the tests check it fits the keys. |
| `components/` | Screen layout, the 88-key view, touch and computer-key input. |

Notes go straight from the touch handler to the audio engine. Don't route them through React state: a slow render would delay the sound.

`tools/prepare-samples.py` rebuilds `public/samples/v1`. If the files change, use a new folder (`v2`), because browsers cache them for a year.

Piano recordings: Salamander Grand Piano V3 by Alexander Holm, CC BY 3.0. See `public/samples/v1/CREDITS.txt`.
