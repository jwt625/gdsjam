# DevLog-008-15: Minimap Dock

**Date**: 2026-12-05
**Status**: Implemented, gate green, handed back to the orchestrator (2026-12-06)
**Workstream**: W17 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-minimap-dock` / `gdsjam-minimap-dock`, forked from `main` `d9a48cd` (web-v0.3.3)
**E2E port**: 48271

## Request

"make the minimap dockable to the bottom right as well" (2026-12-05), "as well" = like the layer panel, which web-v0.3.3 made dockable to the right edge ([DevLog-008-12](DevLog-008-12-Layer-Panel-Dock.md)).

## Requirements

- Dock control in the minimap header (14 px inline SVG like the layer panel's, sharp corners); dragging the floating minimap with the pointer within about 24 px of the viewer's bottom-right corner snaps it docked; undock returns it to its last floating position.
- Docked state persisted in `minimap-state`, backward compatible (missing field = floating; first-run default floating).
- Two docked placements:
  - Layer panel docked (expanded column): the minimap sits at the bottom of the right dock column, full column width, height from the layout aspect clamped to 160-260 px; the layer list above shrinks and scrolls; no overlap.
  - Otherwise: flush in the viewer's bottom-right corner (no gap, not draggable, sharp edges, border on top and left); floating panels must not sit on top of it; scale bar and FPS readout stay visible.
- Collapse keeps the placement (header strip only); the M key still hides and shows it.
- Click-to-navigate and participant viewport rectangles map correctly after docking and on column/viewer resize; the canvas redraws at the new size (no stretching).
- Docking only when `window.innerWidth >= 1024`; below, floating.
- Expose a store for the menu button (MobileControls, owned by another workstream) so it can avoid the docked minimap.

### Added scope (orchestrator, from the user, 2026-12-05): resizable docked layer column

- Splitter on the left edge of the right dock column, like the side panel / LVS pane splitters: focusable `role="separator"`, `aria-orientation="vertical"`, pointer capture, `touch-action: none`, 6 px hit area, hover/focus/drag highlight `#4fc3f7`, `cursor: col-resize`, arrow keys step 16 px (Shift 64 px), double-click resets to 300 px.
- Bounds: minimum 220 px; maximum the smaller of half the window and "viewer keeps 240 px"; re-clamped on window resize without overwriting the saved preference (only drag, key step or double-click writes storage).
- Persisted as `dockWidth` in `layer-panel-state` (missing = 300).
- `viewerRightInset` follows the live width during a drag (the existing `ResizeObserver` on the column); floating panels, canvas size and picking keep working. No splitter on the collapsed rail.
- The docked minimap takes the column width in the column; in the corner it gets a top-left resize grip (drag up/left), persisted, clamped to the viewer.
- Pointer events during a splitter drag do not reach the canvas (no pan, no pick).

## Design

- Placement state, pure rules and stores in `src/lib/viewer/minimapDock.ts`:
  - `parseMinimapState` (position, size, collapsed, docked; missing or malformed fields get defaults).
  - `minimapDockPlacement(docked, canDock, layerColumn)` = `"floating" | "corner" | "column"`.
  - `columnMinimapHeight(width, bounds)` = width x layout aspect, clamped 160-260 px.
  - `isSnapToCorner(x, y, corner)`: pointer within 24 px of the corner point on both axes.
  - `layerDockColumn` store (`"none" | "column" | "rail"`), set by the layer panel: the minimap goes into the column only when the docked layer panel is expanded (the 33 px rail is too narrow; with the rail or a hidden layer panel the minimap uses the corner).
  - `dockedMinimapRect` readable (window coordinates of the corner-docked minimap, `null` otherwise): the reservation the menu button and floating panels avoid. In the column the minimap is outside the viewer and `viewerRightInset` already covers it.
