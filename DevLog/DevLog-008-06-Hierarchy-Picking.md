# DevLog-008-06: Hierarchy Picking (W7)

**Date**: 2026-12-05
**Status**: In progress
**Workstream**: W7 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md), requirement (d); contracts C1 (instance path, with the amendments) and C3 (pick API)
**Branch / worktree**: `feature/devlog-008-picking` / `gdsjam-picking`, forked from trunk `feature/devlog-008-integration@d106882`
**Dev/E2E port**: 48171
**Inputs**: [DevLog-008-01](DevLog-008-01-Geometry-Store-and-Worker-Parser.md) (`instancePath.ts`), [DevLog-008-02](DevLog-008-02-WebGL2-Instanced-Renderer.md) (`pick`, `pickAll`, `setHighlight`, `setSpotlight`, `getOccurrenceBBox`, `flyTo`), [DevLog-008-04](DevLog-008-04-Side-Panel-and-Frontend-Simplification.md) (`registerSidePanelTab`)

## Scope

Owned files: `src/lib/picking/**`, `src/components/hierarchy/**`, `tests/picking/**`, `e2e/picking/**`, this DevLog.
Allowed: minimal mount/handler edits in `src/components/viewer/ViewerCanvas.svelte` (listed below). The LVS probe (`src/lib/lvs/rendererProbe.ts`) only to switch it to the shared dispatcher, and only if W6 lands on the trunk first.
Not touched: `src/lib/gl/**`, `src/lib/geometry/**`, overlays, minimap, side-panel internals.

## Design

### Capability gate

| Renderer | Capability | Pick | Highlight | Polygon level |
|---|---|---|---|---|
| WebGL2 (`VITE_RENDERER=webgl`) | `exact` | `renderer.pickAll` (polygon-exact, proxies below `proxyPx`) | `renderer.setHighlight` per occurrence; spotlight via `renderer.setSpotlight` | yes: polygon outline drawn on the picking overlay from the render source |
| Pixi (default until W8) | `box` | bounding-box containment over `gdsStore.geometry` with `instancePath.ts` | boxes on the picking overlay canvas, plus a "box selection" label | no (plain note) |
| Pixi without a geometry store (DXF, `VITE_PARSER=legacy`) | `none` | off | off | no |

Box mode never claims polygon results: hits are `kind: "occurrence"` and the UI labels the mode.

### Modules

| File | Role |
|---|---|
| `src/lib/picking/types.ts` | `PickHit` (renderer-independent copy of the W2 shape plus `rootCellName`), `PickEvent`, `PickLevel`, `SelectionEntry`, `PickCapability` |
| `src/lib/picking/geometryPick.ts` | Box-mode picking on the geometry store: candidate chains leaf to root; AREF elements solved from the lattice (never enumerates the array) |
| `src/lib/picking/dispatcher.ts` | The single pointer listener on the viewer canvas: click vs drag, hover once per animation frame (mouse only), touch tap; suppression; publishes `PickEvent` |
| `src/lib/picking/levels.ts` | Pure level logic: Auto, numeric level, Polygon; Alt/Ctrl up one level; Shift add; repeated-click cycling through `pickAll` candidates |
| `src/lib/picking/selection.ts` | Selection store: selected entries, primary, hover, pick level, spotlight, cycle state. Local only (never synced) |
| `src/lib/picking/highlight.ts` | Highlight compositor: named owners (selection, hover, LVS) merged into one `setHighlight` call; spotlight = any owner asks |
| `src/lib/picking/overlay.ts` | Canvas2D overlay above the layout canvas: box highlights (box mode), polygon outline (polygon level, both modes) |
| `src/lib/picking/hierarchyModel.ts` | Lazy hierarchy over the geometry store: children per occurrence, AREF chunk ranges, reveal keys for a path, occurrence info (bbox, transform, array index) |
| `src/lib/picking/search.ts` | Bounded async search by instance or cell name, result cap with "more" |
| `src/lib/picking/index.ts` | Public API (dispatcher singleton, stores, compositor) |
| `src/components/hierarchy/PickingLayer.svelte` | Mounted once in ViewerCanvas: attaches the dispatcher, overlay, compositor, Escape, registers the Hierarchy tab, installs the E2E hook (dev/E2E builds only) |
| `src/components/hierarchy/HierarchyTab.svelte` | Side-panel tab: level control, spotlight toggle, breadcrumb, search, virtualized lazy tree, info section |

### Pointer rules (dispatcher)

