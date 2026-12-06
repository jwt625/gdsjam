# DevLog-008-19: LVS Tab Merge and Deep Links

**Date**: 2026-12-06
**Status**: Implemented, gate green, branch pushed, not merged (2026-12-06)
**Workstream**: W21 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-lvs-merge` / `gdsjam-lvs-merge`, from `feature/devlog-008-integration` `27fcdd5`
**E2E port**: 48311

## Requests (2026-12-06)

1. "why is there an open/close LVS view button? This additional click should be optimized away; most of the info in this LVS side menu is something no one cares about and should be hover details. Merge the LVS menu panel and the LVS view panel."
2. Deep links do not work: on production, `https://gdsjam.com/?lvssvb=379.5%2C-85.76%2C290%2C381.51&lvssel=subcat%3Atx1_te%7Ccombiner` opened in a new tab shows only the main page. Cause: `src/lib/lvs/urlState.ts` writes only `lvsmode`, `lvssel`, `lvssvb`; nothing in the URL names the layout or the manifest.

## Current state (before this change)

- Side-panel tab "LVS" (`LvsPanelTab.svelte`, order 40) is registered for the whole app lifetime, even without a layout. It shows a summary card (design, counts table, top cell, source, generated date, credit, correspondence-check note), "Open LVS view" / "Close LVS view" and "Apply manifest file".
- "Open LVS view" sets `LvsSession.viewOpen`; `LvsHost` (a flex sibling between the side panel and `.viewer-wrapper` in `App.svelte`) then mounts `LvsDock` (width in `gdsjam_lvs_dock_width`, 5 px splitter on its right edge, arrow keys 16/64 px, no double-click reset). With the side panel open this gives two stacked columns left of the layout: the 280 px LVS tab and the LVS dock.
- `LvsView` toolbar: modes, Outlines/Spotlight/Fly, Fit, capability badge, "486/489 matched", Exit (closes the dock).
- URL: `LvsView` (with `syncUrl`) reads `lvsmode`, `lvssel`, `lvssvb` at mount and writes them (250 ms debounce) while open; removes them on close. The layout source is not in the URL. App reads `url`, `room`, `embed`, `sidepanel`; `lvs` and `lyp` are read by their sessions for the first layout.

## Plan

### Merged LVS tab

