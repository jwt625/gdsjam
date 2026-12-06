# DevLog-008-03: Minimap and Overlays without Pixi (W3)

**Date**: 2026-12-05
**Status**: Done (gate green 2026-12-05); branch pushed, not merged
**Branch**: `feature/devlog-008-overlays` (from trunk `feature/devlog-008-integration@086757d`; trunk merged at `3759fe3` and `5d9af1a`)
**Parent**: [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md) (contract C3 viewport convention, regression checklist)
**Units**: [DevLog-007-02](DevLog-007-02-Execution-Decisions-and-Plan.md) decisions 15-21 (integer DBU world coordinates, µm display, Y-up, meters per DBU is the physical truth)

## Goal

Remove pixi.js from everything except the main layout drawing:

- grid, scale bar, coordinate readout, FPS/memory counter and measurement overlay move to a renderer-independent Canvas2D layer (`OverlayLayer`);
- the minimap moves to Canvas2D and draws its thumbnail through a `MinimapSource` interface;
- `PixiRenderer` keeps its public API and delegates overlay calls to `OverlayLayer`, so the WebGL2 renderer (W2) can delegate the same way.

Exact scope: no visual redesign. Same grid spacing rule, scale-bar steps and units, readout format, FPS/memory text, measurement line/tick/label/dash style.

## Design

### Viewport convention (replicated from PixiRenderer/ViewportManager)

`ViewportState {x, y, scale}` is the Pixi main-container transform with a Y flip:

- `screenX = x + worldX * scale`
- `screenY = y - worldY * scale`
- world coordinates are integer DBU counts (Y-up); screen coordinates are CSS px from the top-left of the layout canvas.
- Visible world bounds for a `W x H` CSS px canvas: `minX = -x/scale`, `maxX = minX + W/scale`, `maxY = y/scale`, `minY = maxY - H/scale` (identical to `ViewportManager.getViewportBounds` with `scaleY = -scale`).
- µm display: `worldDBU * units.database / 1e-6` (`units.database` = meters per DBU).

### OverlayLayer (`src/lib/overlays2d/OverlayLayer.ts`)

- Two DPR-aware canvases mounted next to the layout canvas inside its parent:
  - **underlay** (before the layout canvas): fills the viewer background `#1a1a1a` and draws the grid. This keeps today's z-order (grid below geometry). The layout canvas therefore clears to transparent (Pixi `backgroundAlpha: 0`; the WebGL2 renderer must clear to `(0,0,0,0)`).
  - **overlay** (after the layout canvas): measurement lines/labels, scale bar, coordinate readout, FPS/memory text.
  - Both `position:absolute; inset:0; pointer-events:none`. The layout canvas gets `position:relative` so DOM order sets the stacking (underlay < layout < overlay < later positioned siblings such as panels and comment bubbles).
- Driven only by: viewport state, CSS size (ResizeObserver on the overlay canvas, which is `inset:0` in the layout canvas parent, plus explicit `resize()`), document units, grid visibility, cursor position, measurement data, and per-frame ticks for FPS.
- Renderer interface: `OverlayLayer implements OverlayHost` (`src/lib/overlays2d/OverlayHost.ts`), structurally identical to the `OverlayHost` of the WebGL2 renderer (DevLog-008-02, `src/lib/gl/WebGLRenderer.ts` at `4e916d0`; assignability checked both ways with `tsc`). Members: `onViewportChanged(state, screen)`, `onCursorMoved(screenX, screenY, worldX, worldY)`, `setGridVisible(visible)`, `updateMeasurementOverlay(measurements, active, cursorWorldPos, visible, highlightedId, viewport)`, `onFrame(fps)`, `destroy()`. PixiRenderer drives the layer through the same members. Units are not part of `OverlayHost`; the layer adds `onUnitsChanged(units)` / `setUnits(units)`.
- `onViewportChanged` with a changed `screen` size re-measures the overlay's own CSS box, so a renderer resize (`triggerResize()`, `viewer-resize`) redraws the grid at the new width at once.
- Redraws are coalesced into one `requestAnimationFrame`. Underlay redraws only on viewport/size/grid changes; overlay redraws on any overlay input change. No layout geometry is touched.
- Behavior change (intended, minor): Pixi debounced grid and scale-bar redraw by 50 ms, so the grid froze during a pan and then jumped. The new layer redraws in the next animation frame, so the grid stays attached to the geometry.
- Test hooks: the overlay canvas carries `data-testid="overlay-canvas"` and data attributes (`data-scale-bar`, `data-coordinates`, `data-grid-spacing-dbu`, `data-grid-visible`, `data-fps`, `data-measurement-count`, `data-measurement-labels`, `data-width`, `data-height`) so Playwright can assert the readouts without the test API.

