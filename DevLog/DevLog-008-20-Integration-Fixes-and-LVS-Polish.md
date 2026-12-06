# DevLog-008-20: Integration Fixes and LVS Polish

**Date**: 2026-12-06
**Status**: Implemented, gate green, branch pushed, not merged (2026-12-06)
**Workstream**: W22 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-int-fix` / `gdsjam-int-fix`, from `feature/devlog-008-integration` `157b6b2`
**E2E port**: 48321

## Request (orchestrator, 2026-12-06)

The trunk merged W21 ([DevLog-008-19](DevLog-008-19-LVS-Tab-Merge-and-Deep-Links.md), the LVS tab is the LVS view) and W20 ([DevLog-008-18](DevLog-008-18-Panel-Collisions.md), panel collisions, docked defaults). Each was green alone; together 3 desktop Playwright failures:

1. `layer-dock.spec.ts:311` Infinera LVS split view: viewer 207 px, expected >= 239.
2. `lvs-view.spec.ts:148` desktop: visible world width after leaving the LVS tab 8308046 >= 6706724 ("not refit" check).
3. `panel-collisions.spec.ts:280` at 1280 x 720: "LVS, all floating, performance panel" overlaps (performance panel over side panel 3 px and LVS pane 2 px).

LVS polish:

4. Toolbar wraps at 1440 x 900; make it one row at 1280 px and wider with the default LVS width.
5. Info card with nothing specific selected repeats the source and credit text of the "i" popover; root shows a one-line title and a short hint at most.
6. Deep-link schematic view box drifts (the pane writes its aspect-grown box; 290 -> 436.6 on another screen shape). Store the framed box.
7. Load-sensitive 5 s polls in the layer-dock and minimap-dock specs.

Not edited: `src/components/lvs/LvsTree.svelte`, `src/components/hierarchy/**`, `src/lib/picking/**`, DevLog-008-00.

## Root causes (measured 2026-12-06 01:00-01:10)

1. The first two split checks passed; the failing one is the last, after dragging the LVS splitter back. With the LVS pane at its widest (max = window - rail - 240) the column folds to its 33 px rail inside those 240 px, so the viewer is 207 px. The corner-docked minimap is 216 px wide, wider than that viewer, so it reaches over the LVS splitter: `elementFromPoint` at the splitter returned the minimap header (`<h3>Minimap</h3>`). The test's second drag grabbed the minimap and moved it instead of the splitter; the pane stayed at its widest (207 px viewer). Fix: the LVS pane maximum subtracts the rail width whenever a docked layer column exists (column or rail); the viewer keeps 240 px, and the minimap fits in its corner.
2. The check compared the visible world width after leaving the tab with the whole-layout fit before the LVS tab opened. That assumed an unchanged viewer width. With W20's docked default, the "L" key in step 3 of the test hides the 300 px docked column, so the viewer is 967 px after leaving the tab versus 667 px before; at the kept (zoomed-in) scale it shows more world width than the height-limited fit. Fly-to is correct (the fill check on the selected block passes; the measured open viewer is 623 px). Test assumption outdated; replaced by a direct check: the kept scale differs from a whole-layout refit of the same viewer (measured: kept 8592 vs fit 10055 nm/px desktop, 4882 vs 10690 iPad).
3. The performance panel keeps its window position (position: fixed) once placed. It was first shown before the LVS tab opened (viewer left at 33 px); hidden and shown again with the LVS view, it reappeared at x = 654, but the viewer now starts at 657 (W21: the LVS pane is in the side panel, half the area right of the rail). Fix: a panel hidden at its unsaved default spot forgets it and is placed again on the next show (performance panel; same for the comment panel, which has the same default rule). Second finding: at 1280 x 720 with the LVS pane at its default width the viewer is 623 px, narrower than the floating layer panel (300) plus the performance panel (316) plus margins (8 + 2 x 10) = 644 px, so no free slot exists; the slot rule then takes the least overlap (11 px with the floating layer panel). The test now checks that pair only when both fit (measured from the rects), and always checks the panes, the readouts and that the panel starts inside the viewer.

## Plan

- [x] 1. `LvsDock`: preferred width (dragged, stepped, stored) separate from the shown width = clamp(preferred) with max = window - pane left - trailing border - 240 - rail reserve (33 px when the layer panel is docked, column or rail; `DOCK_RAIL_WIDTH` in `layerPanelDock.ts`). Re-derived on mount, window resize and dock changes (the preference comes back when room returns). LayerPanel's 207 px viewer override removed (viewer min 240 px stays). Spec comments and the 206 px exception updated to 240.
- [x] 2. `lvs-view.spec.ts`: "not refit" check rewritten as kept scale vs `fitToView()` scale of the same viewer.
- [x] 3. PerformancePanel and CommentPanel: forget the unsaved default spot on hide. `panel-collisions.spec.ts` last step: measured fit condition for the layer/performance pair.
- [x] 4. Toolbar: count chip "486/489" (popover unchanged); "exact highlight" badge removed (a capability label, not information: the normal case); a badge shows only for "no layout link" (warning colors); "Layout link: exact highlight" row added to the counts popover (tooltip keeps the explanation). Info and apply were already icons.
- [x] 5. Info card: root (no selection or the top hierarchy node) shows the design name on one line (ellipsis, full name on hover) and "Hover or select a component in the tree, schematic or layout."; source, credit, top cell and file only in the "i" popover / counts popover. Components and groups unchanged.
- [x] 6. `SchematicPane`: `onViewChange` reports the framed box (`want`), not the aspect-grown one; pan, wheel and pinch move the framed box with the same transform as the shown box. Restore sets the framed box, so the URL is the linked box on any screen shape. Deep-link specs assert the URL box equals the linked box, also when the copied link opens in a viewport of another shape.
- [x] 7. `expect` configured to 20 s (DevLog-008-14 policy, as in the picking spec) in `layer-dock`, `minimap-dock`, `panel-collisions` and `lvs-view` specs; explicit 5-15 s waits in those specs removed (they fall back to 20 s).
- [x] 1b. Found in the real check: at 1440 x 900 the corner-docked minimap is 271 px wide (its default size follows the window), wider than the 240 px viewer beside the widest LVS pane; 31 px were clipped (header read "inimap"). `Minimap`: the shown corner size is the saved size clamped to the current viewer with the existing `clampCornerSize` rule (40 px margin), re-derived from `viewerArea`; the saved size is unchanged, and a corner resize starts from the shown size. Measured after: 200 px at both 1440 and 1280.
- [x] Gate (check, lint, unit, build, full Playwright twice, GL suite), screenshots, DevLog results, commit, push.

## Progress

- 2026-12-06 01:00 Reproduced failure 1 alone; traced the second drag to the minimap over the splitter.
- 2026-12-06 01:05 Item 1 fix; layer-dock and panel-collisions specs: 1 failure left (1280 performance panel, 11 px with the layer panel).
- 2026-12-06 01:08 Item 2 analysed (viewer 667 -> 967 px after L), test rewritten; passes desktop and iPad.
- 2026-12-06 01:10 Items 3-7 implemented; DevLog written.
- 2026-12-06 01:12 Affected specs (lvs, layer-dock, panel-collisions, minimap-dock; desktop and iPad): 30 passed, 10 skipped. LVS harness config: 1 passed, 1 skipped (local-only).
- 2026-12-06 01:14 Real check script (scratchpad, Playwright on the dev server, Infinera routed to the local cache): toolbar one row at 1440 and 1280 (32 px high), root card two lines, widest pane leaves the viewer 240 px with the column at its 33 px rail; deep link created at 1440 x 900 opened at 1280 x 720 and 1100 x 1000 keeps `lvssvb` identical. Corner minimap clipped at 1440 widest: fixed (item 1b).
- 2026-12-06 01:16 Gate on the pre-audit tree (`artifacts/devlog-008/w22-gate-20261206T011519-preaudit/`): check 0 errors, lint 72 warnings 1 info, vitest 586 passed 1 skipped, build ok, Playwright 97 passed 81 skipped twice, GL 33 passed.
- 2026-12-06 01:18 Fresh-context audit of the diff (no significant bugs; five smaller findings). Applied: (a) the root card applies only when the manifest has a single top hierarchy node (with several roots each keeps its group card); (b) the corner snap preview uses the clamped corner size; (c) Help text "Hover the match count (for example 486/489)" instead of the "matched" count; (d) the layout file name (dropped from the root card) is listed in the "i" popover. Not changed: a performance or comment panel whose default spot was saved by a header click (collapse) or a window-resize clamp counts as user-placed after a reload and is not re-placed (pre-existing save rule, recorded as an open issue); the 1280-only exception in the collision spec is kept on purpose (the performance panel width is fixed at 316 px by CSS, so the measured fit condition is stable).
- 2026-12-06 01:19 Final gate started on the final tree.
- 2026-12-06 01:23 Final gate green (table below); real-check screenshots retaken on the final tree.

## Results

### Gate (WebGL2; logs `artifacts/devlog-008/w22-gate-20261206T011922/`, git-ignored)

| Step | Trunk `157b6b2` | This branch |
|---|---|---|
| `pnpm check` | 0 errors | 0 errors, 0 warnings |
| `pnpm lint` | 72 warnings, 1 info | 72 warnings, 1 info |
| `pnpm vitest run --exclude 'e2e/**'` | 586 passed | 586 passed, 1 skipped |
| `pnpm build` | ok | ok |
| `pnpm playwright test` run 1 | 94 passed, 3 failed | 97 passed, 81 skipped (86 s) |
| `pnpm playwright test` run 2 | | 97 passed, 81 skipped (86 s) |
| `pnpm playwright test -c e2e/gl/playwright.config.ts` | 33 | 33 passed |

The pre-audit tree passed the same gate (`w22-gate-20261206T011519-preaudit/`). LVS dev harness (`tests/lvs/playwright.lvs.config.ts`, not in the gate): 1 passed, 1 skipped (local-only test).

### Real check (`artifacts/devlog-008/w22-shots-20261206T012326/`, git-ignored; `report.json` holds the measurements)

| State | 1440 x 900 DPR 2 | 1280 x 720 |
|---|---|---|
| LVS tab, both panels docked (default) | LVS pane 704, viewer 403, column 300; toolbar one row (32 px) | LVS pane 624, viewer 323, column 300; toolbar one row (32 px) |
| Root info card | design name on one line (ellipsis) + one hint line | same |
| LVS pane dragged widest | pane 1134, viewer 240, column folded to the 33 px rail, corner minimap 200 px inside the viewer | pane 974, viewer 240, rail 33, minimap 200 px |
| Deep link made at 1440 x 900 (`lvssel=hier:tx1_te`, schematic zoomed and panned: `lvssvb=139.4,-16.03,675.86,151.52`) | | opened at 1280 x 720 and 1100 x 1000: URL box identical; shown box grown in height only (541.7 and 333.3 tall), same center |

Console errors: none other than the file-server notice.

## Handoff

- Head: see `git log` on `feature/devlog-008-int-fix` (one commit on `157b6b2`).
- Files: `src/components/lvs/LvsDock.svelte`, `SchematicPane.svelte`, `LvsToolbar.svelte`, `LvsInfoCard.svelte`; `src/components/ui/LayerPanel.svelte`, `Minimap.svelte`, `PerformancePanel.svelte`, `HelpModal.svelte`; `src/components/comments/CommentPanel.svelte`; `src/lib/layers/layerPanelDock.ts` (`DOCK_RAIL_WIDTH`); specs `layer-dock`, `lvs-view`, `minimap-dock`, `panel-collisions`. `LvsTree.svelte`, `src/components/hierarchy/**`, `src/lib/picking/**` untouched.
- Test changes with outdated assumptions: `layer-dock` 206 px viewer exception removed (now 240); `lvs-view` "not refit" check compares with an explicit refit (the docked column hidden by L made the old width comparison invalid); `lvs-view` capability badge assertion moved to the counts popover and the chip text is `N/M`; `panel-collisions` performance/layer pair checked only when both fit the viewer (no slot exists at 1280 x 720 with the default LVS width). New assertions: deep-link URL box stable, also on another viewport shape.
- Open issues:
  - A performance or comment panel whose default spot was saved by a header click (collapse) or by the window-resize clamp is treated as user-placed after a reload, so it is not re-placed beside the LVS pane (pre-existing save rule).
  - With the viewer at 240 px (widest LVS pane) the coordinate readout runs under the corner minimap (readout wider than the room left; already accepted in DevLog-008-18 for that state).
  - At 1280 x 720 with the LVS view at its default width, the floating layer panel and a newly opened performance panel cannot both fit (623 px viewer vs 644 px needed); the performance panel overlaps the layer panel by 11 px (least-overlap slot).
  - A performance panel already open when the LVS tab opens keeps its window position (only a re-show re-places it).
