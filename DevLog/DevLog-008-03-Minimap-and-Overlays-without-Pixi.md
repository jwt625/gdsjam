# DevLog-008-03: Minimap and Overlays without Pixi (W3)

**Date**: 2026-12-05
**Status**: In progress
**Branch**: `feature/devlog-008-overlays` (from trunk `feature/devlog-008-integration@086757d`)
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
- Driven only by: viewport state, CSS size (ResizeObserver on the layout canvas plus explicit `resize()`), document units, grid visibility, cursor position, measurement data, and per-frame ticks for FPS.
- Redraws are coalesced into one `requestAnimationFrame`. Underlay redraws only on viewport/size/grid changes; overlay redraws on any overlay input change. No layout geometry is touched.
- Behavior change (intended, minor): Pixi debounced grid and scale-bar redraw by 50 ms, so the grid froze during a pan and then jumped. The new layer redraws in the next animation frame, so the grid stays attached to the geometry.
- Test hooks: the overlay canvas carries `data-testid="overlay-canvas"` and data attributes (`data-scale-bar`, `data-coordinates`, `data-grid-spacing-dbu`, `data-grid-visible`, `data-fps`, `data-measurement-count`) so Playwright can assert the readouts without the test API.

### MinimapSource (`src/lib/overlays2d/MinimapSource.ts`)

- `drawInto(ctx, worldBBox, widthPx, heightPx, layerVisibility)`: draw the layout so that `worldBBox` maps onto `[0, widthPx] x [0, heightPx]` device pixels (Y-up flip).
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
- [ ] Before screenshots (Pixi) of each overlay and the minimap: same fixtures, 1440 x 900, DPR 2
- [ ] `OverlayLayer` + pure drawing helpers + unit tests
- [ ] `PixiRenderer` delegates overlays; remove pixi overlay containers/texts
- [ ] Delete `src/lib/renderer/overlays/*` pixi implementations (replaced)
- [ ] `MinimapSource` + `GDSDocumentMinimapSource` + unit tests (transforms incl. absolute STRANS, AREF lattice, proxies)
- [ ] Canvas2D `MinimapRenderer`, `Minimap.svelte` wiring (layer visibility, cached bitmap, DPR)
- [ ] E2E `e2e/overlays/**`: overlay readouts, grid toggle, measurement flow, minimap render/click-to-navigate
- [ ] After screenshots, compare
- [ ] Gate: vitest, check, biome (<= 76 warnings), build, Playwright (E2E_PORT=48131), bench Infinera
- [ ] Handoff notes, remaining pixi import sites

## Cross-workstream requests

(none yet)

## Progress

- 2026-12-05: Recon done. Overlays are five pixi classes driven by `PixiRenderer` (grid in a Y-flipped container under the layout, measurement/scale bar/texts in screen space above it, FPS ticked by the Pixi ticker). Minimap is a separate Pixi `Application` with legacy rotation/mirror/mag accumulation, depth start 3 for hierarchical files, max depth 10 and `skipInMinimap` culling; layer visibility sync disabled.
