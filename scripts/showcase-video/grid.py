# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""Example library showcase video compositor (DevLog-009-00).

The hero clip plays full frame; from --zoom-start s the frame zooms out (one scale about the fixed point of the
hero-tile-to-frame map, log scale, sine ease-in-out) until it lands on the 4x4 grid at --zoom-end s, then the grid holds
for --hold s. Every tile plays its 15 s loop in phase (frame f % N); the hero cell shows the hero clip until it ends (its
last frame held to --zoom-end), then its own tile loop. Clips are unpacked once to JPEG frames under <src>/frames/.

Usage (repo root):
  uv run scripts/showcase-video/grid.py [--src artifacts/showcase-video] [--grid artifacts/showcase-video/grid.txt]
      [--hero-clip artifacts/showcase-video/hero_geravand2025_v0.3.mp4] [--hero geravand2025-si-mrm-iq-tx]
      [--out artifacts/showcase-video/gdsjam_examples_grid.mp4] [--frames a:b --png DIR]
"""

from __future__ import annotations

import argparse
import math
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

W, H = 1920, 1080
BG = (0x38, 0x38, 0x38)  # neutral gap colour between tiles


def ease(t: float) -> float:
    t = min(1.0, max(0.0, t))
    return 0.5 - 0.5 * math.cos(math.pi * t)


def unpack(clip: Path, out: Path) -> int:
    """Unpack a clip to out/NNNN.jpg (from 0000) once; return the frame count."""
    done = out / "done.txt"
    if done.exists():
        return int(done.read_text())
    out.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(clip), "-q:v", "2", "-start_number", "0", str(out / "%04d.jpg")],
        check=True,
    )
    n = len(list(out.glob("*.jpg")))
    done.write_text(str(n))
    return n


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="artifacts/showcase-video")
    ap.add_argument("--grid", default="artifacts/showcase-video/grid.txt")
    ap.add_argument("--hero", default="geravand2025-si-mrm-iq-tx")
    ap.add_argument("--hero-clip", default="artifacts/showcase-video/hero_geravand2025_v0.3.mp4")
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--zoom-start", type=float, default=15.0)
    ap.add_argument("--zoom-end", type=float, default=30.0)
    ap.add_argument("--hold", type=float, default=8.0)
    ap.add_argument("--gap", type=float, default=4)
    ap.add_argument("--out", default="artifacts/showcase-video/gdsjam_examples_grid.mp4")
    ap.add_argument("--frames", default=None, help="a:b subset (check); writes PNGs to --png instead of a video")
    ap.add_argument("--png", default=None)
    a = ap.parse_args()

    src = Path(a.src)
    ids = [s.strip() for s in Path(a.grid).read_text().split() if s.strip()]
    if len(ids) != 16 or a.hero not in ids:
        print(f"need 16 ids incl. {a.hero}, have {len(ids)}", file=sys.stderr)
        return 2
    frames = src / "frames"
    n_tile = {i: unpack(src / "tiles" / f"{i}.mp4", frames / i) for i in ids}
    n_hero = unpack(Path(a.hero_clip), frames / "_hero")
    N = n_tile[a.hero]
    z0, z1 = round(a.zoom_start * a.fps), round(a.zoom_end * a.fps)
    out_n = z1 + round(a.hold * a.fps)

    g = a.gap
    th = (H - 5 * g) / 4
    tw = th * 16 / 9
    mx = (W - 4 * tw - 3 * g) / 2
    rects = {}
    for k, i in enumerate(ids):
        r, c = divmod(k, 4)
        rects[i] = (mx + c * (tw + g), g + r * (th + g), tw, th)
    hx, hy, _, _ = rects[a.hero]
    s0 = W / tw
    fx, fy = s0 * hx / (s0 - 1), s0 * hy / (s0 - 1)
    print(
        f"tiles {n_tile}\nhero clip {n_hero} frames; tile {tw:.1f}x{th:.1f} s0 {s0:.3f}; out {out_n} frames, "
        f"zoom {z0}-{z1 - 1}, hold {z1}-{out_n - 1}"
    )

    cache: dict[tuple[str, int], Image.Image] = {}

    def img(i: str, idx: int) -> Image.Image:
        key = (i, idx)
        if key not in cache:
            if len(cache) > 48:
                cache.clear()
            cache[key] = Image.open(frames / i / f"{idx:04d}.jpg").convert("RGB")
        return cache[key]

    def frame_of(i: str, f: int) -> Image.Image:
        if i == a.hero and f < z1:
            return img("_hero", min(f, n_hero - 1))
        return img(i, f % n_tile[i])

    def compose(f: int) -> Image.Image:
        if f < z0:
            return frame_of(a.hero, f)
        t = min(1.0, (f - z0) / max(1, z1 - 1 - z0))
        s = math.exp(math.log(s0) * (1 - ease(t)))
        canvas = Image.new("RGB", (W, H), BG)
        for i in ids:
            x, y, w, h = rects[i]
            X0, Y0 = fx + s * (x - fx), fy + s * (y - fy)
            X1, Y1 = X0 + s * w, Y0 + s * h
            ix0, iy0 = max(0, math.floor(X0)), max(0, math.floor(Y0))
            ix1, iy1 = min(W, math.ceil(X1)), min(H, math.ceil(Y1))
            if ix1 <= ix0 or iy1 <= iy0:
                continue
            im = frame_of(i, f)
            sw, sh = im.size
            box = (
                max(0.0, (ix0 - X0) / (X1 - X0) * sw),
                max(0.0, (iy0 - Y0) / (Y1 - Y0) * sh),
                min(float(sw), (ix1 - X0) / (X1 - X0) * sw),
                min(float(sh), (iy1 - Y0) / (Y1 - Y0) * sh),
            )
            canvas.paste(im.resize((ix1 - ix0, iy1 - iy0), Image.Resampling.LANCZOS, box=box, reducing_gap=2.0), (ix0, iy0))
        return canvas

    if a.frames:
        f0, f1 = (int(v) for v in a.frames.split(":"))
        out = Path(a.png or src / "check")
        out.mkdir(parents=True, exist_ok=True)
        for f in range(f0, min(f1, out_n)):
            compose(f).save(out / f"comp_{f:04d}.png")
        return 0

    cmd = [
        "ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(a.fps),
        "-i", "-", "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-r", str(a.fps),
        "-movflags", "+faststart", a.out,
    ]  # fmt: skip
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert p.stdin
    for f in range(out_n):
        p.stdin.write(np.asarray(compose(f), dtype=np.uint8).tobytes())
        if f % 100 == 0:
            print(f"frame {f}/{out_n}", flush=True)
    p.stdin.close()
    return p.wait()


if __name__ == "__main__":
    raise SystemExit(main())
