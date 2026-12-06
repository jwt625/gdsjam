# DevLog-008-05: Interactive LVS (Correspondence and Cross-Probing)

**Date**: 2026-12-05
**Status**: Wave 2 complete (wired into the app, Pixi box mode and WebGL2 exact mode verified); branch pushed, not merged
**Branch / worktree**: `feature/devlog-008-lvs` / `gdsjam-lvs`, based on `feature/devlog-007-integration@84f14b5`
**Master plan**: [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md) (contracts C1, C3, C4; decisions 6 and 7)
**Reference interaction**: the blog page `infinera-pic-map` (linked hover/pin, component/category/subsystem modes, foldable tree, info card, spotlight, cross-pane connector lines, URL state)

## Scope

Wave 0 adds new files only:

- `src/lib/lvs/**`: C4 types, loader (fetch, gzip, size cap, validation), SVG fragment sanitizer, index, selection model, correspondence report, URL state, `LayoutProbe` interface and a mock probe.
- `src/components/lvs/**`: `LvsView`, `LvsTree`, `SchematicPane`, `LvsInfoCard`, `LvsReport`, `LvsToolbar`, `LvsBreadcrumb`.
- `tests/lvs/**`: Vitest unit tests and a Playwright harness screenshot spec with its own config.
- `tests/fixtures/devlog-008/`: hand-written synthetic manifest and a path-to-bbox JSON for the mock probe.
- Dev-only harness: `lvs-harness.html` (repo root) plus `src/dev/lvsHarness.ts`. Vite builds only `index.html`, so the harness is not in the production build.

Not in scope (Wave 2): wiring into `App.svelte`/`ViewerCanvas.svelte`, the real renderer adapter, example metadata (`lvsUrl`), side panel tab.

"LVS" here means correspondence and cross-probing (decision 7). The report is titled a correspondence check (schematic components vs layout instance paths). No device or net extraction, and no UI text implies it.

## Design

### Data flow

```
fetch(url) -> bytes (size cap, gzip magic -> DecompressionStream) -> JSON.parse
  -> validateManifest(raw) -> { manifest, issues[] }   (errors abort, warnings kept)
  -> sanitizeSchematic(manifest) -> sanitized fragments per item (dropped content logged as warnings)
  -> buildIndex(manifest) -> LvsIndex
LvsView(index, probe) -> selection model -> highlight sets -> SchematicPane + probe.highlight()
probe.onPick/onHover(path) -> index.resolvePath(path) (nearest ancestor) -> selection
```

### Validation

- Hand-written. Every issue carries a JSON-pointer-like location (`components[12].layout.paths[0]`) and a message.
- Errors (load fails): wrong `schema` string, wrong top-level types, missing required fields, duplicate ids, non-string ids, bad path syntax, bad `match` enum, bad `viewBox`/`bbox`/`anchor` arrays, bad color strings.
- Warnings (load continues): dangling references (unknown category, subsystem, parent, connection endpoint, schematic item comp), `match` not `none` but no paths, `match: none` with paths, unknown extra fields are ignored silently.
- Size cap: default 32 MiB after decompression, enforced while streaming; `Content-Length` checked first when present.
- Gzip: detected by magic bytes `1f 8b` (not by extension), because servers may already have applied `Content-Encoding: gzip`.

### Sanitizer

- Parse with `DOMParser` (`image/svg+xml`) inside a wrapper `<svg xmlns=...>`; reject `<!DOCTYPE`/`<!ENTITY` before parsing; parse errors drop the fragment.
- Rebuild into a neutral node tree (`{tag, attrs, children}` / text), then serialize to a string or build SVG DOM nodes with `createElementNS`.
- Element allowlist: `g, path, rect, circle, ellipse, line, polyline, polygon, text, tspan, title`. Everything else is dropped with its subtree (`script`, `foreignObject`, `use`, `image`, `a`, `style`, `animate*`, `set`, `iframe`, ...).
- Attribute allowlist: geometry, paint and text presentation attributes. Dropped: `on*`, `href`, `xlink:href`, `style`, `id`, `class`, any namespaced attribute.
- Values: reject `url(`, `javascript:`, `data:`, `expression(`, `<`, `>` and backslash escapes (CSS escapes could spell `url`), per-attribute character-class checks (`d`, `points`, `transform`, numbers, paints), length cap.
- Text content kept as text nodes (never markup).

### Index

