# DevLog-008-26: Minimap Shows Dense Fill as Coverage, Not a Blanket

| Field | Value |
|---|---|
| Date | 2026-12-12 |
| Status | Implemented, gate green; PR open, not merged, no release |
| Branch / worktree | `fix/minimap-dense-coverage` / `gdsjam-minimap-coverage`, from `main` `dcb9132` |
| Dev server port | 48377 (screenshots), 48379 (Playwright) |
| Context | [DevLog-008-02](DevLog-008-02-WebGL2-Instanced-Renderer.md) (traversal, safety cap), [DevLog-008-03](DevLog-008-03-Minimap-and-Overlays-without-Pixi.md) (Canvas2D minimap) |

## Request

The minimap draws only a sparse subset of large example layouts. Seen on `?example=rizzo2023-kerr-dwdm-rx` (3.2 MB GDS, about 330k dummy-fill squares in AREFs): the main view draws everything, the minimap shows the pads, the logos and a few small cells on a uniform field; waveguides, traces and fill texture are missing.

## Findings

| Item | Value |
|---|---|
| Fill structure | cells `fill_m` (14,484 AREFs, 1.8 um squares, layer 84/0) and `fill_s` (14,930 AREFs, 0.9 um squares, layer 85/0); 1 to 3 rows, 2.93 um pitch; 328,692 instances |
| Minimap traversal (598 x 320 px) | 28,984 lattice proxies plus 396 instances |
| Minimap cap | `maxFrameItems` 20,000 (main view: 400,000) |
| Result | cap hit, `proxyPx` 2 -> 4, proxies coalesced into 4 px screen bins: 671 run boxes |

Cause: the minimap ran the main view's traversal with a 20x lower cap. Dense fill overflowed it, and the cap fallback coalesces proxies into binary screen bins: any bin touched by fill becomes fully covered. Fill layers 84/0 and 85/0 were then painted as solid bands over the whole die, and in pattern mode every bin run also got a 1 px frame at alpha 1. The layers drawn below them in the stacking order (waveguides, heaters, M2, most of M3) disappeared under that blanket.

Raising the cap alone fixed the picture but not the cost: filling and framing 29k sub-pixel quads as one Canvas2D path took 0.74 s per thumbnail (pattern mode, headless Chromium), against 0.24 s for the whole thumbnail before.

## Change

- `src/lib/gl/minimapSource.ts`: default `maxFrameItems` is the main view's `DEFAULT_MAX_FRAME_ITEMS` (400,000), so the minimap sees the same proxies as the main view at fit. Axis-aligned proxies of a layer are accumulated as exact per-pixel area coverage and painted once as an alpha mask in the layer's fill (color, or pattern in pattern mode), without frames. Hollow layers keep frames on proxies of 2 px and more; non-axis-aligned proxies (rotated lattices) and contexts without a scratch canvas use the previous path fill.
- `src/lib/gl/proxyCoverage.ts` (new): `CoverageRaster` (exact box-pixel overlap, clamped to 1, touched-rectangle tracking), `isAxisAlignedQuad`, `scratchContextFor`, `paintCoverage` (`putImageData`, `source-in` fill, `drawImage` at the layer alpha).
- Main view, traversal and the legacy `GDSDocumentMinimapSource`: unchanged.

## Measurements (headless Chromium, 1600 x 900, DPR 2, dev server, files served from a local cache)

| Example | Minimap thumbnail, before | after | Load to render idle, before (3 runs) | after (3 runs) |
|---|---|---|---|---|
| rizzo2023-kerr-dwdm-rx | 233-243 ms, cap hit, 671 coalesced proxies | 253-270 ms, no cap hit, 29,426 proxies | 2994-3091 ms | 2993-3139 ms |
| hu2025a-mems-benes-switch | 513-516 ms, no cap hit | 526-555 ms | 24.5-29.2 s (2 runs) | 26.0-26.5 s |
| poet-800g-2xfr4-rx | 1.1-2.8 ms | 1.1-2.0 ms | 685-750 ms | 685-697 ms |
| murakowski2024-si-awg | 20-22 ms | 19-22 ms | 7370 ms (1 run) | 7346 ms (1 run) |
| tt02-fpga | 149-155 ms | 151-162 ms | 2418 ms (1 run) | 2326 ms (1 run) |

The thumbnail is drawn twice per load (layout, then layer styles) and only on source, style, visibility or size changes; panning only recomposites the cached bitmap. The hu2025a load-to-idle time of about 26 s is the same before and after and is not the minimap (0.5 s per thumbnail); not investigated here.

