# DevLog-008 Baseline: Pixi Renderer on `main` (2026-12-05)

**Code under test**: `main` at `209df0f` (DevLog-007 integration landed) plus the additive E2E test-API accessors committed with this summary. Renderer: pixi.js 8 path (`PixiRenderer` + `GDSRenderer`), default production settings, complete-overview prototype disabled.
**Script**: `scripts/devlog-008/bench_viewer.mjs --label pixi-baseline --repeats 3 --run-id 2026-12-05-pixi-baseline`
**Raw logs (git-ignored)**: `artifacts/devlog-008/2026-12-05-pixi-baseline/` (`samples-pixi-baseline-20261206T024744.jsonl`, `summary-pixi-baseline-20261206T024744.json`, `bench-pixi-baseline-20261206T024744.log`, one `<layout>-fit-pixi-baseline.png` per layout). Bench file timestamps are UTC.

## Method

- Inputs (cached once in git-ignored `artifacts/devlog-008/cache/`, SHA-256 prefix): Infinera PIC copied from `20261205_infinera_pic_layout/outputs/layout.gds` (`3a6f54f5`); `sg13g2.gds` from the `jwt625/gdsii` Hugging Face dataset (`1cc5ec5d`); tt02-riscv `gregdavill_serv_top.gds.gz` from the TinyTapeout-02 repository (`670929d7`); `pic_component_showcase.gds` from `jwt625/gdsii` (`03c0eb4b`); synthetic AREF from `node scripts/devlog-008/generate_aref_gds.mjs --out artifacts/devlog-008/cache/synthetic_aref_1000x100.gds` (346 B, 1000 x 100 placements of a 1 x 1 um square on 1/0 plus a 1.6 x 0.2 um bar on 2/0, 2 um pitch; gdstk reads it as one 1000 x 100 repetition with 200,000 flattened polygons).
- Environment: Apple M4 Pro, 24 GiB, macOS 15.5, Node 23.7.0, Playwright Chromium 151.0.7922.34 headless. WebGL: `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro)` via `--use-angle=metal --enable-gpu --ignore-gpu-blocklist` (the Playwright default is SwiftShader, a CPU rasterizer; `--gpu swiftshader` selects it).
- Viewport 1440 x 900 CSS px, DPR 2. A fresh browser context per sample; 3 samples per layout; table values are medians of the 3.
- App: production build with `VITE_E2E=true` (gated test API) served by `vite preview` on 127.0.0.1:48101. All interaction goes through `window.__GDSJAM_TEST__`, so the same script runs unchanged against the WebGL2 renderer.
- Layout bytes are injected through a same-origin routed URL and `loadFixture(ArrayBuffer)`; no network during measurement. `.gds.gz` sources are gunzipped in Node before injection.
- Top-cell scope: if the app requires a choice, the script selects the single non-metadata top cell (cells named `$$$...`/`CONTEXT_INFO` are excluded), else "Show all". sg13g2 has several real top cells, so it is measured in "Show all".
- Parse ms: `FileStatistics.parseTimeMs` from the parser. First frame ms: from the start of `loadFixture` to `waitForRenderIdle()` resolving plus two animation frames (includes parse, store/scene index, render, fit).
- Heap: CDP `HeapProfiler.collectGarbage` then `Runtime.getHeapUsage().usedSize` after load. Cross-checked against CDP `Performance.getMetrics` `JSHeapUsedSize` (identical) and `performance.memory` with `--enable-precise-memory-info` after GC (10-20% higher). Blank-page heap before load is about 9.5 MB.
- Motion: `fitToView`, then 40 frames of a centered zoom to 4x (one `setWorldViewport` per frame), then 40 frames of a one-viewport-width pan, then a 1.5 s settle while deferred LOD re-renders run. An independent `requestAnimationFrame` loop records every frame interval. Intervals are quantized to the 60 Hz vsync (16.7 ms), so medians at 16.7 ms mean "no dropped frame", and differences show up only in p95/max.
- Renderer metrics: `getPerformanceMetrics()` at fit, after the zoom, and after pan+settle.
- Banner: visibility of `render-diagnostics-warning` right after the first render.
- Refit check: after the motion, `fitToView`, 1 s wait, render idle; the max edge drift relative to the viewport width was 0 for every sample.

## Results (median of 3)

