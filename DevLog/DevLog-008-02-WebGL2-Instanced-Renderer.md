# DevLog-008-02: WebGL2 Instanced Renderer (W2)

**Date**: 2026-12-05
**Status**: Wave 0 core complete (2026-12-05); Wave 1 wiring, overlays/minimap hookup and performance work complete (2026-12-05)
**Branch / worktree**: `feature/devlog-008-webgl` / `gdsjam-webgl` (trunk `feature/devlog-008-integration@c56f779` merged: W1 store, W3 overlays and minimap, W4 side panel)
**Master plan**: [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md) (contracts C1, C2, C3 are binding; this workstream implements C3)
**Dev port**: 48121

## Scope (Wave 0)

New files only: `src/lib/gl/**`, `tests/gl/**`, `e2e/gl/**`, dev harness `gl-harness.html` + `src/dev/glHarness.ts` (not part of the production build: Vite builds only `index.html`).
Not touched: `PixiRenderer.ts`, `GDSRenderer.ts`, `ViewerCanvas.svelte`, `App.svelte`, `GDSParser.ts`, overlays.

## Conventions replicated from the Pixi path (read from code, 2026-12-05)

| Item | Pixi source | WebGL2 renderer |
|---|---|---|
| World units | integer DBU, Y-up (`types/gds.ts`) | same |
| Viewport state | `mainContainer.{x, y, scale.x}`; `scale.y = -scale` | `{x, y, scale}` with `screenX = x + wx*scale`, `screenY = y - wy*scale` (CSS px) |
| Viewport bounds | `ViewportManager.getViewportBounds` | `minX = -x/s`, `maxX = (W-x)/s`, `maxY = y/s`, `minY = (y-H)/s` |
| Collaboration wire | `{x, y, scale, width, height}` | unchanged (same `getViewportState`) |
| Zoom | wheel factor 0.9/1.1 at cursor, `ZoomLimits.clampZoomScale` (1 nm .. 1 m scale bar) | reuses `ZoomLimits` and the DOM `InputController` (mouse, touch, keys) unchanged |
| Fit | `getLocalBounds()` of drawn geometry, `0.9 * min(W/bw, H/bh)` | same formula on the render-scope hierarchical bounds |
| Background | `0x1a1a1a` | same |
| Layer color | `generateLayerColor`: HSL(hue = (layer*137 + datatype*53) mod 360, 70%, 60%) stored in `layer.color` | taken from the source layer color string, same values |
| Fill | `fill({ color, alpha: 0.7 })`, no stroke in fill mode | premultiplied `(rgb*0.7, 0.7)`, `blendFunc(ONE, ONE_MINUS_SRC_ALPHA)` |
| Outline mode | `stroke({ width: 2 CSS px, alpha: 1 })` | constant-width screen-space quads, default 1 CSS px per C3 (configurable) |
| 2-point paths | drawn as lines even in fill mode | edges of zero-triangle polygons drawn as lines in fill mode |
| Layer visibility | `window` event `layer-visibility-changed` `{detail: {visibility}}` | same listener |

## Design

### Data flow

```
RenderSource (C2-shaped, typed arrays)        <- W1 store via trivial adapter at merge
   -> prepareScene()   topo order, cycle guard, recomputed hierarchical bboxes,
                       subtree layer bitsets, dominant layer, absolute-STRANS taint
   -> traverseFrame()  pure TS, float64 transforms, culling, proxies, AREF ranges,
                       safety cap; output packed RTE float32 instance lists
   -> GLBackend.draw() lazy per-(cell, layer) upload, one drawElementsInstanced per
                       (cell, layer) per pass, proxies per layer, highlight/spotlight
```

### RenderSource (`src/lib/gl/renderSource.ts`)

