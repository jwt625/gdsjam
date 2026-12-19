# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""Example library showcase video v2 compositor (DevLog-009-00): hero, grid, two more full views, loop back to the hero.

A camera over the 4x4 grid canvas (screen = s * p + o) moves between key views: the full view of one cell, or the
whole grid. Cell-to-cell transitions are 1 s swoops: the view pans the whole time while zooming out to about a 2 x 2
cell view and back in, with no dwell. Only the closing move shows the whole grid: a slow zoom out about the fixed point
of the two views (log scale, sine ease-in-out), a hold, and a slow zoom back onto the hero. Clips play at
--speed (source frame = speed x output frame); every tile loops its 15 s clip with a per-cell phase offset so that the
full-view cells start their loop as the swoop onto them starts (they arrive mid-action) and leave one loop later.
The hero cell shows the hero clip, then its live tile loop from the first swoop on, through the closing zoom; the
video then cuts back to the hero clip (loop point; owner: the loop need not be frame-exact, motion comes first).

Usage (repo root):
  uv run scripts/showcase-video/sequence.py [--out artifacts/showcase-video/gdsjam_examples_grid_v2.mp4]
      [--frames a:b --png DIR]
"""

from __future__ import annotations

import argparse
import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image

W, H = 1920, 1080
BG = (0x38, 0x38, 0x38)
SRC = Path("artifacts/showcase-video")
HERO = "geravand2025-si-mrm-iq-tx"
HERO_CLIP = SRC / "hero_geravand2025_v0.5.mp4"
PIC2 = "jayatilleka2019-si-16x16-ring-switch"
PIC3 = "infinera-pic"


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
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--speed", type=float, default=1.5)
    ap.add_argument("--out", default=str(SRC / "gdsjam_examples_grid_v2.mp4"))
    ap.add_argument("--frames", default=None, help="a:b subset (check); writes PNGs to --png instead of a video")
    ap.add_argument("--png", default=None)
    a = ap.parse_args()
    fps, sp = a.fps, a.speed

    ids = [s.strip() for s in (SRC / "grid.txt").read_text().split() if s.strip()]
    assert len(ids) == 16 and {HERO, PIC2, PIC3} <= set(ids)
    frames = SRC / "frames"
    n_tile = {i: unpack(SRC / "tiles" / f"{i}.mp4", frames / i) for i in ids}
    n_hero = unpack(HERO_CLIP, frames / "_hero")
    N = n_tile[HERO]
    assert all(n == N for n in n_tile.values())

    # grid geometry (as v1)
    g = 4
    th = (H - 5 * g) / 4
    tw = th * 16 / 9
    mx = (W - 4 * tw - 3 * g) / 2
    rects = {}
    for k, i in enumerate(ids):
        r, c = divmod(k, 4)
        rects[i] = (mx + c * (tw + g), g + r * (th + g), tw, th)

    def full(i: str) -> tuple[float, float, float]:
        x, y, w, _ = rects[i]
        s = W / w
        return (s, -s * x, -s * y)

    GRID = (1.0, 0.0, 0.0)

    def src(f: int) -> int:
        return math.floor(sp * f + 0.5)

    def n_out(sec: float) -> int:
        return round(sec * fps)

    def n_src(loop_frames: int) -> int:
        return round(loop_frames / sp)

    # timeline: (start frame, frames, from view, to view); a hold has from == to
    segs: list[tuple[int, int, tuple, tuple, str]] = []
    t = 0

    def add(n: int, v0: tuple, v1: tuple, name: str) -> None:
        nonlocal t
        segs.append((t, n, v0, v1, name))
        t += n

    add(math.ceil(n_hero / sp), full(HERO), full(HERO), "hero")  # the whole hero clip in full view
    grid_land = t  # hero cell: clip until here, then its live tile loop
    pic2_start = t  # loop frame 0 of pic2 as the swoop onto it starts
    add(n_out(1), full(HERO), full(PIC2), "swoop hero-pic2")
    add(n_src(N) - n_out(1), full(PIC2), full(PIC2), "pic2")
    pic3_start = t
    add(n_out(1), full(PIC2), full(PIC3), "swoop pic2-pic3")
    add(n_src(N) - n_out(1), full(PIC3), full(PIC3), "pic3")
    add(n_out(5), full(PIC3), GRID, "zoom out 2")
    add(n_out(1.5), GRID, GRID, "grid hold 2")
    add(n_out(5), GRID, full(HERO), "zoom in hero")
    out_n = t

    # per-cell loop phase offsets: hero cell's tile at frame 0 when the grid lands; pic2, pic3 at their full views
    off = {i: 0 for i in ids}
    off[HERO] = -src(grid_land) % N
    off[PIC2] = -src(pic2_start) % N
    off[PIC3] = -src(pic3_start) % N
    for s0, n, _, _, name in segs:
        print(f"{name:14s} frames {s0:5d}-{s0 + n - 1:5d}  {s0 / fps:6.2f}-{(s0 + n) / fps:6.2f} s")
    print(f"total {out_n} frames {out_n / fps:.2f} s; offsets hero {off[HERO]} pic2 {off[PIC2]} pic3 {off[PIC3]}")

    cache: dict[tuple[str, int], Image.Image] = {}

    def img(i: str, idx: int) -> Image.Image:
        key = (i, idx)
        if key not in cache:
            if len(cache) > 64:
                cache.clear()
            cache[key] = Image.open(frames / i / f"{idx:04d}.jpg").convert("RGB")
        return cache[key]

    def frame_of(i: str, f: int) -> Image.Image:
        if i == HERO:
            if f < grid_land:
                return img("_hero", min(src(f), n_hero - 1))
        return img(i, (src(f) + off[i]) % N)

    S_APEX = W / (2 * tw + g)  # transition apex: about a 2 x 2 cell view, never the full grid

    def swoop(v0: tuple, v1: tuple, t: float) -> tuple[float, float, float]:
        """Cell-to-cell transition: pan the whole time while zooming out to the apex and back in, no dwell."""
        u = ease(t)
        la, lb = math.log(v0[0]), math.log(v1[0])
        ls = la + (lb - la) * u - math.sin(math.pi * u) * ((la + lb) / 2 - math.log(S_APEX))
        s = math.exp(ls)
        # view centres in canvas coordinates (screen = s * (p - c) + screen centre), panned linearly in u
        ca = ((W / 2 - v0[1]) / v0[0], (H / 2 - v0[2]) / v0[0])
        cb = ((W / 2 - v1[1]) / v1[0], (H / 2 - v1[2]) / v1[0])
        cx = ca[0] + (cb[0] - ca[0]) * u
        cy = ca[1] + (cb[1] - ca[1]) * u
        # keep the view inside the canvas
        hw, hh = W / (2 * s), H / (2 * s)
        cx = min(max(cx, hw), W - hw)
        cy = min(max(cy, hh), H - hh)
        if t >= 1.0:
            return v1
        return (s, W / 2 - s * cx, H / 2 - s * cy)

    def view(f: int) -> tuple[float, float, float]:
        for s0, n, v0, v1, name in segs:
            if s0 <= f < s0 + n:
                if v0 == v1:
                    return v0
                if name.startswith("swoop"):
                    return swoop(v0, v1, (f - s0) / max(1, n - 1))
                # zoom moves land on their target on the last frame; the closing one stops a frame short of it
                u = (f - s0 + 1) / n if name == "zoom in hero" else (f - s0) / max(1, n - 1)
                e = ease(u)
                sa, sb = v0[0], v1[0]
                s = math.exp(math.log(sa) + (math.log(sb) - math.log(sa)) * e)
                # fixed point F: sa F + oa = sb F + ob; screen = S_F + s (p - F)
                ox = oy = 0.0
                for ax in (1, 2):
                    F = (v1[ax] - v0[ax]) / (sa - sb)
                    SF = sa * F + v0[ax]
                    if ax == 1:
                        ox = SF - s * F
                    else:
                        oy = SF - s * F
                return (s, ox, oy)
        raise IndexError(f)

    def compose(f: int) -> Image.Image:
        s, ox, oy = view(f)
        for i in ids:
            if (s, ox, oy) == full(i):
                return frame_of(i, f)  # exact full view: the source frame itself, no resampling
        canvas = Image.new("RGB", (W, H), BG)
        for i in ids:
            x, y, w, h = rects[i]
            X0, Y0 = s * x + ox, s * y + oy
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
        out = Path(a.png or SRC / "check")
        out.mkdir(parents=True, exist_ok=True)
        for f in range(f0, min(f1, out_n)):
            compose(f).save(out / f"seq_{f:04d}.png")
        return 0

    cmd = [
        "ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(fps),
        "-i", "-", "-an", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv",
        "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-r", str(fps),
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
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
