# DevLog-008-02: WebGL2 Instanced Renderer (W2)

**Date**: 2026-12-05
**Status**: Wave 0 core in progress
**Branch / worktree**: `feature/devlog-008-webgl` / `gdsjam-webgl` (based on `feature/devlog-007-integration@84f14b5`)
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
- Per batch: `positions: Float32Array` relative to the cell origin, `triangles: Uint32Array`, `edges: Uint32Array` (vertex-index pairs), `polygonVertexStart`, `polygonTriangleStart` (in triangles), `polygonBBox: Float64Array(4n)` cell-local DBU.
- Per cell refs: `child`, `affine` (a, b, c, d, tx, ty with `x' = a x + c y + tx`, same as `AffineTransform`), `kind`, `cols`, `rows`, `colPitch`/`rowPitch` (per-element step vectors, parent coordinates), `nameIndex` (-1 = none), `ordinal`, `flags` (mirror, absolute rotation, absolute magnification), `rotation`, `magnification`.
- Synthetic builder (`syntheticScenes.ts`) for tests and the harness, plus a legacy `GDSDocument` adapter (dev path; W1 replaces it).

### Frame traversal (`src/lib/gl/traversal.ts`)

- Explicit stack, float64 `W` per frame plus decomposed (parity, rotation, magnification) for absolute STRANS.
- Node visit: cull hierarchical bbox (world AABB of transformed hbbox) against the viewport; if the projected max dimension < `proxyPx` (default 3 CSS px) emit a proxy (dominant visible layer color) and stop; else emit one instance for the cell (if it has local geometry) and push children.
- AREF: map the viewport into the parent-local frame (parallelogram), Minkowski-expand by the element bbox, map into lattice coordinates with `M^-1 = [colPitch rowPitch]^-1`, intersect per row to get exact column intervals for skewed lattices. Degenerate 1-D lattices substitute a perpendicular dummy vector. Collapsing: element < proxyPx and both pitches < proxyPx -> one proxy for the visible region; one pitch < proxyPx -> one strip proxy per visible row/column; otherwise per-element proxies or full descent.
- Relative-to-eye: instance translation `W.t + W.L * cell.origin - cameraCenter` computed in float64, then stored as float32.
- Safety cap: if instances + proxies exceed `maxFrameItems`, abort, multiply `proxyPx` by 2, restart; report `capHits` and the effective `proxyPx`. Never drops geometry.
- Subtrees with no visible layer are skipped. Cycles are broken at prepare time (refs that close a cycle are skipped and reported).
- Absolute STRANS: world rotation/magnification = the reference's own values (parent rotation/magnification ignored), mirror parity composes, origin transformed by the full parent. Cells whose subtree contains absolute references are never culled or proxied by their own (context-dependent) bbox; their children are.

### WebGL2 backend (`src/lib/gl/glBackend.ts`, `shaders.ts`)

- Context `{antialias: true, alpha: false, premultipliedAlpha: true}`, DPR-sized drawing buffer, ResizeObserver on the parent, context-loss/restore (drop GPU caches, re-upload lazily).
- Fill: VAO per (cell, layer) with positions + index buffer (Uint16 when possible), instance attributes re-pointed into one per-frame instance buffer.
- Outline: vertex pulling, edges stored as an RGBA32F texture (x0, y0, x1, y1) per (cell, layer); 6 vertices per edge expanded to a screen-space quad of constant CSS-px width with square caps; `drawArraysInstanced`.
- Proxy: instanced quad per box, inflated to at least 1 device px.
- Highlight: per highlight set, a sub-traversal from each resolved occurrence, drawn with a color override; spotlight dims the scene with a full-screen quad before the highlight pass.
- GPU memory accounting per batch; optional LRU eviction above a budget.
- Timer query (`EXT_disjoint_timer_query_webgl2`) when available.

### Picking (`src/lib/gl/picking.ts`)

- Same traversal against a tolerance box (CSS px -> DBU). Occurrences below `proxyPx` are proxy hits. Otherwise inverse-transform to cell-local, candidate polygons from a per-batch uniform grid (built lazily for batches with many polygons), even-odd point-in-polygon on the typed arrays, edge-distance tolerance.
- Result: leaf-to-root `PickHit[]` with C1 paths built from the source string table.

## TODO

- [x] Study Pixi path, viewport, controls, layout helpers, reference rasterizer (2026-12-05)
- [x] Probe headless Chromium WebGL2 (2026-12-05)
- [ ] `renderSource.ts` interface + validation
- [ ] `syntheticScenes.ts` builder + scenes (AREF 1000x100, deep 8 levels, near 2^31, transforms + absolute STRANS, many tiny cells, skewed AREF)
- [ ] `prepareScene.ts`
- [ ] `traversal.ts` + AREF ranges + cap + telemetry
- [ ] `paths.ts` C1 segment naming, parse, resolve
- [ ] `picking.ts`
- [ ] `glBackend.ts`, `shaders.ts`
- [ ] `WebGLRenderer.ts` (C3 API, Pixi method names)
- [ ] Legacy `GDSDocument` adapter with triangulation (dev)
- [ ] Vitest units (traversal, AREF, culling, picking, paths)
- [ ] Harness page + harness API
- [ ] Playwright screenshots + no-gap check vs `referenceRasterizer.ts`
- [ ] Benchmark + `DevLog/benchmarks/devlog-008/webgl-core-2026-12-05.md`
- [ ] Wave 1 wiring plan, handoff notes

## Progress log

- 2026-12-05 18:38 PST: Worktree installed. Headless Chromium probe: `chromium` channel (new headless) gives `ANGLE Metal Renderer: Apple M4 Pro` with `EXT_disjoint_timer_query_webgl2`; the headless shell gives SwiftShader without the timer query. Benchmarks use the new-headless channel.

## Decisions

## Cross-workstream requests

## Handoff
