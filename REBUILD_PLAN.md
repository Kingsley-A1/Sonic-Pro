# Sonic Piano rebuild plan

Reviewed 23 December 2026. Replaces `Piano_Audio_Sample_plan.md` (January 2026).

## Why the pianist said it doesn't sound like a piano

The "Piano" tone in the live app is one triangle-wave oscillator. Measured on both engines:

| | Live app | Rebuild (`web/`) |
| --- | --- | --- |
| Held middle C at 0.2 s, 1 s, 2 s, 4 s, 6 s | −19.9 dB every time; never fades | −25, −40, −49, −54, −59 dB |
| Soft strike against hard strike | Identical | 13.5 dB louder |
| Brightness, soft to hard (spectral centroid) | 449 Hz always | 697 → 1,314 Hz |
| Pedal, damper noise, undamped top strings | None | All three |

## Review of the January plan

**Keep:** real Salamander recordings, loading the middle octaves first, public-domain songs, Listen and Play Along.

**Change:**

| January plan | Now | Reason |
| --- | --- | --- |
| No mention of Next.js | Next.js app in `web/` | The plan assumed the vanilla app plus npm packages, which has no build step to use them. |
| Tone.js Sampler | Own engine, about 270 lines | The Sampler plays one recording per note at any strength. Strike strength is the thing the pianist missed. |
| Velocity from "touch pressure" | Where the finger lands on the key | Phones don't report usable pressure in the browser. MIDI keyboards give true velocity. |
| Memory not considered | Lower decode rates, two download sizes | All four strengths take 206 MB decoded; the phone set takes 104 MB. |
| Play Along last, as a future extra | Built first | It is what lets a non-player make music in the first minute. |
| Scoring | Dropped for now | The guide waits for you instead. Add scoring only if players ask. |
| Blocks portrait phones | Portrait works | Most people hold a phone upright. |
| CDN at $5–15 a month | Files served with the app, cached for a year | 5 MB per phone, once. Revisit if traffic grows. |

## What is built

| Feature | How it works | Why this way |
| --- | --- | --- |
| Eight 3D keys | Light rises between the keys and ripples out from each strike; four rooms (Starlight, Walnut, Emerald, Daylight) | Replaces the old colour dots. Draws only while something moves, and lowers its own resolution on slow phones. |
| Eight tones | Grand and Felt from recordings; Electric, Organ, Strings, Flute, Synth, Log drum made in the browser | The old Synth, Square and Sine were raw test waves. Square and Sine are gone; Drum became a pitched log drum. |
| Tips for new players | One line above the keys. A tip appears only when the player is ready, and never for something they already did | Replaces the dark overlay. Nothing is covered or blocked. |
| Recording | Up to 3 minutes. AAC where the browser supports it, otherwise WAV | Both open on any phone. |
| Voice | An option when recording. The microphone is open only then and goes only to the file | Played through the speaker it would howl. |
| Send a tune | The notes are packed into the link itself; it plays on the listener's own piano | No server, account or upload. Up to 500 notes. |
| Offline | Page, code and sounds are kept after the first full load | |
| Bad networks | Keys are drawn by the page, a small starter sound comes first, stalled downloads resume | Before this, keys took 52 seconds to appear on 2G. See `web/README.md`. |
| Install | Offered in the Share tab, never as a pop-up | |

## Still to do, in order

1. **Test on real phones**, including a low-cost Android and an iPhone: touch-to-sound delay, frame rate, memory, first tap, silent switch, microphone, installing. Everything so far was tested in desktop Chromium with phone emulation.
2. **Pianist test** on the 88 keys through a MIDI keyboard.
3. **Switch over** (below).
4. **Then:** more songs, half-pedalling, MIDI file import. Let what people actually play decide.

## Switching the live site

The Vercel project `sonicpro` serves the repository root as static files, so merging `web/` changes nothing for visitors. To switch, set its Root Directory to `web` and Framework to Next.js, and set `NEXT_PUBLIC_SITE_URL` if the address changes.

Already handled for people who have the old app: `/sw.js` clears the old copy and reloads them once, `/index.html` redirects to `/`, and the manifest `id` is unchanged so their installed app updates instead of duplicating. That `id` still contains the old name; users never see it.

The launch fliers in `launch-fliers/` still show the old name in the artwork.