| Layout | File MB | Cells | Polygons (cell-local) | Legacy instances (AREF expanded) | Scope | Parse ms | First frame ms | Heap after GC MB | Zoom frame p50/p95/max ms | Pan frame p50/p95/max ms | Settle max frame ms | Status at load | Status after motion | Banner |
|---|---:|---:|---:|---:|---|---:|---:|---:|---|---|---:|---|---|---|
| Infinera PIC (`infinera_pic`) | 2.14 | 577 | 1,992 | 81,061 | single | 202 | 1,988 | 539 | 16.7 / 33.4 / 33.4 | 16.7 / 33.4 / 33.7 | 150 | partial-depth | partial-depth | yes |
| sg13g2 | 0.87 | 75 | 10,164 | 0 | Show all | 110 | 3,572 | 1,957 | 16.7 / 17.3 / 17.6 | 16.7 / 17.6 / 17.7 | 433 | complete | complete | no |
| tt02-riscv (`gregdavill_serv_top`) | 2.92 | 68 | 40,326 | 3,075 | single | 152 | 2,979 | 1,966 | 16.7 / 17.5 / 17.6 | 16.7 / 17.5 / 17.7 | 18 | partial-depth | partial-depth | yes |
| pic-component-showcase | 0.32 | 154 | 575 | 1,195 | single | 46 | 778 | 70 | 16.7 / 17.7 / 17.7 | 16.7 / 17.7 / 17.7 | 33 | partial-malformed | partial-depth | yes |
| Synthetic AREF 1000 x 100 | 0.0003 | 2 | 2 | 100,000 | single | 131 | 1,332 | 382 | 16.7 / 33.2 / 33.4 | 16.7 / 17.7 / 33.3 | 433 | partial-budget | failed | yes |

Renderer metrics (`visiblePolygons / polygonBudget / currentDepth`, first sample):

| Layout | Fit | Zoomed 4x | Panned + settled |
|---|---|---|---|
| Infinera PIC | 41,498 / 100,000 / 0 | 41,498 / 100,000 / 0 | 13 / 150,000 / 1 |
| sg13g2 | 10,164 / 150,000 / 1 | 10,164 / 150,000 / 1 | 1,904 / 200,000 / 2 |
| tt02-riscv | 35,324 / 100,000 / 0 | 35,324 / 100,000 / 0 | 35,308 / 100,000 / 0 |
| pic-component-showcase | 4,050 / 100,000 / 0 | 4,050 / 100,000 / 0 | 63 / 150,000 / 1 |
| Synthetic AREF 1000 x 100 | 100,000 / 100,000 / 0 | 100,000 / 100,000 / 0 | 0 / 150,000 / 1 |

## Observations (facts from the raw samples)

- No layout of the five renders completely at fit except sg13g2. Infinera, tt02-riscv and pic-component-showcase stop at the hierarchy-depth limit (depth 0 at fit); the AREF stops at the 100,000-polygon budget, which renders only the first of the leaf's two layers (fit screenshot: layer 2/0 absent).
- Synthetic AREF: after the pan, the LOD re-render at depth 1 raised "Rendering paused to prevent browser crash (memory limit reached)" as an uncaught page error in every sample (3 console errors in total), and the final status became `failed` with 0 visible polygons.
- Heap is dominated by render objects, not the parsed document: sg13g2 (0.87 MB file, 10,164 polygons) holds 1.96 GB of JS heap after GC; tt02-riscv 1.97 GB; Infinera 0.54 GB. The AREF case holds 0.38 GB for 100,000 placements of a 2-polygon cell.
- Parse is 46-202 ms; the remaining 0.7-3.4 s of first-frame time is spent after parsing (store and scene index, Pixi geometry construction, fit). The script does not break it down further.
- During scripted zoom and pan, frame intervals stay at the 16.7 ms vsync with occasional 33 ms frames (Infinera, AREF). The long frames happen in the settle phase (150-433 ms max), when the deferred LOD re-render rebuilds geometry.
- pic-component-showcase and Infinera report one `BOUNDARY has fewer than three unique points` malformed diagnostic each (parser diagnostics, unchanged by rendering).
- A first screenshot variant (fit immediately after the motion, no wait) captured a non-fitted view for 3 of 5 layouts; the final method screenshots the fit left by the initial load, and the explicit refit check with a 1 s wait measured zero drift. The first variant was not root-caused; it suggests that `waitForRenderIdle()` does not cover the Pixi deferred LOD re-render, so later comparisons should keep the 1 s settle before reading the viewport.

## Use for the WebGL2 comparison (W8)

Run the same command with `--label webgl` and the renderer flag, for example `--env VITE_RENDERER=webgl`, on the same machine. Compare first-frame ms, heap after GC, settle max frame, status after motion, and banner. Frame p50 cannot resolve improvements below 60 Hz; use p95/max and the settle phase.
