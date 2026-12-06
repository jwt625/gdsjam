# DevLog-008-21: Audit Fixes before web-v0.3.4

**Date**: 2026-12-06
**Status**: Implemented, gate green, branch pushed, not merged (2026-12-06)
**Workstream**: W23 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-audit-fix` / `gdsjam-audit-fix`, from trunk `02553cd`
**E2E ports**: 48321 (main suite), 48322 (WebGL2 harness)

## Request (orchestrator, 2026-12-06)

Fix the findings of a fresh-context audit before release web-v0.3.4. Exact scope: the eight items below. Context: [DevLog-008-19](DevLog-008-19-LVS-Tab-Merge-and-Deep-Links.md) (LVS tab, deep links), [DevLog-008-18](DevLog-008-18-Panel-Collisions.md) (panel collisions), [DevLog-008-20](DevLog-008-20-Integration-Fixes-and-LVS-Polish.md) (preferred vs shown LVS width).

## Verification of the findings (read 2026-12-06 02:10)

| # | Finding | Verified | Evidence |
|---|---|---|---|
| 1 | `?example=<id>&lvs=<other>` (or `&lyp=`): the side file is applied, then dropped from the URL while `lvssel` is written for the other manifest | yes | `LvsSession`/`LypSession` apply the start-up `lvs`/`lyp` to the first layout loaded (`activateForNewLayout`, `onLayout`); `trackLayoutSource` passes `{kind: "example"}` and `searchForLayoutSource` deletes `url`, `lvs`, `lyp`; the manifest source kind is `url`, so `lvsUrlSyncAllowed` stays true and the view writes `lvssel` |
| 2 | Old LVS link: the example replaces a file opened during the manifest fetch | yes | `openStartupLayout` legacy branch: `await loadManifestFromUrl(...)` then `openExampleInViewer(example)` with no state check |
| 3 | Saved active tab "lvs" without an LVS tab: the first Files click does nothing | yes | `activeSidePanelTab` falls back to the first registered tab; `toggle` compares the requested id, so `toggle("files")` keeps the panel open on the same shown tab |
| 4 | LVS URL sync in a `?room=` session or an embed | yes | `layoutLinkable.set(...)` runs before the embed/room return in `trackLayoutSource`; `LvsDock` reads `lvsUrlSyncAllowed()` at mount |
| 5 | Docked layer column double-click stores the clamped default | yes | `ondblclick={() => setDockWidth(DOCK_WIDTH_DEFAULT)}`; `setDockWidth` stores `clampDock(px)` |
| 6 | ResizeObserver torn down on every drag move | yes | PerformancePanel: one effect calls `initDefaultPosition`/`keepAnchor` (read `panelPosition`) and creates the observer. Minimap: the publish effect reads `panelPosition`, `panelSize`, `isCollapsed` and creates the observer |
| 7 | Phone width: viewer about 38 px beside the LVS pane | yes (by reading) | `clampWidth` max is `max(320, window - areaLeft - trailing - 240 - reserve)`: at 390 px wide the pane stays 320 px |
| 8 | README dock default lacks its conditions | yes | `dockAllowed` = window >= 1024 px (`DOCK_MIN_WINDOW_WIDTH`); docked only when no saved state (`raw === null`), for each panel |

## Plan

1. `deepLink.ts`: the example source may carry `lvs`/`lyp` flags ("applied to this example"); `searchForLayoutSource` keeps those parameters then. `trackLayoutSource` sets the flags for the first layout loaded only (the sessions apply the start-up `lvs`/`lyp` to the first layout), from the same parse functions the sessions use (`lvsParamFromSearch`, `lypParamFromSearch`, read at install). Unit tests in `tests/lvs/deepLink.test.ts`.
2. `openStartupLayout` legacy branch: after the fetch, return when `gdsStore` has a document or is loading, or an example is loading. Unit test with mocked loader and `openExampleInViewer`.
3. `sidePanelRegistry.toggle`: compare against the shown tab (requested if registered, else the first registered). Unit test.
4. `trackLayoutSource`: `layoutLinkable` false when embedded or `room` is in the URL; `lvsUrlSyncAllowed` also false while in a collaboration session (a session created after the layout loaded).
5. `LayerPanel`: double-click stores `DOCK_WIDTH_DEFAULT` unclamped (shown width stays clamped).
6. PerformancePanel: placement effect with position reads in `untrack`; observer in its own effect (deps: visible, element). Minimap: publish effect (position, size, collapse, placement, visibility) separate from the observer effect (element, placement).
7. `LvsDock`: when the normal maximum (room - 240) is below the 320 px floor, the viewer gives way down to 120 px, then the pane: max = min(320, room - 120). Pure helper in `src/lib/lvs/` with a unit test; screenshots at 390 x 844 and 1280 x 720.
8. README line 49: "(windows at least 1024 px wide, first visit)".

## TODO

- [x] Verify findings (table above)
- [x] 1 deep link keeps applied `lvs`/`lyp` for an example (+ unit test)
- [x] 2 old-link guard (+ unit test)
- [x] 3 toggle against the shown tab (+ unit test)
- [x] 4 no LVS URL sync in embed or session
- [x] 5 layer column double-click stores the default unclamped
- [x] 6 observers not rebuilt on drag (PerformancePanel, Minimap)
- [x] 7 LVS pane on phone width (+ unit test, screenshots)
- [x] 8 README
- [x] Gate, commits, push, handoff

## Progress

### 2026-12-06 02:14
- Read DevLog-008-00/18/19/20 and the cited files; all eight findings confirmed (table above). Plan written.

### 2026-12-06 02:18 (implementation)
- 1: `LayoutSource` example variant takes `lvs` / `lyp` flags; `searchForLayoutSource` keeps those parameters. `trackLayoutSource` reads the start-up `lvs` / `lyp` with the sessions' own parsers at install and passes them for the first layout only (a later example drops both). Commit `3a2b9c9`.
- 2: `openStartupLayout` legacy branch returns after the fetch when `gdsStore` has a document or is loading, or an example is loading (before the selection check and the preload). Commit `3a2b9c9`.
- 4: `layoutLinkable` is false when embedded or `room` is in the URL; `lvsUrlSyncAllowed` also requires `!collaborationStore.isInSession` (a session started after the layout loaded). Commit `3a2b9c9`.
- 3: `sidePanel.toggle` compares against `shownTabId` (requested if registered, else the first registered, as `activeSidePanelTab`; the requested id while no tab is registered). Commit `52e717c`.
- 5: `LayerPanel` `resetDockWidth` stores `DOCK_WIDTH_DEFAULT` unclamped. Commit `cb474b4`.
- 6: PerformancePanel: placement effect (deps `visible`, element; `initDefaultPosition` and the hide reset in `untrack`) and an observer effect (deps `visible`, element; initial `keepAnchor` untracked). Minimap: publish effect (element, position, size, collapse, plus placement and visibility read inside `publishReservedRect`) and an observer effect (element, placement). Commit `3a48284`.
  - Behavior note: before, any `panelPosition` change re-ran `keepAnchor` at once. Position changes that do not come from `keepAnchor` itself while the panel is still at its unsaved default spot are the window-resize constrain and a saved-state load; there the explicit position now stays until the next panel size change re-anchors it (the observer still calls `keepAnchor`). Drags clear the anchor first, so drags are unchanged.
- 7: pure `src/lib/lvs/dockWidth.ts` (`lvsPaneMax`, `clampLvsPaneWidth`); `LvsDock.clampWidth` uses it. Max = room - 240 when that is at least 320 (unchanged formula); otherwise min(320, room - 120): the viewer gives way to 120 px, then the pane. Continuous across the threshold. Commit `668d7d7`.
- 8: README line 49 "(windows at least 1024 px wide, first visit)". Commit `83ac1cd`.
- Unit tests: `tests/lvs/deepLink.test.ts` (+1), `tests/lvs/lvsIntegration.test.ts` (new, 4: applied `lvs`/`lyp` kept then dropped, room session writes nothing and disallows LVS URL state, old link opens the example, old link keeps a loading or loaded file), `tests/sidepanel/sidePanelRegistry.test.ts` (+1), `tests/lvs/dockWidth.test.ts` (new, 3). The integration tests and the toggle test fail on `02553cd` (checked by swapping the old sources in temporarily).

### 2026-12-06 02:17 (screenshots, `artifacts/devlog-008/w23-review/`, git-ignored)
- Infinera via `?example=infinera-pic`, LVS rail tab, files served from the local cache, no stored LVS width.
- 390 x 844 (iPhone 13 profile): rail 32, pane 237, viewer 120 px (before: pane 320, viewer about 38 px by the old formula). The floating minimap at the viewer corner reaches about 7 px over the pane edge (it is wider than the 120 px viewer); not in scope, listed below.
- 1280 x 720: pane 624, viewer 323 px beside the docked layer column; formula unchanged for this size.

### 2026-12-06 02:23 (gate)
Logs: `artifacts/devlog-008/w23-gate-20261206T021826/` (git-ignored). The Infinera cache is the shared one (`artifacts/devlog-008/cache` symlink, as in the other worktrees).

| Step | Baseline (trunk `02553cd`, from the request) | This branch |
|---|---|---|
| `pnpm check` | 0 errors, 0 warnings | 0 errors, 0 warnings |
| `pnpm lint` | 72 warnings, 1 info | 72 warnings, 1 info |
| `pnpm vitest run --exclude 'e2e/**'` | 587 passed | 596 passed, 1 skipped (74 files; +9 new tests) |
| `pnpm build` | ok | ok |
| `E2E_PORT=48321 pnpm playwright test` | 101 passed | 101 passed, 81 skipped; run twice (panel observers changed), both 101 passed |
| `E2E_PORT=48322 pnpm playwright test -c e2e/gl/playwright.config.ts` | 33 passed | 33 passed |

## Open items

- 390 x 844: the floating minimap (not docked below 1024 px) is wider than the 120 px viewer and reaches about 7 px over the LVS pane edge. Not in this scope; candidates: clamp the floating minimap to the viewer like the corner-docked one (DevLog-008-20 item 1b), or collapse it when the viewer is narrower than the minimap.
- `LvsView` reads `syncUrl` once at mount: an LVS view already open when a collaboration session starts keeps writing its URL state until it is closed and reopened (a newly mounted view checks `isInSession`).
- On a phone-width window the pane is at its maximum (room - 120 px) and cannot be dragged narrower: its floor is min(320, maximum).
