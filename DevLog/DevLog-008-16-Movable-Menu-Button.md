# DevLog-008-16: Movable Menu Button

**Date**: 2026-12-05
**Status**: Implemented, gate green, branch pushed, not merged (2026-12-05)
**Workstream**: W18 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-fab-drag` / `gdsjam-fab-drag`, from `main` `d9a48cd`
**E2E port**: 48281

## Request

User (2026-12-05): "Make the three dot menu button at the bottom right movable when click and drag around that region so it can be moved and unblock things around it."

## Current state (before this change)

- `src/components/ui/MobileControls.svelte`: `div.mobile-controls` is `position: fixed; bottom: 20px; right: 20px` (plus `viewerRightInset` when the layer panel is docked); it holds the 56 px `button.fab` and, when open, a full-window backdrop and `div.menu-items` (`bottom: 70px; right: 0`, so the menu opens above the button and extends left).
- Measured at 1440 x 900 with a small file: viewer area (`.viewer-wrapper`) is y 127..861, footer 861..900. The button is x 1364..1420, y 824..880, so it overlaps the footer by 19 px, covers the bottom-right of the minimap (1160..1430, 637..871) and sits under the layer panel column when that is tall.
- The layout pan starts on the canvas `mousedown` (`MouseController`), picking on the canvas `pointerdown` (`picking/dispatcher.ts`), touch pan on the canvas `touchstart` (`TouchController`). The button is a sibling of the canvas, so its events do not reach those handlers; stopping propagation is still added as a guard.

## Plan

- Pure helper `src/lib/viewer/fabPosition.ts` (no DOM, unit tested):
  - Offsets `{ right, bottom }`: px from the viewer area's right and bottom edges to the button's right and bottom edges. Stored in `localStorage` key `gdsjam_menu_button_position` as JSON; absent or malformed = default.
  - Default = the current spot: 20 px from the viewer's right edge (which already excludes the docked layer column) and 20 px from the window bottom, so in viewer terms `bottom = 20 - (window height - viewer bottom)`.
  - Clamp: the button rect stays inside the viewer rect shrunk by an 8 px margin. The default spot overlaps the footer by 19 px, as it always has; the bounds are extended to include the default rect so the default stays reachable and the first drag from it does not jump.
  - Avoid rects: `clampFabRect(rect, bounds, avoid)` pushes the button out of any rect in `avoid` by the smallest move that stays inside the bounds and clear of the other rects; if no such move exists it stays at the bounded position. Empty by default; the docked minimap rect can be passed at integration through a `MobileControls` prop.
  - Drag threshold 5 px (Euclidean distance from the press point).
  - Menu placement: above the button (as now) when the menu fits above or there is more room above than below, else below; right-aligned to the button (as now) unless that would cross the window's left edge, then left-aligned. The menu gets a max height of the available space with internal scrolling so it is never cut off.
- `MobileControls.svelte`:
  - Pointer events on the button: `pointerdown` records the start and captures the pointer; a move past the threshold starts the drag; `pointerup` after a drag saves the offset and swallows the following click; a press without movement past the threshold opens the menu as before. `stopPropagation` on pointer, mouse and touch events, `touch-action: none` on the button.
  - Position rendered as fixed `right`/`bottom` computed from the viewer rect (`.viewer-wrapper`) and the offset; before the first measurement the old CSS applies (same spot). Re-measured on window resize and on a `ResizeObserver` on the viewer wrapper; the rendered position is clamped, the saved offset is kept (so a temporary small window does not overwrite it).
  - Reset: a "Reset Position" menu item, shown only when the button has been moved. Chosen over double-click because double-click also toggles the menu twice (open, close) before resetting, and a double tap is unreliable on touch.
  - Visual: `cursor: grab` on hover, `grabbing` plus a 1 px white outline and a deeper shadow while dragging; the hover scale is kept; no new animations.
  - Tooltip: "Controls Menu (drag to move)".
- E2E `e2e/ui/menu-button-drag.spec.ts`: click opens the menu; drag moves the button without opening the menu and without changing the world viewport; clamped inside the viewer; persisted after reload; reset item returns it to the default; docked layer panel: default and clamp follow the column; iPad project: touch drag via CDP touch events, if available, else pointer.
- Screenshots 1440 x 900 DPR 2 with the Infinera example: default, dragged up-left, menu open after dragging near the top edge (opens below).

## TODO

- [x] DevLog plan (this file)
- [x] `src/lib/viewer/fabPosition.ts` + `tests/viewer/fabPosition.test.ts`
- [x] `MobileControls.svelte`: drag, clamp, persistence, reset item, menu placement, styles
- [x] `e2e/ui/menu-button-drag.spec.ts` (desktop + iPad)
- [x] Screenshots 1440 x 900 DPR 2, Infinera; look at each
- [x] Gate, commit, push, handoff

## Progress

- 2026-12-05 23:45 Plan written (above). Read MobileControls, layerPanelDock, DevLog-008-12, App layout, ViewerCanvas mount, input controllers; measured the current geometry at 1440 x 900.
- 2026-12-05 23:46 Implemented `src/lib/viewer/fabPosition.ts` (20 vitest cases in `tests/viewer/fabPosition.test.ts`) and the drag, clamp, persistence, reset item and menu placement in `MobileControls.svelte`; added an optional `avoidRects` prop. `pnpm check` 0/0.
- 2026-12-05 23:47 `e2e/ui/menu-button-drag.spec.ts`: desktop 3 passed, iPad 1 passed (touch drag through Chrome DevTools Protocol touch events), 2 iPad skips (docking not offered below 1024 px; desktop-only screenshots). First run failed by 2 px on the menu's bottom edge because the box was read during the existing slide-in animation; the spec now waits for the menu's animations to finish.
- 2026-12-05 23:47 Review screenshots (1440 x 900 DPR 2, Infinera example; `artifacts/devlog-008/w18-screens/`, git-ignored), looked at each: default spot identical to before (bottom-right, over the footer edge and the tall layer panel); dragged up-left over the layout, layout not panned; dragged to the top edge, menu opens below the button, right-aligned, all 11 items including "Reset Position" inside the window. The "Layout is partially rendered" diagnostics banner in these shots is the existing Infinera diagnostic, unrelated.
- 2026-12-05 23:52 Gate (logs `artifacts/devlog-008/w18-gate-20261205T234814/`, git-ignored): all green, table below.

## Results

| Step | Result |
|---|---|
| `pnpm check` | 0 errors, 0 warnings |
| `pnpm lint` | 72 warnings, 1 info (baseline, unchanged; none in the changed files) |
| `pnpm vitest run --exclude 'e2e/**'` | 67 files; 535 passed, 1 skipped (baseline 515; 20 new) |
| `pnpm build` | OK |
| `E2E_PORT=48281 pnpm playwright test` | 73 passed, 73 skipped (baseline 69 passed; new spec 4 passed, 2 iPad skips) |

New spec `e2e/ui/menu-button-drag.spec.ts`:
1. Desktop (mouse) and iPad (touch): default rect = old CSS spot; click opens and closes the menu, no reset item while unmoved; a 300 x 200 px drag moves the button by exactly that, menu stays closed, world viewport unchanged, offset saved; a 2 px wobble still opens the menu (desktop); dragged past the top-left the button sits 8 px inside the viewer, viewport unchanged, and the menu opens below and fully inside the window; dragged past the bottom-right it stops at viewer right - 8 px and the default bottom; position survives a reload; "Reset Position" returns it to the default spot and removes the key.
2. Desktop, layer panel docked: default follows the column (20 px left of it); dragged right it stops 8 px left of the column; after undocking it keeps its offset from the viewer's new right edge.
3. Desktop 1440 x 900 DPR 2, Infinera: default, drag (viewport unchanged), near-top menu below; writes the review screenshots when `MENU_BUTTON_SCREENSHOT_DIR` is set.

## Decisions

- Reset: "Reset Position" menu item (last item, only shown after the button was moved) instead of double-click: a double-click would first open and close the menu, and a double tap is unreliable on touch.
- Default spot unchanged (20 px from the viewer's right edge and the window bottom). It overlaps the footer by 19 px, as before; the clamp bounds are the viewer area minus 8 px, extended to include the default rect, so the default stays reachable and the first drag from it does not jump.
- Offsets are stored relative to the viewer area's bottom-right corner, so the button follows the docked layer column, the LVS split and window resizes. The rendered rect is clamped on every resize; the saved offset is not rewritten by a resize (a temporarily small window does not lose the position).
- Starting a drag closes an open menu.

## Integration API (docked minimap)

`MobileControls` takes `avoidRects?: readonly Rect[]` (window CSS px, `Rect` = `{ left, top, right, bottom }` from `layerPanelDock.ts`, re-exported by `fabPosition.ts`). Pass the docked minimap rect from its store, e.g. `avoidRects={$dockedMinimapRect ? [$dockedMinimapRect] : []}` in `ViewerCanvas.svelte`. The button (default or moved) is pushed out of each rect, grown by 8 px, by the smallest move that stays in the bounds and clear of all rects; if none exists it stays where it is. The pure entry points are `resolveFabRect(offset, viewer, windowHeight, avoid)` and `clampFabRect(rect, bounds, avoid)`.

## Files

- `src/lib/viewer/fabPosition.ts` (new): constants (`FAB_STORAGE_KEY = "gdsjam_menu_button_position"`, size 56, margin 8, default inset 20, threshold 5, menu gap 14), `parseFabOffset`, `serializeFabOffset`, `defaultFabOffset`, `offsetToRect`, `rectToOffset`, `translateRect`, `fabBounds`, `clampRectInto`, `clampFabRect`, `resolveFabRect`, `exceedsDragThreshold`, `menuPlacement`.
- `src/components/ui/MobileControls.svelte`: pointer drag on the button, measured viewer rect (window resize and `ResizeObserver` on `.viewer-wrapper`), `right`/`bottom` from the clamped rect, reset item, menu placement classes (`below`, `align-left`, `scroll` with `max-height`), grab cursor and drag style, tooltip "Controls Menu (drag to move)", `data-testid`s `menu-button-root`, `menu-button`, `menu-button-menu`, `menu-button-reset`.
- `tests/viewer/fabPosition.test.ts`, `e2e/ui/menu-button-drag.spec.ts` (new).

## Handoff

- Wire the docked minimap rect into `avoidRects` at integration (one line in `ViewerCanvas.svelte`, see above). Not done here: `ViewerCanvas.svelte` and `Minimap.svelte` were out of scope for this workstream.
- HelpModal / README do not mention the drag; add a line if wanted.
- Not covered: the code editor layout (the viewer area is still `.viewer-wrapper`, so the button clamps to it, not to the editor's viewer pane).
