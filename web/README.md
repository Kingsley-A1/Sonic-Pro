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
| `lib/letters.ts` | Which computer key plays which note, and the letters shown on the keys. |
| `lib/songs.ts` | Songs as short text. Add one here; the tests check it fits the keys. |
| `components/useGlide.ts` | Moves the 88-key view smoothly. Draws straight to the page; don't put the moving position in React state. |
| `components/` | Screen layout, the 88-key view, touch and computer-key input. |

Notes go straight from the touch handler to the audio engine. Don't route them through React state: a slow render would delay the sound.

`tools/prepare-samples.py` rebuilds `public/samples/v1`. If the files change, use a new folder (`v2`), because browsers cache them for a year.

Piano recordings: Salamander Grand Piano V3 by Alexander Holm, CC BY 3.0. See `public/samples/v1/CREDITS.txt`.

## Speed on bad networks

The order things arrive in is deliberate:

1. The page, with flat keys already drawn in it.
2. The code. Keys can be played from here on. Until a recording arrives, the built-in electric piano answers, so a key is never silent.
3. `starter.mp3` (138 KB): eleven short notes covering the whole keyboard. Rebuild it with `scripts/make-starter.py`.
4. The 3D keys, which replace the flat ones.
5. The full recordings, middle of the keyboard first.

Downloads that stall for 12 seconds are dropped and retried, and retried at once when the network returns. How much to download is decided in `choosePlan` (`lib/loader.ts`): 2.7 MB on 2G or data saver, about 5.5 MB on most phones, 11 MB on computers and on Android phones with 8 GB of memory on Wi-Fi.

After the first visit the page opens from the phone itself. New versions download in the background and appear on the visit after that.

## Sound level

Many notes at once add up to more than a speaker can play. `engine.ts` measures how full the mix is and turns it down to fit (`easeOff`), then rounds what is left (`shoulder`). Never connect a sound straight to `output`: cut-off peaks are heard as crackling. If a browser reports gaps in the sound while someone plays, `instrument.ts` uses a larger buffer on the next visit.

## Tiles

The third way to play. `components/tiles/` holds the screens and `lib/tiles/` the game, which never touches React while a song is playing.

- `chart.ts` turns a song into tiles for any level. `judge.ts` decides hits, lives and score. Both are plain functions of time, so a slow phone is judged exactly like a fast one.
- `clock.ts` is song time: the audio clock, smoothed. `game.ts` runs a round; `stage.ts` draws it on one canvas from pictures painted beforehand.
- `store.ts` keeps scores and settings on the device, behind an interface an account could later stand behind.
- `public/songs/` and `lib/tiles/catalogue.json` are built by `node --experimental-strip-types scripts/songs/import.ts` from the list in `scripts/songs/library.ts`. The importer refuses a score whose licence doesn't allow it, or whose composer or arranger died less than 70 years ago. Don't edit its output by hand.
- Each tile is as long as the wait for the next one, so together they fill the screen, and `chart.travel` sets the falling speed from the song's own pace. A tile can be hit anywhere on its body: `stage.tileAt` finds it and `judge.press` allows it `reach` seconds early or late.
- `clock.ts` carries the song on the page's clock and only steers it gently towards the audio clock, which moves in uneven steps on some phones. Never place tiles by `AudioContext.currentTime` directly.
- Slides are quick rising or falling runs in the tune, found by `chart.ts` and laid across neighbouring lanes. `judge.ts` follows the finger, or on a keyboard the keys pressed in turn.
- Players can change the lane keys in Settings. Keys are stored by place on the keyboard, with the label their own layout prints.