- Dense `layerId`, `cellId`; string table for instance names.
- Per cell: `origin` (Float64, = local-bbox min), `localBBox`, `hierarchicalBBox`, `batches[]` (one per layer present locally), `refs` (SoA).
- Per batch: `positions: Float32Array` relative to the cell origin, `triangles: Uint32Array`, `edges: Uint32Array` (vertex-index pairs), `polygonVertexStart`, `polygonTriangleStart` (index entries, multiples of 3, same unit as W1's `LayerBatch`), `polygonBBox: Float64Array(4n)` cell-local DBU.
- Per cell refs: `child`, `affine` (a, b, c, d, tx, ty with `x' = a x + c y + tx`, same as `AffineTransform`), `kind`, `cols`, `rows`, `colPitch`/`rowPitch` (per-element step vectors, parent coordinates), `nameIndex` (-1 = none), `ordinal`, `flags` (mirror 1, absolute magnification 2, absolute rotation 4; same bit values as W1's `REF_FLAG_*`), `rotation`, `magnification`.
- Synthetic builder (`syntheticScenes.ts`) for tests and the harness, plus a legacy `GDSDocument` adapter (dev path; W1 replaces it).

### Frame traversal (`src/lib/gl/traversal.ts`)

- Explicit stack, float64 `W` per frame plus decomposed (parity, rotation, magnification) for absolute STRANS.
- Node visit: cull hierarchical bbox (world AABB of transformed hbbox) against the viewport; if the projected max dimension < `proxyPx` (default 3 CSS px) emit a proxy (dominant visible layer color) and stop; else emit one instance for the cell (if it has local geometry) and push children.
- AREF: map the viewport into the parent-local frame (parallelogram), Minkowski-expand by the element bbox, map into lattice coordinates with `M^-1 = [colPitch rowPitch]^-1`, intersect per row to get exact column intervals for skewed lattices. Degenerate 1-D lattices substitute a perpendicular dummy vector. Collapsing: element < proxyPx and both pitches < proxyPx -> one proxy for the visible region; one pitch < proxyPx -> one strip proxy per visible row/column; otherwise per-element proxies or full descent. Region and strip proxies are lattice-aligned parallelograms (4 corners) that contain every element box of the index range (element half-box support in the lattice basis plus half a device pixel); nearly collinear lattices (|det| of the unit basis < 0.05) fall back to an AABB.
- Relative-to-eye: instance translation `W.t + W.L * cell.origin - cameraCenter` computed in float64, then stored as float32.
- Safety cap: if instances + proxies (or enumerated AREF elements) exceed `maxFrameItems` (400,000), abort, multiply `proxyPx` by 2, switch proxies to per-layer screen bins coalesced into run boxes, restart; report `capHits` and the effective `proxyPx`. Never drops geometry, except: after `maxCapRetries` (12) the cap is lifted, and past `HARD_ELEMENT_LIMIT` (1,000,000) enumerated AREF elements the frame is truncated and `telemetry.truncated` is set (only reachable for huge arrays of absolute-STRANS cells, which cannot be proxied).
- Subtrees with no visible layer are skipped. Cycles are broken at prepare time (refs that close a cycle are skipped and reported).
- Absolute STRANS: world rotation/magnification = the reference's own values (parent rotation/magnification ignored), mirror parity composes, origin transformed by the full parent. Cells whose subtree contains absolute references are never culled or proxied by their own (context-dependent) bbox; their children are.

### WebGL2 backend (`src/lib/gl/glBackend.ts`, `shaders.ts`)

- Context `{antialias: true, alpha: false, premultipliedAlpha: true}`, DPR-sized drawing buffer, ResizeObserver on the parent, context-loss/restore (drop GPU caches, re-upload lazily).
- Fill: VAO per (cell, layer) with positions + index buffer (Uint16 when possible), instance attributes re-pointed into one per-frame instance buffer.
- Outline: vertex pulling, edges stored as an RGBA32F texture (x0, y0, x1, y1) per (cell, layer); 6 vertices per edge expanded to a screen-space quad of constant CSS-px width with square caps; `drawArraysInstanced`.
- Proxy: instanced convex quad (4 RTE corners, 32 B per proxy, two vec4 attributes), one draw per layer. AABB proxies are grown to at least 1 device px on the CPU (`devicePixelCss = 1/DPR`).
- Highlight: per highlight set, a sub-traversal from each resolved occurrence, drawn with a color override; spotlight dims the scene with a full-screen quad before the highlight pass.
- GPU memory accounting per batch; optional LRU eviction above a budget.
- Timer query (`EXT_disjoint_timer_query_webgl2`) when available.

### Picking (`src/lib/gl/picking.ts`)

- Same traversal against a tolerance box (CSS px -> DBU). Occurrences below `proxyPx` are proxy hits. Otherwise inverse-transform to cell-local, candidate polygons from a per-batch uniform grid (built lazily for batches with many polygons), even-odd point-in-polygon on the typed arrays, edge-distance tolerance.
- Result: leaf-to-root `PickHit[]` with C1 paths built from the source string table.

## TODO

- [x] Study Pixi path, viewport, controls, layout helpers, reference rasterizer (2026-12-05)
- [x] Probe headless Chromium WebGL2 (2026-12-05)
- [x] `renderSource.ts` interface + validation
- [x] `syntheticScenes.ts` builder + scenes (AREF 1000x100, deep 8 levels, near 2^31, transforms + absolute STRANS, many tiny cells, skewed AREF)
- [x] `prepareScene.ts`
- [x] `traversal.ts` + AREF ranges + cap + telemetry; lattice-aligned quad proxies
- [x] `paths.ts` C1 segment naming, escaping, parse, resolve
- [x] `picking.ts`
- [x] `glBackend.ts`, `shaders.ts`
- [x] `WebGLRenderer.ts` (C3 API, Pixi method names), `minimapSource.ts` (W3 `MinimapSource`)
- [x] Legacy `GDSDocument` adapter with triangulation (dev); grid-accelerated ear clipping
- [x] Vitest units (traversal, AREF, culling, picking, paths, triangulation): 27 tests
- [x] Harness page + harness API
- [x] Playwright screenshots + no-gap check vs `referenceRasterizer.ts`: 24 specs
- [x] Benchmark + `DevLog/benchmarks/devlog-008/webgl-core-2026-12-05.md`
- [x] Fresh-context audit; findings fixed (see progress 19:30)
- [x] Wave 1 wiring plan, handoff notes
- [x] Wave 1: merge trunk `5d9af1a`, then `c56f779` (W3)
- [x] Wave 1: zero-copy `fromLayoutGeometry`, W1 `instancePath.ts`, `VITE_RENDERER=webgl|pixi` (default pixi), shared `ViewerRenderer` type, `waitForRenderIdle` awaits `whenRenderIdle`
- [x] Wave 1: W3 `OverlayLayer` attached in webgl mode, transparent GL clear, `onUnitsChanged`, WebGL2 minimap source in `Minimap.svelte`
- [x] Wave 1: full Playwright suite green in both modes; gate (vitest, `pnpm check`, biome 76 warnings, build)
- [x] Perf (a): sg13g2 GPU attribution (fill overdraw; outline skip and per-layer batching do not apply)
- [x] Perf (b): Infinera long frames root-caused (V8 MajorGC, not uploads); per-frame allocation 5.27 MB -> 0.10 MB
- [x] Perf (c): spatial chunks with per-chunk origins; 30 mm / 1 nm / 501k-polygon scene exact at 1 DBU/px
- [x] Perf (d): impostors deferred (see Open issues)
- [x] App benchmark `DevLog/benchmarks/devlog-008/webgl-app-2026-12-05.md`
- [ ] Traversal speed on dense fits (deep-8 6.4 ms, tiny-cells 6.4 ms vs 4 ms target)

## Progress log

- 2026-12-05 18:38 PST: Worktree installed. Headless Chromium probe: the `chromium` channel (new headless) and the bundled headless shell with `--use-angle=metal --enable-gpu --ignore-gpu-blocklist` both report `ANGLE Metal Renderer: Apple M4 Pro` with `EXT_disjoint_timer_query_webgl2`. The plain headless shell defaults to SwiftShader without the timer query. Playwright specs use the `chromium` channel; the benchmark uses the baseline's flags so the numbers are comparable.
- 2026-12-05 (core, commits `465be38`, `f56f815`): render source, traversal, AREF lattice ranges, paths, picking; WebGL2 backend, shaders, legacy adapter. Bug found by coverage tests: instances emitted when the hbbox met the view but the local geometry did not; fixed with local-bbox culling before emission.
- 2026-12-05 (`049e54c`): `WebGLRenderer`, minimap source, dev harness, quad proxies. The first fit screenshots showed skewed and rotated AREFs collapsing to large axis-aligned boxes, so region and strip proxies became lattice-aligned parallelograms. The coverage oracle now accepts single-quad containment or a union of axis-aligned quads.
- 2026-12-05 (`72ede57`): Playwright specs.
  - Screenshots of fit, zoom, pan, outline, highlight + spotlight per scene. A blind zoom at the screen center was empty for the sparse scenes, so the zoom state flies to a known occurrence instead.
  - No-gap check on 19 crops.
  - Pick chain, layer toggle, context loss/restore, render-idle tests.
  - The 45-degree diamond edges in the skewed scene pass exactly through half-integer pixel centers, giving 56 "missing" pixels at 3 DBU/px. These are now classified exactly (BigInt) as `boundaryTies`, which GL's top-left rule resolves.
- 2026-12-05 (`5649481`): the corpus benchmark found two bugs.
  - Infinera rendered nothing. The adapter computed top cells as "not referenced", but `$$$CONTEXT_INFO$$$` references `infinera_pic`. The adapter now uses `document.topCells`. Separately, harness sources with an unchanged scope kept stale fit bounds.
  - The adapter took 1,269 ms on Infinera, 1,166 ms of it O(n^2) ear clipping on waveguide polygons with up to 3,980 vertices. A uniform grid over the ring bounds the ear test to nearby vertices: 158 ms, 0 fallbacks and 0 area mismatches on all 1,992 polygons, both before and after.
  - Stream buffers are now counted in the GPU memory telemetry.
- 2026-12-05 (`d7fd2a7`): read the trunk's W1 types and the C1 amendment.
  - C1: the root path is now `/` and instance names are percent-escaped.
  - Reference flag bits and `polygonTriangleStart` units now match W1's `LayoutGeometry`.
- 2026-12-05 19:30 PST (`4a1a82d`): fresh-context audit, 1 bug + 3 risks + 2 nits, fixed as follows.
  - Bug: a collapsed-array pick from empty space past the last element returned the array. Fixed: the hit now requires a non-empty per-row interval; regression test added.
  - Risk: unbounded AREF enumeration of absolute-STRANS cells. Fixed: enumeration counts toward the frame cap, with a hard truncation limit; regression test added.
  - Risk: stale document scope after `setRenderSource`. Fixed.
  - Nit: `parsePath` trimmed paths. Fixed (spaces are legal in names).
  - Left as is: degenerate collinear AREFs with more than 1e6 elements draw as one whole-array box at every zoom (coarse, never a gap).

- 2026-12-05 (Wave 1, `da5b5c2`, `0efc64e`): merged trunk `5d9af1a`.
  - `fromLayoutGeometry.ts`: zero copies, WeakMap-cached.
  - `paths.ts` now delegates naming, escaping and parsing to W1's `instancePath.ts`. A test compares more than 1,000 segments with W1's `formatSegment` and resolves the 60 Infinera golden paths.
  - `initializeViewerRenderer.ts`: `VITE_RENDERER` selection and the `ViewerRenderer` type; consumers switched to type-only imports.
  - `e2eTestApi`: `waitForRenderIdle`, `setWorldViewport` and `fitToView` await `whenRenderIdle`; added `getRendererKind()`.
  - No-gap ties: SwiftShader snaps vertices at 1/16 px (Vulkan minimum), so pixel centers within 1/16 px of an edge are now boundary ties. This replaces the exact BigInt test.
  - gl specs skip outside the `chromium-gl` project.
- 2026-12-05 (`469b2f0`, `a21824c`): merged trunk `c56f779` (W3).
  - The GL canvas clears to (0, 0, 0, 0) (`transparentBackground`; readbacks stay opaque).
  - `initializeViewerRenderer` attaches `new OverlayLayer(canvas, {fpsUpdateIntervalMs})` in webgl mode.
  - `OverlayHost.onUnitsChanged` is called on every document or source load and when a host is attached.
  - `Minimap.svelte` uses `createMinimapSource` plus the render-document bounds in webgl mode, re-armed by a scene version that ViewerCanvas bumps after each completed render.
  - `viewer-smoke.spec.ts`: the two Pixi-only assertions are gated on `getRendererKind()`. Under webgl, the complete overview is null and `deep_hierarchy.gds` renders `complete` with no warning (C3).
  - Screenshots checked: Infinera with grid underlay, scale bar, FPS/memory, minimap thumbnail and performance panel.
- 2026-12-05 (`f4ce9ac`, `52af760`): Infinera long frames. Trace evidence and the allocation profile are in the benchmark file.
  - Lattice functions got allocation-free `*Into` variants.
  - Traversal and backend keep scratch arrays.
- 2026-12-05 (`147638e`): spatial chunks.
  - `chunking.ts`, draw units in `PreparedScene`, optional `RenderBatch.origin`.
  - The builder emits exact chunks; prepare-time split for unchunked sources.
  - `PickHit.batchIndex` added.
  - New `flat-30mm` scene in unit tests, renderer screenshots and no-gap crops.
- 2026-12-05 (`f690ff4`): PerformancePanel shows instances/proxies, draw calls, CPU/GPU frame and GPU memory in webgl mode (budget/LOD rows are Pixi-only).

## Wave 1 results

Gate (final state, `f690ff4` plus this DevLog):
- vitest (whole repo): 47 files, 324 passed, 1 skipped.
- `pnpm check`: svelte-check 0 errors, 0 warnings; tsc node and e2e clean.
- biome on `./src`: 76 warnings, 0 errors (trunk `c56f779`: 76).
- `pnpm build`: OK in both modes. The chunk-size warning is pre-existing (also in the baseline build log).

Playwright, port 48121, logs in `artifacts/devlog-008/w2-wave1-2026-12-05/`:
- Default (pixi) root config: 35 passed, 55 skipped, 0 failed. The skips are the gl specs (27 x 2 projects, they run in their own config) plus 1 pre-existing skip.
- `VITE_RENDERER=webgl` root config: 35 passed, 55 skipped, 0 failed. This includes the overlay specs and the minimap spec.
- gl config (`-c e2e/gl/playwright.config.ts`): 27 passed (24 + flat-30mm renderer screenshots + 3 flat-30mm no-gap crops).
- History of webgl-mode failures, all fixed in scope:
  - Before W3 landed: 4 failures, all `viewer-smoke.spec.ts` on desktop and iPad: `:28` `getCompleteOverviewTelemetry()` is null under webgl; `:102` expects `partial-depth`, but C3 renders `deep_hierarchy.gds` completely.
  - Fixed by gating those assertions on `getRendererKind()` (spec outside the original W2 file list; edited to reach the 100%-green target).
  - No failure needed overlays or the minimap once W3 landed.
- One pixi-mode flake earlier in the day: viewer-smoke "Render did not become idle within 15000 ms" on desktop in one of 4 full runs. It passed alone twice and in all later full runs; treated as contention.

## OverlayHost and MinimapSource (exact signatures)

`src/lib/gl/WebGLRenderer.ts` (W3's `src/lib/overlays2d/OverlayHost.ts` is structurally identical; `OverlayLayer` implements both):

```ts
export interface OverlayHost {
	onViewportChanged?(state: ViewportState, screen: { width: number; height: number }): void;
	onCursorMoved?(screenX: number, screenY: number, worldX: number, worldY: number): void;
	setGridVisible?(visible: boolean): void;
	updateMeasurementOverlay?(
		measurements: Map<string, DistanceMeasurement>,
		activeMeasurement: ActiveMeasurement | null,
		cursorWorldPos: { worldX: number; worldY: number } | null,
		visible: boolean,
		highlightedMeasurementId: string | null,
		viewport: ViewportState,
	): void;
	onFrame?(fps: number): void;
	/** Document units changed (every document or source load). */
	onUnitsChanged?(units: { database: number; user: number }): void;
	destroy?(): void;
}
```

`src/lib/gl/minimapSource.ts`:

```ts
export interface MinimapSource {
	/**
	 * Draw the render scope into `ctx`, fitting `worldBBox` (uniform scale,
	 * centered) into width x height pixels of the context's backing store (not
	 * CSS px). `ctx` must have the identity transform; `drawInto` does not clear.
	 */
	drawInto(
		ctx: CanvasRenderingContext2D,
		worldBBox: BoundingBox,
		width: number,
		height: number,
		layerVisibility?: ReadonlyMap<string, boolean> | Readonly<Record<string, boolean>>,
	): { instances: number; proxies: number; ms: number };
}

export function createMinimapSource(
	getScene: () => PreparedScene | null,
	getRoots: () => readonly number[],
	options: MinimapSourceOptions = {}, // { proxyPx?: number; maxFrameItems?: number; fillAlpha?: number }
): MinimapSource;
```

Viewport states: `WebGLRenderer.getViewportState()` always returns the transform of the frame being drawn. There is no deferred re-render and no provisional transform. `flyTo` animation steps are real displayed states.

## Evidence

- Unit tests: `pnpm exec vitest run tests/gl`, 27/27 pass.
  - Coverage oracle: every occurrence in view is either instanced exactly or contained in a proxy; nothing spurious, nothing duplicated.
  - Scenes: AREF zoomed and fit, deep-7, skewed random cameras, tiny cells, culling, cap + coalescing, hidden layers, far precision, absolute STRANS, cycles/unresolved.
  - `composeChildFrame` matches `composeGDSHierarchyTransform` over 500 random trials.
  - Also covered: C1 naming/escaping/resolution, picking, triangulation.
- Browser: `pnpm exec playwright test -c e2e/gl/playwright.config.ts` (port 48121), 24/24 pass. Raw output in `artifacts/devlog-008/w2-gl-2026-12-05-final2/`; screenshots reviewed from `w2-gl-2026-12-05-e2e3/screens/`.
- No-gap check: 19 crops over 6 scenes at 1-3001 DBU/px.
  - Aliased frames: 0 missing pixels in every crop.
  - MSAA x4: 0 missing (the tolerance allows 0.5% of reference-covered pixels).
  - 56 boundary ties on the 45-degree diamond crop.
  - "Extra" pixels come only from proxies and outlines.
- Benchmark: `DevLog/benchmarks/devlog-008/webgl-core-2026-12-05.md`.
  - All zoom/pan frames stay at vsync except two unexplained Infinera frames (30.9 ms and 27.7 ms).
  - Infinera first frame 342 ms vs Pixi 1,988 ms; heap 6.1 MB used + 6.3 MB backing (document not retained) vs 539 MB.
  - 1000 x 100 AREF: 0 errors vs Pixi `failed`.

## Decisions

1. Proxies are convex quads, not AABBs. Collapsed skewed or rotated lattices otherwise covered large empty areas at fit.
2. Outline mode width is 1 CSS px (C3). Pixi strokes 2 CSS px; `DrawStyle.outlineWidthCss` can restore 2 if the old look is wanted.
3. The proxy color is the subtree's dominant visible layer (C3 option "dominant layer color"), so a collapsed multi-layer AREF shows one color at fit.
4. Tainted (absolute-STRANS) subtrees are never culled or proxied by their own bbox, because that bbox depends on placement; their children are.
5. Root path is `/`; `""` is accepted on input.
6. `RenderSource` keeps its own field names (`refs`, `colPitch`), but bit values and units match W1's `LayoutGeometry`. The Wave 1 adapter is then a field rename with zero copies, except layer colors, which W1 does not carry.
7. Benchmarks use the baseline's Chromium flags; Playwright specs use the `chromium` channel. Both give ANGLE Metal with timer queries.
8. The dev harness is a second Vite HTML entry, served by `pnpm dev` only. `pnpm build` emits `index.html` alone (verified: no harness in `dist`).

## C3 deviations

- `pick` returns `PickHit[]` (leaf-to-root) via `pick()`; `pickAll()` additionally returns all candidate chains best-first. `PickHit` adds `rootCellId` and `kind` ("polygon" | "proxy" | "occurrence") to the C3 fields.
- `setHighlight(sets)` returns `{unresolved: string[]}`; `flyTo(bbox, {animate, durationMs, padding})` takes optional options.
- `toggleGrid` and `updateMeasurementOverlay` only forward to an `OverlayHost` (W3); `getCompleteOverviewTelemetry` returns null (Pixi prototype only).
- `getPerformanceMetrics` keeps the legacy fields (`polygonBudget = Infinity`, `currentDepth = -1`) and adds `renderer`, `instances`, `proxies`, `drawCalls`, `trianglesDrawn`, `traversalMs`, `cpuFrameMs`, `gpuFrameMs`, `capHits`, `effectiveProxyPx`, `gpuBytes`, `gpuStreamBytes`, `residentBatches`.
- Truncation past `HARD_ELEMENT_LIMIT` (see Safety cap) is the only case that can leave a gap; it is reported in telemetry.

## Wave 1 wiring plan

1. Merge `feature/devlog-008-integration` (W1 store `f0e2b06`) into this branch.
2. `src/lib/gl/fromLayoutGeometry.ts`: `LayoutGeometry` -> `RenderSource`, field renames without copies:
   - `references` -> `refs`
   - `colVector`/`rowVector` -> `colPitch`/`rowPitch` (both per-element steps)
   - `REF_SREF`/`REF_AREF` -> kinds 0/1
   - cols/rows as Uint16
   - layer colors from `generateLayerColor`, the same as the parser
   - `topCellIds` from W1 (context cells already excluded)
   - batches as is (same units)
3. Replace `paths.ts` naming, parsing and escaping with W1's `src/lib/geometry/instancePath.ts`, so the strings are identical by construction (C1).
4. `initializeViewerRenderer.ts`: choose `WebGLRenderer` when `import.meta.env.VITE_RENDERER === "webgl"`. Pass `sourceProvider` so `renderGDSDocument(document)` uses `gdsStore.geometry` when present and falls back to the legacy adapter.
5. Introduce a `ViewerRenderer` type (the C3 method set shared by `PixiRenderer` and `WebGLRenderer`) and switch the type-only imports in these consumers:
   - `App.svelte` (`activeRenderer`)
   - `PerformancePanel.svelte` (`getPerformanceMetrics`)
   - `MobileControls.svelte` (`fitToView`, `toggleFill`, `toggleGrid`)
   - `ViewerCanvas.svelte`: `getPublicViewportBounds`, `updateMeasurementOverlay`, `getScreenDimensions`, `setViewportState`, `unloadDocument`, `renderGDSDocument`, `setViewportLocked`, `setViewportCenter*`, `triggerResize`
   - `ViewerCommentController.ts`, `ViewerMeasurementController.ts` (`getViewportState`/`setViewportState`)
   - `setupViewerCollabSync.ts` (`setOnViewportBlocked`, `getScreenDimensions`, viewport state)
   - `e2eTestApi.ts`
6. `e2eTestApi.ts` (W2 owns it in Wave 1, additive):
   - `waitForRenderIdle` also awaits `renderer.whenRenderIdle()` when the method exists, so deferred re-renders after view changes are covered.
   - `getRendererMetrics` passes the new metrics through.
   - `bench_viewer.mjs` already needs `getPerformanceMetrics`, `fitToView` and `get/setPublicViewportBounds`; `WebGLRenderer` implements all of them.
7. W3 integration:
   - `WebGLRenderer.setOverlayHost(host)` with `onViewportChanged(state, screen)`, `onCursorMoved`, `setGridVisible`, `updateMeasurementOverlay`; aligned to W3's `OverlayLayer` names at merge.
   - Minimap: `createMinimapSource(() => renderer.getPreparedScene(), () => renderer.getRootCellIds())` gives `drawInto(ctx, worldBBox, w, h, layerVisibility)`. It uses the same traversal (proxyPx 2, cap 20,000), so its cost is bounded by minimap pixels.
8. Diagnostics: no budget or depth banner (C3). Unresolved, cyclic and unsupported diagnostics keep their banner via `buildRenderDiagnostics`.

## Cross-workstream requests

Wave 1 (new):
- W1 / `geometryParse.ts`:
  - Pass `expandArrays: false` to `toLegacyDocument` when `VITE_RENDERER=webgl`. The WebGL2 path reads the store, and the expanded legacy document dominates the app heap (Infinera 36.4 MB). Any remaining legacy-document consumers (scene index, minimap fallback, statistics) must accept unexpanded `arrayCols`/`arrayRows`.
  - Optional, for exactness beyond 2^24 DBU: emit per-tile `LayerBatch`es with an exact float64 `origin`, mirroring the optional `RenderBatch.origin`. `fromLayoutGeometry` would pass them through unchanged. Today a W1 cell wider than 2^24 DBU is rounded at the store; the renderer's prepare-time split restores culling but cannot restore exactness.
- W8 / test owners: `viewer-smoke.spec.ts` now branches on `api.getRendererKind()` for the two Pixi-only assertions. Keep that pattern for new renderer-specific tests.

Wave 0:

- W1:
  - Confirm `colVector` = GDS displacement / count (matches); `polygonTriangleStart` in index entries (matches now).
  - Polylines carry `POLY_FLAG_POLYLINE` with zero triangles; the renderer draws zero-triangle polygons as lines in fill mode (compatible).
  - The legacy `CellInstance` carries no instance name, so legacy-adapter paths are all `@ordinal`; named paths need the store.
- W3: `OverlayHost` above is the proposed delegate surface. `MinimapSource.drawInto` matches the requested signature.
- W6/W7:
  - `pick`/`pickAll`/`setHighlight`/`setSpotlight`/`getOccurrenceBBox`/`flyTo` are live on `WebGLRenderer`.
  - Whole-array highlight works (`/arr` without suffix).
  - Highlight style is `{color, fillAlpha?, outlineWidthPx?}`.
- W8: compare against the Pixi baseline with `bench_viewer.mjs --env VITE_RENDERER=webgl` once wired. The harness numbers exclude the retained `GDSDocument`.

## Open issues

1. Traversal on dense fits is above the 4 ms target:
   - deep-8: 87,381 items, 6.4 ms
   - tiny-cells: 100,000 proxies, 6.4 ms
   - Proposed fix: per-cell low-resolution occupancy impostors for subtrees under about 16 px, so visits are bounded by screen pixels.
2. sg13g2 GPU time (9.7 ms at fit in the app, 14 ms p95 in harness motion) is fill overdraw: about 30 translucent fragments per pixel from 75 stacked top cells, x4 MSAA at DPR 2. It is not caused by outlines or draw count. Remaining levers change the image and need a decision: per-layer stencil (blend each pixel once per layer) or MSAA off at DPR >= 2 (11.5 -> 7.1 ms).
3. Infinera: one V8 MajorGC (8.8-11.5 ms, `finalize incremental marking via task`) about 0.5 s after load can land in a frame (1 of 10 traced runs). Per-frame allocation is now 0.10 MB; the GC comes from load-time allocation outside the renderer.
4. W1-store cells wider than 2^24 DBU are rounded at the store (see Cross-workstream requests); renderer-side chunks restore culling only.
5. Degenerate collinear AREFs with more than 1e6 elements draw as one whole-array box at every zoom.
6. Impostors for deep-8 / tiny-cells (Wave 1 item d): deferred. They need per-cell occupancy rasters, invalidation on layer visibility, and a no-gap rule for impostors. Fit traversal there is 6.4 ms, inside the frame budget.
7. Layer color edits in the layer panel do not reach the WebGL2 main view or its minimap (colors come from the scene). This matches the main view before Wave 1; not in scope.
8. PerformancePanel "Total Polygons" counts unique cell-local polygons under WebGL2, while "Visible Polygons" counts drawn occurrences, so visible can exceed total (Infinera 6,015 vs 1,992).

## Handoff

- Branch `feature/devlog-008-webgl`, pushed. Run:
  - App in webgl mode: `VITE_RENDERER=webgl pnpm dev --port 48121` (default remains pixi).
  - Full suite in webgl mode: `E2E_PORT=48121 VITE_RENDERER=webgl pnpm exec playwright test`.
  - App benchmark: `node scripts/devlog-008/bench_viewer.mjs --label webgl-app --env VITE_RENDERER=webgl --port 48121`. It expects `artifacts/devlog-008/cache/`; this worktree uses a git-ignored relative symlink to the main worktree's cache.
  - Harness: `pnpm dev --port 48121`, then open `/gl-harness.html?scene=<name>`. Scenes: aref-1000x100, deep-8, far-2e31, transforms, tiny-cells, skewed-aref, flat-30mm (`&chunk=0` disables chunking). A file input loads .gds/.gz.
  - Unit tests: `pnpm exec vitest run tests/gl`
  - Browser specs: `pnpm exec playwright test -c e2e/gl/playwright.config.ts`
  - Benchmark: `node e2e/gl/bench_gl.mjs --run-id <id> --corpus <cache dir>`
- `window.__GL_HARNESS__` exposes load, viewport, pick, highlight, `noGapCheck`, `measure` and `loseContext` for agents.

## 2026-12-05 Orchestrator note: default switched to WebGL2

At the user's request, the trunk `feature/devlog-008-integration` now defaults to the WebGL2 renderer. `VITE_RENDERER=pixi` selects the legacy Pixi renderer as a temporary fallback until W8 removes it. Commands above that pass `VITE_RENDERER=webgl` still work; the default run is now the webgl run.