- Corner: the minimap root stays inside `.viewer-container` and switches to `position: absolute; right: 0; bottom: 0`, so it follows the viewer's corner through side panel, LVS split and layer column changes. Same size as floating (canvas size unchanged); no resize handle. Z-index above the floating panel range (100 + n) so a floating panel can not cover it.
- Column: an action moves the minimap root into `[data-layer-dock-slot]` (like the layer panel); the slot becomes a vertical stack while it holds the minimap (`:has()`), the layer panel shrinks (`min-height: 0`) and scrolls, the minimap is `flex: none` with `order: 1` (always last).
- Canvas size: a `ResizeObserver` on the canvas container calls `MinimapRenderer.resize(clientWidth, clientHeight)` in every placement, so the backing store follows the CSS box (column width changes, LVS splitter) and click mapping (from `getBoundingClientRect`) stays exact.
- Column splitter (added scope): inside the docked layer panel, absolutely positioned over its left border (6 px), only while docked and expanded. `dockWidthPref` (saved) vs displayed `clampDockWidth(pref or drag width, window width, window width - viewer left)`; the displayed value is re-derived on window resize. Moving the splitter left widens the column, so ArrowLeft widens and ArrowRight narrows. `pointerdown` calls `preventDefault` (no compatibility mouse events) and `stopPropagation`, and pointer capture keeps the drag on the splitter, so the canvas sees nothing. Helpers `parseDockWidth` and `clampDockWidth` in `layerPanelDock.ts` (`parseLayerPanelState` is unchanged, so its tests keep their expectations).
- Corner resize grip (added scope): the floating grip moves to the top-left in the corner placement (`nw-resize`, mirrored gradient); deltas are negated so dragging up/left grows the minimap, which stays anchored at the corner. Size is shared with the floating minimap (one `size` in `minimap-state`) and clamped by `clampCornerSize` to [100, 800] px and inside the viewer with a 40 px margin to its left and top edges.
- Floating layer panel near the corner-docked minimap: its `max-height` is capped so its bottom stays above the minimap (8 px gap, at least 120 px tall). Performance and comment panels default to the top right and are not edited here (out of scope); the z-order (docked minimap at z-index 120, floating panels 100-104) keeps them below it.
- Canvas size in the column: the canvas is `position: absolute` inside its box, so its backing-store width does not feed the panel's intrinsic width (otherwise the slot, sized by its widest child, grew to the old backing width). The renderer is resized from `getBoundingClientRect()` (fractional CSS size; `clientWidth` rounds 202.5 to 203).

## TODO

- [x] DevLog plan (this file)
- [x] `src/lib/viewer/minimapDock.ts` + vitest `tests/viewer/minimapDock.test.ts`
- [x] Minimap: dock button, placements, snap preview, persistence, ResizeObserver sizing, narrow rule, reserved rect store
- [x] LayerPanel: publish `layerDockColumn`; docked `min-height: 0`; floating max-height cap near the docked minimap
- [x] App: slot stacks vertically while it holds the minimap
- [x] Playwright `e2e/ui/minimap-dock.spec.ts`
- [x] Screenshots 1440 x 900 DPR 2 (Infinera): floating, corner, column, column + LVS; look at each
- [x] Added scope: column splitter (LayerPanel), `parseDockWidth` / `clampDockWidth`, corner resize grip, unit tests, e2e (drag delta, bounds, reload, double-click, keys, window clamp, LVS)
- [x] Gate, commit, push, handoff

## Progress

- 2026-12-05 23:43 Plan written. Read DevLog-008-12, Minimap, MinimapRenderer, LayerPanel, layerPanelDock, App, ViewerCanvas, overlay draw positions (scale bar bottom-left at x = 20, FPS top-right, coordinate readout bottom-right at width - 200), panel defaults (performance x = W - 300, y = 150; comments x = W - 340, y = 100 in the viewer; layer panel x = W - 310, y = 150, up to 80vh), MobileControls (fixed bottom/right 20 px, z-index 1000).
- 2026-12-05 23:52 Implemented `minimapDock.ts` (16 vitest cases), Minimap placements, LayerPanel `layerDockColumn` publication, stacking CSS and floating max-height cap, App slot stacking. `pnpm check` 0/0. Spec `e2e/ui/minimap-dock.spec.ts` written.
- 2026-12-05 23:53 Orchestrator added scope (resizable docked column, corner resize grip); recorded above. Implemented the splitter in LayerPanel, `parseDockWidth` / `clampDockWidth`, corner grip with `clampCornerSize`; unit tests (25 in `tests/viewer/minimapDock.test.ts`) and e2e cases added.
- 2026-12-06 00:01 E2E iterations (logs `artifacts/devlog-008/w17-dev/`, git-ignored): (1) the floating layer panel covers the floating minimap's dock button at 1280 x 720 (both default to the right side; pre-existing overlap), so the spec clicks the button directly; (2) the column grew to the minimap canvas's old backing width: fixed with the absolutely positioned canvas; (3) a fractional floating height (202.5 px) gave a 1 device px backing mismatch: fixed with `getBoundingClientRect()`; (4) the ResizeObserver reports in the next rendering step, so crispness checks poll; (5) after a splitter drag the renderer keeps the view's top-left world point (resize behavior), so "no pan" is checked on the top-left point and scale, plus no selection; (6) the LVS splitter all the way right squeezes the column to 0 px (pre-existing rule: the column gives way first), so the narrow-column check stops at about 150 px.
- 2026-12-06 00:03 Screenshots 1440 x 900 DPR 2 with the Infinera example (`artifacts/devlog-008/w17-screens/`, git-ignored; `MINIMAP_DOCK_SCREENSHOT_DIR=... pnpm playwright test e2e/ui/minimap-dock.spec.ts -g Infinera`), looked at each: floating (the floating minimap sits under the floating layer panel, pre-existing default overlap); docked corner flush at the viewer's bottom-right with top/left border, layer panel ends above it, scale bar and FPS clear; docked column with the layer list above and the minimap at the bottom, full column width, canvas ends at the column; column with the LVS split view: LVS pane, viewer, column edge to edge. The menu button still sits over the corner minimap (owned by the menu-button workstream, see Handoff).
- 2026-12-06 00:05 Gate green (logs `artifacts/devlog-008/w17-gate-20261206T000221/`, git-ignored), table below.

