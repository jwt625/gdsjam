# DevLog-009-00: Example Library Showcase Video (reconstructed PICs, hero then 4x4 grid)

| Field | Value |
|---|---|
| Date | 2026-12-18 |
| Status | Done 2026-12-19: v5 (51 s, hero, two full-view PICs, full grid, loop); soundtrack handed to the owner |
| Reference | photonics-atlas DevLog-018 (history stories video, 2026-11-12): hero story full frame, zoom out to a 4x4 grid of all stories playing, 38 s |
| Scripts | `scripts/showcase-video/` (capture), outputs in `artifacts/showcase-video/` (git-ignored) |
| Dev server | private, port 47561, tmux `gdsjam-video-dev`, `VITE_E2E=true` (test API) |

## Request (2026-12-18, Wentao)

"a similar demo video but for the gdsjam example library with the reconstructed PICs, esp showing browsing in the layout
as well as clicking around and double clicking in and out of blocks in the schematics, tile, and zoom out? Propose a
video with similar layout and movement, and show me a short demo clip on one of the layout first for feedback."

## Inventory

19 reconstructions in `src/lib/examples/examples.ts` carry an LVS manifest. 17 have nested schematic views (blocks that
open on double-click); `liu2023-tfln-wdm-tx` (67 components) and `infinera-pic` (489 components) have flat schematics.

| Example | Components | Nested views | Root blocks | Max depth |
|---|---|---|---|---|
| akazawa2026-ingaasp-si-mesh | 397 | 41 | 9 | 3 |
| catalalahoz2026-bto-fppga | 1060 | 100 | 6 | 3 |
| chen2012a-si-8x8-switch | 3844 | 357 | 9 | 7 |
| doerr2011b-si-mcf-diversity-rx | 227 | 29 | 5 | 2 |
| doerr2015-si-dqpsk-rx | 142 | 8 | 8 | 1 |
| fandino2016-inp-mwp-filter | 192 | 13 | 13 | 1 |
| gehl2017-si-awg-1ghz | 524 | 53 | 8 | 3 |
| geravand2025-si-mrm-iq-tx | 189 | 18 | 10 | 2 |
| hu2025a-mems-benes-switch | 6727 | 438 | 6 | 7 |
| ikeda2020-si-wss-16ch | 291 | 23 | 7 | 2 |
| infinera-pic | 489 | 0 | 0 | 0 |
| jayatilleka2019-si-16x16-ring-switch | 2417 | 294 | 6 | 3 |
| liu2023-tfln-wdm-tx | 67 | 0 | 0 | 0 |
| murakowski2024-si-awg | 441 | 15 | 16 | 1 |
| poet-800g-2xfr4-rx | 102 | 8 | 8 | 1 |
| rizzo2023-kerr-dwdm-rx | 415 | 12 | 9 | 2 |
| rizzo2023-kerr-dwdm-tx | 422 | 44 | 10 | 3 |
| rombouts2024-inp-bs-switch | 310 | 22 | 17 | 2 |
| rombouts2025-inp-8x8-bs-switch | 2095 | 117 | 19 | 8 |

Counts read from the published manifests in photonics-atlas `pic_layouts/chips/*/outputs/publish/` (Infinera from
`artifacts/devlog-008/cache/infinera_pic.lvs.json`).

## Proposal

Same structure and movement as the history video, 1920x1080, 30 fps, H.264 yuv420p, `+faststart`, silent.

| Time | Picture |
|---|---|
| 0-15 s | Hero example full frame: the whole app (header, LVS pane with hierarchy tree, schematic and info card, layout, layer panel, minimap) with a scripted cursor |
| 15-30 s | Hero keeps playing while the frame zooms out (one fixed-point log-scale zoom, sine ease) to a 4x4 grid |
| 30-38 s | Grid hold, all 16 tiles playing |

Each tile is the whole app at 1920x1080 scaled into its cell (like the history tiles: the whole stage, not one pane).

Hero script (about 20 s, the demo clip): fit, then layout browsing (zoom into the ring modulators, pan along them, zoom
back out, layout hover lights the schematic), hover a schematic block (tooltip), click it (layout flies to it, spotlight),
double-click into it, click devices inside (layout flies closer), Up, double-click a block two levels down, click a
device, Up, Up, clear, fit. Ends on the opening frame.

