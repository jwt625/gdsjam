# DevLog-008-18: Panel Collisions and Default Placement

**Date**: 2026-12-06
**Status**: Done (pushed, not merged)
**Workstream**: W20 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-panel-fit` / `gdsjam-panel-fit`, from `feature/devlog-008-integration` `27fcdd5`
**E2E port**: 48301

## Request (orchestrator, from the user's standing rules)

UI elements behave like their siblings, nothing blocks other things, visible defects get fixed. Items:

1. Menu button keeps clear of the corner-docked minimap (default and after a drag; re-resolved when the rect changes).
2. LVS splitter dragged fully right squeezes the docked layer column to 0 px; the column must never go below its 220 px minimum because of another pane (both opening orders, window resize).
3. Coordinate readout hidden under the corner-docked minimap and under the default floating minimap; check scale bar, FPS, measurement labels.
4. Floating layer panel and floating minimap overlap by default.
5. Performance panel opens under the floating layer panel; comment panel the same check.
6. E2E timeouts in `e2e/ui/minimap-dock.spec.ts` and any other >= 100 s.
7. Help and README lines for the menu button drag, minimap dock, docked column resize.

Plus: scan for any other default overlap at 1440 x 900, 1280 x 720 and iPad in the states floating defaults, layer docked, minimap corner-docked, both docked, LVS view open with each.

## Before (measured, 2026-12-06 00:12)

Probe: Infinera example, all panels open (layer, minimap, performance, comments), rects from the DOM and the overlay canvas text boxes (`artifacts/devlog-008/w20-probe-before/`, git-ignored). Overlaps found at 1440 x 900 (1280 x 720 the same pairs plus the performance panel over the footer and readout):

| State | Default overlaps |
|---|---|
| Floating defaults | layer panel over the whole floating minimap (270 x 232 px; the minimap is invisible); layer panel over the menu button and the memory readout line; minimap under the menu button; layer panel and minimap 9-12 px into the footer; performance panel exactly under the layer panel (290 x 677 px); comment panel off-screen (x 1413..1733 of a 1440 px window: its default is viewer-relative but computed from the window width); coordinate readout under the minimap, the layer panel and the menu button, and cut off at the right edge for long coordinates (left-aligned at width - 200) |
| Layer docked | performance and comment panels over the docked column; readout under minimap and menu button |
| Minimap corner | menu button over the corner minimap; readout under the corner minimap; performance panel under the layer panel and over the corner minimap |
| Both docked | readout under the menu button; performance over the column edge |
| LVS open + each | same pairs; LVS splitter dragged right squeezes the column to 0 px |
| iPad (834 x 1194) | performance panel starts above the viewer (over the header buttons) and over the FPS readout; comment panel mostly off-screen; minimap into the footer under the menu button; readout under minimap and button |

## Plan

Shared rules in a new pure module `src/lib/viewer/panelLayout.ts` (unit tested):

- Viewer area store `viewerArea` (rect of `.viewer-wrapper` and the window size; `ResizeObserver` plus window resize, started on first subscriber).
- Floating panel top default: viewer top + 48 px (below the FPS and memory lines, which end 42 px below the canvas top).
- Floating bottom limit: min(viewer bottom - 72, window height - 84): above the bottom overlay row (scale bar, coordinate readout) and above the menu button's default spot (top = window height - 76).
- Panel height cap: the bottom limit, and 8 px above any reserved rect (floating or corner minimap) that shares columns and starts below the panel top; at least 120 px. Replaces the corner-only cap.
- Default x for panels opened later (performance, comments): rightmost slot along the top strip clear of the visible floating panels and reserved rects, 10 px gaps, inside the viewer; computed when the panel is first shown (so it uses the layout of that moment: dock column, LVS pane), not saved until the user drags.

Per item:

1. `avoidRects={$dockedMinimapRect ? [$dockedMinimapRect] : []}` on MobileControls in ViewerCanvas. `clampFabRect` gets a vertical cost factor (2) so the button stays in the bottom row, left of the corner minimap, instead of jumping up the right edge (the two moves are within 1 px of each other at 1440 x 900).
2. LayerPanel publishes `layerDockReserve` (px the right column needs: preferred docked width clamped to [220, half window]; rail width when collapsed; 0 floating). LvsDock splits preference (persisted) from displayed width = clamp(preference) with max = window - pane left - 240 - reserve; re-derived on window resize and reserve changes (so docking after LVS narrows the LVS pane, the preference is kept). CSS guards: the slot keeps 220 px while it holds the expanded column; the LVS pane's max-width subtracts the reserve. The docked column re-clamps on viewer-area changes so it returns to its preference when the LVS pane closes or shrinks.
3. Coordinate readout moves to the bottom-left, 8 px above the scale bar (x = 20). Nothing else lives there by default in any state (the minimap, the menu button and the floating panels are on the right; the side panel and LVS pane are outside the canvas), and it no longer depends on docking states or text length. FPS stays top-right (panels start below it). Measurement labels are world-anchored and move with the layout (no change).
4. Floating minimap default: right edge 10 px from the window, bottom at the floating bottom limit (above the menu button). Layer panel default y = viewer top + 48 and its height capped above the floating minimap too (same rule as the corner).
5. Performance and comment panels: default slot rule above; comment panel's viewer-relative default fixed; both capped like the layer panel. iPad: same rules (no more start above the viewer).
6. Timeouts per DevLog-008-14 policy.
7. HelpModal lines and README feature line.

Saved positions are never reset; only defaults (no saved position) change.

## Plan revisions (orchestrator decisions, 2026-12-06)

- Item 2: no change to the LVS dock (another workstream owns `src/components/lvs/**`). Instead the docked layer column folds itself to its 32 px rail when the space left of the window edge minus the viewer's 240 px minimum drops below the column's 220 px minimum (`autoCollapse`, `dockColumnSpace` in `layerPanelDock.ts`). Only an automatic fold is undone when space returns; a fold by the user is kept, and an automatic fold is never saved as collapsed. The minimap follows the existing rule (column to corner while the column is a rail). CSS keeps the rail at 33 px and lets the viewer go to 207 px in that one case, so the rail is never pushed out by the widest LVS pane. The `layerDockReserve` approach in the plan above was dropped.
- Item 4: the layer panel and the minimap are docked by default (no saved state, window >= 1024 px): column at the right edge, minimap at its bottom. Saved states are respected; below 1024 px the floating defaults apply (non-overlapping, rules above). E2E specs that assumed floating defaults now seed `{"docked":false}`.
- Item 7: one short line each.
- Side-panel rail style: the active icon's 2 px left accent bar is removed (no border at all, icons stay centered); active = background rgba(74,158,255,0.22) and white icon (hover stays rgba(255,255,255,0.05)). The layer dock rail button had the same transparent 2 px right border; removed. Other tab-like controls checked: the Hierarchy tab uses full inset outlines, the LVS Hierarchy/Report tabs an inset bottom shadow and LVS tree rows an inset left line on rows (not icon rails, and `src/components/lvs/**` is off-limits): unchanged.

## TODO

- [x] Probe and before matrix
- [x] `panelLayout.ts` + unit tests
- [x] Item 1 menu button wiring + vertical cost
- [x] Item 2 column folds to its rail instead of being squeezed (revised)
- [x] Item 3 readout placement
- [x] Items 4, 5 defaults (docked by default from 1024 px) and caps
- [x] Item 6 timeouts
- [x] Item 7 Help and README
- [x] Side-panel rail active style
- [x] E2E `e2e/ui/panel-collisions.spec.ts` (rect-overlap assertions) and updated specs
- [x] Screenshots 1440 x 900 DPR 2, 1280 x 720, 900 px, iPad; looked at each
- [x] Gate, commit, push, handoff

## Progress

- 2026-12-06 00:12 Read DevLog-008-12, -14, -15, -16 handoffs; probed the geometry (table above).
- 2026-12-06 00:16 Plan written.
- 2026-12-06 00:20 `panelLayout.ts` (default top, bottom limit, height cap, slot rule, `viewerArea` store) with unit tests; minimap publishes its in-viewer rect (`minimapRect`) for the caps.
- 2026-12-06 00:24 Orchestrator decisions received (items 2, 4, 7, rail style); LVS dock edit reverted, plan revised (section above).
- 2026-12-06 00:30 Auto-fold, docked defaults, perf and comment slot defaults, readout move, menu button wiring done; existing specs updated; new collision spec green.
- 2026-12-06 00:39 Help and README lines; screenshots re-taken with the pointer off the controls and reviewed.
- 2026-12-06 00:44 Full e2e: `layer-dock.spec.ts` Infinera test still expected the column to give way with a 240 px viewer; updated to the fold (rail 33 px, viewer >= 206 px, column back to 300 px).
- 2026-12-06 00:52 Under machine load (load average 60-80, other worktrees running e2e) the collision spec caught a real race at 1280 x 720: comments opened while the performance panel was still 280 px wide, then the performance panel grew left (right edge anchored) 26 px over the comment panel. Fix: the performance panel has a fixed 316 px width (border-box; values wrap right-aligned, 8 px label gap), so its slot no longer depends on when the metrics text arrives and it no longer jitters as values change. 316 px is its former natural width and keeps both panels side by side in the 1280 x 720 docked viewer (about 667 px).
- 2026-12-06 00:56 Gate green (below).

## Implementation notes

- `viewerArea` observes every pane in the viewer's row, the row itself and its child list, plus window resizes. The viewer can move without resizing (it sits at its 240 px minimum while the LVS pane grows), so observing the viewer alone missed the auto-fold trigger.
- Performance and comment panels: default x from the slot rule on first show (not saved until dragged). The performance panel grows after first paint (280 to 316 px), so its default keeps its right edge (`anchorRight`, ResizeObserver) until the user drags it.
- `followViewerRightInset(..., { glueOnlyAfterShift: true })` for those two panels: they move back right only if the rule moved them left. Without it, undocking the column glued the performance panel to the new edge, over the floating layer panel.
- Menu button: `handleFabPointerDown` resolves the rect locally. Reading the `fabRect` derived from the event handler right after `measure()` invalidated it recomputed it outside the reactive graph, after which it stopped following `avoidRects` (button stayed over a resized corner minimap). Svelte 5 behaviour; worked around, not reported upstream.
- `clampFabRect` vertical move cost 2: the default button moves left of the corner minimap in the bottom row instead of up the right edge.
- Coordinate readout: bottom-left, 8 px above the scale bar; the overlay canvas publishes the drawn boxes (`data-coordinates-rect`, `data-scale-bar-rect`, `data-fps-rect`) for the e2e checks.
- Performance panel: fixed width 316 px (see 00:52).
- Timeouts: `minimap-dock.spec.ts` 420 s to 90 s, small-fixture idle 60 s to 20 s, Infinera render idle 45 s; `e2e/overlays/visual-capture.mjs` render idle 120 s to 60 s, screenshots 180 s to 30 s. No other e2e timeout >= 100 s.

## After (e2e `e2e/ui/panel-collisions.spec.ts`, 2026-12-06)

Pairs checked: every pair among layer panel, minimap, performance panel, comment panel, menu button, coordinate readout, scale bar, FPS readout, and the panes (dock column, side panel, LVS pane, header, footer). Overlap polled 5 s per state.

| State (1440 x 900 DPR 2 and 1280 x 720) | Before | After |
|---|---|---|
| Both docked (new default) | readout under the menu button; performance over the column | none |
| Minimap corner, layer docked | menu button over the minimap; readout under it; performance over the minimap | none |
| Floating (seeded) | layer panel over the minimap, menu button, memory line; performance under the layer panel; comments off-screen; readout under 3 elements | none |
| Layer docked, minimap floating | performance and comments over the column; readout under minimap and button | none |
| LVS + each of the four | same pairs; column squeezed to 0 px | none (comments closed before LVS: the viewer is too narrow for two panels) |
| LVS dragged to its widest | column 0 px | column folds to its 33 px rail, minimap to the corner; restored to 300 px when the LVS pane narrows |

| Narrow (floating defaults) | Before | After |
|---|---|---|
| 900 px desktop | not probed | none, except layer panel x performance panel (viewer 587 px is narrower than the two panels side by side) |
| iPad 834 x 1194 | performance over the header and FPS; comments off-screen; minimap under the button and into the footer | same exception as 900 px |

Accepted: menu button x footer (its long-standing default spot overlaps the footer strip). In the widest-LVS state the viewer is 207 px, narrower than the coordinate readout, so readout x minimap and button x scale bar are not asserted there.

Screenshots (git-ignored): `artifacts/devlog-008/w20-screens/`.

## Gate (2026-12-06, logs in `artifacts/devlog-008/w20-gate-20261206T005407/`, git-ignored)

| Step | Result |
|---|---|
| `pnpm check` | 0 errors, 0 warnings |
| `pnpm lint` | 72 warnings, 1 info (baseline) |
| `pnpm vitest run --exclude 'e2e/**'` | 70 files, 577 passed, 1 skipped |
| `pnpm build` | ok |
| `E2E_PORT=48301 pnpm playwright test` | 87 passed, 81 skipped (desktop-only tests on iPad, docking from 1024 px) |
| `pnpm playwright test -c e2e/gl/playwright.config.ts` (port 48301) | 33 passed |
| Console errors | none besides "VITE_FILE_SERVER_URL is not configured" (specs assert this) |

Earlier full runs under load average 60-80 timed out in long Infinera tests (`minimap-dock`, `layer-dock`, the fold test); all passed alone and in the final run at lower load.

## Handoff

- Files: `src/lib/viewer/panelLayout.ts` (new, shared placement rules), `layerPanelDock.ts` (`autoCollapse`, `dockColumnSpace`, `glueOnlyAfterShift`), `minimapDock.ts` (`minimapRect`), `fabPosition.ts` (vertical cost), overlay readout placement, LayerPanel, Minimap, PerformancePanel, CommentPanel, MobileControls, ViewerCanvas, SidePanel CSS, HelpModal, README.
- Not touched: `src/components/lvs/**`, hierarchy, picking, gl.
- Open:
  - The widest LVS pane leaves 240 px for viewer plus rail, so the viewer is 207 px there, narrower than the coordinate readout (readout runs under the minimap, button over the scale bar). A clean fix needs the LVS pane to subtract the rail width from its maximum (LvsDock, owned by another workstream).
  - Viewers narrower than two panels (900 px window, iPad) cannot hold the performance and layer panels side by side; the layer panel default is fixed at the right edge, so they overlap when both are open.
  - With the column folded for lack of room, the rail's expand button expands it and the fold rule immediately folds it again (no room); the LVS pane must be narrowed first.
  - The Svelte 5 derived-read-in-handler behaviour (Implementation notes) is worked around locally; other handlers that read a just-invalidated derived may hit it.
