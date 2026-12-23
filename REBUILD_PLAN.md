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

## Is the 3D few-key mode possible?

Yes; it is built. Eight three.js keys that tilt and spring back, multi-touch, sliding between keys, two rows of four in portrait. It redraws only while something moves. In a song, one key lights up and waits; when it is played, the piano adds the left hand.

## Still to do, in order

1. **Test on real phones**, including a low-cost Android: touch-to-sound delay, memory, frame rate, first tap, iPhone silent switch. Nothing below matters if this fails.
2. **Pianist test.** Play the 88 keys through a MIDI keyboard on a computer. Ask what is still wrong before building more.
3. **Bring over what people use** from the live app: recording, offline install, sharing. Check usage before porting the synth, square, sine, flute and drum tones, microphone and themes.
4. **Switch over** (below).
5. **Then deepen:** strings that ring in sympathy with the pedal, half-pedalling, more songs, MIDI file import.

## Switching the live site

The Vercel project `sonicpro` serves the repository root as static files, so merging `web/` changes nothing for visitors. To switch, set its Root Directory to `web` and Framework to Next.js. Before that:

- `/sw.js` must exist in the new app and clear the old cache, or returning visitors stay stuck on the old version.
- Keep the manifest `id` so installed copies update instead of duplicating.
- Settle one name. The live app says "Sonic Piano" in the header and "KING SON♪C Pro" in the install, welcome and share text.
- Replace the icons: all eight sizes are the same 1024×1024 JPEG named `.png`, 530 KB each, and the service worker downloads all of them (4.2 MB).