- `compById`, `catById`, `hierById`, `childrenOfComp` (parts), `childrenOfHier`, components per hierarchy node (direct and descendant), per category, `itemsByComp` (schematic), `groupById`, connections in/out.
- `pathToComps`: normalized path -> component ids.
- `resolvePath(path)`: walk the path's ancestors (C1: drop the `[col,row]` suffix first, then segments) until a path in `pathToComps` is found. A deeper layout pick therefore maps to the nearest ancestor component. Also returns a matching `layoutOnly` entry when no component claims the path.

### Selection model

- `mode`: `component | category | subsystem`. In component mode, a hover/click on a schematic item or layout occurrence selects the component; in category mode its whole category; in subsystem mode its subsystem.
- Tree clicks select the clicked node directly (die, subsystem, subsystem-category, component, part), independent of mode.
- `hover` vs `pin`; active = hover ?? pin. Pin toggles on repeated click; Escape clears.
- `members(sel)`: component ids (a component includes its parts). `highlightSets(sel)`: one `{paths, color, style}` per color (category color, or subsystem color in subsystem mode).
- Pure TS class with a `subscribe` hook so it can be unit-tested without Svelte.

### Report (correspondence check)

- Matched (`match` exact/alias/geometry with at least one path), schematic-only (`none` or no paths), layout-only (`layoutOnly` entries).
- Optional `pathExists(path)` checker (Wave 2: renderer `getOccurrenceBBox(path) != null`): claimed paths missing in the layout are counted separately; without a checker the report says "not verified against the loaded layout".
- Match-type breakdown, per-subsystem coverage (descendant components), per-category coverage, connections with both / one / no endpoints matched.

### Cross-probe interface `LayoutProbe`

```ts
interface LayoutProbe {
  highlight(sets: { paths: string[]; color: string; style: "fill" | "outline" | "both" }[]): void;
  clear(): void;
  flyTo(paths: string[]): void;
  onPick(cb: (hit: { path: string; level: number } | null) => void): () => void;
  onHover(cb: (hit: { path: string; level: number } | null) => void): () => void;
  setSpotlight?(enabled: boolean): void;
  setOutlines?(sets: { paths: string[]; color: string }[] | null): void;
  getClientRect?(path: string): { x: number; y: number; width: number; height: number } | null;
}
```

Mapping to C3 (Wave 2 adapter): `highlight` -> `setHighlight(sets.map(s => ({paths, style: {color, mode}})))`, `flyTo(paths)` -> union of `getOccurrenceBBox(p)` -> `flyTo(worldBBox)`, `onPick` -> click handler calling `pick(x, y)` and taking the leaf hit, `setSpotlight` -> `setSpotlight`, `getClientRect` -> `getOccurrenceBBox` projected with the viewport transform.

The mock probe draws path bboxes (JSON `{path: [x0, y0, x1, y1]}`, Y-up, um) on a Canvas2D with pan/zoom and picks the deepest bbox under the cursor.

### UI layout

```
+---------------------------------------------- toolbar ---------------------------------------------+
| Mode [Component|Category|Subsystem]  Show [Outlines|Spotlight|Fly]  [Fit]  design  matched n/N |
+----------------+-------------------------------------+--+--------------------------------------------+
| [Hierarchy|Report] | breadcrumb die > sub > comp      |  |                                            |
| search          |                                    |s |                                            |
| expand None 1 2 3 All | schematic (pan/zoom)          |p |  layout (slot / mount callback)            |
| tree (virtual)  |                                    |l |                                            |
|                 +-------------------------------------+i |                                            |
|                 | info card                           |t |                                            |
+----------------+-------------------------------------+--+--------------------------------------------+
```

- Schematic coloring like the blog: fragments are expected to paint with `currentColor`; each item group's `color` is a muted blend (30% category color, 70% neutral) by default and the full category (or subsystem) color while highlighted. Highlight fragments render in an overlay group above the drawing.
- Selecting a hierarchy node zooms the schematic to `schematic.groups[id].bbox` when present, else to the union bbox of the member items ("schematic level"); the breadcrumb shows die > subsystem > component > part.
- Cross-pane connector lines: removed 2026-12-05 (user decision, see Decisions). Selection is shown by highlight, spotlight and fly-to only.
- URL state: `lvsmode`, `lvssel` (`comp:<id>`, `cat:<id>`, `hier:<id>`, `subcat:<hier>|<cat>`), `lvssvb` (schematic viewBox).

## TODO

