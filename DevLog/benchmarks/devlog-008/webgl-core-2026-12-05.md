# DevLog-008 W2: WebGL2 Renderer Core Benchmark (2026-12-05)

**Code under test**: `feature/devlog-008-webgl` at `5649481` (WebGL2 renderer core, DevLog-008-02). Renderer: `WebGLRenderer` driven by the dev-only harness `gl-harness.html`. It is not yet wired into the app (Wave 1).
**Script**: `node e2e/gl/bench_gl.mjs --run-id w2-bench-2026-12-05 --repeats 3 --corpus <cache dir>` (dev server on 127.0.0.1:48121).
**Raw logs (git-ignored)**: `artifacts/devlog-008/w2-bench-2026-12-05/` (`samples-gl-20261206T032445.jsonl`, `bench-gl-20261206T032445.log`, one `<case>-fit-webgl.png` per case). File timestamps are UTC.

## Method

- Environment: same machine and browser build as the Pixi baseline (`baseline-pixi-2026-12-05.md`): Apple M4 Pro, macOS 15.5, Node 23.7.0, Playwright Chromium 151.0.7922.34 headless, `--use-angle=metal --enable-gpu --ignore-gpu-blocklist`. WebGL reported `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro)`, with `EXT_disjoint_timer_query_webgl2` available.
- Viewport 1440 x 900 CSS px at DPR 2. The harness side panel is hidden (`ui=0`), so the canvas fills the viewport. Each sample gets a fresh browser context; 3 samples per case; table values are medians of the 3.
- Inputs: the cached corpus from the baseline (`artifacts/devlog-008/cache/`, same files), injected through a routed same-origin URL. `.gds.gz` is gunzipped in the page with `DecompressionStream`. The run also includes three synthetic `RenderSource` scenes: `aref-1000x100`, `deep-8` and `tiny-cells`.
- Load path (harness, not the app): `parseGDSII`, then `renderSourceFromGDSDocument` (the legacy adapter, which triangulates), then `setRenderSource`, then fit. Top-cell scope is `document.topCells` minus context cells, so sg13g2 is measured as all tops (same scope as the baseline).
- Parse ms is the `parseGDSII` wall time. Adapter ms is the `renderSourceFromGDSDocument` wall time. First frame ms runs from the harness load call to `whenRenderIdle()` resolving plus two animation frames.
- Heap: CDP `HeapProfiler.collectGarbage`, then `Runtime.getHeapUsage` after load. The table reports `usedSize` plus `backingStorageSize` (ArrayBuffer stores outside the V8 heap, where the typed-array geometry lives). The baseline's blank-page heap was about 9.5 MB; the harness page is about 3.2 MB before load.
- **The harness does not retain the parsed `GDSDocument`** (only the `RenderSource`). The app will keep its document in the store, so app-level heap will be higher than these numbers by the document's size. The Pixi baseline heap includes the document, the store and the scene index.
- GPU memory: resident cell geometry (VAO buffers and edge textures) and per-frame stream buffers (instance and proxy buffers, allocated capacity), both counted by the backend.
- Motion, mirroring the baseline:
  - `fitToView`
  - 40 frames of centered zoom to 4x (one viewport update per frame)
  - 40 frames of a one-viewport-width pan
  - a 1.5 s settle, then `whenRenderIdle()`
  - An independent rAF loop records frame intervals, which are quantized to the 60 Hz vsync.
- Per-frame renderer telemetry (`getFrameTelemetry`):
  - CPU frame: traversal plus GL submission
  - traversal ms
  - GPU ms from the timer query: the most recent completed query, so it lags 1-3 frames
- "Fit static" is 30 frames with a forced re-render at the fit view (the worst steady view for traversal).

## Results (median of 3)