### MinimapSource (`src/lib/overlays2d/MinimapSource.ts`)

- Interface identical to the WebGL2 `createMinimapSource` result (aligned 2026-12-05): `drawInto(ctx: CanvasRenderingContext2D, worldBBox, width, height, layerVisibility?: Map | Record): { instances, proxies, ms }`. `worldBBox` is fitted with one uniform scale `min(width/worldWidth, height/worldHeight)` and centered (Y-up flip). `width`/`height` are backing-store pixels and the context has the identity transform (the WebGL2 source sets absolute transforms, so CSS px with a DPR transform would be wrong).
- The fit extent is not part of the interface (the WebGL2 source has no `getWorldBounds`): `MinimapRenderer.setSource(source, worldBounds)` takes it separately; `GDSDocumentMinimapSource.getWorldBounds()` supplies it for the legacy document.
- `GDSDocumentMinimapSource` implements it from the legacy `GDSDocument`:
  - traversal from `document.topCells` with `composeGDSHierarchyTransform` (absolute STRANS honored), no depth cutoff, no `skipInMinimap` holes, cycle guard by active path;
  - an occurrence whose projected bbox is below `proxyPx` (default 3 target pixels; the minimap target is device pixels) is drawn as a filled bbox in the dominant visible layer color and not descended;
  - AREF records that still carry `arrayCols/arrayRows` (future W1 compatibility adapter does not expand them) are treated as lattices: one proxy for the whole lattice when the projected pitch is below the threshold, otherwise per-element traversal; parser-expanded SREFs (today) work unchanged;
  - polygons are filled per polygon with alpha 0.8 in the layer color (same as the Pixi minimap), 2-point polylines stroked 1 px;
  - `$$$CONTEXT_INFO$$$` cells are not descended (same as today).
- `MinimapRenderer` (Canvas2D) caches the thumbnail in an offscreen canvas and redraws it only on document, layer-visibility or size change. Viewport outline and participant viewports are drawn on top of the cached bitmap on every viewport change.

## TODO

- [x] Read master plan, C3, regression checklist, DevLog-007-02 unit decisions
- [x] Write this design
- [x] Before screenshots (Pixi) of each overlay and the minimap: same fixtures, 1440 x 900, DPR 2
- [x] `OverlayLayer` + pure drawing helpers + unit tests
- [x] `PixiRenderer` delegates overlays; remove pixi overlay containers/texts
- [x] Delete `src/lib/renderer/overlays/*` pixi implementations (replaced)
- [x] `MinimapSource` + `GDSDocumentMinimapSource` + unit tests (transforms incl. absolute STRANS, AREF lattice, proxies)
- [x] Canvas2D `MinimapRenderer`, `Minimap.svelte` wiring (layer visibility, cached bitmap, DPR)
- [x] E2E `e2e/overlays/**`: overlay readouts, grid toggle, measurement flow, minimap render/click-to-navigate
- [x] After screenshots, compare
- [x] W4 findings: grid redraw on resize; iPad white rectangle (root cause found, fixed), regression checks
- [x] Align with W2: `OverlayHost` implemented, `MinimapSource` identical
- [x] Gate: vitest, check, biome (<= 76 warnings), build, Playwright (E2E_PORT=48131), bench Infinera
- [x] Handoff notes, remaining pixi import sites

## Results

Artifacts (git-ignored): `artifacts/devlog-008/2026-12-05-w3-overlays/`.

### Gate (2026-12-05, branch at `c692ae1`)

| Check | Result | Log |
|---|---|---|
| vitest | 41 files, 285 passed, 1 skipped | `gate-vitest-20261205T194651.log` |
| `pnpm check` | 0 errors, 0 warnings | `gate-check-20261205T194651.log` |
| biome | 0 errors, 76 warnings (trunk `5d9af1a` also 76) | `gate-lint-20261205T194651.log` |
| build | ok | `gate-build-20261205T194651.log` |
| Playwright, all specs, desktop + iPad | 35 passed, 1 skipped (touch measurement) | `gate-playwright-20261205T195418.log` |

