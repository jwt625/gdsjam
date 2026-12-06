# DevLog-008-07: Pixi Removal

**Date**: 2026-12-05
**Status**: Implemented, gate green, handed back to the orchestrator (2026-12-05)
**Workstream**: W8a of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-final` / `gdsjam-final`, forked from `main` `57ec466` (web-v0.3.2)
**E2E port**: 48181 (gl config 48182)

## Request

User decision (2026-12-05): "deprecate pixi if webgl is tested and working, and check only webgl from now on."
WebGL2 has been the production default since web-v0.3.1. This removes the Pixi renderer, its fallbacks and the `VITE_RENDERER` flag; WebGL2 is the only renderer.

## Dependency audit (before deleting)

| Module | Users besides Pixi | Decision |
|---|---|---|
| `renderer/PixiRenderer.ts` | type imports `ViewportState`, `DocumentRenderScope` (WebGLRenderer, initializeViewerRenderer, glHarness) | delete; move the two types to `renderer/types.ts` |
| `renderer/rendering/GDSRenderer.ts` | type `RenderProgressCallback` (WebGLRenderer) | delete; move the type to `renderer/types.ts` |
| `renderer/overview/OverviewPixiLayer.ts` | none | delete |
| `renderer/viewport/ViewportManager.ts` | `tests/overlays/overlayMath.test.ts` (one cross-check case) | delete with that case |
| `renderer/lod/LODManager.ts` | none (test only) | delete with its test |
| `spatial/RTree.ts` (rbush) | none | delete; drop `rbush`, `@types/rbush` |
| `renderer/lod/ZoomLimits.ts`, `renderer/controls/*` | WebGLRenderer | keep |
| `renderer/MinimapRenderer.ts` | Minimap.svelte (Canvas2D, no Pixi) | keep; comment only |
| `renderer/overview/CompleteOverview.ts` | `scripts/devlog-007/benchmark_complete_overview.mjs`, its unit test (evidence/oracle tool, decision 5) | keep the module; drop the in-app Pixi layer, `VITE_ENABLE_COMPLETE_OVERVIEW` and `getCompleteOverviewTelemetry` |
| `overlays2d/MinimapSource.ts` `GDSDocumentMinimapSource` | only the Pixi branch of Minimap.svelte, `MinimapRenderer.render()`, unit tests | keep (renderer-independent Canvas2D); follow-up below |
| `geometry/legacyAdapter.ts` (`expandArrays`) | `cell.instances` is still read by `renderDiagnostics` (WebGL2 diagnostics), `fileStatistics` (instance counts in the UI), the E2E semantic digest, `fromGDSDocument` | keep unchanged; follow-up below |
| `picking/geometryPick.ts` (`pickByBoxes`) | pick engine ranks exact WebGL2 hits with it (auto level) | keep; only the box capability goes |
| `scripts/devlog-007/collect_baseline.py` | reads the deleted `GDSRenderer.ts` | guard: reports `legacy_renderer_present: false` |
| config `MAX_POLYGONS_PER_RENDER`, `LOD_*`, `SPATIAL_TILE_SIZE`, `POLYGON_FILL_MODE`, `HIERARCHICAL_POLYGON_THRESHOLD`; debug `DEBUG_RENDERER`, `DEBUG_LOD`, `DEBUG_VIEWPORT` | none | delete with their env entries |

## Plan

- [x] Baseline: build sizes and lint at `57ec466`.
- [x] Move `ViewportState`, `DocumentRenderScope`, `RenderProgressCallback` to `src/lib/renderer/types.ts`.
- [x] `initializeViewerRenderer`: WebGL2 only; `ViewerRenderer` typed from `WebGLRenderer`; drop `RendererKind`/`selectedRendererKind`.
- [x] Delete PixiRenderer, GDSRenderer, OverviewPixiLayer, ViewportManager, LODManager, RTree and their tests.
- [x] Remove `getCompleteOverviewTelemetry` (renderer, test API) and `getRendererKind` (test API); e2e specs drop Pixi branches.
- [x] LVS: delete `GeometryLayoutProbe`/`pickByBBox` (box-highlight fallback); `describeCapabilities` loses the box case.
- [x] Picking: drop the `box` capability (engine, types, overlay, hierarchy tab, picking label).
- [x] styleAdapter: drop the toggle-fill fallback for renderers without fill modes.
- [x] Minimap: drop the Pixi (GDSDocument source) branch.
- [x] PerformancePanel: drop the Pixi budget/LOD block.
- [x] Remove `VITE_RENDERER`, Pixi-only config/debug flags, `.env*` entries. README left unchanged (orchestrator request, 2026-12-05; see below).
- [x] Remove `pixi.js`, `rbush`, `@types/rbush` from package.json and the lockfile.
- [x] Comments that describe Pixi as a live renderer: reword to the Canvas2D/WebGL2 convention.
- [x] `bench_viewer.mjs`: WebGL2 only (doc).
- [x] Gate (WebGL2 only) and browser check; bundle size before/after.

## Progress

- 2026-12-05 23:00 Baseline at `57ec466`: `pnpm build` main chunk `index` 861.83 kB (gzip 275.96 kB), `WebGLRenderer` 55.55 kB; total JS 14,589,339 B; `dist` 18,200 KB. No Pixi code in the production bundle already: `import.meta.env.VITE_RENDERER === "pixi"` folds to false and the dynamic import is dropped. Lint 76 warnings, 1 info.
- 2026-12-05 23:05 Implementation done (4 commits below). `pnpm check` clean, vitest 492 passed.
- 2026-12-05 23:08 Orchestrator: do not edit README.md (rewritten on another branch); keep edits to App.svelte, ViewerCanvas.svelte, HeaderBar/HelpModal, LvsView.svelte minimal. README restored to `57ec466` (docs commit amended before push). ViewerCanvas: one comment line only; App, HeaderBar, HelpModal, LvsView untouched.
- 2026-12-05 23:09 Gate green (table below).
- 2026-12-05 23:17 Browser check and benchmark smoke run done; dev server on 48181 stopped.

## Commits

- `3b9de48` refactor(renderer): remove the Pixi renderer and the VITE_RENDERER flag
- `b8bccfe` refactor(lvs,picking): remove the box-highlight and legacy fill-toggle fallbacks
- `6b3134a` build(deps): drop pixi.js, rbush and @types/rbush
- `fe9ac8b` docs(scripts): keep the viewer benchmark and DevLog-007 scripts working without Pixi

## Removed

- Files: `src/lib/renderer/PixiRenderer.ts`, `renderer/rendering/GDSRenderer.ts`, `renderer/overview/OverviewPixiLayer.ts`, `renderer/viewport/ViewportManager.ts`, `renderer/lod/LODManager.ts`, `src/lib/spatial/RTree.ts`; tests `tests/renderer/{PixiRenderer.documentLifecycle, PixiRenderer.diagnostics, GDSRenderer.completeness, ViewportManager, LODManager}.test.ts`.
- New: `src/lib/renderer/types.ts` (`ViewportState`, `DocumentRenderScope`, `RenderProgressCallback`, moved unchanged).
- Dependencies: `pixi.js` 8.14.1, `rbush` 4.0.1, `@types/rbush` 4.0.0; the lockfile also drops their transitive packages (`@pixi/colord`, `@types/css-font-loading-module`, `@types/earcut`, `@webgpu/types`, `@xmldom/xmldom`, `gifuct-js`, `ismobilejs`, `js-binary-schema-parser`, `parse-svg-path`, `quickselect`, `tiny-lru`). `earcut` stays (geometry triangulation). The pnpm store entry for pixi.js was 70 MB.
- Flags: `VITE_RENDERER`, `VITE_ENABLE_COMPLETE_OVERVIEW` (in-app overview layer was Pixi-only), `VITE_MAX_POLYGONS_PER_RENDER`, `VITE_SPATIAL_TILE_SIZE` (tests/setup only), `VITE_DEBUG_RENDERER`, `VITE_DEBUG_LOD`, `VITE_DEBUG_VIEWPORT`; config `MAX_POLYGONS_PER_RENDER`, `LOD_*`, `SPATIAL_TILE_SIZE`, `POLYGON_FILL_MODE`, `HIERARCHICAL_POLYGON_THRESHOLD`; `.env.example`, `.env.production`, `playwright.config.ts` entries.
- Renderer API: `getCompleteOverviewTelemetry` (WebGLRenderer, `ViewerRenderer`, E2E test API). Test API: `getRendererKind`. Picking E2E hook: `overlayStats().boxes`.
- `initializeViewerRenderer`: `RendererKind`, `selectedRendererKind`; `ViewerRenderer` is now `Pick<WebGLRenderer, ...>` (one method list; WebGL-only methods are no longer optional).
- LVS: `GeometryLayoutProbe`, `pickByBBox`, `GEOMETRY_PICK_*`, `ViewportRendererLike`, `ProbeHost.geometry`, the overlay box-highlight drawing, the "box highlight" capability; `createRendererProbe` returns `C3LayoutProbe | null`. `LvsDock` still rebuilds the probe on a new layout (`void geometry`).
- Picking: capability `box` (engine, types, overlay box drawing and bbox cache, HierarchyTab "box" tag and disabled Polygon option, PickingLayer "Box selection" label); `PickOverlay` no longer takes the compositor.
- Layers: `styleAdapter` legacy toggle-fill fallback (`isFillMode`/`toggleFill` in `StyleRendererLike`), `readFillMode` store-mode argument, `syncFillModeFromRenderer` and the LayerPanel `keyup` O-key sync (WebGL2 `toggleFill` already notifies `subscribeStyle`).
- Minimap: the `GDSDocumentMinimapSource` (Pixi-mode) branch in `Minimap.svelte`.
- PerformancePanel: the polygon budget / LOD depth / next-LOD block; initial metrics now carry the WebGL2 fields.
- Comments describing Pixi as a live renderer reworded in src, tests (3 test titles) and e2e.

## Kept, and why

- `ZoomLimits`, `controls/*` (WebGLRenderer uses them); `MinimapRenderer` (Canvas2D, Minimap.svelte); `CompleteOverview.ts` and its test (evidence/oracle tool per decision 5, used by `scripts/devlog-007/benchmark_complete_overview.mjs`); `GDSDocumentMinimapSource` (renderer-independent, tested; now unused in the app); `legacyAdapter` with `expandArrays` default true (see follow-ups); `WebGLRenderer.isFillMode` (renderer API, tested in `tests/gl/layerStyle.test.ts`).

## Behavior changes

- None intended for the WebGL2 app. Visible differences: PerformancePanel shows the WebGL2 rows from first paint (before, its placeholder showed the budget/LOD rows until the first metrics poll).
- `VITE_RENDERER=pixi`, `VITE_ENABLE_COMPLETE_OVERVIEW`, `VITE_MAX_POLYGONS_PER_RENDER` no longer have any effect.
- E2E test `viewer-smoke` "shows a warning when bounded hierarchy rendering omits geometry" is retitled "renders a deep hierarchy completely, without a partial-render warning" (it already asserted that on WebGL2). E2E screenshot names in layer-properties and lvs-view lose their `webgl-` prefix.

## Gate (WebGL2 only)

Logs: `artifacts/devlog-008/w8a-gate-20261205T230822/` (git-ignored).

| Step | Result | Baseline `57ec466` |
|---|---|---|
| `pnpm check` | 0 errors, 0 warnings | 0 / 0 |
| `pnpm lint` (src) | 72 warnings, 1 info | 76 warnings, 1 info |
| `pnpm vitest run --exclude 'e2e/**'` | 63 files, 492 passed, 1 skipped | 541 passed |
| `pnpm build` | OK | OK |
| `E2E_PORT=48181 pnpm playwright test` | 59 passed, 67 skipped (37 s) | 59 passed, 67 skipped |
| `pnpm playwright test -c e2e/gl/playwright.config.ts` (`E2E_PORT=48182`) | 33 passed (35 s) | 33 passed |
| `grep -rni pixi src e2e tests scripts package.json pnpm-lock.yaml README.md vite.config.ts` | README.md lines 55, 182 (left for the orchestrator); `pnpm-lock.yaml:129` is a false positive inside the base64 integrity hash of `@biomejs/cli-linux-arm64-musl` ("oK1N**pIXI**ixbJ") | - |

- Vitest delta, 49 tests, all Pixi-specific: LODManager 19, ViewportManager 13, GDSRenderer completeness 6, PixiRenderer document lifecycle 2, PixiRenderer diagnostics 1, rendererProbe 17 -> 10 (5 `pickByBBox`, 6 GeometryLayoutProbe removed; 3 shared pointer/overlay cases ported to the C3 probe; 1 new "no probe without the C3 API"), lypIntegration "without the style API" 1. overlayMath keeps 5 (the ViewportManager cross-check now checks the closed-form bounds).
- Playwright count unchanged: no spec was Pixi-only; the Pixi branches inside specs were removed.

## Browser check

Dev server `VITE_E2E=true` on 48181, Playwright Chromium 1440 x 900 at DPR 2, example files served from the local cache (no network); script `verify_browser.mjs` and log `browser-check-20261205T231703.log` in the gate folder. Screenshots (looked at):

- `01-infinera-render.png`: Infinera renders in pattern mode from its layer properties file; 1,591 instances, 533 proxies, 1,292 draw calls. The "partially rendered" banner is the pre-existing degenerate-BOUNDARY item (W8 deferred list).
- `02-infinera-layer-panel.png`: 26 styled layers in groups, pattern swatches, Pattern selected.
- `04-infinera-lvs-split.png`: LVS split view, 486/489 matched, 329/329 connections, badge "exact highlight"; picking capability `exact`. The layout pane is narrow and partly under the floating layer panel (pre-existing, W8 deferred).
- `05-infinera-measurement.png`: measurement mode, one 2.626 mm measurement drawn; minimap thumbnail with the Infinera layout.
- `06a-sg13g2-scope-required.png`, `06b-sg13g2-render.png`: ASICONE SG13G2 asks for a top cell; "Show all top cells" renders complete (75 instances, 10,164 polygons); minimap shows the same scene.
- Console: no errors except the pre-existing "VITE_FILE_SERVER_URL is not configured" (also filtered by the e2e specs); Chromium "GPU stall due to ReadPixels" warnings.

Benchmark smoke run (`bench_viewer.mjs --label webgl --repeats 1 --layouts pic-component-showcase,synthetic-aref-1000x100`): both layouts measured, first frame 621 / 602 ms, zoom and pan p50 16.7 ms; output in `bench/` of the gate folder. The only console error per layout is the same `VITE_FILE_SERVER_URL` message.

## Bundle size (`pnpm build`)

| Chunk | Before (`57ec466`) | After |
|---|---|---|
| main `index-*.js` | 861.83 kB (gzip 275.96 kB) | 854.30 kB (gzip 273.58 kB) |
| `WebGLRenderer-*.js` | 55.55 kB (gzip 17.75 kB) | 55.51 kB (gzip 17.73 kB) |
| all JS in `dist/assets` | 14,589,339 B | 14,581,770 B (-7,569 B) |
| `dist` | 18,200 KB | 18,192 KB |

The production bundle already had no Pixi code: `import.meta.env.VITE_RENDERER === "pixi"` folded to false at build time and Rollup dropped the dynamic import. The saving is the removed fallbacks (geometry probe, box picking UI, minimap document branch, budget panel). The dev install loses pixi.js (70 MB in the pnpm store).

## Noticed, not done

- README.md still names Pixi.js (Technology Stack, Acknowledgments) and rbush (Spatial Indexing, Acknowledgments), and describes "LOD rendering with polygon budgeting" and "R-tree spatial indexing" (Features, Architecture). Left for the orchestrator's README rewrite.
- Follow-up: `toLegacyDocument` still expands AREFs into `cell.instances` (default `expandArrays: true`). Consumers left: `renderDiagnostics` (WebGL2 diagnostics), `fileStatistics` (instance counts), the E2E semantic digest, `fromGDSDocument`. Switching to `expandArrays: false` changes these counts; a W8 item.
- `GDSDocumentMinimapSource` and `MinimapRenderer.render()` are unused by the app now (tests only); candidates for deletion with the legacy-document follow-up.
- E2E timeouts sized for Pixi remain (lvs-view and picking 420 s, picking assertion 60 s, infinera 180 s); WebGL2 runs take 4-18 s per test.
- `scripts/devlog-007/capture_diagnostics.mjs` needs Puppeteer (not a dependency) and the polygon budget (gone); historical, noted in its README.
- `WebGLRenderer.isFillMode` ("legacy meaning") has no app caller left.
- Unused config constants `MIN_ZOOM_SCALE_BAR_MICROMETERS`/`MAX_ZOOM_SCALE_BAR_MICROMETERS` (pre-existing; `ZoomLimits` has its own copies).
- Pre-existing lint warning `MinimapRenderer.handlePointerDown` flagged as unused (it is bound as a listener).
- From the browser check (pre-existing W8 items): Infinera partial-render banner for a degenerate BOUNDARY; LVS split view leaves a narrow layout pane under the floating layer panel; the floating layer panel can cover the minimap.

## Handoff

- Branch `feature/devlog-008-final` pushed; not merged, no tag, no PR.
- Merge notes: touches `ViewerCanvas.svelte` by one comment line only; `App.svelte`, HeaderBar, HelpModal, `LvsView.svelte`, README.md untouched. `LvsDock.svelte`, `HierarchyTab.svelte`, `PickingLayer.svelte`, `LayerPanel.svelte`, `Minimap.svelte`, `PerformancePanel.svelte` have Pixi-removal edits.