## Tests

- [x] `tests/gl/proxyCoverage.test.ts`: exact fractional overlap, clamping, clipping, reset, alpha output, axis-aligned detection; a synthetic dense-fill scene (21,000 one-row AREFs of 1.8 um squares, rows 12 um apart) keeps all 21,000 lattice proxies, paints the fill once as coverage with mean alpha 0.25-0.5 and under 5 % opaque pixels, no proxy frames; path fallback without a scratch canvas. The two scene tests fail on the previous code (126 coalesced proxies).

## Verification (2026-12-12)

- [x] `pnpm lint`: 0 errors (72 warnings, all pre-existing).
- [x] `pnpm check`: 0 errors.
- [x] `pnpm test -- --run`: 82 files passed, 1 skipped; 687 tests passed, 3 skipped.
- [x] `pnpm build`: ok.
- [x] Playwright (chromium-desktop) `overlays`, `minimap-dock`, `minimap-rail`, `gl/patterns`: 14 passed, 10 skipped (Infinera cache not present), 0 failed.
- [x] Screenshots, rizzo2023: before, the minimap shows pads, logos and ring cells on a uniform field; after, waveguides, traces, heaters, de-interleaver, fill texture and logos match the main view at fit, in pattern and solid modes. hu2025a and poet: unchanged (no cap hit before or after).

## Notes

- Outline mode still draws filled polygons in the minimap (pre-existing; not changed here).

## Part 2: keyhole rings filled solid (same PR)

Request (coordinator, 2026-12-12): polygons stored as a keyhole (a ring stored as one outline that runs in along a cut, around the hole in the opposite orientation, and back out) sometimes render filled solid. Seen on the hu2025a crossing trench (layer 2/6, a ring around a 4-arm crossing).

Findings:

| Item | Value |
|---|---|
| Polygon | `crossing_varied_width`, layer 2/6, 951 vertices, one cut edge pair (y = 4.483 um, x = -7.737 to 3.635 um), shoelace area 153.63 um2; 1824 placements in hu2025a |
| Production path (`geometry/triangulate.ts`, earcut) | triangles 232.58 um2: the hole (the crossing) filled; the reader already flagged it as `self-intersecting-polygon` and kept it |
| Legacy path (`gl/triangulate.ts`, ear clipping, fan on no ear) | correct on this polygon; its fan fallback is the other way a keyhole can fill |
| Simple square and diamond keyhole rings | correct in both paths before the change |

Change:

- `src/lib/geometry/keyhole.ts` (new): `splitKeyholeLoops` removes edge pairs traversed once in each direction (the cut) and traces the remaining loops; `triangulateKeyholeRing` classifies loops by orientation (outer = ring orientation, holes = opposite; each hole assigned to the smallest outer containing it), runs earcut with holes per outer and maps indices back to the ring; `trianglesDoubleArea`.
- `geometry/triangulate.ts`: when the triangles do not add up to the shoelace area (relative 1e-7), retry as a keyhole and keep the result closer to the area. Rings whose triangulation already matches (all other polygons) take no extra work.
- `gl/triangulate.ts`: same retry when the ear clipper reports a fallback or an area mismatch.

Tests: `tests/geometry/keyhole.test.ts` with fixture `tests/fixtures/devlog-008/hu2025a_crossing_trench_keyhole.json` (the trench outline, DBU 1 nm): loop split; square ring, diamond ring and trench in both triangulators (area equals the ring area, centre not covered, no fallback); a GDS with the three keyhole rings read by `readGDSGeometry` (no area-mismatch flag, centres empty). The trench and GDS cases fail without the change.

Verification:

- [x] Screenshot of a hu2025a crossing (world box x 1515-1567 um, y 2752-2785 um): before, the 2/6 trench fills the crossing centre; after, the centre shows the 1/0 crossing core inside the trench ring.
- [x] Load to render idle after the change (3 runs): rizzo2023 2952-3077 ms, murakowski2024 7358-7375 ms (parse 2630-2666 ms), poet 682-701 ms; hu2025a (2 runs) 26.1-26.3 s, parse 236-238 ms (before: 235-240 ms). Unchanged.
- [x] `pnpm lint` 0 errors (72 pre-existing warnings); `pnpm check` 0 errors; `pnpm test -- --run` 83 files passed, 1 skipped, 692 tests passed, 3 skipped; `pnpm build` ok.
