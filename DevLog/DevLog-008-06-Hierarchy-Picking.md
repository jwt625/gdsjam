# DevLog-008-06: Hierarchy Picking (W7)

**Date**: 2026-12-05
**Status**: Done (branch pushed, not merged)
**Workstream**: W7 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md), requirement (d); contracts C1 (instance path, with the amendments) and C3 (pick API)
**Branch / worktree**: `feature/devlog-008-picking` / `gdsjam-picking`, forked from trunk `feature/devlog-008-integration@d106882`
**Dev/E2E port**: 48171
**Inputs**: [DevLog-008-01](DevLog-008-01-Geometry-Store-and-Worker-Parser.md) (`instancePath.ts`), [DevLog-008-02](DevLog-008-02-WebGL2-Instanced-Renderer.md) (`pick`, `pickAll`, `setHighlight`, `setSpotlight`, `getOccurrenceBBox`, `flyTo`), [DevLog-008-04](DevLog-008-04-Side-Panel-and-Frontend-Simplification.md) (`registerSidePanelTab`)

## Scope

Owned files: `src/lib/picking/**`, `src/components/hierarchy/**`, `tests/picking/**`, `e2e/picking/**`, this DevLog.
Allowed: minimal mount/handler edits in `src/components/viewer/ViewerCanvas.svelte` (listed below). The LVS probe (`src/lib/lvs/rendererProbe.ts`) only to switch it to the shared dispatcher (done after W6 landed on the trunk, see D5).
Not touched: `src/lib/gl/**`, `src/lib/geometry/**`, overlays, minimap, side-panel internals.

## Design

### Capability gate

| Renderer | Capability | Pick | Highlight | Polygon level |
|---|---|---|---|---|
| WebGL2 (trunk default since the WebGL2 switch) | `exact` | `renderer.pickAll` (polygon-exact, proxies below `proxyPx`) | `renderer.setHighlight` per occurrence; spotlight via `renderer.setSpotlight` | yes: polygon outline drawn on the picking overlay from the render source |
| Pixi (`VITE_RENDERER=pixi`, fallback) | `box` | bounding-box containment over `gdsStore.geometry` with `instancePath.ts` | boxes on the picking overlay canvas, plus a "box selection" label | no (plain note) |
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
- Hits are ordered leaf to root. Candidate chains are ranked by the Auto rule (D6) before any level applies. The selected occurrence is the chain entry at the level:
  - Auto: deepest entry whose last segment carries an instance name (`tx1`, `pad_q2p`, `name@3`); unnamed `@ordinal` segments are skipped. No named entry: the deepest occurrence.
  - Numeric: the entry at that level; shorter chains give their deepest occurrence.
  - Polygon: the polygon leaf (exact mode); chains with a polygon leaf are tried first. Proxy leaves (too small on screen) give the occurrence.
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

Three edits, nothing else in the file:

