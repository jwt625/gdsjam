# DevLog-008-14: Degenerate Geometry Diagnostics and E2E Timeouts

**Date**: 2026-12-05
**Status**: Implemented, gate green, branch pushed, not merged (2026-12-05)
**Workstream**: W16 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-diagnostics` / `gdsjam-diagnostics`, from `main` `d9a48cd` (web-v0.3.3)
**E2E port**: 48261 (WebGL2 harness config 48262)

## Request

User (2026-12-05), via the orchestrator:

1. Loading the Infinera example shows the amber banner "Layout is partially rendered / Some geometry may be missing from this view / BOUNDARY has fewer than three unique points", although nothing visible is missing. A polygon with fewer than three unique points has zero area and draws nothing, so dropping it loses no visible geometry. It must not produce a partial-render status or the banner; keep it as an informational count where diagnostics are listed. Handle zero-area (collinear) polygons consistently. Keep real partial-render conditions as warnings. Remove the Pixi-era polygon budget and depth limit statuses, issue codes and dead metrics fields.
2. E2E timeouts are still sized for the removed Pixi renderer (180-420 s). Measure the WebGL2 durations and size the timeouts to about 3-4x the slowest observed with a floor (60 s for Infinera-heavy tests, 30 s for small ones).

## Current state (before this change)

- `binaryReader.ts` `finishShapeElement`: BOUNDARY/BOX with fewer than three unique points is dropped and reported through `addMalformed` (`diagnostics.malformed`, code `malformed-element`). The legacy `GDSParser.ts` does the same.
- `renderDiagnostics.ts` `buildRenderDiagnostics`: every `malformed` detail becomes a `malformed` issue and the status `partial-malformed`. `RenderDiagnosticsBanner.svelte` shows the banner for every status other than `pending`, `complete`, `failed`.
- Collinear rings (three or more unique points, zero shoelace area) are kept by the geometry store with `POLY_FLAG_ZERO_AREA`, reported only as the geometry issue `zero-area-polygon` (not part of the render status) and drawn by the WebGL2 backend as line segments in fill mode (`glBackend.ts`, `lines`). They never raised the banner.
- `buildRenderDiagnostics` still takes `budgetExhausted`, `depthLimited`, `polygonBudget` (Pixi). `WebGLRenderer` passes `false`, `false`, `Infinity`. Statuses `partial-budget`, `partial-depth` and issue codes `polygon-budget`, `hierarchy-depth` are unreachable. `getPerformanceMetrics()` still returns the Pixi placeholders `polygonBudget`, `budgetUtilization`, `currentDepth`, `zoomThresholdLow`, `zoomThresholdHigh`; `PerformancePanel.svelte` mirrors them in its initial state and displays none of them.

## Plan

### Degenerate polygons (task 1)

- New parser diagnostics group `degenerate` (`GDSParserDiagnostics.degenerate`, detail code `degenerate-polygon`), informational: BOUNDARY/BOX with fewer than three unique points, skipped. Both parsers (geometry store and legacy) report there instead of `malformed`.
- Collinear rings: decision below; reported in the same group with detail code `zero-area-polygon` (kept, drawn as a line) by the geometry store; the legacy parser keeps and does not classify them (unchanged).
- `RenderDiagnostics` gains `notes` (informational, never change the status). `buildRenderDiagnostics(document, { renderedPolygons })`: degenerate details become notes, with counts per kind.
- Remove `partial-budget`, `partial-depth`, `polygon-budget`, `hierarchy-depth`, the `budgetExhausted` / `depthLimited` / `polygonBudget` options and the `polygonBudget` result field. Remove the dead metrics fields from `WebGLRenderer.getPerformanceMetrics()` and `PerformancePanel`.
- Remaining warning statuses (banner): `partial-malformed` (truncated or invalid records, missing ENDEL, missing units, TEXT without origin, PATH without geometry, SREF without SNAME), `partial-unsupported`, `partial-unresolved`, `partial-cycle`.
- Performance and file info panel (P key): a "Diagnostics" section with render status and informational notes ("1 degenerate polygon skipped (fewer than three unique points)").
- Identify the triggering element in the Infinera GDS (no change to the file).

### Timeouts (task 2)

- Baseline full Playwright run (desktop Chromium and emulated iPad, plus the WebGL2 harness config) with the JSON reporter; per-test durations into this DevLog.
- New values: about 3-4x the slowest observed, floors 60 s (Infinera-heavy) and 30 s (small). Remove Pixi-era justifications. Keep the vitest 60 s CI guards in `tests/gl`.

## TODO

- [x] DevLog plan (this file)
- [x] Identify the Infinera element
- [x] Baseline e2e durations
- [x] `degenerate` group in both parsers; `notes` in render diagnostics; dead budget/depth code removed
- [x] Performance panel Diagnostics section
- [x] Unit tests (degenerate, collinear, truncated still partial)
- [x] E2E: Infinera no banner, info visible in the panel; update old expectations
- [x] Timeouts resized, before/after table
- [x] Screenshots 1440 x 900 DPR 2 reviewed
- [x] Gate: check, lint, vitest, build, Playwright, WebGL2 harness
- [x] Commit, push, handoff

## Progress

### 2026-12-05 23:43
- Read `binaryReader.ts`, `GDSParser.ts`, `renderDiagnostics.ts`, `RenderDiagnosticsBanner.svelte`, `PerformancePanel.svelte`, `WebGLRenderer.ts` (diagnostics, metrics), `glBackend.ts` (zero-area lines). Plan above. Baseline e2e run started for durations.

### 2026-12-05 23:45 (triggering element)
- The only zero-area record in `infinera_pic_layout.gds` (and in `pic_component_showcase.gds`, same generator): cell `$$$CONTEXT_INFO$$$`, record index 6 (byte offset 112), `BOUNDARY`, layer 0 / datatype 0, `XY` = five points all (0, 0), followed by 144 `PROPATTR`/`PROPVALUE` pairs (`META('kfactory:settings:version')='2.1.0'`, `META('kfactory:settings:klayout_version')='0.30.5'`, layer enclosures, cross sections). It is the metadata carrier that KLayout writes for kfactory/gdsfactory libraries: a dummy shape whose only purpose is to hold properties. The same cell also holds SREFs (with properties) to the library cells; context cells were already excluded from top cells, the minimap and picking.
- Found with the geometry store (`readGDSGeometry`) and a raw record dump; the GDS file is unchanged.

### 2026-12-05 23:47 (baseline durations)
- Baseline (before any change) logs and JSON: `artifacts/devlog-008/w16-baseline-20261205T234301/` (git-ignored). Main config 69 passed (43.2 s wall), WebGL2 harness 33 passed (34.2 s wall). The gated header-help screenshot test (`HEADER_HELP_SCREENSHOT_DIR`) measured separately: 7.6 s desktop, 3.3 s iPad.

### 2026-12-05 23:50 (implementation)
- `src/lib/diagnostics/degenerateGeometry.ts` (new): `classifyRing` (exact integer test; BigInt fallback when cross products exceed 2^53) and `addDegenerateDiagnostic` (counts exact, details capped at 100).
- `GDSParserDiagnostics.degenerate: { skipped, zeroArea, details }`, detail codes `degenerate-polygon`, `zero-area-polygon`. Both parsers report there; `malformed` no longer receives zero-area rings. `binaryReader.ts` drops its private `countUniquePoints`; `GDSParser.ts` replaces its string-set unique count. DXF converter gets the empty group.
- `renderDiagnostics.ts`: new `notes` (`RenderDiagnosticNote`), never part of the status. Removed `partial-budget`, `partial-depth`, issue codes `polygon-budget`, `hierarchy-depth`, options `budgetExhausted`, `depthLimited`, `polygonBudget` and the result field `polygonBudget` (all unreachable since Pixi removal; WebGL2 passed constants). Unsupported PATH variants (absolute width, PATHTYPE 4) now say "drawn approximately" instead of the false "not rendered" (they keep an outline from |WIDTH|, flush ends).
- `WebGLRenderer.getPerformanceMetrics()` and `PerformancePanel`: removed `polygonBudget`, `budgetUtilization`, `currentDepth`, `zoomThresholdLow`, `zoomThresholdHigh` (Pixi placeholders, never displayed).
- `PerformancePanel` (P key): new "Diagnostics" section after File Statistics: `Render: Complete` (or `Incomplete (N warnings)`, tooltip lists them) and one row per note, e.g. `Degenerate Polygons Skipped: 1`; the tooltip gives the explanation and up to five cell/record locations (`$$$CONTEXT_INFO$$$, record 6`).
- The banner component is unchanged: it shows for `partial-*` only, and zero-area rings no longer produce one.

### Status and diagnostic semantics (after)

| Status | Raised by | Banner |
|---|---|---|
| `complete` | nothing below; notes may be present | no |
| `partial-malformed` | truncated or incomplete records (missing ENDEL), TEXT without XY, PATH without geometry, SREF/AREF without SNAME, missing or invalid UNITS (provisional 1 nm DBU) | yes |
| `partial-unsupported` | NODE, TEXTNODE (not drawn); absolute-width PATH, PATHTYPE 4 (drawn approximately) | yes |
| `partial-unresolved` | reference to a missing cell | yes |
| `partial-cycle` | reference cycle | yes |
| `failed` | render exception | no (error path) |

| Note (informational) | Parser behavior | Message |
|---|---|---|
| `degenerate-polygon` | BOUNDARY/BOX with fewer than three unique points: skipped (zero area, nothing to fill) | "N degenerate polygons skipped (fewer than three unique points)" |
| `zero-area-polygon` | BOUNDARY/BOX with three or more unique, collinear points: kept (unchanged store behavior) | "N zero-area polygons kept (collinear points)" |

Decision (collinear): counted as informational too, in the same group, because it also has no fill area; it stays stored as before (the store already flagged it `POLY_FLAG_ZERO_AREA` and `geometry.issues` `zero-area-polygon`, and never raised the banner). Not skipped, so no existing geometry changes. Both parsers classify it identically (legacy equivalence tests compare the whole diagnostics object).

### 2026-12-05 23:52 (tests)
- `tests/diagnostics/degenerateGeometry.test.ts` (new, 5 tests): classifier cases including the five-(0, 0) context-info ring and an int32 case whose cross product (-2) is lost in float64; a library with the context-info ring, a 2-point BOUNDARY, a collinear ring and a 2-unique-point BOX gives skipped 3 / zero-area 1 in both parsers (plus full legacy equivalence), status `complete`, exact notes; detail cap; a BOUNDARY cut before ENDEL still gives `partial-malformed`.
- `tests/diagnostics/renderDiagnostics.test.ts`: budget and depth tests removed; malformed test uses a real truncation message; new zero-area notes test; PATH message case.
- `tests/gds/GDSParserDiagnostics.test.ts`: the 2-point BOUNDARY now lands in `degenerate`, `malformed` stays 0.
- `e2e/infinera-top-cell.spec.ts`: the existing test asserts status `complete`, no issues, the one note, no banner; new test opens the Infinera example from the Examples tab (GDS, LVS manifest and .lyp served locally), asserts no banner, presses P and checks the Diagnostics section (`Complete`, `Degenerate Polygons Skipped: 1`, tooltip location).
- `e2e/parser-diagnostics.spec.ts` (missing/invalid UNITS -> `partial-malformed`) and `viewer-smoke` (deep hierarchy complete, no banner) needed no change.

### 2026-12-05 23:55 (side effect in the LVS e2e on iPad)
- `lvs-view.spec.ts` "tree to layout and layout to tree" failed 4/4 on iPad after the change. Cause: the test picks a layout point where `elementFromPoint` is the canvas; without the banner (which covered the top center of the viewer) it now picks a component at the top of the view. `touchscreen.tap` does not move the emulated mouse, which stayed on the tree row clicked in step 4; when the tree scrolled to reveal the new selection, a category row ("Facet port / SSC") slid under the pointer, so the info card showed the hovered row instead of the pinned component. Fix in the test: move the mouse to the tap point before tapping (as the desktop `mouse.click` does). 16/16 after the fix (`--repeat-each 4`). Not an app defect.

### Timeouts (task 2)

Measured per-test durations, slowest of desktop Chromium and emulated iPad. Baseline run on an idle machine; the gate runs while other workstreams ran their suites (load average 39 at 23:57), which is the "loaded machine" case.

| Spec / setting | Before | Slowest observed (baseline / loaded gate) | After |
|---|---|---|---|
| `playwright.config.ts` test timeout | default 30 s (implicit) | small tests 0.5-2.9 s | 30 s (explicit) |
| `infinera-top-cell` test | 180 s | 4.7 s / 9.3 s | 60 s |
| `infinera-top-cell` render idle | 150 s | | 45 s |
| `layer-properties` Infinera test | 300 s | 18.4 s / 29.9 s | 90 s |
| `layer-properties` idle (Infinera / default) / poll / drawn idle | 240 s / 120 s / 60 s / 60 s | | 45 s / 20 s / 20 s / 20 s |
| `lvs-view` tree/layout test | 420 s | 10.5 s / 18.0 s | 60 s |
| `lvs-view` resizable column test | 420 s | 16.8 s / 25.8 s | 90 s |
| `lvs-view` render idle (load / after exit) | 200 s / 60 s | | 45 s / 20 s |
| `layer-dock` Infinera test | 420 s | 13.4 s / 18.1 s | 60 s |
| `layer-dock` `renderIdle` default / small loads | 200 s / 60 s | | 45 s / 20 s |
| `picking` describe timeout and LVS test | 420 s / 420 s | 8.6 s / 19.7 s | 60 s / 60 s |
| `picking` expect timeout / fly poll / render idle | 60 s / 60 s / 150-200 s | | 20 s / 20 s / 45 s |
| `header-help` review screenshots (gated) | 300 s | 7.6 s | 60 s |
| `header-help` load idle | 150 s | | 45 s |
| `overlays` render idle | 60 s | 1.9 s per test | 20 s |
| `e2e/gl/playwright.config.ts` test timeout | 180 s | 12.0 s / 12.1 s | 60 s |
| vitest `tests/gl/traversal` deep 7-level | 120 s | 0.11 s | 30 s |
| vitest `tests/gl` 60 s CI guards (4) | 60 s | 0.55-2.3 s | kept |
| vitest opt-in local large-file tests (`GDSJAM_LOCAL_GDS`) | 300 s / 600 s | not run (opt-in) | kept |

Removed the Pixi-era justifications ("the generous limit covers a cold dev server", "Room for a cold dev server on the Infinera layout"). Not changed: `e2e/overlays/visual-capture.mjs` (a manual capture tool that takes arbitrary `--layout` files, not a test), `side-panel` 30 s idle, LVS 5-30 s expects (already within the new test limits), `e2e/gl/harness.ts` 30 s ready wait.

### 2026-12-05 23:59 (gate)
Logs: `artifacts/devlog-008/w16-gate-20261205T235112/` (git-ignored).

| Step | Result |
|---|---|
| `pnpm check` | 0 errors |
| `pnpm lint` | 72 warnings, 1 info (baseline unchanged) |
| `pnpm vitest run --exclude 'e2e/**'` | 519 passed, 1 skipped (baseline 515: +5 new, +1 zero-area notes test, -2 budget/depth tests) |
| `pnpm build` | ok |
| `E2E_PORT=48261 pnpm playwright test` | 71 passed, 71 skipped (baseline 69 + 2 new Infinera tests) |
| `pnpm playwright test -c e2e/gl/playwright.config.ts` | 33 passed |

Screenshots (1440 x 900, DPR 2, Infinera example from the Examples tab), reviewed: `infinera-example-no-banner-1440x900-dpr2.png` (no banner, layout drawn), `infinera-performance-panel-crop-dpr2.png` (Diagnostics: `Render: Complete`, `Degenerate Polygons Skipped: 1`). Console errors: only "VITE_FILE_SERVER_URL is not configured".

## Handoff

- Branch `feature/devlog-008-diagnostics`, pushed, not merged.
- Open items (not changed here):
  - Rendering of kept collinear rings is not uniform in WebGL2: a 3-point collinear ring is fanned into one degenerate triangle (draws nothing in fill mode); a longer collinear ring usually gets no earcut triangles and is drawn as line segments in fill mode (`glBackend.ts` `lines`, meant for zero-width paths). Decide whether zero-area BOUNDARY/BOX should draw a hairline or nothing; that is renderer work, outside this workstream's files.
  - NODE and TEXTNODE stay `partial-unsupported` warnings. They are not geometry in most flows; whether to demote them to notes needs a decision on how other viewers treat them (not verified here).
  - At 1440 x 900 the performance panel's default position lies under the floating layer panel (pre-existing): press L to hide the layer panel, or drag the panel.