New Playwright checks (`e2e/overlays/overlays.spec.ts`, both projects): canvas order underlay/layout/overlay; grid spacing and scale bar equal the documented rules for the settled viewport; coordinate readout at the canvas center equals the world viewport center (hover devices); `G` toggles the grid; resize regression (wrapper shrunk to 60 %: overlay width follows, backing width = CSS width x DPR, underlay opaque at the new right edge, grid spacing consistent); white-block regression (canvases only, top-right 320 x 200 px, near-white fraction < 0.002); measurement with Shift axis snap (count 1, label = drag length); minimap renders, keeps its thumbnail on viewport change, click at center navigates to the layout center (2 % tolerance).

### Benchmark, Infinera (`scripts/devlog-008/bench_viewer.mjs`, 1440 x 900, DPR 2, hardware GPU)

| Run | Repeats | First frame ms | Heap after MB | Zoom p50 / p95 / max ms | Pan p50 / p95 / max ms | Settle max ms |
|---|---|---|---|---|---|---|
| trunk `5d9af1a` (w3-before) | 3 | 1969 | 652 | 16.7 / 48.3 / 50.0 | 31.6 / 34.8 / 35.3 | 133.6 |
| trunk `5d9af1a` (w3-before2) | 5 | 1898 | 626 | 16.7 / 34.7 / 35.4 | 16.7 / 35.3 / 49.9 | 133.4 |
| this branch (w3-after) | 5 | 1440 | 414 | 16.7 / 33.4 / 33.7 | 16.7 / 33.6 / 33.8 | 50.0 |

No frame-time regression. First frame -24 % and heap -34 % because the second Pixi `Application` (minimap) is gone. Summaries: `summary-w3-after-20261206T035736.json`, `bench-trunk/summary-w3-before*-*.json`. Fit screenshots `infinera-fit-w3-after.png` and `bench-trunk/infinera-fit-w3-before.png` are identical apart from FPS/Mem digits.

### Visual comparison (Pixi before vs Canvas2D after)

`screens/` holds before/after pairs for `transformed_sref`, `skewed_aref` and Infinera (fit, zoom, grid off, scale bar, coordinates, FPS, measurement, minimap, clean viewer); `screens/compare/*-compare.png` and `diff-stats.json` for `transformed_sref` (changed pixel fraction: viewer-clean 0.001, zoom 0.001, grid off 0.001, measurement 0.001, scale bar 0.002, fit 0.006, coordinates 0.015, minimap 0.024, FPS 0.038 (digits differ)). Captured at `abc9e60` (before the `5d9af1a` merge and the interface alignment; neither changes overlay drawing). Text extents within 1-2 device px; Pixi text renders slightly heavier. The minimap is sharper (DPR-aware backing store).

### Minimap correctness (Infinera, per-layer mask IoU vs gdstk flattened reference, 400 px)

`minimap-mask-iou-20261205T193914.json`: area-weighted IoU exact traversal 0.979, with proxies (production path) 0.970, legacy Pixi minimap 0.772. Worst layers legacy: 83:0 0.000, 44:0 0.001, 43:0 0.011, 66:0 0.262 (new 0.975 / 0.896 / 0.901 / 0.913). Lowest new layer 40:0 0.735 (legacy 0.614): thin features at 400 px. Legacy errors came from its own rotation/mirror/magnification accumulation and depth cutoff. All-layer draw: 5805 polygons, 202,042 proxies, 133.8 ms (once per document/visibility/size change).

### iPad white rectangle (W4 finding 2): root cause

The white box is the main canvas FPS/Mem pixi `Text`, and it renders white only while the second Pixi `Application` (the former Pixi minimap) exists on the page (probe below). Likely shared Pixi global text/texture state between the two applications; the exact mechanism inside Pixi was not traced. W4 also saw it in embed mode; that mode was not probed separately here. Probes: `ipad-probe-before-normal.png` (white box), `ipad-probe-before-nominimap.png` (no minimap: FPS/Mem render correctly), `ipad-probe-after.png` (this branch: none). Fixed by this workstream: no pixi `Text` and no second Pixi application remain. Regression: the white-block e2e check.

### Grid not redrawn after resize (W4 finding 1)

`PixiRenderer.resize()`/`triggerResize()` now call `overlayLayer.resize()` and push `onViewportChanged(state, screen)`; the layer also has a ResizeObserver on its own canvas. Regression: the resize e2e check.

