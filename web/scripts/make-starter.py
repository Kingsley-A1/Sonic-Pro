"""Build public/samples/v1/starter.mp3: eleven short, small notes in one file.

It is the first sound a visitor downloads, so the piano plays within seconds on
a poor connection. lib/loader.ts cuts it up; keep ROOTS and SLOT the same there.
Needs ffmpeg and numpy. Run from web/.
"""
import subprocess
import numpy as np

ROOTS = [30, 39, 45, 51, 57, 63, 69, 75, 81, 90, 99]
SLOT, LEAD, LENGTH, FADE, RATE = 2.5, 0.05, 2.35, 0.9, 24000
DIR = "public/samples/v1"


def read(root):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f"{DIR}/{root}-2.mp3", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2)


out = np.zeros(int(SLOT * RATE * len(ROOTS)), np.float32)
n, fade = int(LENGTH * RATE), int(FADE * RATE)
for i, root in enumerate(ROOTS):
    stereo = read(root)
    start = int(np.argmax(np.abs(stereo).max(axis=1) > 0.02 * np.abs(stereo[:RATE]).max()))
    stereo = stereo[start:start + n]
    mono = stereo.mean(axis=1)
    # Mixing to mono cancels a little; put the loudness back so later notes match.
    half = RATE // 2
    mono = mono * np.sqrt((stereo[:half] ** 2).mean() / (mono[:half] ** 2).mean())
    mono[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
    at = int((i * SLOT + LEAD) * RATE)
    out[at:at + n] = mono
print("peak", abs(out).max())
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-b:a", "40k", "-map_metadata", "-1",
                f"{DIR}/starter.mp3"], input=out.tobytes(), check=True)