Tile script (generic, built from each manifest, 15 s loop, played twice): fit, browse (zoom into the first block's
region and pan), click a block, double-click into it, click a device, Up, second block in and out, fit.

## Method

Deterministic frame capture, as in the history video, against the real app on a private dev server:

- Layout camera: driven per frame through the dev-only test API (`__GDSJAM_TEST__.setWorldViewport`), on a smooth
  zoom-and-pan path (van Wijk and Nuij). No real-time animation is recorded.
- Fly: the app's own selection fly (300 ms, real time) is replaced in the page by a patch of
  `C3LayoutProbe.prototype.flyToBox` (imported from the dev server's module graph) that only records the target box;
  the capture then flies there on the scripted path. The toolbar still shows Fly on; no source file changes.
- FPS / Mem readout hidden by a page patch of `OverlayLayer.prototype.draw` (embeds already hide it).
- Clicks, double-clicks and hovers are real pointer events at the cursor position, so tooltips, pins, spotlight,
  schematic view changes and the info card are the app's own. The cursor is a plain white arrow with a black outline
  drawn in the page; the real pointer follows it.
- 2x supersampling (deviceScaleFactor 2, 3840x2160 JPEG per frame), area-downscaled to 1920x1080 in ffmpeg.
- Benchmark (2026-12-18, geravand2025, Apple GPU via ANGLE Metal): set viewport about 27 ms, two animation frames plus
  screenshot about 106 ms; about 135 ms per frame, so 20 s of video captures in about 80 s.

## Questions for the owner

1. Hero: geravand2025 silicon microring I/Q transmitter (recommended: 10 root blocks, rings open to device views,
   tunable couplers nest two deep, loads in under 2 s)?
2. Grid 4x4 = 16 of 19: drop the two flat schematics (liu2023, Infinera) and murakowski2024 (second AWG; gehl2017
   stays)? Order chronological by publication year?
3. UI shown as the app opens by default (LVS pane half width, layer panel and minimap docked right)? Alternative: fold
   the header or hide the layer panel for a wider layout pane.

## Owner answers (2026-12-19)

1. "good hero. Surround it with high score and high complexity examples."
2. "drop low confidence and low complexity ones."
3. "ofc hold header. Also crop out footnote bar (that has name and repo etc.). Hide layers e/g/ show at the beginning
   lalyer toggle a bit, then hide and continue the remaining interactions." Read as: fold the header (slim bar).

## Decisions

| ID | Decision | Source |
|---|---|---|
| D9001 | Capture by deterministic per-frame screenshots of the real app; camera via test API, fly targets via page patch | coordinator |
| D9002 | Hero: geravand2025 | owner Q1 |
| D9003 | Grid ranking: rank by confidence score (`scorecards.ts` overall) plus rank by component count; drop the three lowest sums: poet-800g-2xfr4-rx (3.4, 102), ikeda2020-si-wss-16ch (3.4, 291), fandino2016-inp-mwp-filter (3.6, 192) | owner Q2 + coordinator |
| D9004 | Grid layout: hero at row 2, column 2 (an inner cell); its 8 neighbours are the 8 best-ranked examples, the 7 others on row 4 and column 4 (table below) | owner Q1 + coordinator |
| D9005 | Header folded to the slim bar (keeps the GDSJam name and file name) | owner Q3 |
| D9006 | Footer bar cropped: page 1920x1119, frame clipped to the top 1920x1080 | owner Q3 |
| D9007 | Hero opens with a layer beat (Heaters and metal off, Implants off, Implants on, metal on; about 4.3 s), then L hides the layer panel (layout pane 643 -> 943 px, minimap floats bottom right) and the camera eases to the wider fit. The Field section is not toggled: it starts half checked (net labels hidden by the layer properties), so its first click would show all | owner Q3 + coordinator |
| D9008 | Every page load clears localStorage except help-seen and header-folded (the scan pass hides the layer panel, which persists) | coordinator |

| D9009 | Tiles: same UI as the hero after its layer beat (header folded, layer panel hidden from the first frame, footer cropped); captured at deviceScaleFactor 1 (1920x1080; the grid tile is 471 px wide, a neighbour enters the zoom at most about 2x that), CRF 12 | coordinator |
| D9010 | Tile loop 15 s (450 frames), generic script `tile.mjs` built from a scan of each example: root blocks ranked by component count (manifest), pads / ground / fill / edge / loop / label blocks skipped; each candidate is entered down to the first view (at most 3 levels) holding a device whose click flies the layout (waveguide-like items avoided when other parts exist); two blocks whose beats fit the loop, with a layout pan when there is room. Flat schematics (liu2023, Infinera) click 4 devices. The closing fit absorbs the remaining time; the loop ends on its first frame | coordinator |
| D9011 | Hero cell: the hero clip (held on its last frame to 30 s), then geravand2025's own tile loop, which starts where the hero clip ends (cursor on the Ring 1 centre) | coordinator |
| D9012 | Compositor `scripts/showcase-video/grid.py`: photonics-atlas DevLog-018 zoom (fixed point, log scale, sine ease), 15-30 s, hold 8 s, 38 s total; gap colour #383838 | coordinator |

### Grid (D9004)

| | Column 1 | Column 2 | Column 3 | Column 4 |
|---|---|---|---|---|
| Row 1 | rizzo2023-kerr-dwdm-tx | jayatilleka2019-si-16x16-ring-switch | doerr2011b-si-mcf-diversity-rx | rizzo2023-kerr-dwdm-rx |
| Row 2 | rombouts2025-inp-8x8-bs-switch | **geravand2025-si-mrm-iq-tx** | hu2025a-mems-benes-switch | infinera-pic |
| Row 3 | akazawa2026-ingaasp-si-mesh | chen2012a-si-8x8-switch | catalalahoz2026-bto-fppga | gehl2017-si-awg-1ghz |
| Row 4 | liu2023-tfln-wdm-tx | rombouts2024-inp-bs-switch | murakowski2024-si-awg | doerr2015-si-dqpsk-rx |

Rank sums (score rank + component-count rank, lower is better): hu2025a 2.0, chen2012a 4.5, jayatilleka2019 12.0,
rombouts2025 13.0, rizzo2023-tx 14.5, doerr2011b 16.5, akazawa2026 16.5, catalalahoz2026 18.5 (the 8 neighbours;
hu2025a and chen2012a share an edge with the hero); then rizzo2023-rx 19.0, infinera 20.5, gehl2017 24.0, liu2023 24.5,
rombouts2024 25.5, murakowski2024 27.0, doerr2015 28.0.

## TODO

- [x] Inventory: examples with LVS and nested views
- [x] Benchmark one frame; check fly patch
- [x] Capture script `scripts/showcase-video/capture.mjs` (director: cursor and camera tracks, real pointer actions)
- [x] Hero demo clip, verify (ffprobe, key frames, loop seam)
- [x] Owner feedback on the demo clip and Q1-Q3 (2026-12-19)
- [x] v0.3 hero: folded header, footer crop, layer beat, panel hidden
- [x] Owner go for tiles and full video (2026-12-19, "go ahead with the tiles and full video")
- [x] Tile script generator from manifests; capture 16
- [x] Compositor (zoom to grid), encode, verify
- [x] Fresh-context audit of v1 (findings in the progress log; owner chose ffmpeg-only fixes then)
- [x] v2-v5 sequence: two more PICs in full view, 1 s swoop transitions, full grid only at the end, loop
- [x] Cursor never parks (director); infinera hand-picked click list; re-capture hero v0.4 and 16 tiles
- [ ] Soundtrack (owner; picks discussed: Barrios "Las Abejas", Mertz "Unruhe" / "Elfenreigen" from
  Bardenklaenge Op. 13, Tarrega Estudio Brillante, Ponce "Fiesta" from Sonatina Meridional)

## Progress log

- 2026-12-18: probe on the private dev server; inventory and benchmark above; DevLog written.
- 2026-12-18: `scripts/showcase-video/` written: `director.mjs` (cursor / camera tweens, van Wijk zoom path, fly patch,
  FPS patch, ffmpeg pipe), `scripts.mjs` (hero script, scan pass for the browse targets), `capture.mjs` (runner, log in
  `artifacts/showcase-video/logs/capture-<id>-<stamp>.log`). Output folder git-ignored.
- 2026-12-18: v0.1 pilot (23.4 s, 126 ms/frame, 89 s wall). Key frames correct (layout hover tooltips while browsing,
  pin + spotlight, nested views, device flies). Fixed for v0.2: output was `yuvj420p` (full range) -> `yuv420p` tv
  range; last frame showed a stale layout hover (pointer still while the camera moved; the pointer is now re-sent on
  every camera frame); tree stayed expanded at the end (reset to tier 1 by a DOM click at the closing Esc).
- 2026-12-18: v0.2 demo clip `artifacts/showcase-video/hero_geravand2025_v0.2.mp4`: 23.6 s, 708 frames, 1920x1080,
  30 fps, H.264 yuv420p tv range, faststart, no audio, 16.3 MB; 131 ms/frame, 93 s wall. First and last frames match.
  v0.1 removed; dev server stopped.

- 2026-12-19: v0.3 (D9005-D9008) `artifacts/showcase-video/hero_geravand2025_v0.3.mp4`: 29.5 s, 884 frames,
  1920x1080, yuv420p tv range, 23.1 MB; 125 ms/frame, 111 s wall. Checked: header folded, footer gone, metal off at
  2.6 s, implants off at 3.7 s, both back at 5.4 s, panel hidden at 5.6 s, all later beats as in v0.2 shifted by 5.9 s.
  v0.2 removed. Hero length (29.5 s) fits the 0-30 s window in which the hero plays (full frame, then zooming out).

- 2026-12-19: tile pilots (geravand, hu2025a, chen2012a, liu2023). Fixes: blocks chosen by component count from the
  manifest instead of zoom size (first pick was I/O rows and ground pads); targets must be hittable at their centre
  (thin wires under other items timed out a click); device chosen in the scan as the first whose click flies the
  layout; waveguide-like items avoided (liu2023 zoomed onto straight segments); load wait on an attached, not visible,
  schematic item (liu2023's first item is hidden); BSD `xargs -I` line limit -> `tile_one.sh` with `xargs -n 1`.
- 2026-12-19: all 16 tiles captured (4 workers, about 4.5 min): 450 frames each, 0 missed clicks, 98-207 ms/frame
  (hu2025a slowest). Plans (block > nested path > device): rizzo2023-tx demux, mux > U1 ring; jayatilleka2019 rows 13-16
  > t8_1 > unit u16_01 ring (one block: devices 3 levels down); doerr2011b TE > te1, TM > tm1 demultiplexers;
  rizzo2023-rx filter banks C, D; rombouts2025 output 4 and 2 combiner trees; geravand tunable couplers > tc3,
  combiners; hu2025a output and input grating rows (switch fabric has no flying device within 3 levels); infinera 4
  hybrids (flat); akazawa2026 mesh pass 1 > column 5 > module 2 coupler (one block); chen2012a output array > out8 >
  cell 1 > switch, input couplers; catalalahoz2026 columns 1-3 > column a > left links (one block); gehl2017 arms 18-35
  > arm 35 phase shifter, arms 1-17 > arm 12; liu2023 4 modulators (flat); rombouts2024 switch fabric > fab_x, input 3
  splitter; murakowski2024 spiral rows 11, 10; doerr2015 grating front end, polarization controller.
- 2026-12-19: composite + encode (about 1.5 min after a 1 min unpack) -> `artifacts/showcase-video/gdsjam_examples_grid_v1.mp4`:
  38.000 s, 1140 frames, 1920x1080, 30 fps, H.264 yuv420p, faststart, no audio, 48.0 MB. Checked: contact sheet over
  the timeline (hero full frame to 449, zoom 450-899, grid 900-1139), zoom frame 700 and grid frame 1100 at full size;
  cut at 30 s (hero clip -> geravand tile, every tile 449 -> 0): per-cell mean change 0.02-0.77 grey levels against
  1.2-8.3 between frames 898 and 899. Unpacked frames (8101 files) removed after the encode; clips kept. Dev server
  stopped.

- 2026-12-19: (owner: "speed it up by 1.5x, drop frame accordingly") `gdsjam_examples_grid_v1_1.5x.mp4`: setpts/1.5,
  30 fps kept (frames dropped), 25.4 s, 762 frames, 35.7 MB.
- 2026-12-19: fresh-context audit of v1 listed re-capture fixes (FPS readout in chen2012a tile frames 0-1, menu button
  cut at the 1080 crop, waveguide device picks, idle tails in single-block tiles). Owner: no script changes or
  re-capture, "just ffmpeg the final vid". Script edits for those fixes reverted; only ffmpeg on the finals: BT.709 tv-range
  colour tags added by stream copy (h264_metadata bitstream filter, +faststart) to v1 and v1_1.5x, frames unchanged.
- 2026-12-19: correction: the v1 encode (rgb24 pipe -> libx264 yuv420p, no matrix given) uses swscale's BT.601 matrix
  (solid RGB 200,50,50 -> Y 97: BT.601; BT.709 would give 87). v1 files retagged matrix smpte170m (bitstream and MP4
  colr), primaries and transfer bt709, tv range. v2 encodes with an explicit BT.709 matrix.
- 2026-12-19: (owner: add two more PICs in full view, quick zoom out of the grid and onto each, then a slower final
  zoom out at 2x the current speed, then zoom back onto the hero so the video loops) plan for v2, built by a new
  compositor `scripts/showcase-video/sequence.py` from the existing clips (no re-capture), at the 1.5x pace
  (source frame = 1.5 x output frame), 30 fps:
  | Output s | Segment |
  |---|---|
  | 0-10 | hero clip full view |
  | 10-20 | zoom out hero -> grid (as v1_1.5x) |
  | 20-22 | grid hold |
  | 22-23 | zoom in: jayatilleka2019 16 x 16 ring switch (row 1 col 2) |
  | 23-30.7 | jayatilleka full view, loop frames 0-347 (its 3.4 s idle tail plays during the zoom out) |
  | 30.7-32.7 | zoom out to the grid 1 s, zoom in to infinera-pic (row 2 col 4) 1 s |
  | 32.7-41.8 | infinera full view, loop frames 0-409 (still after 409) |
  | 41.8-46.8 | zoom out to the grid, 5 s (2x faster than the 10 s first zoom out) |
  | 46.8-48.3 | grid hold; hero cell cross-fades from its tile loop to hero clip frame 0 in the last 0.6 s |
  | 48.3-49.3 | zoom in onto the hero; last frame just short of full view, so frame 0 follows (loop) |
  Per-cell loop phase offsets so each full view starts at its loop frame 0. Picks: high-complexity, no audit defect in
  view (chen2012a FPS flash, hu2025a gold wash and rombouts waveguide zooms avoided).
- 2026-12-19: v2 rendered: `artifacts/showcase-video/gdsjam_examples_grid_v2.mp4`, 49.3 s, 1479 frames, 1920x1080,
  30 fps, yuv420p, BT.709 matrix, primaries, transfer and tv range tagged (bitstream and container), 91.7 MB, about 2 min
  at 13 frames/s. Checks: 16-frame contact sheet over all segments; frame-to-frame change at every segment boundary no
  larger than its neighbours (largest changes are mid-zoom); loop seam 1478 -> 0 changes 0.2 grey levels (median frame
  change 4.4). Unpacked frames removed.
- 2026-12-19: (owner: "why is the first zoom out slow?? Only the last zoom out and back in should be slow") v3: the
  hero plays its whole clip in full view (0-19.67 s), then a 1 s zoom out like the other transitions; the final zoom
  out and the zoom back onto the hero are both 5 s. Learning: "2x faster than current" applied to the last zoom out
  only; every other move is a quick transition. Encode now sets BT.709 primaries and transfer in the filter graph
  (setparams), no retag step. `gdsjam_examples_grid_v3.mp4`: 53.97 s, 1619 frames, 90.9 MB; boundaries smooth, loop
  seam 0.17 grey levels. v2 removed.
- 2026-12-19: (owner: "they are TRANSITIONS, not showcasing the grid"; "just zoom out to 2x2, and move over. Smoothly
  move over while already zooming in and out"; "only last zoom is a showcase zoom for the 4x4 full grid, with dwell,
  and then zoom back in for loop") v4: hero -> ring switch and ring switch -> infinera are each one 1 s swoop: the
  view pans linearly the whole time while log scale dips to a 2 x 2 cell view (sine bump on a sine-eased parameter),
  kept inside the canvas, no hold. Only the closing move shows the full grid: 5 s out, 1.5 s hold, 5 s back onto the
  hero. Hero cell switches to its tile loop at the end of the first swoop (off screen). Learning: cell-to-cell moves
  are transitions (fast, no dwell, no full grid); the full grid is shown once, at the end.
  `gdsjam_examples_grid_v4.mp4`: 49.97 s, 1499 frames, 80.2 MB, BT.709 tagged; motion never drops to zero inside a
  swoop; boundaries smooth; loop seam 0.18 grey levels. v3 removed.
- 2026-12-19: owner on v4: "so many things to click on the infinera chip and you chose four identical 90 deg hybrid??";
  "during zooming in, the first and hero panel is not moving/clicking. They should all be always clicking. The loop does
  not need to be perfect timing or on exact same frame"; "keep things moving is the top priority. The mouses shall not
  pause or stop." Changes:
  - `director.mjs`: a wait with no glide running moves the cursor on a figure-eight around its spot (radius
    10 + 10 x wait s, max 26 px, sine-eased), back on the spot when the wait ends, so clicks still land on their
    targets; glide holds and the end-of-loop pad go through the same wait. Applies to every capture.
  - `tile.mjs`: infinera (flat schematic; the largest-four rule picked the four identical 90-degree hybrids) gets a
    hand-picked click list, one of each kind: TX1 laser gain section, TE1 I1 traveling-wave modulator, TE1 output SOA,
    TE1 receiver PD O1 (the balanced PD pair is a frame item, not clickable). Pilot: 450 frames, all four flew; frozen
    frames (fewer than 3 changed pixels at 960 x 540) 1 run of 3 frames vs 11 runs up to 41 frames in the old tile.
  - `sequence.py`: each full-view cell's loop starts as the swoop onto it starts (arrives mid-action), full view lasts
    the rest of one loop; the hero cell plays its live tile loop from the first swoop through the closing zoom (no held
    frame, no cross-fade); the video cuts back to the hero clip at the loop point.
  - Re-capture: hero v0.4 and all 16 tiles (v1 tiles and hero v0.3 backed up in the session scratchpad until v5 checks
    out).
  - First re-capture still had 0.15 s stops (glide holds of 5 frames, below the orbit threshold) and a 3-frame idle when
    a glide ended just before its wait: batch stopped; director now folds holds under 0.3 s into the glide, stretches
    a glide that would end under 6 frames before its wait ends, and starts the figure-eight wherever the cursor goes
    idle inside a wait (4 frames or more). Second re-capture: hero 884 frames, no frozen run; tiles 450 frames each,
    12 with no frozen run, 4 with one or two 3-frame runs (0.1 s; was up to 41 frames).
  - v5 `artifacts/showcase-video/gdsjam_examples_grid_v5.mp4`: 51.17 s, 1535 frames, 1920x1080, 30 fps, BT.709
    tagged, 82.2 MB. Timeline: hero 0-19.67 s, swoop 1 s, ring switch 9 s, swoop 1 s, infinera 9 s, zoom out 5 s,
    full-grid hold 1.5 s, zoom in onto the live hero cell 5 s, cut to the start. No frozen run of 3+ frames in the
    whole video; segment boundaries smooth; the loop cut changes 10 grey levels (allowed). Removed v4, hero v0.3,
    scratch backups, unpacked frames; dev server stopped.
- 2026-12-19: owner on v5: "why is v5 mouse vibrating/shaking so much? i did not mean literally shaking ... Fix it and
  replace v5". Cause: the figure-eight idle motion squeezed into short waits (a full loop in 4-10 frames). Learning:
  "never pause" means the cursor keeps travelling purposefully, not that it wiggles in place. Fix in `director.mjs`:
  - idle frames are owed instead of rendered (`wait`); the next `glide` takes them over (it starts right after the last
    action and ends where it was going to end), so the cursor drifts on to its next target while the camera flies;
  - anything else (click, key, camera move, end of clip) first renders the owed frames: idles of 8 frames or more get
    one slow settle along the last motion direction and back (sin^2, at most 6 px), shorter ones rest; no oscillation;
  - holds before a click are folded into the glide; `camTo` is async (renders owed frames first; call sites await it);
    input events wait 250 ms of wall time so DOM reads after them see the settled view;
  - camera pans with no cursor move now carry a glide onto the new target (hero ring 4 pan, tile second-target pan);
  - every capture writes `<clip>.cursor.json` (drawn cursor per frame) for motion checks.
  Pilot (doerr2011b tile): no back-and-forth over 2 px within 4 frames except the turn at each click; no stop over
  8 frames. Hero pilot: all clicks flew, 884 frames, interactions unchanged.
  - Full batch then showed 48-frame stops (75 in the hero) during camera pans: a pan keeps its target at screen centre,
    so the glide from centre to centre did not move. `panSweep` (common.mjs): the cursor sweeps toward where the next
    target is in the current view (at most 180 px) and comes back to centre as the camera brings it there. Re-captured
    the hero (v0.5) and the 7 tiles that pan.
  - Final clips (cursor traces): longest stop 9 frames (0.3 s source, 0.2 s at 1.5x) in 3 tiles, 4 frames or less
    elsewhere; no oscillation; 1-6 single turns per clip (at clicks and pan sweeps). v5 replaced in place:
    51.17 s, 1535 frames, BT.709 tagged, 81.3 MB. Removed hero v0.4, cursor traces, unpacked frames; dev server
    stopped. The owner's `gdsjam_examples_grid_v5_soundtrack.mp4` (12:32) predates this and was left untouched.
  - Learning: this took about 40 min because the cursor is part of the captured page (it also drives hover), so any
    cursor change means re-capturing every clip; pilot on one tile and the hero with a numeric cursor check before the
    full batch, which this round did.

## Handoff

- Rebuild: dev server `VITE_E2E=true ./node_modules/.bin/vite dev --host 127.0.0.1 --port 47561 --strictPort` (tmux);
  hero `node scripts/showcase-video/capture.mjs --example geravand2025-si-mrm-iq-tx --script hero-geravand --out
  artifacts/showcase-video/hero_geravand2025_v0.4.mp4` (about 2 min); tiles `STAMP=$(date +%Y%m%d-%H%M%S) xargs -P 3
  -n 1 sh scripts/showcase-video/tile_one.sh < artifacts/showcase-video/grid.txt` (about 6 min); final video `uv run
  scripts/showcase-video/sequence.py --out artifacts/showcase-video/<name>.mp4` (about 2 min with unpack; it unpacks
  clips to `artifacts/showcase-video/frames/`, delete that folder after). `grid.py` is the v1 compositor (hero, slow
  zoom to the grid, hold).
- Knobs: grid order = `grid.txt`; tile loop length `T` and per-example overrides (`OVERRIDES`: start point, hand-picked
  devices) in `tile.mjs`; full-view PICs, segment lengths and swoop apex in `sequence.py` (`PIC2`, `PIC3`, `add(...)`
  timeline, `S_APEX`); cursor idle motion in `Director.wait`; capture `--dsf`, `--crf`.
- Soundtrack: none yet; to cut against a track, set the loop length so two loops match whole bars.

### Demo clip timeline (v0.2; v0.3 = layer beat 0.7-5.6 s, wide fit 5.6-6.6 s, then these beats + 5.9 s)

| Time (s) | Beat |
|---|---|
| 0.0-0.7 | Fitted layout, cursor on the layout (hover: Wide guide 4) |
| 0.7-3.9 | Zoom into the ring-modulator row, then onto ring 1 (layout hover lights it in the schematic) |
| 3.9-6.1 | Pan along to ring 4 at that zoom (hover picks change under the cursor) |
| 6.1-8.1 | Zoom back out; cursor to the Ring 1 block, tooltip |
| 8.1 | Click Ring 1: pin, spotlight, layout flies to it |
| 9.2 | Double-click into Ring modulator 1 |
| 10.7 / 12.6 | Click the ring, then the Ge photodetector: layout flies in |
| 14.4 | Up |
| 16.0 / 17.5 | Double-click Tunable couplers, then Tunable coupler 3 (two levels down) |
| 18.9 | Click the heater: layout flies in |
| 20.8 / 21.2 | Up, Up |
| 21.7-23.6 | Esc, zoom back out to the opening frame |
