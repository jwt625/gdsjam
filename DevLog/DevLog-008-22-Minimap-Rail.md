# DevLog-008-22: Minimap Minimizes to the Right Rail

| Field | Value |
|---|---|
| Date | 2026-12-06 |
| Status | In progress |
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
- [ ] `rightRail.ts` + unit tests (rail presence, item order, layer mode)
- [ ] `parseMinimapState` `minimized` + migration + unit tests
- [ ] `viewerRightInset` = column + rail; existing unit tests still pass
- [ ] `RightRail.svelte` + App placement
- [ ] LayerPanel: rail item instead of in-panel rail; auto-fold and width clamp count the rail
- [ ] Minimap: minimize to rail, restore, persistence, rects
- [ ] Menu button avoids the rail; LVS reserve
- [ ] Help and README lines
- [ ] E2E `e2e/ui/minimap-rail.spec.ts` (four cases, restore, reload, viewer width, menu button) and updated specs
- [ ] Screenshots 1440 x 900 and 1280 x 720 (Infinera), each case + restored; looked at each
- [ ] Gate (check, lint, vitest, build, Playwright x2, gl), commit, push

## Progress

- 2026-12-06 Read DevLog-008-12, -15, -18, -20, -21 and the tracker's decision log; read Minimap, LayerPanel, App, minimapDock, layerPanelDock, fabPosition, panelLayout, MobileControls, ViewerCanvas, SidePanel rail, LvsDock reserve. Plan written.