- [x] Read master plan, contracts, reference page
- [x] Write this plan
- [x] Types, loader, validation, tests
- [x] Sanitizer and hostile-input tests
- [x] Index, prefix resolution, selection, report, URL state, tests
- [x] Mini fixture manifest and bbox JSON
- [x] Components: view, toolbar, tree, schematic pane, breadcrumb, info card, report
- [x] Mock probe, harness page, Playwright screenshots
- [x] Real Infinera manifest exercised (local cache copy, not committed)
- [x] Hierarchy `layout` blocks (additive C4 extension accepted by the orchestrator)
- [x] svelte-check, biome, vitest, build green
- [x] Handoff notes, schema issues, Wave 2 wiring needs
- [ ] Wave 2: real renderer adapter, viewer and example-library wiring (see "Wave 2 plan")

## Wave 2 plan (2026-12-05)

Trunk `feature/devlog-008-integration@5d9af1a` merged into this branch first (clean merge, `432bbf7`).

### Probe adapters (`src/lib/lvs/rendererProbe.ts`)

`createRendererProbe(host)` picks an adapter by duck typing and flags it:

| | C3 renderer (WebGL2, `VITE_RENDERER=webgl`) | Geometry probe (Pixi, default until W8) |
|---|---|---|
| `capabilities.highlight` | `exact` (renderer `setHighlight`, polygon-exact) | `box` (occurrence bboxes on an overlay canvas) |
| `capabilities.pick` | `exact` (`pick(x, y)[0]`, leaf hit) | `box` (bbox containment; smallest containing occurrence wins) |
| spotlight | `setSpotlight` | overlay dims everything outside the highlight boxes |
| outlines (all matched components) | overlay bbox rectangles | overlay bbox rectangles |
| `flyTo` | union of `getOccurrenceBBox` -> `flyTo(bbox, {animate, durationMs 300, padding 0.15})` | union of occurrence bboxes -> `setPublicViewportBounds` (padded, no animation) |
| `pathExists` | `getOccurrenceBBox(p) !== null` | `resolveInstancePath(geometry, top, p).ok` |
| `getClientRect` | `getOccurrenceBBox` through the viewport transform | same, from the geometry bbox |
| view changes | `subscribeViewport` when present, else a rAF poll | rAF poll of `getViewportState` and screen size (the single `setOnViewportChanged` slot belongs to ViewerCanvas) |

- Occurrence bboxes in the geometry probe come from `src/lib/geometry/instancePath.ts` (`resolveInstancePath`, `occurrenceBBox`, `childrenOf`); no path parsing is duplicated. `src/lib/lvs/paths.ts` validates segments through `parseInstancePath`.
- Picks: a click is a pointerup within 5 CSS px of its pointerdown (primary button or touch); hover is mouse-only and rAF-throttled. Picks are suppressed in comment and measurement modes.
- The overlay canvas sits inside `.viewer-container` above the layout canvas, `pointer-events: none`, DPR-scaled.

### Activation (`src/lib/lvs/activation.ts`, store `lvsSession`)

- Source example of a loaded layout: the example being loaded (`exampleLoadingId`), else an example whose `url` basename or example-derived file name equals `gdsStore.fileName` (covers `?url=`, collaboration downloads and the Files tab). `?lvs=<url>` overrides the example manifest for the first layout loaded.
- Each new `gdsStore.document` resets the session and closes the LVS view. Manifest loads that finish after a newer layout are discarded.
- Top cell: `design.topCell` must equal the selected top cell. A mismatch is shown in the LVS tab and, when a single top cell is selected, in the error toast. The view cannot open while it does not match.
- `.lvs.json` / `.lvs.json.gz`: Files-tab handler and drag-drop onto the viewer or the LVS pane apply the manifest to the current layout.
- Errors: `gdsStore.setError` (existing toast) with the located messages from `LvsLoadError`.

### UI

- Side-panel tab "LVS" (order 40): status, counts, manifest source and credit, "Open LVS view", file picker; one-line explanation when no manifest is loaded.
- Split view: `LvsDock` is a flex sibling to the left of `.viewer-wrapper` in `App.svelte`, so the viewer is never remounted; App's existing ResizeObserver sends `viewer-resize` to the renderer when the splitter moves. Exit button restores the normal view.
- Keys 1/2/3, Escape, F, O (and tree navigation keys) are handled in the pane and stopped there, so the viewer's window-level shortcuts do not also act on them. The pane takes focus on pointerdown.
- URL: `lvsmode`, `lvssel`, `lvssvb` are written only while the view is open and removed when it closes; they never enter the collaboration viewport sync.
- Collaboration: the LVS view is local viewer state (decision recorded below).

### Wave 0 open items
- Touch pan and pinch-zoom in the schematic (pointer events).
- Nested subsystem rows in the report (depth from the hierarchy; parents such as TX unit 1 above their children).
- Connector lines skip `items[].kind === "wire"` items. (Done, then superseded: connector lines removed 2026-12-05.)
- Subsystem colors and descriptions from the manifest `color`/`desc` (palette only as a fallback).
- Hierarchy selection with a `layout` block highlights the block paths plus member paths outside the block (C4 amendment).

