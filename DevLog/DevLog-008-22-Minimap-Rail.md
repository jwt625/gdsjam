# DevLog-008-22: Minimap Minimizes to the Right Rail

| Field | Value |
|---|---|
| Date | 2026-12-06 |
| Status | Implemented, gate green, branch pushed, not merged (2026-12-06) |
| Workstream | W24 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md) |
| Branch / worktree | `feature/devlog-008-minimap-rail` / `gdsjam-minimap-rail`, from `main` `282a49c` (web-v0.3.5 + DevLog) |
| E2E ports | 48331 (main suite), 48332 (WebGL2 harness), 48333 (dev server for screenshots) |
| Context | [DevLog-008-12](DevLog-008-12-Layer-Panel-Dock.md) (layer dock, rail), [DevLog-008-15](DevLog-008-15-Minimap-Dock.md) (minimap dock), [DevLog-008-18](DevLog-008-18-Panel-Collisions.md) (auto-fold, menu button avoid rects), [DevLog-008-20](DevLog-008-20-Integration-Fixes-and-LVS-Polish.md) (LVS pane rail reserve) |

## Request

User (2026-12-06): "the minimap should also minimize to an icon on the right most icon bar similar to the layers, and near the bottom right, instead of dock onto the bottom edge..."

User decision on the open case: "Rail only when needed": the right rail appears only when a docked panel is minimized.

## Requirements