## Results

| Step | Result |
|---|---|
| `pnpm check` | 0 errors, 0 warnings |
| `pnpm lint` | 72 warnings, 1 info (baseline, unchanged) |
| `pnpm vitest run --exclude 'e2e/**'` | 67 files; 540 passed, 1 skipped (baseline 515; 25 new in `tests/viewer/minimapDock.test.ts`) |
| `pnpm build` | OK |
| `E2E_PORT=48271 pnpm playwright test` | 75 passed, 75 skipped (baseline 69; new spec adds 5 desktop + 1 iPad, 4 iPad skips) |

New spec `e2e/ui/minimap-dock.spec.ts` (all desktop cases skip on iPad, where docking is not offered):
1. Corner with the layer panel floating: flush at the viewer's bottom-right, canvas CSS size unchanged, backing = CSS x DPR, top/left border only, no radius; layer panel ends above it; a 9 x 9 hit-test grid over the minimap finds nothing on top (menu button excluded); scale bar and FPS clear; click-to-navigate maps center and quarter-width points; reload keeps it; top-left grip grows it up/left (stays flush, clamped with a 40 px margin); collapse keeps a header strip in the corner; M hides/shows; undock returns to the exact floating position; a drag away from the corner does not dock; a drag to the corner previews and docks, keeping the pre-drag floating position.
2. Column with the layer panel docked: both in the slot, layer panel from the viewer top down to the minimap (no overlap), minimap to the bottom at column width, canvas height 160-260 px, crisp; the layer list scrolls; navigation; rail and L fall back to the corner and return to the column; M gives the column back to the layer panel; collapse keeps a strip at the bottom; reload; undock.
3. Narrow (900 px desktop and iPad): a saved docked state shows floating, no dock control, saved flag kept.
4. Infinera 1440 x 900 DPR 2: floating, corner, column, navigation in the column, LVS split view with the column (edges meeting), column splitter with LVS open (three panes edge to edge), LVS splitter narrowing the column to about 150 px with the minimap redrawn at the new width.
5. Column splitter: drag 80 px widens column and narrows canvas by 80 px, view not panned, nothing selected, saved `dockWidth`; bounds 220 px and min(half window, viewer keeps 240 px); window 1024 px clamps the displayed width and keeps the preference, restored at full width; double-click resets to 300; ArrowLeft +16, Shift+ArrowLeft +64, ArrowRight -16; reload keeps it; no splitter on the rail.

## Files

- `src/lib/viewer/minimapDock.ts` (new): `layerDockColumn`, `dockedMinimapRect` / `setDockedMinimapRect`, `parseMinimapState`, `minimapPlacement`, `columnMinimapHeight`, `isSnapToCorner`, `maxHeightAboveReserved`, `clampCornerSize`.
- `src/lib/layers/layerPanelDock.ts`: added `parseDockWidth`, `clampDockWidth` and the width constants (existing exports unchanged).
- `src/components/ui/Minimap.svelte`: dock button, corner and column placements, snap preview, `docked` in `minimap-state`, ResizeObserver canvas sizing, corner grip, reserved-rect publication.
- `src/components/ui/LayerPanel.svelte`: publishes `layerDockColumn`; floating `max-height` cap above the corner minimap; stacking CSS (`min-height: 0`, `max-width: 100%` while the minimap is in the slot); column splitter and `dockWidth` persistence; docked width from inline style.
- `src/App.svelte` (layout only): the slot becomes a vertical stack while it holds the minimap; comment.
- `tests/viewer/minimapDock.test.ts`, `e2e/ui/minimap-dock.spec.ts` (new).

## Handoff

- Store for the menu button (MobileControls, other workstream): `import { dockedMinimapRect } from "src/lib/viewer/minimapDock"`, a readable of `{ left, top, right, bottom, width, height } | null` in window CSS px. Non-null only while the minimap is docked in the viewer's bottom-right corner and visible (collapsed = the header strip's rect). It is null while floating, hidden (M), or in the dock column (then the minimap is outside the viewer; `viewerRightInset` already covers it). It updates on placement, collapse, corner resize and viewer resizes (side panel, LVS split, layer column); unchanged rects are not re-sent. Until that workstream lands, the menu button (z-index 1000, fixed 20 px from the bottom-right) sits over the corner minimap's bottom-right.
- `layerDockColumn` (`"none" | "column" | "rail"`) is set by the layer panel; the minimap uses the column only for `"column"`.
- Not done (out of scope or not owned): performance and comment panels do not move out of the corner area (they default to the top right; the docked minimap is above them in z-order); the coordinate readout (drawn at the canvas bottom-right) is under the corner minimap, as it already was under the default floating minimap; the floating layer panel and floating minimap overlap by default at small windows (pre-existing).
- Snap needs the pointer within 24 px of the corner point on both axes (viewer bottom-right; with the layer column also the column's bottom-right), so the dragged panel body hangs below the viewer at release; the preview shows the docked result.