### Wave 2 TODO
- [x] Merge trunk (`5d9af1a`, then `c56f779`, then `d106882`)
- [x] Item kind in types/validation; selection union; report nesting; paths via instancePath
- [x] `rendererProbe.ts` (C3 + geometry adapters) and tests
- [x] `activation.ts` and tests
- [x] LVS tab, dock, file handler, drag-drop, `?lvs=`
- [x] LvsView docked mode, key scope, schematic touch (connector lines removed by user decision)
- [x] App.svelte / ViewerCanvas.svelte minimal edits (App.svelte only, 4 lines)
- [x] Playwright desktop + iPad, Pixi and WebGL, screenshots reviewed
- [x] Gate: vitest, check, biome (<= 76 warnings), build

## Progress

### 2026-12-05 18:34
- Worktree clean at `84f14b5`; `pnpm install` done. Port 48161 free.
- W5 output `outputs/lvs/infinera_pic.lvs.json` does not exist yet; building against the mini fixture.
- `artifacts/` is not git-ignored in this branch, so a real-data cache goes to `tests/lvs/cache/` with its own `.gitignore`.

### 2026-12-05 18:45
- Core library committed (`1d1fb93`): types, paths (C1 parse/ancestors), validation with located issues, loader (gzip by magic bytes via DecompressionStream, size cap on download and after decompression), sanitizer (XML parse, allowlist rebuild, DOM built with createElementNS, 23 hostile-input cases), index with nearest-ancestor path resolution, selection model, correspondence report, URL state.
- The mini fixture `tests/fixtures/devlog-008/lvs-mini.lvs.json` (16 components, 2 schematic-only, 3 layout-only, nested subsystems, parts, an AREF element path, a deep path below a claimed path) was generated once by a throwaway script and is committed as data, with `lvs-mini.bboxes.json` for the mock probe.
- jsdom has no `Blob.stream()`; gzip input is wrapped in a `ReadableStream` instead.
- Biome flags a method named `fit` as a focused test; renamed to `fitView`.

### 2026-12-05 18:52
- Components and harness committed (`e742b8b`): `LvsView`, `LvsToolbar`, `LvsTree` (virtualized, 20 px rows, search, tiers 0/1/2/3/All, keyboard), `SchematicPane`, `LvsBreadcrumb`, `LvsInfoCard`, `LvsReport`, `MockLayoutProbe`, `lvs-harness.html` + `src/dev/`.
- Schematic level: selecting a component frames its own group, else the nearest enclosing component group, else the nearest subsystem group (`schematicGroupFor`), unioned with the member items. A first version framed the item alone (min width 1/14 of the schematic) and was too tight; now min width 1/6.
- Verified `pnpm build` output contains only `index.html` (no harness).

### 2026-12-05 18:59
- W5 manifest exercised from a local copy in `tests/lvs/cache/` (git-ignored by its own `.gitignore`). Path bboxes for the mock probe were derived with the layout project's own reader (`scripts/lvs/gds_tree.py`, read-only, from a scratch script): 8,337 occurrences up to level 3 plus every component and layout-only path; 0 unresolved.
- Real manifest: 489 components, 451 schematic items, 0 validation or sanitizer warnings after dropping the "component id also names a hierarchy node" warning for component/part mirror nodes (W5 mirrors all 489 components into `hierarchy`). Fetch + validate + sanitize + index: 33 ms in Chromium (harness readout), 258 ms in jsdom without fetch.
- Orchestrator message: hierarchy nodes may carry `layout: {paths, match, note}`. Implemented: validated like component layout refs; a hierarchy selection highlights and flies to its own block when present, else the union of member paths; picks not claimed by a component resolve to the nearest block (components win at equal or deeper levels). The top-cell block `/` is excluded from pick resolution, otherwise every unclaimed pick would select the whole die.
- The manifest has no subsystem colors, so subsystems without `color` get a fixed display palette in manifest order (die stays grey).
- Screenshots reviewed: mini fixture (initial, pinned MZM with connectors, category hover with tooltip, layout hover and pick on a deep path mapping to `arm A`, report with subsystem selection) and real data (initial, TX TE1 block, hybrid search, SOA category hover, report).