- Listens on the viewer canvas only (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`, `pointerleave`); never calls `preventDefault`, never stops propagation, so the input controllers keep pan/zoom.
- Click: primary button, pointerup within 4 px (mouse/pen) or 10 px (touch) of pointerdown, and for touch under 500 ms with a single active pointer (a second finger cancels: pinch). Space held (Space+drag pan) and middle button are not clicks.
- Hover: mouse with no button pressed, coalesced to one pick per animation frame, published only when the best hit chain changes.
- Off while suppressed: measurement mode, comment placement (mode or modal), follow mode as a viewer (viewport locked), no document. Suppression also clears hover.

### Level semantics

- Pick level control: Auto, 0 (top), 1, ..., max depth of the render-scope hierarchy, Polygon.
- Hits are ordered leaf to root. The selected occurrence is the chain entry at the level:
  - Auto: deepest entry whose last segment carries an instance name (`tx1`, `pad_q2p`, `name@3`); unnamed `@ordinal` segments are skipped. No named entry: the deepest occurrence.
  - Numeric: the entry at that level; shorter chains give their deepest occurrence.
  - Polygon: the polygon leaf (exact mode). Proxy leaves (too small on screen) give the occurrence.
- Alt/Option+click or Ctrl+click: if the click falls inside the current primary selection, select its parent (a polygon goes to its occurrence); otherwise one level above what a plain click selects.
- Shift+click toggles the target in the selection (multi-select).
- Repeated plain click at the same spot (4 px, same candidates) cycles through the distinct targets of the `pickAll` candidates (overlaps).
- Escape clears (only when no tool mode claims Escape and focus is not in a text field).
- Click on empty space clears (without Shift).

### Highlight

- Selection: accent `#4a9eff`, fill 0.35, outline 2 px. Hover: white, fill 0.1, outline 1 px (lighter). Spotlight toggle dims the rest.
- Exact mode: occurrences through `setHighlight`; a polygon-level selection is drawn as its exact outline on the overlay (the renderer highlights whole occurrences only).
- Box mode: boxes on the overlay; spotlight as an even-odd dimming layer with the boxes as holes.

### Hierarchy tab

- Registered by `PickingLayer` with `{id: "hierarchy", title: "Hierarchy", order: 30}` while a viewer exists.
- Lazy tree from the render-scope top cell(s). Children are generated on expand from the reference table; a parent with more than 200 references shows them in pages ("show more").
- AREF: one node `cols x rows`; expands to element ranges of at most 100 children (ranges nest, so a 1000 x 100 array is 100 ranges of 1000, each 10 ranges of 100).
- Row: instance name or `@ordinal`, cell name, child count, level tag. Click selects (highlight), double-click or the fly button flies to it.
- Canvas pick reveals the row: ancestors expanded from the path, the row scrolled into view.
- Breadcrumb `/ > tx1 > mod_te > pad_q2p`; each segment selects that level.
- Search by instance name or cell name, case-insensitive substring, 0.3 s debounce, Enter re-runs; runs in slices of 2,000 visits per task, stops at 50 results with a "more" button; arrays count as one node.
- Info: full path (copy), cell, level, world bbox and size in µm, placement transform (rotation, mirror, magnification) and world rotation, array element index, polygon `layer:datatype` with kind and vertex count at polygon level.

### Dispatcher subscription API (for W6 LVS and other consumers)

```ts
import { pickDispatcher } from "../picking";

// Click (mouse click or touch tap) on the layout canvas.
const off = pickDispatcher.subscribe((event) => { /* event.type === "click" */ });
// Hover (mouse only, once per frame, only on change).
const offHover = pickDispatcher.subscribe((event) => { /* "hover" */ }, { hover: true, click: false });
// Programmatic pick at canvas-local CSS px (no event published).
const { hits, candidates } = pickDispatcher.pickAt(x, y);

interface PickEvent {
	type: "click" | "hover";
	pointerType: "mouse" | "touch" | "pen";
	hits: PickHit[];          // best chain, leaf to root; [] on empty space
	candidates: PickHit[][];  // click only: every chain, best first (pickAll)
	screen: { x: number; y: number };  // canvas-local CSS px
	world: { x: number; y: number };   // DBU, Y up
	modifiers: { shift: boolean; alt: boolean; ctrl: boolean; meta: boolean };
	capability: "exact" | "box" | "none";
}
```

Highlight compositor, so the LVS view and the picking selection do not overwrite each other's `setHighlight` calls:

```ts
import { highlightCompositor } from "../picking";
highlightCompositor.set("lvs", [{ paths, color: "#f59e0b", fillAlpha: 0.45, outlineWidthPx: 2 }], { spotlight: true });
highlightCompositor.set("lvs", null); // remove the owner's sets
```

### ViewerCanvas edits (minimal)

To be listed precisely in the progress log once landed. Planned: one import, one derived `pickingSuppressed` flag (measurement mode, comment mode or modal, following as a viewer), one `<PickingLayer>` tag.

## Decisions

- D1: The selection, hover, pick level and spotlight are local viewer state. They are not synced over collaboration (Y.js) and not written to the URL. Reason: picking is an inspection aid per participant; the host's view follow already shares what matters, and syncing selection would make two people fight over one highlight.
- D2: Box mode (Pixi) uses bounding-box containment on the geometry store and labels itself; no polygon level in box mode.
- D3: The picking overlay sits directly above the layout canvas and below the W3 overlay canvas (grid labels, scale bar, measurements), so measurements stay readable over a highlight.
- D4: Picking never claims Escape or a key while a tool mode is active; it adds no letter shortcuts.

## TODO

- [x] Read master plan, W1/W2/W4 DevLogs, W6 probe (read-only), viewer code
- [x] DevLog design and TODOs
- [ ] Types, geometry box pick, level logic, selection store, compositor (unit tests)
- [ ] Dispatcher (unit tests with synthetic pointer events)
- [ ] Overlay (box and polygon), PickingLayer, ViewerCanvas mount
- [ ] Hierarchy model and search (unit tests on fixtures and the Infinera GDS when cached)
- [ ] Hierarchy tab UI
- [ ] E2E hook (dev/E2E builds only), production marker check
- [ ] E2E picking spec on Infinera, both renderer modes
- [ ] Gate: vitest, check, biome (76 warnings baseline), build, Playwright full suite in pixi and webgl
- [ ] Screenshots desktop and iPad, reviewed
- [ ] LVS: check trunk for W6; switch the probe to the dispatcher if landed
- [ ] Handoff

## Cross-workstream requests

(none yet)

## Progress

- 2026-12-05 20:36 PST: worktree installed, cache symlink created, docs and code read. Design written.
