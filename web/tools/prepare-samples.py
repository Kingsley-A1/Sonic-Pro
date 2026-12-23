"""Turn the Salamander Grand Piano OGGs into small, phone-ready MP3s.

Usage: python3 tools/prepare-samples.py <source-dir> public/samples/v1/v1

<source-dir> holds the unpacked npm packages @audio-samples/piano-velocity{3,7,11,15}
and @audio-samples/piano-release. Loudness is NOT normalised: the level
difference between strikes is what makes the instrument feel dynamic.
Writes manifest.json with the measured attack level (dBFS) of every sample.
"""
import json, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np

SR = 48000
LAYERS = [3, 7, 11, 15]
STEP = {"C": 0, "D#": 3, "F#": 6, "A": 9}
src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)


def seconds(midi):
    """Low strings ring much longer than high ones; keep the natural decay."""
    return float(np.interp(midi, [21, 48, 72, 96, 108], [12, 10, 7, 3, 2]))


def decode(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "2",
                          "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).copy()


def encode(pcm, path, kbps):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", "-",
                    "-c:a", "libmp3lame", "-b:a", f"{kbps}k", "-map_metadata", "-1", path],
                   input=pcm.astype(np.float32).tobytes(), check=True)


def trim(pcm, secs):
    mono = np.abs(pcm).max(1)
    onset = int(np.argmax(mono > mono.max() * 0.02))
    pcm = pcm[max(0, onset - int(0.002 * SR)):][: int(secs * SR)]
    n = min(len(pcm), int(secs * SR * 0.3))
    pcm[-n:] *= (np.cos(np.linspace(0, np.pi, n)) * 0.5 + 0.5)[:, None]
    return pcm


def note(job):
    layer, path = job
    name, octave = re.match(r"([A-G]#?)(\d)v", path.name).groups()
    midi = 12 * (int(octave) + 1) + STEP[name]
    pcm = trim(decode(path), seconds(midi))
    encode(pcm, out / f"{midi}-{layer}.mp3", 96)
    attack = pcm[: int(0.4 * SR)]
    return midi, layer, round(float(10 * np.log10((attack ** 2).mean())), 1)


def release(path):
    n = int(re.search(r"rel(\d+)", path.name).group(1))
    encode(trim(decode(path), 0.35), out / f"r{n + 20}.mp3", 64)


jobs = [(i, p) for i, v in enumerate(LAYERS) for p in sorted((src / f"piano-velocity{v}/audio").glob("*.ogg"))]
levels = {}
with ThreadPoolExecutor(4) as pool:
    for midi, layer, db in pool.map(note, jobs):
        levels.setdefault(midi, [0] * len(LAYERS))[layer] = db
    # one key-release (damper/hammer) noise every third key is plenty
    rel = [p for p in (src / "piano-release/audio").glob("*.ogg") if int(re.search(r"\d+", p.stem).group()) % 3 == 1]
    list(pool.map(release, rel))
roots = sorted(levels)
(out / "manifest.json").write_text(json.dumps({"roots": roots, "levels": [levels[m] for m in roots]}, separators=(",", ":")))
print(len(jobs), "notes", len(rel), "releases")