### 2026-12-05 19:44 (Wave 2)
- Trunk `5d9af1a` merged (clean, `432bbf7`). `artifacts/devlog-008/` is git-ignored on the trunk; the Infinera GDS and the current W5 manifest (sha256 `bc9f33d4...59ec`, 577,692 B) are symlinked into this worktree's cache.
- `src/lib/lvs/paths.ts` no longer parses segments itself: `pathError` delegates to `parseInstancePath` (geometry module) and only adds located messages. `parseSegment`/`segmentError` removed.
- Item `kind` validated (unknown values warn and are ignored). Hierarchy selection with a block = block paths plus member paths outside the block (`pathsOutsideBlock`); TX TE1 adds `/tx1/feed_te`, `/route_tx1_te`, `/die_frame/tx1_te_port`.
- Report subsystem rows are in tree order with depth (parents such as TX unit 1 bold, children indented).

### 2026-12-05 20:05
- `rendererProbe.ts`, `activation.ts`, `session.ts`, `LvsHost`, `LvsDock`, `LvsPanelTab`, `lvsIntegration.ts` written; first commit `2525cd0`.
- Orchestrator message: trunk moved to `c56f779` (W3 Canvas2D overlays and minimap). Merged (clean, `03b75f4`). The probe overlay canvas is now inserted directly after the layout canvas, so it stacks above the layout and below W3's overlay canvas (grid, scale bar, measurements) and the viewer panels. No overlays2d files edited.
- First e2e findings, fixed:
  - Fly-to on a subsystem with outside members framed almost the whole die (`/route_tx1_te` and the die-edge port are long). Fly-to now frames the block only (`flyToPaths`); the outside members stay highlighted.
  - Layout hover tooltips used the last mouse position inside the LVS pane; the view now tracks the mouse on `window`.
  - The docked toolbar wrapped to three rows at 480 px; docked mode drops the design title and group labels (the LVS tab names the design).
  - iPad portrait: the tree beside the schematic left about 120 px for the schematic; below 600 px the tree now stacks above the schematic.
  - The LVS tab body overflowed the side panel; it scrolls and clamps long credit lines (full text in the tooltip).
- Box mode spotlight: holes are cut for every highlight box, and TX TE1's union includes a route spanning much of the die, so little is dimmed for that selection. Exact mode (WebGL2) dims per polygon.