| Layout | Parse ms | Adapter ms | First frame ms | Heap after GC MB (used / +backing) | GPU MB (geometry / stream) | Fit instances / proxies / draws | Fit traversal p50 / p95 ms | Fit CPU frame p50 ms | Fit GPU p50 ms | Zoom interval p50 / p95 / max ms | Pan interval p50 / p95 / max ms | Settle max ms | Motion traversal p50 / p95 / max ms | Motion GPU p95 ms | Errors |
|---|---:|---:|---:|---|---|---|---|---:|---:|---|---|---:|---|---:|---:|
| synthetic scene aref-1000x100 | N/A | 0 | 46 | 3.3 / 1.4 | 0.00 / 3.29 | 1 / 1 / 2 | 0.0 / 0.1 | 0.1 | 1.22 | 16.7 / 17.2 / 17.7 | 16.7 / 17.6 / 17.6 | 17.7 | 0.6 / 1.5 / 5.8 | 2.09 | 0 |
| synthetic scene deep-8 | N/A | 0 | 40 | 3.4 / 10.6 | 0.00 / 4.84 | 21,845 / 65,536 / 9 | 6.4 / 7.7 | 6.5 | 2.53 | 16.7 / 17.5 / 17.6 | 16.7 / 17.4 / 17.5 | 17.7 | 2.3 / 6.0 / 7.9 | 3.21 | 0 |
| synthetic scene tiny-cells | N/A | 45 | 75 | 20.0 / 36.5 | 0.00 / 3.20 | 0 / 100,000 / 5 | 6.4 / 6.6 | 6.5 | 2.62 | 16.7 / 17.2 / 17.3 | 16.7 / 17.1 / 17.5 | 17.6 | 6.3 / 7.6 / 8.5 | 2.61 | 0 |
| Infinera PIC | 164 | 132 | 342 | 6.1 / 6.3 | 3.18 / 1.22 | 1,760 / 7,322 / 847 | 1.8 / 1.9 | 2.1 | 2.25 | 16.7 / 17.7 / 17.7 | 16.7 / 17.4 / 17.6 | 17.6 | 1.5 / 3.0 / 5.4 | 2.84 | 0 |
| sg13g2 (all tops) | 39 | 15 | 77 | 4.4 / 2.6 | 1.00 / 0.00 | 75 / 0 / 593 | 0.0 / 0.1 | 0.3 | 9.43 | 16.7 / 17.5 / 17.6 | 16.7 / 17.4 / 17.6 | 17.6 | 0.1 / 0.2 / 0.2 | 14.31 | 0 |
| tt02-riscv | 107 | 33 | 171 | 5.2 / 7.5 | 4.61 / 0.10 | 3,076 / 0 / 1128 | 0.3 / 0.6 | 0.7 | 3.49 | 16.7 / 17.5 / 17.6 | 16.7 / 17.3 / 17.5 | 17.7 | 0.3 / 0.6 / 1.4 | 10.55 | 0 |
| pic-component-showcase | 11 | 16 | 51 | 4.3 / 1.9 | 0.47 / 0.02 | 276 / 50 / 144 | 0.1 / 0.2 | 0.3 | 1.24 | 16.7 / 17.3 / 17.5 | 16.7 / 17.5 / 17.6 | 17.6 | 0.1 / 0.3 / 0.6 | 1.56 | 0 |
| Synthetic AREF 1000 x 100 (file) | 116 | 0 | 128 | 3.6 / 1.4 | 0.00 / 2.71 | 0 / 1 / 1 | 0.0 / 0.1 | 0.1 | 1.22 | 16.7 / 17.4 / 17.7 | 16.7 / 17.2 / 17.7 | 17.7 | 0.5 / 1.4 / 5.4 | 1.63 | 0 |

## Comparison with the Pixi baseline (same machine, same inputs; different load path, see Method)

| Layout | Pixi first frame ms | WebGL2 first frame ms | Pixi heap after GC MB | WebGL2 heap used / +backing MB (document not retained) | Pixi status after motion | WebGL2 |
|---|---:|---:|---:|---|---|---|
| Infinera PIC | 1,988 | 342 | 539 | 6.1 / 6.3 | partial-depth | full depth, 0 errors |
| sg13g2 | 3,572 | 77 | 1,957 | 4.4 / 2.6 | complete | full depth, 0 errors |
| tt02-riscv | 2,979 | 171 | 1,966 | 5.2 / 7.5 | partial-depth | full depth, 0 errors |
| pic-component-showcase | 778 | 51 | 70 | 4.3 / 1.9 | partial-depth | full depth, 0 errors |
| Synthetic AREF 1000 x 100 | 1,332 | 128 | 382 | 3.6 / 1.4 | failed (memory-limit error) | 0 errors |

## Observations (facts from the raw samples)

- Frame intervals during zoom and pan:
  - Medians of the 3 samples: p95 17.1-17.7 ms, max 17.7 ms for every case. Settle max is 17.7 ms.
  - Pixi baseline for comparison: 33 ms p95 frames on Infinera and the AREF, and a settle max of 18-433 ms from its deferred LOD rebuilds. The WebGL2 path has no deferred rebuild; every frame is a full traversal.
  - Worst single intervals over all 24 samples: Infinera had one 30.9 ms frame during zoom (sample 1, frame 26) and one 27.7 ms frame in the settle phase (sample 0, after the motion had ended and nothing was dirty). Every other sample's maximum is 17.7 ms or less.
  - These two outliers were not root-caused. The likely candidates are a lazy geometry upload when new cells first become visible during zoom, and GC. A 1-3 frame-lagged timer query cannot attribute them.
- The traversal target (< 4 ms) is met for every real layout and for the AREF scenes. Fit traversal p95 is 1.9 ms on Infinera and 0.6 ms on tt02-riscv. It is **not met** on two synthetic stress scenes at fit:
  - deep-8: 6.4 / 7.7 ms for 87,381 emitted items
  - tiny-cells: 6.4 / 6.6 ms for 100,000 proxies
  - Both stay inside the frame budget (CPU frame 6.5 ms), and no frame was dropped.
- The safety cap (400,000 items) was never hit (`capHits` 0 in every frame).
- GPU time is highest on sg13g2: fit p50 9.4 ms, motion p95 14.3 ms. This is 593 draw calls at fit for 75 overlapping top cells over the whole die at DPR 2. tt02-riscv motion GPU p95 is 10.6 ms with 1,128 draw calls. Both are below 16.7 ms on this GPU; the margin is thin on sg13g2.
- Infinera's first frame of 342 ms breaks down as 164 ms parse + 132 ms adapter (triangulation of 104,346 vertices, after the grid-accelerated ear test in `5649481`; 1,269 ms before) + upload and first frame.
- Heap after GC is 3.3-20 MB used plus 1.4-36.5 MB ArrayBuffer backing across all cases. tiny-cells is the largest: 100,000 SREFs and 5,000 cells as typed arrays.
- A Synthetic AREF fit shows one dominant-layer proxy for the whole 1000 x 100 array, because elements are below 3 CSS px. The second layer appears once elements reach 3 px (exact instancing).