1. Import `PickingLayer` from `../hierarchy/PickingLayer.svelte` (with the file's existing biome-ignore comment style for Svelte imports).
2. After the isHost/isFollowing block: `const pickingSuppressed = $derived(measurementModeActive || commentModeActive || showCommentModal || (isFollowing && !isHost));`
3. Directly after the `<canvas>` element: `<PickingLayer {renderer} suppressed={pickingSuppressed} sceneVersion={renderedSceneVersion} />`. PickingLayer finds the canvas as its sibling (`canvas.viewer-canvas`), so the non-reactive canvas binding is not passed.

### LVS probe edit (`src/lib/lvs/rendererProbe.ts`)

- `attachPointer` subscribes to `pickDispatcher` (click and hover) and hands the leaf of the best hit chain (`event.hits[0]`, paths relative to the probe's top cell) to the probe's `onPick`/`onHover` listeners. The old pointer listeners stay as the standalone fallback and stand down while the dispatcher serves the canvas (`pickDispatcher.isAttachedTo(canvas)`), so W6's unit tests with synthetic pointer events still run unchanged.
- `pickClient` uses `pickDispatcher.pickAt` when attached, so "what a click would pick" matches the click.
- `C3LayoutProbe.applyHighlight` writes its sets to the compositor owner `lvs` (with its spotlight); it calls `setHighlight`/`setSpotlight` directly only when the compositor does not drive this renderer (standalone). Without this, the LVS view and the hierarchy selection erased each other's highlight on every change.

## Decisions

- D1: The selection, hover, pick level and spotlight are local viewer state. They are not synced over collaboration (Y.js) and not written to the URL. Reason: picking is an inspection aid per participant; the host's view follow already shares what matters, and syncing selection would make two people fight over one highlight.
- D2: Box mode (Pixi) uses bounding-box containment on the geometry store and labels itself; no polygon level in box mode.
- D3: The picking overlay sits directly above the layout canvas and below the W3 overlay canvas (grid labels, scale bar, measurements), so measurements stay readable over a highlight. The overlay canvas is in the DOM only while it draws something (box-mode highlight or a polygon-level outline); with nothing to draw the viewer's canvas stack stays `underlay, layout, overlay`, which the overlay e2e asserts.
- D4: Picking never claims Escape or a key while a tool mode is active; it adds no letter shortcuts.
- D5 (LVS precedence, orchestrator rule): while the LVS split view is open, a layout click that the LVS manifest claims (`index.resolvePath(leaf)` returns a component or a hierarchy block) selects the LVS component in the LVS view, and the hierarchy selection goes to the same layout path (`matchedPath`, the claimed occurrence), revealed in the tree. One dispatcher event feeds both, so they cannot disagree on the hit. Shift adds the claimed path. A second click on the same occurrence clears both (the LVS view toggles its pin). Alt/Ctrl up-level and cycling do not apply to claimed clicks; unclaimed layout keeps the normal level rules. Highlights merge in the compositor (LVS under the selection).
- D6 (Auto rule, orchestrator rule after W6's die-outline observation): candidates are ranked before the level applies. (1) Chains whose polygons are actually hit, ordered by the bbox area of their Auto target (smallest named instance first; ties keep the renderer order). (2) Background polygons: when the best hit polygon's own bbox encloses a smaller named occurrence whose bbox contains the cursor (bounding-box search over the geometry store), that polygon is background at this spot (die outline, frame, fill) and the occurrence goes first. All chains stay in the list, so a repeated click still cycles to the outline. Measured on the Infinera PIC: a 15 x 15 grid over `/tx1/mod_te` never selects `/die_frame/misc_die_outline` (it did before); one ranked pick takes 3.5 ms mean, 15 ms max (WebGL2, desktop Chromium).
- D7: WebGL2 is the primary mode for design and screenshots (trunk default); Pixi box mode is kept green by the gate, no further polish.
- D8: No `git stash` (orchestrator rule: stashes are shared across worktrees). Commits use `--no-verify` because the lint-staged pre-commit hook stashes; biome and `pnpm check` are run by hand before each commit instead. The user's pre-existing stashes were never touched (the list is unchanged).
- D9: Tree rows render with an unkeyed `{#each}` over the virtual window. With a keyed `{#each ... (node.key)}`, Svelte 5.43.10 hung the main thread (`#traverse_effect_tree` never returned) on a reveal that shifted the window by a few rows (sequence: select die outline, then `/tx1`, then the pad). Rows hold no per-row state, so unkeyed is equivalent. The reveal effect also runs untracked.

## TODO

- [x] Read master plan, W1/W2/W4 DevLogs, W6 probe (read-only), viewer code
- [x] DevLog design and TODOs
- [x] Types, geometry box pick, level logic, selection store, compositor (unit tests)
- [x] Dispatcher (unit tests with synthetic pointer events)
- [x] Overlay (box and polygon), PickingLayer, ViewerCanvas mount
- [x] Hierarchy model and search (unit tests on fixtures and the Infinera GDS when cached)
- [x] Hierarchy tab UI
- [x] E2E hook (dev/E2E builds only), production marker check
- [x] E2E picking spec on Infinera, both renderer modes
- [x] Gate: vitest, check, biome (76 warnings baseline), build, Playwright full suite in pixi and webgl
- [x] Screenshots desktop and iPad, reviewed
- [x] LVS: probe on the dispatcher and compositor, LVS precedence (D5), e2e with the LVS view open
- [x] Auto rule against the die outline (D6), unit tests
- [x] Handoff

## Cross-workstream requests

- W6 (LVS): expose the LVS pin (for example a store field on the session or an `onPinChange` callback). The hierarchy now mirrors the LVS toggle by path equality, which is exact in component mode; in category or subsystem mode, clicking a different component of the pinned group unpins the LVS view while the hierarchy selects the new path.
- W6 (LVS): `tests/lvs/rendererProbe.test.ts` still exercises the standalone pointer path; a test through `pickDispatcher` would cover the viewer path (the picking e2e covers it now).
- W2 (renderer): polygon-level highlight in `setHighlight` (today the polygon outline is drawn on the picking overlay from the render source), and optionally the Auto ranking inside `pickAll` so other consumers get it without the geometry-store bbox pass.
- W3 / W6 (e2e timing under Pixi): `overlays.spec.ts` (coordinate readout after `mouse.move`) and `lvs-view.spec.ts` (fly check with a fixed 10 s poll) failed once each in a Pixi full run on a loaded machine (another worktree's Playwright suite was running, load average up to 56), and passed on rerun. A render-idle wait before those checks would make them load-independent.
- Trunk: the shared e2e cache (`artifacts/devlog-008/cache/`) lacks `infinera_pic.lvs.json`; the LVS e2e and the picking LVS test skip without it. My runs used `GDSJAM_E2E_CACHE` pointing at a run-local folder of links to the cache plus the LVS worktree's manifest.

## Progress

- 2026-12-05 20:36 PST: worktree installed, cache symlink created, docs and code read. Design written.
- 2026-12-05 21:05 PST: trunk with LVS merged (e54c82d). Found and fixed a main-thread hang in the tree (D9) with a CDP pause on the hung page.
- 2026-12-05 21:10 PST: Auto ranking (D6) in `levels.ts` `rankCandidates`, used by the exact engine; 4 unit tests. LVS probe switched to the dispatcher and compositor; LVS precedence (D5) in PickingLayer; LVS e2e added. Commit 25987f5.
- 2026-12-05 21:25 PST: the picking overlay attaches only while drawing (the overlay e2e asserts the canvas stack); Pixi-safe waits in the picking e2e (render idle after zoom and panel open, 60 s assertion timeout, 420 s test timeout); LVS e2e zooms through the LVS tree like the LVS spec. Commit 9a5a037.
- 2026-12-05 22:25 PST: gate at the final commit (logs in `artifacts/devlog-008/w7-2026-12-05T20-49/`):
  - vitest: 59 files, 475 passed, 1 skipped.
  - `pnpm check`: 0 errors, 0 warnings. `pnpm lint`: 76 warnings (baseline 76).
  - `pnpm test:production-api`: build OK, 102 assets without E2E markers; `__GDSJAM_PICKING__` absent from `dist`.
  - Playwright full suite, WebGL2 (default), `E2E_PORT=48171`: 45 passed, 55 skipped (the `e2e/gl` specs run under their own config; 1 overlay test skips by design), 0 failed. Picking spec 8/8.
  - Playwright full suite, Pixi (`VITE_RENDERER=pixi`), 2 workers: 43 passed, 55 skipped, 2 failed (overlay coordinate readout, LVS fly timing; see Cross-workstream requests); both passed on an isolated rerun (overlays + LVS specs: 11 passed, 1 skipped). Picking spec 8/8 in that run. Earlier full Pixi run at 9a5a037: 44 passed, 1 failed (picking fly check with a fixed 10 s poll, since raised to 60 s).
  - Screenshots reviewed (desktop and iPad, both modes): `screens-webgl/` and `screens-pixi/` in the run folder.

## Handoff

- Branch `feature/devlog-008-picking`, pushed, not merged. Merge order: after the trunk's LVS and WebGL2-default commits (already merged in).
- Public API: `src/lib/picking/index.ts` (dispatcher, selection store, compositor, engine). LVS uses `pickDispatcher` and `highlightCompositor` as documented above.
- Open issues: LVS pin mirroring is exact only in component mode (cross-workstream request to W6); polygon-level hover over a background spot shows the occurrence (the bbox fallback chain has no polygon); Pixi box mode is bbox-only by design.