### 2026-12-05 20:30
- Full Pixi suite: 4 failures in `e2e/sidepanel/side-panel.spec.ts` (desktop and iPad), both caused by this workstream:
  - The examples test serves a fixture in place of the Infinera GDS and blocks the network, so the example's manifest fetch failed, the LVS error went to `gdsStore.setError`, and the test API's `waitForRenderIdle` rethrew it. The spec now serves the mini manifest with `design.topCell` set to the fixture's top cell (`TOP_NON_DEFAULT_DBU`).
  - The Files-tab test expected the `design.lvs.json` row to be disabled; the LVS handler now registers that extension, so it expects enabled.
  - Edit outside ownership (W4's spec), flagged for orchestrator review.
- `gdsStore.setError` also ends the loading state, so an LVS error that arrives while another layout is loading is now only logged (`console.warn`); that session is reset when the new layout lands.
- WebGL scratch run (`feature/devlog-008-webgl@52af760` merged into a scratch branch, not committed, scratch removed afterwards) found two renderer-dependent assumptions in the e2e, both fixed in the spec:
  - Fly-to check compared against the pre-selection width; it now requires the block centered and filling more than half the view in one axis.
  - The layout-click target was the bbox center of a component; exact pick returned the die outline there (no TE1 polygon under that point). Probes gained `pickClient(clientX, clientY)`; the spec samples a 7 x 7 grid inside each candidate and taps a point the active probe picks inside that component.
- Pixi desktop once took more than 5 s to re-render the Infinera layout after the split resize (FPS 0 in the trace); the split-geometry poll now waits up to 30 s.

### 2026-12-05 20:40
- User decision relayed by the orchestrator: no connector lines between the schematic and layout panes. Deleted: the connector SVG and its computation in `LvsView`, the "Links" toolbar toggle (`LvsToggles.links`), `SchematicPane.anchorClient`, and `LayoutProbe.onViewChange` / `getViewClientRect` (both existed only for the lines) with their implementations in both probes and the mock probe. There was no URL flag for links. Highlight, spotlight and fly-to unchanged. Screenshots regenerated.
- Orchestrator message: W2 landed, trunk `d106882`. Merged (clean, `0a00499`); WebGL runs now use the trunk directly (`VITE_RENDERER=webgl`), no scratch merge.
- W7 (shared pick dispatcher in `src/lib/picking/`): the probe's layout-canvas listeners now live in one method, `OverlayProbe.attachPointer(canvas)`, which returns the detach function; a dispatcher can forward the same five pointer events to the existing handlers instead.
- Layout hover tooltips rendered under the minimap: the dock had `z-index: 2` (its own stacking context). Removed; the tooltip uses `z-index: 1100`, above the floating panels (100 and up).

### 2026-12-05 20:55
- Orchestrator message: the trunk defaults to WebGL2 (`ab95d6e`, `VITE_RENDERER=pixi` is the fallback). Merged (`196ce15`). The LVS e2e now reads the renderer from the app (`getRendererKind()`) instead of the environment, and allows 420 s per test for the Pixi fallback (a Pixi iPad run hit the 240 s limit while all assertions were passing; WebGL2 runs take about 10 s).
- Connector lines: confirmed fully removed (no connector, anchor, view-rect or Links code left in `src/`, `tests/lvs/`, `e2e/lvs/`).
- Incident, no data lost: while merging, a `git stash push` with the pathspec before `-m` failed silently, and the following `git stash pop` applied the repository's pre-existing stash "WIP on main: 95958cc" (stashes are shared across worktrees) to `ViewerCanvas.svelte` with a conflict. The file was restored from `HEAD`; that stash is still in the list, unchanged.

### 2026-12-05 21:00 (Wave 2 final gate)
- Head `196ce15` (trunk `ab95d6e` merged). Logs in `artifacts/devlog-008/w6-wave2-20261205-195617/` (git-ignored): `gate-final-*.log`, `e2e-full-default-webgl-20261205-204832.log`, `e2e-full-pixi-20261205-204850.log`.
- Vitest: 54 files, 437 passed, 1 skipped. `pnpm check`: 0 errors, 0 warnings. `pnpm lint` (biome `./src`): 76 warnings, same as the trunk. Build OK; no `__GDSJAM_LVS__` / `__GDSJAM_TEST__` in `dist`.
- Playwright, full suite, desktop + iPad: default (WebGL2) 37 passed, 55 skipped, 0 failed (17 s); `VITE_RENDERER=pixi` 37 passed, 55 skipped, 0 failed (3.7 min). The 55 skipped are the WebGL2 harness specs that run only under `e2e/gl/playwright.config.ts`. LVS spec: WebGL2 10 s desktop, 9 s iPad; Pixi 2.7 min desktop, 3.4 min iPad.
- Screenshots reviewed (`shots/<renderer>-<project>-NN-name.png`, 20 files):
  - `webgl-*-03-te1-selected`: "exact highlight" badge, TX TE1 polygons highlighted in the subsystem color, rest dimmed, schematic group highlighted, no connector lines.
  - `webgl-*-04-layout-click`: desktop click picked "TE1 output route SOA -> facet" (cyan route highlight, tree row selected, hover tooltip above the minimap); iPad tap picked "TE1 output SOA" (polygon highlight, schematic SOA symbol highlighted, tree row selected).
  - `pixi-*-03/04`: "box highlight" badge, occurrence boxes for TX TE1 and for "TE1 output SOA" after the click.
  - `*-05-exit`: dock closed, viewer at full width and redrawn, "Open LVS view" in the tab.

## Decisions

- 2026-12-05 (orchestrator brief): the LVS view is local viewer state. Opening it, its selection, mode and schematic view are not sent to collaboration participants; each participant opens it themselves. `lvsmode`, `lvssel`, `lvssvb` are written to the URL only while the view is open and removed on exit; they never enter the collaboration viewport sync. Fly-to moves the layout viewport like any other viewer navigation; it carries no LVS state.
- 2026-12-05 (user decision, relayed by the orchestrator): no cross-pane connector lines between the schematic and the layout. Highlighting is clear enough; selection is shown by highlight, spotlight and fly-to. The connector code was deleted, not hidden behind a flag.
- 2026-12-05: without the WebGL2 renderer (Pixi), the layout side is a geometry-only probe that draws occurrence bounding boxes and picks by bbox containment; the toolbar badge says "box highlight" (tooltip explains). No polygon highlight is faked.

## Cross-workstream requests

- Orchestrator (C4): see "Schema issues" below; none block Wave 2.
- W2 (C3): `pick` should return hits leaf to root with C1 `path`; the LVS adapter only needs the leaf. `getOccurrenceBBox(path)` must accept whole-AREF paths and `[col,row]` element paths. (Wave 2: both behave as needed on the Infinera e2e. `pick` ranks inside-polygon hits by polygon area, so a click on empty space inside a component's bbox picks whatever polygon is there, e.g. the die outline; that is exact behavior, noted for users.)
- W4 / orchestrator: `e2e/sidepanel/side-panel.spec.ts` edited (outside ownership): the Infinera examples test serves a small LVS manifest, and the `design.lvs.json` row is expected enabled. Please review.
- W4: export the example file-name rule from `exampleLoader` (`exampleFileName(example)`); `src/lib/lvs/activation.ts` duplicates it to match collaboration and URL loads to their example.
- Viewer UI: in split view the layer panel and the "Layout is partially rendered" banner cover most of the narrow viewer (desktop 480 px, iPad portrait), and on iPad the minimap (fixed position) covers part of the LVS info card. Suggest collapsing floating panels or docking the banner when the viewer is narrower than about 600 px.
- W3: none. The probe draws on its own canvas inserted directly after the layout canvas (below the grid/scale-bar overlay and the panels); no overlays2d API needed.
- W7: the probe's canvas listeners are in `OverlayProbe.attachPointer`; switch it to the dispatcher when it lands (click = pointerup within 5 px of pointerdown, primary button or touch; hover = mouse move, rAF-throttled; picks suppressed in comment and measurement modes).

## Handoff notes

### What exists
- `src/lib/lvs/`: `types.ts` (C4 + `LayoutProbe`), `paths.ts`, `validate.ts`, `loader.ts`, `sanitize.ts`, `lvsIndex.ts`, `selection.ts`, `tree.ts`, `report.ts`, `urlState.ts`, `color.ts`, `mockProbe.ts`, `index.ts` (barrel).
- `src/components/lvs/`: `LvsView.svelte` (entry), `LvsToolbar`, `LvsTree`, `SchematicPane`, `LvsBreadcrumb`, `LvsInfoCard`, `LvsReport`.
- Dev harness: `pnpm exec vite --port 48161`, open `/lvs-harness.html` (mini fixture) or `/lvs-harness.html?manifest=/tests/lvs/cache/infinera_pic.lvs.json&bboxes=/tests/lvs/cache/infinera_pic.bboxes.json` (local cache only).
- Tests: `pnpm exec vitest run tests/lvs` (84 tests; the real-manifest test skips without the cache); `pnpm exec playwright test -c tests/lvs/playwright.lvs.config.ts` (screenshots to `test-results/lvs-harness/`, git-ignored).

### Wave 2 state (2026-12-05)
- App wiring: `src/App.svelte` only, 4 added lines: import `LvsHost` and `lvsRenderer`; `lvsRenderer.set(renderer)` in `handleRendererReady`; `<LvsHost visible={showSidePanel} />` after the side panel in `.app-body`. No `ViewerCanvas.svelte` edits.
- Library: `rendererProbe.ts` (`C3LayoutProbe` exact, `GeometryLayoutProbe` box, `createRendererProbe`, `describeCapabilities`, `pickByBBox`), `activation.ts` (example lookup by loading id or file name, top-cell check, `?lvs=` parsing), `session.ts` (`LvsSession` store: activation, cancellation of stale loads, top-cell re-check, view open/close).
- Components: `lvsIntegration.ts` (session singleton, renderer handle, side-panel tab "LVS" order 40, Files-tab handler for `.lvs.json` / `.lvs.json.gz`, drag-drop onto the viewer or the LVS pane), `LvsPanelTab`, `LvsHost`, `LvsDock` (split view, splitter width persisted in `gdsjam_lvs_dock_width`), `LvsView` docked mode.
- E2E-only handle `window.__GDSJAM_LVS__` (probe and index) behind `import.meta.env.VITE_E2E === "true"`; absent from `dist`.
- Tests: `tests/lvs/rendererProbe.test.ts`, `tests/lvs/activation.test.ts`, additions to `tests/lvs/model.test.ts`; `e2e/lvs/lvs-view.spec.ts` (Infinera example, desktop and iPad, both renderers; routes the Hugging Face GDS and manifest URLs to `artifacts/devlog-008/cache/` and skips when the files are absent; screenshots to `$LVS_SCREENSHOT_DIR/<renderer>-<project>-NN-name.png`).
- Run: `E2E_PORT=48161 LVS_SCREENSHOT_DIR=<dir> pnpm exec playwright test e2e/lvs`, add `VITE_RENDERER=webgl` for exact mode.

### Wave 2 wiring needs (Wave 0 notes; implemented, see Wave 2 state)
- Renderer adapter `LayoutProbe` over C3:
  - `highlight(sets)` -> `setHighlight(sets.map(s => ({paths: s.paths, style: {color: s.color, mode: s.style}})))`
  - `flyTo(paths)` -> union of `getOccurrenceBBox(p)` -> `flyTo(worldBBox)` (pad about 25%)
  - `onPick` -> click (not drag) -> `pick(x, y)[0]` (leaf) -> `{path, level}`; `null` on empty space
  - `onHover` -> throttled `pick` on pointer move (rAF), emit only on path change
  - `setSpotlight(enabled)` -> `setSpotlight`; `setOutlines(sets|null)` -> a second, faint highlight style (or drop it; it is optional)
  - `getClientRect(path)` -> `getOccurrenceBBox` projected through the current viewport to client pixels (connector lines and `onViewChange` were removed 2026-12-05)
  - `pathExists(path)` for the report -> `getOccurrenceBBox(path) !== null`
- Side panel / layout: `LvsView` takes the whole viewer area. Pass the existing viewer through the `layout` snippet (or use `onLayoutHost(el)` for an imperative mount); the right half is `position: relative` with `overflow: hidden`, and the renderer must handle its resize (the splitter changes the width). A side-panel tab can just toggle LVS mode on and off.
- Example metadata: `lvsUrl` on the example -> after the GDS loads, `loadManifestFromUrl(lvsUrl)` -> check `manifest.design.topCell` against the selected top cell -> `buildIndex` -> show an "LVS" entry. Same path for a user-dropped `.lvs.json` (`loadManifestFromBlob`). Show `LvsLoadError.message` (it lists located errors) in the existing error toast.
- URL: `syncUrl` writes `lvsmode`, `lvssel`, `lvssvb`; keep these out of the collaboration viewport sync.
- Keyboard: the view handles 1/2/3, Escape, F, O only when focus is inside it; the viewer's global shortcuts must not swallow them while LVS is open.

### Schema issues (C4 / W5 output), for the orchestrator
1. `schematic.groups[].bbox` order is not stated in C4. Implemented as `[x0, y0, x1, y1]` (W5 output matches); `viewBox` is `[x, y, w, h]`. Suggest writing both down in C4.
2. Root path representation is not stated in C1. Implemented `/` = top cell (W5 golden paths agree).
3. C1 has no escaping for `/`, `[`, `]`, `@` inside instance names; names containing them would produce ambiguous paths. Not seen in the Infinera GDS.
4. `hierarchy` mirrors every component as a `component`/`part` node (489 of 507 nodes in the W5 output). The tree hides these mirrors and attaches components through `components[].subsystem`/`parent`; C4 should say whether mirrors are expected.
5. No subsystem colors or descriptions in `hierarchy` (the blog registry has both). UI falls back to a palette. Suggest optional `color` and `desc` on hierarchy nodes (already accepted by the validator).
6. Schematic items have no device/wire flag. The blog skips waveguide routes when drawing connector lines for group selections; without a flag the TX TE1 selection draws 48 lines, mostly to waveguide routes. Suggest optional `items[].kind: "device" | "wire" | "label"`.
7. Subsystem blocks do not contain all members (for example "61 of 64 mapped member paths inside" for TX TE1); highlighting the block alone hides the outside members. Current behavior follows the orchestrator instruction (block if present).
8. Colors are restricted to `#rgb`, `#rrggbb`, `#rrggbbaa` by the validator; W5 output complies.

### Open issues
- Box mode (Pixi): spotlight cuts a hole per highlight box; TX TE1's union includes `/route_tx1_te`, whose bbox spans much of the die, so little is dimmed for that selection. Exact mode dims per polygon.
- Exact mode (WebGL2): a click on empty space inside a component's bbox picks whatever polygon is there (for example the die outline). Correct behavior, but it can surprise users used to box mode.
- A layout pick that selects a component hidden by the tree search filter leaves no visible selected row (the info card and breadcrumb still show it). Consider clearing the filter or showing the row.
- Split view: the layer panel and the "Layout is partially rendered" banner cover much of the narrow viewer (request above).
- Pixi re-renders the whole Infinera layout after a split resize; the page can be unresponsive for several seconds (seen once at FPS 0). WebGL2 does not show this.
- After closing the split view in WebGL2 mode the viewer showed the whole die (exit screenshot) rather than the last fly-to view; cause not investigated (LVS does not move the viewport on exit). The first frame after that resize also lands a few hundred ms late; the e2e waits for render idle before the exit screenshot.
- `?lvs=` and file-name activation could apply an example manifest to an unrelated local file of the same name; the top-cell check guards against applying it to the wrong design.
- Collaboration participants do not see each other's LVS view (decision above).
- `activation.ts` duplicates the example file-name rule from `exampleLoader` (request above).
- Wave 0 items now closed: report nesting (rows indented by subsystem depth), schematic touch pan and pinch (pointer events), subsystem colors and descriptions from the manifest, block plus outside members.
