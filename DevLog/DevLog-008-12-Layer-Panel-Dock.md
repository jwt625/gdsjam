# DevLog-008-12: Layer Panel Dock

**Date**: 2026-12-05
**Status**: Implemented, gate green, handed back to the orchestrator (2026-12-05)
**Workstream**: W14 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-layer-dock` / `gdsjam-layer-dock`, forked from `main` `57ec466`
**E2E port**: 48241 (gl config 48242)

## Request

"make layer dockable to the right edge" (2026-12-05).

## Requirements

- A dock control (inline SVG button in the layer panel header) docks the panel to the right edge of the viewer area as a full-height column; the viewer canvas shrinks so the panel never covers the layout. The same control undocks it to its last floating position.
- Dragging the floating panel to the viewer's right edge snaps it docked (nice to have).
- Docked column: current panel width, own scrolling, full height between header and footer (follows the viewer area height, not a fixed header height). Collapse and the L key still work when docked; hidden = column removed, the viewer regains the width.
- Docked/floating persisted in the existing `layer-panel-state` localStorage entry; saved states without the field load as floating. First-run default stays floating.
- With the LVS split view open the column sits right of the viewer; LVS splitter and canvas sizes stay correct.
- Right-anchored floating UI (minimap, performance panel, comment panel, FPS readout, mobile menu button) follows the viewer's new right edge.
- Canvas resizes exactly; picking and measurement coordinates stay correct after docking.
- Narrow screens: no dock control where docking makes no sense; record the rule.

## Design

- Placement: `App.svelte` gets an empty `div.layer-dock-slot` as the last flex child of `.app-body`, right of `.viewer-wrapper`. The layer panel stays mounted inside `ViewerCanvas`; when docked, a Svelte action moves its root element into the slot and back to its original place when undocked. The panel's `{#if}` block has exactly one root element, so Svelte still removes it correctly wherever it is. The slot is empty (width 0) when the panel is floating or hidden.
  - Why not inside the viewer: everything inside `.viewer-wrapper` (diagnostics banner, error toast, loading overlay, editor) is laid out against the viewer area, and the existing `ResizeObserver` on `.viewer-wrapper` already sends `viewer-resize` to the renderer; a sibling column gets both for free. The WebGL2 renderer also sizes the canvas from its parent with its own `ResizeObserver`, and the overlay canvas (FPS, scale bar, coordinates) follows the layout canvas.
  - LVS split view: `.app-body` is `[side panel][LVS pane][viewer][layer column]`; the column is right of the viewer. The LVS splitter keeps 240 px for "viewer + column"; while the column is present `.viewer-wrapper` gets `min-width: 240px` and the column (flex-shrink 1, min-width 0) gives way first, so the canvas never goes below 240 px.
- Docked column: `width: 300px` (the floating width), `height: 100%`, no shadow, 1 px left border, list scrolls inside. Collapsed while docked: a rail like the side panel's (see the 2026-12-05 23:58 entry).
- Dock control: 14 px inline SVG button in the header (window with a filled right column = dock; window with a small floating rectangle = undock), `title` and `aria-label`, `aria-pressed`. Its mousedown/touchstart do not start a header drag or a collapse.
- Snap: while dragging the floating panel, the pointer within 24 px of the viewer's right edge (and inside the viewer vertically) shows a dock preview over the right 300 px of the viewer; releasing there docks. The pointer position is used, not the panel edge, because the default floating position already sits 10 px from the right edge and a vertical nudge must not dock it. The saved floating position is the one before that drag.
- Persistence: `layer-panel-state` = `{ position, collapsed, docked }`; `docked` missing or not `true` = floating. `position` is always the floating position (docking does not change it).
- Narrow screens: docking is offered only when `window.innerWidth >= 1024`, the app's existing mobile breakpoint (below it the layer panel is hidden by default and the mobile menu is the main control). Below it the dock button is not rendered and a saved docked state shows floating, without changing the saved flag.
- Right-anchored floating UI: a shared store `viewerRightInset` (CSS px taken from the viewer's right side by the docked column, from a `ResizeObserver` on the column, 0 when floating or hidden). Minimap, performance panel and comment panel follow it with one rule: when the edge moves left, panels overlapping the column shift left by the same amount; when it moves right, panels whose right edge was within 24 px of the old edge shift right with it. The rule is geometric and idempotent (reloading while docked does not shift twice). The mobile menu button (fixed, `right: 20px`) adds the inset. FPS readout and error toast need nothing (they live in the viewer area).
- Narrow drop target: the docked column is outside `.viewer-wrapper`, so the window-level `.lyp` drop handler would not see drops on it; the docked column handles a dropped `.lyp` itself with the same `applyLypFile`.

## TODO

- [x] DevLog plan (this file)
- [x] `src/lib/layers/layerPanelDock.ts`: inset store, state parsing, snap test, follow rule; vitest
- [x] LayerPanel: dock button, docked styles, move action, snap, persistence, narrow rule, docked drop
- [x] App: dock slot and docked min-width for the viewer
- [x] Minimap, PerformancePanel, CommentPanel follow the inset; MobileControls button offset
- [x] Playwright: dock, canvas shrink by column width, reload, undock position, L toggle, LVS split view, picking after docking, snap
- [x] Screenshots 1440 x 900 DPR 2 (floating, docked, docked + LVS), iPad; look at each
- [x] Gate, commit, push, handoff

## Progress

- 2026-12-05 23:05 Plan written (above). Read LayerPanel, ViewerCanvas, App, LvsDock/LvsHost, Minimap, PerformancePanel, CommentPanel, ParticipantList, MobileControls, WebGLRenderer sizing. Findings: the WebGL2 renderer sizes the canvas from its parent with its own `ResizeObserver`; the overlay canvas (FPS, scale bar) follows it; `EditorLayout` already reparents `.viewer-container`; ParticipantList defaults to the left (x = 10) and needs nothing.
- 2026-12-05 23:15 Implemented: `src/lib/layers/layerPanelDock.ts` (store, state parsing, snap test, follow rule) with 13 vitest cases; LayerPanel dock button, move action, snap with preview, docked strip when collapsed, `.lyp` drop on the docked column; App slot and docked viewer minimum; Minimap, PerformancePanel, CommentPanel follow the inset; MobileControls button offset. `pnpm check` 0/0.
- 2026-12-05 23:17 `e2e/layers/layer-dock.spec.ts`: desktop 3/3 passed (Infinera included, WebGL2), iPad 1 passed, 2 skipped (docking not offered below 1024 px). Looked at the test screenshots: column right of the viewer from header to footer, minimap and menu button moved left of it, snap preview over the right 300 px, LVS pane | viewer | column with edges meeting.
- 2026-12-05 23:40 Gate (logs in `artifacts/devlog-008/w14-gate-20261205T231802/`, git-ignored): all green, table below.
- 2026-12-05 23:50 Review screenshots at 1440 x 900 DPR 2 with the Infinera example, and iPad Pro 11 emulation (`artifacts/devlog-008/w14-screens/png/`, git-ignored; script `shots.mjs` next to it). Looked at each: floating as before; docked column from below the header to the footer, canvas ends at the column, FPS readout, minimap and menu button left of the column; docked + LVS split: LVS pane | viewer | column, edges meeting; collapsed docked strip (later replaced by the rail, entry below) with the minimap following the edge back; iPad: floating panel, no dock button, even with a saved docked state. Console: only the pre-existing "VITE_FILE_SERVER_URL is not configured" message.
- 2026-12-05 23:58 User follow-up: the collapsed docked panel should look like the left side-panel rail, not a vertical-title strip. Done: `nav.dock-rail` with one `button.rail-button` (`data-testid="layer-dock-expand"`, `title="Layers (N)"`, stacked-layers stroke icon defined in LayerPanel, 16 px, stroke 1.75, square caps), styles copied from `SidePanel.svelte` `.rail` / `.rail-button` and mirrored: background `#0f0f0f`, 1 px `#2a2a2a` divider on the strip's left, 2 px transparent indicator on the button's right, same hover and focus colors; strip 32 px + 1 px divider = 33 px (the left rail is the same 32 + 1). No title text; the dock button and chevron are not in the rail (expand first). Dock, undock and L unchanged. E2E: rail button 32 x 32 with the tooltip, no header, panel 33 px, canvas = floating width - 33 px, rail at the window edge, click expands to 300 px. check 0/0, lint 76 warnings 1 info, vitest 554 passed 1 skipped, `e2e/layers` 12 passed 2 skipped (logs `artifacts/devlog-008/w14-gate-20261205T232533/`). Screenshots `artifacts/devlog-008/w14-screens/png/desktop-1440-02b-docked-collapsed-rail.png` and `desktop-1440-04-docked-collapsed-rail-lvs.png` (1440 x 900 DPR 2), looked at: rail at the right edge mirrors the left rail, canvas, FPS readout, minimap and menu button end at it.

## Results

| Step | Result |
|---|---|
| `pnpm check` | 0 errors, 0 warnings |
| `pnpm lint` | 76 warnings, 1 info (baseline, unchanged) |
| `pnpm vitest run --exclude 'e2e/**'` | 69 files passed; 554 passed, 1 skipped (13 new in `tests/layers/layerPanelDock.test.ts`) |
| `pnpm build` | OK |
| `E2E_PORT=48241 pnpm playwright test` | 63 passed, 69 skipped (baseline 59 / 67; new spec adds 4 passed, 2 iPad skips) |
| `pnpm playwright test -c e2e/gl/playwright.config.ts` | 33 passed (baseline) |

New spec `e2e/layers/layer-dock.spec.ts`:
1. Desktop, small fixture: dock, canvas width = floating width - 300 px, backing store = CSS width x DPR, world viewport aspect = canvas aspect (no stretch), column top/bottom = viewer top/bottom, minimap and menu button left of the viewer edge, saved `docked: true`; reload keeps it docked; L hides the column (full canvas width back) and shows it docked; collapse to the rail and back; undock to the exact floating position (minimap back too); a vertical drag does not dock; dragging to the right edge shows the preview and docks, keeping the pre-drag floating position.
2. Narrow (iPad, and desktop at 900 px): saved docked state shows floating, no dock button, saved flag kept.
3. Desktop, Infinera (cache): dock, click on `/tx1/mod_te/pad_q2p` selects it; LVS split view: canvas starts at the LVS pane edge and ends at the column, column at the window edge, 300 px; splitter dragged to the far right keeps the canvas at 240 px or more; dragged back, the column is 300 px again.

## Files

- `src/lib/layers/layerPanelDock.ts` (new): `viewerRightInset` store, `parseLayerPanelState`, `dockAllowed`, `isSnapToDock`, `followRightEdge`, `followViewerRightInset`.
- `src/components/ui/LayerPanel.svelte`: dock button, `dockInto` action, snap preview, docked and collapsed-docked styles, `docked` saved in `layer-panel-state`, `.lyp` drop on the docked column. `data-docked` attribute for tests.
- `src/App.svelte` (layout only): `div.layer-dock-slot` after `.viewer-wrapper` inside `.app-body`; CSS for the slot and `min-width: 240px` on the viewer while the slot is occupied.
- `src/components/ui/Minimap.svelte`, `src/components/ui/PerformancePanel.svelte`, `src/components/comments/CommentPanel.svelte`: follow the inset (a few lines in `onMount`/`onDestroy`).
- `src/components/ui/MobileControls.svelte`: `right` offset by the inset.
- `src/components/viewer/ViewerCanvas.svelte`: not changed.

## Handoff

- Collapsed while docked is a rail like the side panel's: 32 px plus a 1 px divider on its left, one 16 px layers icon button at the top (tooltip "Layers (N)"), click expands. The docked header does not drag; undock with the button after expanding.
- Not covered: the dock control inside the code editor layout and fullscreen (the column stays docked in both; L hides it). Collaboration layer sync is unaffected (visibility state only).
- Floating panels a user deliberately drags on top of the docked column stay there until the next dock or undock.
