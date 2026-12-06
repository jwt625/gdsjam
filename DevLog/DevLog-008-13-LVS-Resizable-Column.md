# DevLog-008-13: LVS Resizable Hierarchy and Report Column

**Date**: 2026-12-05
**Status**: Implemented, gate green, branch pushed, not merged (2026-12-05)
**Workstream**: W15 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-lvs-resize` / `gdsjam-lvs-resize`, from `main` `57ec466`
**E2E port**: 48251

## Request

User (2026-12-05): in the LVS view, make the left half of the LVS pane (the Hierarchy and Report column) resizable.

## Current state (before this change)

- `LvsView.svelte`: `.left` is a grid `minmax(180px, 250px) minmax(0, 1fr)` holding `.side` (Hierarchy/Report tabs) and `.center` (breadcrumb, schematic, info card). In practice the side column is 250 px whenever the pane is wider than 250 px.
- `.narrow` (LVS view narrower than 600 px) stacks the side above the schematic: rows `40fr / 60fr`.
- `.narrow` is the default in the docked app layout on common screens: the dock starts at half the viewer area, so with the 280 px side panel a 1440 px window gives a 580 px dock and a 1280 px window a 500 px dock; iPad portrait gets the 320 px dock minimum. Wide (side by side) needs a dock of 600 px or more (dragged wider, side panel collapsed, or a wide window).
- `SchematicPane` re-applies the pane aspect ratio on `ResizeObserver` by growing one side of the current viewBox. Growing never shrinks, so every narrow-then-wide cycle zooms the schematic out (by the aspect-ratio change per cycle).

## Plan

- Wide mode: a vertical splitter between `.side` and `.center`; drag, arrow keys (16 px, Shift 64 px), double-click resets to 250 px. Bounds: side at least 160 px, schematic column at least 240 px (side max = `.left` width - 5 px splitter - 240 px). The stored preference is kept; the effective width is clamped to the current pane size at render time, so a temporary narrow pane does not overwrite it.
- Narrow mode: the same splitter as a horizontal bar between the side (top) and the schematic (bottom); drag, ArrowUp/ArrowDown (16 px, Shift 64 px), double-click resets to 40 %. Stored as a fraction of the `.left` height; bounds: side at least 120 px, center (breadcrumb, schematic, info card) at least 220 px.
- Persistence in `localStorage`, following `gdsjam_lvs_dock_width`: `gdsjam_lvs_side_width` (px) and `gdsjam_lvs_side_height_frac` (0..1). Written on drag end and key steps; double-click removes the key.
- Clamp helpers in `src/lib/lvs/sideSplit.ts`, unit tests in `tests/lvs/sideSplit.test.ts`.
- Splitter styling and behavior as in `LvsDock`: focusable `role="separator"`, pointer capture, `touch-action: none`, 5 px `#2a2f38`, `#4fc3f7` on hover, focus and drag, sharp corners; it replaces the 1 px border between side and center. Pointer capture keeps the drag off the schematic and the layout; `user-select: none` while dragging.
- `SchematicPane`: keep the last requested viewBox and re-apply the aspect correction to it on resize, so resizing back and forth does not drift.
- Tree and report at narrow and wide widths: names truncate with a tooltip, no horizontal overflow of the pane; report name column uses the available width instead of a fixed 120 px.
- E2E (`e2e/lvs/lvs-view.spec.ts`, new test): Infinera example; desktop runs wide mode (dock widened), iPad runs narrow mode. Drag, bounds, schematic size change, persistence across close/reopen and reload, double-click reset, keyboard steps, tree selection still highlights the layout.

## TODO

- [x] DevLog plan (this file)
- [x] `sideSplit.ts` + unit tests
- [x] `LvsView` splitter (wide and narrow), persistence, reset, keys
- [x] `SchematicPane` resize drift fix
- [x] Tree bar and report column at narrow and wide widths
- [x] E2E test
- [x] Screenshots 1440 x 900 DPR 2 (default, narrow, wide side column) and iPad; reviewed
- [x] Gate: check, lint, vitest, build, Playwright (WebGL2)
- [x] Commit, push, handoff

## Progress

### 2026-12-05 23:10
- Read DevLog-008-05, `LvsView`, `LvsDock`, `SchematicPane`, `LvsTree`, `LvsReport`, `e2e/lvs/lvs-view.spec.ts`. Plan above.

### 2026-12-05 23:12
- Implemented the plan. New `src/lib/lvs/sideSplit.ts` (constants, clamps, storage read/write) and `tests/lvs/sideSplit.test.ts` (6 tests). `LvsView`: `.left` grid is `var(--side-w) 5px minmax(0, 1fr)` side by side and rows `var(--side-h) 5px minmax(0, 1fr)` stacked; one `role="separator"` element (`data-testid="lvs-side-splitter"`) switches orientation with the mode.
- New e2e test in `e2e/lvs/lvs-view.spec.ts` passed on the first run (desktop wide mode 6 s, iPad stacked mode 8 s).