- `SidePanelTab.ownsWidth` (new, optional): while such a tab is shown, the panel content takes the tab's own width and drops its resize handle; the tab draws its own splitter. Only LVS uses it. No change to the rail CSS.
- `LvsPanelTab`: active + manifest ready + top cell matches -> `LvsDock` (the LVS view) directly; no summary card, no Open/Close buttons. Otherwise a one-line state (loading, error, top-cell mismatch) with "Apply manifest file", at the normal panel width.
- `LvsDock` stays the width owner: persisted `gdsjam_lvs_dock_width`, min 320 px, viewer min 240 px, default half of the area right of the rail, same 5 px splitter look and arrow keys, new double-click reset. It calls `session.openView()` on mount and `closeView()` on destroy, so `viewOpen` means "LVS view mounted" (PickingLayer's LVS precedence keeps working). Exit button removed (leaving the tab closes the view).
- `LvsHost` only installs the integration; it no longer renders the dock (the dock lives in the side panel, so fullscreen, code editor and embed without side panel hide it as before).
- Tab availability: registered only while a layout is loaded and the session is not idle (manifest loading, loaded or failed). Local layouts without a manifest show no LVS tab; a manifest file applied through the Files tab or drag-drop registers it and opens it.
- Toolbar hover details: the "486/489 matched" chip opens a popover with the counts table (matched, schematic only, layout only, connections with both ends matched, warnings, top cell); an "i" icon opens source, generated date, manifest source text, credits and the correspondence-check note. Pattern of `FooterInfo.svelte` (hover, keyboard focus, click/tap pins, Escape and outside click close). Icon button "Apply a .lvs.json manifest file" in the toolbar.
- Hierarchy/Report tab buttons: the active tab gets a light fill instead of the inset accent underline (no accent bars on button edges).

### Deep links

- Source parameter, written with `history.replaceState` when a layout loads:
  - example (`exampleLoadingId` set) -> `example=<id>`; removes `url`, `lvs`, `lyp`;
  - `?url=` load (App marks it) -> keeps `url` (and `lvs`, `lyp`); removes `example`;
  - local file or session download -> removes `example`, `url`, `lvs`, `lyp` (no misleading link).
  - Not written in a session (`room` in the URL) or in embed mode.
- LVS view parameters (`lvsmode`, `lvssel`, `lvssvb`) are written only while the view is open and only when the link can reproduce it: layout from an example or URL and manifest not from a local file. Local uploads write no LVS parameters.
- Start-up (`App.svelte`): `room` wins (session), then `url`, then `example` (unknown id -> error toast). `example=` loads through `openExampleInViewer` exactly like a click (layout, `.lyp`, LVS manifest).
- Restore: when the start-up URL has LVS view parameters (and no `room`), the first ready manifest with a matching top cell opens the LVS tab once the renderer exists and loading/rendering finished. `LvsView` reads mode, selection and schematic viewBox at mount; the layout fly-to waits for the probe and two frames (viewer resized after the panel opened). No layout `view=` parameter: fly to the selection.
- Old links (LVS parameters, no `example`/`url`/`room`): if exactly one example has an LVS manifest (Infinera today) and `lvssel` resolves in that manifest, load that example (and add `example=` to the URL); otherwise nothing. The manifest fetched for the check is handed to the session so it is not downloaded twice.

### Tests

- `e2e/lvs/lvs-view.spec.ts`: rail tab shows the view with no extra click; leaving the tab closes it and the viewer keeps its view; hover shows counts and credits; apply-manifest icon works; deep link in a fresh context; copied URL reproduces the state; `?url=&lvs=` still works. Resizable-column test adapted (close/reopen through the tab).
- Other specs that clicked "Open LVS view" (picking, layer dock, minimap dock): replace that click with the rail tab click only.
- Unit tests: source-parameter and legacy-link helpers.

## TODO

- [x] Baseline gate at `27fcdd5`
- [x] DevLog plan (this file)
- [x] Side panel `ownsWidth`
- [x] LvsPanelTab / LvsDock / LvsHost merge, Exit removed, tab availability
- [x] Toolbar hover details and apply-manifest icon
- [x] Source parameter writer, start-up `example=`, deep-link restore, legacy fallback
- [x] Help modal and README lines
- [x] Unit and e2e tests
- [x] Screenshots 1440 x 900 DPR 2 and iPad, reviewed
- [x] Gate, commit, push, handoff

## Progress

### 2026-12-06 00:20
- Baseline gate at `27fcdd5` (logs `artifacts/devlog-008/w21-gate-baseline-20261206T002050/`, git-ignored): check 0 errors, lint 72 warnings 1 info, vitest 564 passed 1 skipped, build ok, Playwright 81 passed 77 skipped, WebGL2 harness 33 passed.
- Read DevLog-008-04/05/13, `src/components/lvs/**`, `src/lib/lvs/session.ts`, `activation.ts`, `urlState.ts`, `SidePanel.svelte`, App URL handling. Plan above.

### 2026-12-06 00:36 (implementation)
- `sidePanelRegistry.ts`: `ownsWidth` on `SidePanelTab`. `SidePanel.svelte`: while such a tab is shown the content has no fixed width, the active tab body is in flow (`.owns-width`), and the panel's resize handle is not rendered. Rail CSS untouched.
- `LvsPanelTab.svelte`: view when active + ready + top cell matches, else one line (loading, error, top-cell message) with "Apply manifest file" at the panel width. Hidden file input shared with the toolbar icon.
- `LvsDock.svelte`: hosted by the tab; `openView()` on mount, `closeView()` on destroy; double-click resets the width (removes `gdsjam_lvs_dock_width`); default width half of the area right of the rail; clamp accounts for the panel's 1 px right border (the layer-dock spec caught a 2 px overflow at the maximum). Exit button and `onExit` removed.
- `LvsHost.svelte`: installs the integration only; `visible` prop removed from App.
- `LvsToolbar.svelte` + new `LvsHoverInfo.svelte` (FooterInfo pattern, fixed-position popover so the view's `overflow: hidden` does not clip it): matched chip -> counts table; "i" -> design, source (link), generated date, manifest source text, credits, correspondence-check note; upload icon -> apply manifest file.
- `LvsView.svelte`: `source`, `onApplyManifest` props; initial layout fly waits for the probe and two frames; Hierarchy/Report active tab is a light fill (accent underline removed).
- `src/lib/lvs/deepLink.ts` (pure): `searchForLayoutSource`, `hasLvsViewParams`, `startupLayout`, `legacyLinkExample`. `lvsIntegration.ts`: tab registered while the session is not idle; `trackLayoutSource` (URL source + `layoutLinkable`); `lvsUrlSyncAllowed()`; `markUrlLayoutLoad` (App, after the fetch, matched by file name); `openStartupLayout` (App start-up when no `url` and no session); `restoreLinkedView`. `session.ts`: `preload(url, loaded)` used once by `loadFromUrl`.
- E2E: `e2e/lvs/lvs-view.spec.ts` rewritten around the tab (7 tests x 2 projects, all pass); `lvs-open-view` click removed from `e2e/picking/picking.spec.ts`, `e2e/layers/layer-dock.spec.ts`, `e2e/ui/minimap-dock.spec.ts` (one line each). Unit: `tests/lvs/deepLink.test.ts` (8), preload test in `tests/lvs/activation.test.ts`.

### Decisions
- Tab availability: the LVS tab exists only while a manifest is loading, loaded or failed for the open layout (before: always registered). A local layout without a manifest has no LVS tab; a manifest file through the Files tab or drag-drop creates and opens it. The one-line state therefore shows for loading, load errors and top-cell mismatches.
- Local uploads (layout or manifest): no source parameter and no LVS view parameters; loading a local layout also removes `example`, `url`, `lvs`, `lyp` and the LVS view parameters, so the address bar never points at a different design.
- In a session (`room` in the URL) and in embed mode the source parameter is not written. At start-up `room` wins, then `url`, then `example`; an unknown example id shows an error toast. A reload with the LVS view open reopens it (the URL holds its state).
- Old links (LVS parameters, no source): when exactly one example has a manifest (Infinera today) and `lvssel` exists in it, that example loads and `example=` is added; otherwise nothing loads. The manifest fetched for the check is reused by the session (no second download).
- No layout `view=` parameter: the layout flies to the selection, as the requirement allowed.
- Session `viewOpen` kept (now "LVS view mounted"), so `PickingLayer` is unchanged.

### Screenshots (2026-12-06 00:38, `artifacts/devlog-008/w21-review/`, git-ignored)
- `desktop-0{1..4}` (1440 x 900, DPR 2) and `ipad-0{1..4}` (iPad Pro 11): LVS tab open, counts popover, info popover, deep link in a fresh context (`?lvssvb=...&lvssel=subcat:tx1_te|combiner&example=infinera-pic`: Combiner row selected under TX TE1 IQ modulator, three combiners highlighted and centered in the layout, schematic on the TE1 modulator block). No console errors other than the file-server notice.

### 2026-12-06 00:48 (gate)
Logs: `artifacts/devlog-008/w21-gate-final-20261206T003827/` (git-ignored); baseline `w21-gate-baseline-20261206T002050/` at `27fcdd5`.

| Step | Baseline `27fcdd5` | This branch |
|---|---|---|
| `pnpm check` | 0 errors, 0 warnings | 0 errors, 0 warnings |
| `pnpm lint` | 72 warnings, 1 info | 72 warnings, 1 info |
| `pnpm vitest run --exclude 'e2e/**'` | 564 passed, 1 skipped (69 files) | 573 passed, 1 skipped (70 files) |
| `pnpm build` | ok | ok |
| `E2E_PORT=48311 pnpm playwright test` | 81 passed, 77 skipped | 91 passed, 77 skipped |
| WebGL2 harness (`-c e2e/gl/playwright.config.ts`, `E2E_PORT=48311`) | 33 passed | 33 passed |

- First full Playwright run: 1 failure, the new main LVS test on iPad: a 5 s `expect.poll` of `location.search` after leaving the tab timed out while the viewer redrew at its new width (the trace shows the URL was already correct). Fixed by waiting for render idle and then reading the URL once; the LVS specs then passed twice in a row (`--repeat-each=2`, 28/28).
- Second full run (machine load average about 77 from other work): 2 failures in steps before any LVS action (`layer-dock.spec.ts:352` canvas width poll, `minimap-dock.spec.ts:645` edge poll, both 5 s polls); both passed in isolation twice. Third full run: 91 passed, 77 skipped.

## Handoff

- Merged LVS tab: `src/components/lvs/LvsPanelTab.svelte` (view or one line), `LvsDock.svelte` (width, splitter, probe, `openView`/`closeView`), `LvsToolbar.svelte` + `LvsHoverInfo.svelte` (hover details), `SidePanelTab.ownsWidth` in `src/components/sidepanel/`.
- Deep links: `src/lib/lvs/deepLink.ts` (pure, unit-tested), wiring in `src/components/lvs/lvsIntegration.ts`, App calls `markUrlLayoutLoad` and `openStartupLayout`.
- Cross-workstream edits: one removed line each in `e2e/picking/picking.spec.ts`, `e2e/layers/layer-dock.spec.ts`, `e2e/ui/minimap-dock.spec.ts` (the "Open LVS view" click; the rail tab click before it now shows the view). `lvs-dock` and `lvs-splitter` test ids kept.

## Open items

- `lvssvb` is written aspect-corrected by `SchematicPane` (`onViewChange` reports the grown box), so a link opened in a pane of another aspect ratio shows the linked box grown again (for example 290 -> 436.6 wide at 1440 x 900). The center is preserved; only the margin grows per round trip. Fix belongs in `SchematicPane` (report the requested box); not touched here because another workstream is editing that file.
- The selected tree row in `LvsTree` has a 2 px left accent bar; left as is (file owned by the freeze-fix workstream).
- At 1440 x 900 the docked toolbar wraps to two rows (modes and toggles on the first, counts, info and apply icons on the second).
- The persisted active tab can be "lvs"; when the next layout has no manifest the panel shows the first tab (Files) instead.