1. A docked minimap (bottom of the expanded layer column, or the viewer's bottom-right corner) that is minimized no longer collapses to a header strip on the bottom edge; it becomes a 32 px icon button at the bottom of the right icon rail (24x24 stroke icon, square caps, like the Layers rail icon and the left rail icons; glyph: a frame with a small viewport rectangle). Click restores it where it was docked. Tooltip and aria-label "Show minimap". The restored minimap's minimize button puts it back on the rail.
2. Cases (rail = 32 px + 1 px divider at the far right edge, full viewer height):
   - Layer column collapsed + minimap minimized: one rail, Layers icon at the top, minimap icon at the bottom.
   - Layer column collapsed + minimap shown: unchanged (rail with the Layers icon, minimap in the corner).
   - Layer column expanded + minimap minimized: rail right of the column; Layers icon active (background fill like the left rail); clicking it collapses the column to the rail; minimap icon at the bottom. Column + rail keep the viewer's 240 px minimum (auto-fold counts the rail).
   - Layer panel floating or hidden + corner minimap minimized: rail with only the minimap icon at the bottom.
   - Floating minimap: collapse unchanged (header strip).
3. One rail element, owned by App, that both panels register into.
4. Persisted in `minimap-state`; an old saved `collapsed: true` with `docked: true` migrates to minimized-to-rail. Docked-by-default for first visits unchanged.
5. Parity: rail width, divider, colors, hover, focus-visible outline, active = background fill only (no edge bars), sharp corners, keyboard operable. The menu button keeps clear of the rail; `viewerRightInset` includes the rail width.
6. Help and README: one concise line each; no internal codes in user-visible text.

## Design

- `src/lib/viewer/rightRail.ts` (new, pure rules + stores):
  - `RailItem` `{ id: "layers" | "minimap", slot: "top" | "bottom", title, ariaLabel, icon, active, onActivate, testId }`; `setRailItem(id, item | null)`; `rightRailItems` readable sorted top then bottom (layers before minimap).
  - `minimapOnRail` writable (set by the minimap): the minimap is docked, visible and minimized.
  - `layerRailMode(column, minimapOnRail)` = `"none" | "collapsed" | "active"`: rail when collapsed; active icon when the column is expanded and the rail exists for the minimap; none otherwise.
  - `railInset` writable (width of the shown rail, from the rail element).
- `viewerRightInset` becomes a derived store = `dockColumnInset` (the layer panel's column, written by the layer panel as today) + `railInset`. Its readers (minimap follow rule, menu button, performance and comment panels) are unchanged.
- `src/components/ui/RightRail.svelte` (new), rendered by App as the last child of `.app-body` (right of `[data-layer-dock-slot]`): `nav` 32 px + 1 px left divider, `#0f0f0f`, rendered only when it has items; top items at the top, bottom items pushed down by a spacer. Same button CSS as the left rail (hover tint, active fill rgba(74,158,255,0.22) + white icon, 1 px focus-visible outline inset, no edge bars).
- Layer panel: the in-panel `nav.dock-rail` is removed; while docked and collapsed its root stays in the slot with `display: none` and it registers the Layers rail item (`data-testid="layer-dock-expand"` kept, tooltip "Layers (N)"). Expanded docked with `minimapOnRail`: registers the active item (click = collapse, same as the header click). The auto-fold space and the column width clamp subtract the rail width while the minimap is on the rail.
- Minimap: new `minimized` flag (docked placements only); the header's collapse button becomes a minimize button while docked (14 px glyph, "Minimize the minimap to the right rail"), and floating keeps the collapse strip. Minimized + docked + visible: root `display: none`, no reserved rects, `minimapOnRail = true`, registers the bottom rail item. The M key still hides and shows it (hidden = no rail icon).
- `parseMinimapState` returns `minimized`; missing `minimized` with `docked && collapsed` = minimized, collapsed false.
- Menu button: `avoidRects` gets the rail rect while the rail shows (the default spot is 20 px from the viewer's right edge, which already excludes the rail through `viewerRightInset` and the viewer rect; the avoid rect covers dragged positions too).
- LVS pane reserve (`LvsDock`, one line): reserve the rail width also while the rail shows without a docked layer column.

## TODO

- [x] DevLog plan (this file)
- [x] `rightRail.ts` + unit tests (rail presence, item order, layer mode)
- [x] `parseMinimapState` `minimized` + migration + unit tests
- [x] `viewerRightInset` = column + rail; existing unit tests still pass
- [x] `RightRail.svelte` + App placement
- [x] LayerPanel: rail item instead of in-panel rail; auto-fold and width clamp count the rail
- [x] Minimap: minimize to rail, restore, persistence, rects
- [x] Menu button avoids the rail; LVS reserve
- [x] Help and README lines
- [x] E2E `e2e/ui/minimap-rail.spec.ts` (four cases, restore, reload, viewer width, menu button) and updated specs
- [x] Fresh-context review of the diff; findings applied
- [x] Screenshots 1440 x 900 and 1280 x 720 (Infinera), each case + restored; looked at each
- [x] Gate (check, lint, vitest, build, Playwright x2, gl), commit, push

## Progress

- 2026-12-06 Read DevLog-008-12, -15, -18, -20, -21 and the tracker's decision log; read Minimap, LayerPanel, App, minimapDock, layerPanelDock, fabPosition, panelLayout, MobileControls, ViewerCanvas, SidePanel rail, LvsDock reserve. Plan written.
- 2026-12-06 10:57 Stores, rules and unit tests (`tests/viewer/rightRail.test.ts`, migration cases in `minimapDock.test.ts`, inset sum and rail reserve in `layerPanelDock.test.ts`).
- 2026-12-06 11:01 RightRail, LayerPanel, Minimap, menu button and LVS reserve wired; `pnpm check` 0/0. First e2e run: the rail measured 32 px (global `box-sizing: border-box`), so the rail is `width: 33px` like the old layer rail; canvas size settles a frame after the rail appears (checks retried).
- 2026-12-06 11:02 Found by the e2e: Enter and Space on a focused button are cancelled by the viewer's window-level shortcuts (Enter zooms, Space pans; `KeyboardShortcutManager` and `MouseController` call `preventDefault` unless the target is a text field). Rail buttons stop these two keys so the browser activates them.
- 2026-12-06 11:03 Screenshot review: with the layer panel floating, its default spot (10 px from the window edge) lay 23 px over the new rail. The floating layer panel now follows the viewer's right edge with the same rule as the minimap (`followViewerRightInset`); the spec asserts floating panels end left of the rail.
- 2026-12-06 11:05 Existing specs updated: the collapsed column is App's rail (`right-rail`), not the hidden layer panel; the docked minimap's header-strip checks replaced by minimize and restore; `dockColumn` in the collision spec is the slot plus the rail.
- 2026-12-06 11:12 Fresh-context review (read-only subagent): no bugs; applied: Enter on the minimize button (same guard), focus moves to the rail icon on minimize and back to the minimize button on restore (and to the column header when the Layers icon expands the column), column minimap height from the column inset (not column + rail), migration keeps `collapsed` for the floating minimap. Not changed: while the column is at its maximum width, minimizing the minimap changes the right inset in two steps (rail +33, then the column -33 from its ResizeObserver); floating panels near the edge move left and back within a frame, final positions correct.
- 2026-12-06 11:18 Gate green on `d1f8928` (below). Final screenshots taken on port 48333 and reviewed.

## Results

### Gate (WebGL2; logs `artifacts/devlog-008/w24-gate-20261206T111255/`, git-ignored)

| Step | Baseline (`282a49c`) | This branch |
|---|---|---|
| `pnpm check` | 0 errors, 0 warnings | 0 errors, 0 warnings |
| `pnpm lint` | 72 warnings, 1 info | 72 warnings, 1 info |
| `pnpm vitest run --exclude 'e2e/**'` | 596 passed | 607 passed, 1 skipped (11 new) |
| `pnpm build` | ok | ok |
| `E2E_PORT=48331 pnpm playwright test` run 1 | 101 passed | 108 passed, 88 skipped (2.2 min) |
| same, run 2 | | 108 passed, 88 skipped (2.2 min) |
| `E2E_PORT=48332 pnpm playwright test -c e2e/gl/playwright.config.ts` | 33 passed | 33 passed |

New spec `e2e/ui/minimap-rail.spec.ts` (7 desktop tests; iPad skipped, docking starts at 1024 px): column expanded + minimized (active Layers icon, column 300 px, viewer narrower by 33 px), active icon collapses the column (one rail, both icons), reload keeps both, restore to the corner, keyboard restore and minimize (Enter, Space, focus moves); layer panel floating and hidden with only the minimap icon, menu button dragged onto the icon stays clear, M removes and returns the icon, floating collapse unchanged; migration of an old docked + collapsed state; narrow window shows a saved minimized minimap floating; Infinera at 1440 x 900 (DPR 2) and 1280 x 720 through all cases; auto-fold with the LVS pane counting the rail (viewer keeps 240 px, fold undone on restore). Every rail check asserts: 33 px wide at the window edge, viewer top to bottom, 1 px divider, column or viewer ending at its left edge, 32 x 32 icons uncovered, Layers at the top, minimap at the bottom, menu button 8 px clear, floating panels left of it.

### Screenshots (`artifacts/devlog-008/w24-shots-20261206T111831/`, git-ignored)

Looked at: column expanded + minimized (1440, 1280): rail right of the column, active fill on Layers, minimap icon flush with the rail bottom above the footer; column collapsed + minimized: one rail, Layers top, minimap bottom, divider continuous; column collapsed + minimap shown: Layers only, minimap in the corner, menu button left of it; layer floating + minimized: floating panel left of the rail; layer hidden + minimized; restored: minimap at the bottom of the column, no rail; LVS widest: column folded, both icons, viewer 240 px.

## Handoff

- Rail: `src/components/ui/RightRail.svelte` (App, right of the dock slot) renders `rightRailItems` from `src/lib/viewer/rightRail.ts`; LayerPanel and Minimap register their items with `setRailItem`. The rail publishes `railInset` (part of `viewerRightInset`) and `rightRailRect` (menu button avoid rect).
- `minimap-state` gains `minimized`; an old `{docked: true, collapsed: true}` loads minimized (collapsed kept for the floating minimap).
- Open:
  - With the column at its maximum width, minimizing the minimap changes the right inset in two steps within a frame (floating panels near the edge move left and back; final positions correct).
  - App-wide: Enter and Space on focused buttons outside the rail and the minimize button are still cancelled by the viewer's shortcuts (pre-existing; e.g. the left rail, dock buttons). Fix belongs in `KeyboardShortcutManager` / `MouseController` (skip when the target is a button).