### 2026-12-05 23:15 (screenshots and fixes)
- 1440 x 900 DPR 2 and iPad screenshots with an overflow probe (`scrollWidth - clientWidth` of view, side, report, tree rows) found two problems, both fixed:
  - Report at a 160 px column: horizontal overflow 34 px (the four-column KPI grid) and per-subsystem names squeezed to "..." by the 40 % bar column. Fix: KPI grid `repeat(auto-fit, minmax(64px, 1fr))` (2 x 2 when narrow), name cell takes the remaining width (`max-width: 0`) instead of a fixed 120 px, connection labels may wrap, bars hidden below 260 px column width (container query), tooltip on category names, long mono paths wrap.
  - Column at 600 px: the schematic overflowed its track by 5 px (a center child's min-content width, about 295 px). Fix: `.center { grid-template-columns: minmax(0, 1fr) }`.
- After the fixes: overflow 0 in all eight captures; no console errors.
- Schematic drift: the e2e now drags default -> max -> min -> default and requires the identical schematic viewBox. With the old `ResizeObserver(() => setVB(vb))` the same test fails (viewBox width 1740 -> 4278, 2.5x zoom-out after one round trip); with the fix it passes.

### 2026-12-05 23:17 (gate)
- Logs: `artifacts/devlog-008/w15-gate-20261205T231615/` (git-ignored).

## Results

| Step | Result |
|---|---|
| `pnpm check` | 0 errors, 0 warnings |
| `pnpm lint` | 76 warnings, 1 info (baseline unchanged) |
| `pnpm vitest run --exclude 'e2e/**'` | 69 files, 547 passed, 1 skipped |
| `pnpm build` | OK |
| `E2E_PORT=48251 pnpm playwright test` (WebGL2) | 61 passed, 67 skipped, 0 failed (baseline 59 / 67; +2 = new test on desktop and iPad) |

Screenshots (git-ignored), reviewed:
- `artifacts/devlog-008/w15-shots/shots-20261205T231508/`: `d1440-01-column-default` (250 px, same look as before), `d1440-02-column-narrow` (160 px: tier buttons wrap under the filter, names truncate), `d1440-03-column-narrow-report` (bars dropped, names and counts kept), `d1440-04-column-wide-report` / `d1440-05-column-wide-tree` (600 px column, schematic at its 290 px share and re-fitted), `d1440-06-stacked-default` (default dock at 1440 px is stacked; horizontal splitter under the tree), `ipad-01/02` (stacked, tree and report).
- `artifacts/devlog-008/w15-shots/e2e-shots-20261205T231243/`: e2e captures (default, max, min, resized + TE1 selected) for desktop and iPad.
- Scratch capture script kept next to them (`shots.config.ts`, `shots.pw.ts`; runs on port 48251).

## Decisions

- 2026-12-05: stacked (`.narrow`, LVS view < 600 px) gets the same splitter as a horizontal bar. It is reachable and in fact the default in the docked app layout: the dock starts at half the viewer area (1440 px window with the 280 px side panel: 580 px; 1280 px: 500 px; iPad portrait: 320 px). Height is stored as a fraction of the available height (default 40 %), since the available height varies much more across devices than the useful column width.
- 2026-12-05: stored sizes are preferences; the rendered size is clamped to the current pane at render time and only user actions (drag end, key step, double-click) write storage. Shrinking the window or the dock does not overwrite the preference.
- 2026-12-05: bounds. Side by side: column >= 160 px, schematic >= 240 px (column max = available - 5 - 240). Stacked: side >= 120 px, breadcrumb + schematic + info card >= 220 px. If the pane is too small for both minimums, the side minimum wins.
- 2026-12-05: keys: ArrowLeft/ArrowRight side by side, ArrowUp/ArrowDown stacked; 16 px, Shift 64 px (as the dock splitter). Double-click resets and removes the stored key.

## Handoff

- Keys: `gdsjam_lvs_side_width` (px), `gdsjam_lvs_side_height_frac` (0..1), next to the existing `gdsjam_lvs_dock_width`.
- Files: `src/components/lvs/LvsView.svelte` (splitter, state, CSS), `src/components/lvs/SchematicPane.svelte` (re-fit the requested view on resize: `want`), `src/components/lvs/LvsTree.svelte` (filter bar wraps), `src/components/lvs/LvsReport.svelte` (narrow layout), `src/lib/lvs/sideSplit.ts` (new), `tests/lvs/sideSplit.test.ts` (new), `e2e/lvs/lvs-view.spec.ts` (new test).
- Pointer isolation: the splitter captures the pointer on pointerdown (`preventDefault`, `touch-action: none`, `user-select: none` while dragging), so moves never reach the schematic's pan handler or the layout canvas; the view's `focusInside` skips it (it has a tabindex).
- Not touched: `LvsDock.svelte`, `App.svelte`, other shared files.

## Open issues

- Pre-existing, not from this change: the viewer's floating panels (layer panel, "Layout is partially rendered" banner, minimap) cover much of the narrow viewer next to the dock; on iPad the minimap covers part of the LVS info card (see DevLog-008-05 cross-workstream requests).
- The e2e drags with mouse events on the iPad project as well; real touch drags use the same pointer path (`touch-action: none`) but are not exercised by Playwright (no touch-move API).