### Remaining pixi import sites (verified with grep at `c692ae1`)

- `src/lib/renderer/PixiRenderer.ts`
- `src/lib/renderer/rendering/GDSRenderer.ts`
- `src/lib/renderer/viewport/ViewportManager.ts` (type import)
- `src/lib/renderer/overview/OverviewPixiLayer.ts` (overview prototype)
- tests: `tests/renderer/GDSRenderer.completeness.test.ts`, `tests/renderer/PixiRenderer.documentLifecycle.test.ts`, `tests/renderer/ViewportManager.test.ts`

## Cross-workstream requests

- No `ViewerCanvas` change was needed.
- PixiRenderer behavior changes inside W3 scope: `backgroundAlpha: 0` (the underlay paints `#1a1a1a` and the grid); the stage holds only the main container (`addChildAt(mainContainer, 0)` on re-render swap); grid redraws every animation frame instead of a 50 ms debounce.
- W2 (WebGL2): (a) clear to `(0, 0, 0, 0)`; (b) attach with `renderer.setOverlayHost(new OverlayLayer(canvas, { fpsUpdateIntervalMs }))`; (c) `OverlayHost` has no units member: please add optional `onUnitsChanged?(units: { database: number; user: number })` and call it on each document/source load (OverlayLayer already implements it); until then the glue must call `layer.setUnits(renderer.getDocumentUnits())` after each load, or µm readouts use the 1 nm default; (d) `minimapSource.ts` comment says "width x height CSS px", but the implementation sets absolute transforms, so callers must pass backing-store pixels with an identity transform (what `MinimapRenderer` does); suggest fixing the comment; (e) `Minimap.svelte` builds a `GDSDocumentMinimapSource`; to use the WebGL2 source, pass `createMinimapSource(getPreparedScene, getRootCellIds)` and the render-scope bounds to `MinimapRenderer.setSource(source, bounds)`.
- W4 / renderer owners: PixiRenderer `getViewportState()` / `getPublicViewportBounds()` report the provisional container transform (scale 1, y = canvas height in device px) while an LOD re-render is in flight; the test API can read a wrong viewport for a few frames. Pre-existing; the overlays skip that state; the WebGL2 renderer replaces it.
- Minimap now honors layer visibility and layer colors (the Pixi minimap ignored visibility); intended.

## Handoff

- Overlay API for any renderer: construct `new OverlayLayer(layoutCanvas, options)` after the layout canvas is in the DOM; feed it through `OverlayHost` members plus `onUnitsChanged`; call `destroy()` (or `OverlayHost.destroy`) on teardown.
- Minimap: `MinimapRenderer.init(canvas)`, `setSource(source, worldBounds)`, `setLayerStyle(visibility, styleKey)`, `updateViewportOutline`, `updateParticipantViewports`, `resize(w, h)`. Thumbnail redraw count is exposed as `data-minimap-renders`.
- Capture tooling: `e2e/overlays/visual-capture.mjs` (before/after screenshots).

## Progress

- 2026-12-05: Recon done. Overlays are five pixi classes driven by `PixiRenderer` (grid in a Y-flipped container under the layout, measurement/scale bar/texts in screen space above it, FPS ticked by the Pixi ticker). Minimap is a separate Pixi `Application` with legacy rotation/mirror/mag accumulation, depth start 3 for hierarchical files, max depth 10 and `skipInMinimap` culling; layer visibility sync disabled.
- 2026-12-05: Before screenshots captured; `OverlayLayer`, drawing helpers, `MinimapSource`, Canvas2D `MinimapRenderer` landed with unit tests; pixi overlay classes deleted (`a6e3a35`). Trunk `3759fe3` merged (`abc9e60`).
- 2026-12-05: W4 findings: iPad white rectangle traced to the second Pixi application; resize redraw fixed; e2e regression checks added (`685b8d9`). Minimap mask IoU measured.
- 2026-12-05: Trunk `5d9af1a` merged (`d318627`). Aligned with W2: `OverlayLayer implements OverlayHost`, `MinimapSource` identical to the WebGL2 source (`bfdbbb9`). Fixed e2e assumptions (parsed DBU is 9.99...e-10, Shift snap keeps the drag length, provisional viewport during LOD re-render) (`c692ae1`).
- 2026-12-05: Gate green; Infinera bench: no frame-time regression, first frame 1898-1969 -> 1440 ms, heap 626-652 -> 414 MB.
