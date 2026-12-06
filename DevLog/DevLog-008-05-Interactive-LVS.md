# DevLog-008-05: Interactive LVS (Correspondence and Cross-Probing)

**Date**: 2026-12-05
**Status**: Wave 0 core complete; Wave 2 wiring in progress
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
  onViewChange?(cb: () => void): () => void;
}
```

Mapping to C3 (Wave 2 adapter): `highlight` -> `setHighlight(sets.map(s => ({paths, style: {color, mode}})))`, `flyTo(paths)` -> union of `getOccurrenceBBox(p)` -> `flyTo(worldBBox)`, `onPick` -> click handler calling `pick(x, y)` and taking the leaf hit, `setSpotlight` -> `setSpotlight`, `getClientRect` -> `getOccurrenceBBox` projected with the viewport transform.

The mock probe draws path bboxes (JSON `{path: [x0, y0, x1, y1]}`, Y-up, um) on a Canvas2D with pan/zoom and picks the deepest bbox under the cursor.

### UI layout

```
+---------------------------------------------- toolbar ---------------------------------------------+
| Mode [Component|Category|Subsystem]  Show [Outlines|Links|Spotlight|Fly]  [Fit]  design  matched n/N |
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
- Cross-pane connector lines (dashed cubic, max 48) when the probe provides `getClientRect`.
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
- Connector lines skip `items[].kind === "wire"` items.
- Subsystem colors and descriptions from the manifest `color`/`desc` (palette only as a fallback).
- Hierarchy selection with a `layout` block highlights the block paths plus member paths outside the block (C4 amendment).

### Wave 2 TODO
- [x] Merge trunk
- [ ] Item kind in types/validation; selection union; report nesting; paths via instancePath
- [ ] `rendererProbe.ts` (C3 + geometry adapters) and tests
- [ ] `activation.ts` and tests
- [ ] LVS tab, dock, file handler, drag-drop, `?lvs=`
- [ ] LvsView docked mode, key scope, connector lines, schematic touch
- [ ] App.svelte / ViewerCanvas.svelte minimal edits
- [ ] Playwright desktop + iPad, Pixi and (if available) WebGL, screenshots reviewed
- [ ] Gate: vitest, check, biome (<= 76 warnings), build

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

## Cross-workstream requests

- Orchestrator (C4): see "Schema issues" below; none block Wave 2.
- W2 (C3): `pick` should return hits leaf to root with C1 `path`; the LVS adapter only needs the leaf. `getOccurrenceBBox(path)` must accept whole-AREF paths and `[col,row]` element paths.

## Handoff notes

### What exists
- `src/lib/lvs/`: `types.ts` (C4 + `LayoutProbe`), `paths.ts`, `validate.ts`, `loader.ts`, `sanitize.ts`, `lvsIndex.ts`, `selection.ts`, `tree.ts`, `report.ts`, `urlState.ts`, `color.ts`, `mockProbe.ts`, `index.ts` (barrel).
- `src/components/lvs/`: `LvsView.svelte` (entry), `LvsToolbar`, `LvsTree`, `SchematicPane`, `LvsBreadcrumb`, `LvsInfoCard`, `LvsReport`.
- Dev harness: `pnpm exec vite --port 48161`, open `/lvs-harness.html` (mini fixture) or `/lvs-harness.html?manifest=/tests/lvs/cache/infinera_pic.lvs.json&bboxes=/tests/lvs/cache/infinera_pic.bboxes.json` (local cache only).
- Tests: `pnpm exec vitest run tests/lvs` (84 tests; the real-manifest test skips without the cache); `pnpm exec playwright test -c tests/lvs/playwright.lvs.config.ts` (screenshots to `test-results/lvs-harness/`, git-ignored).

### Wave 2 wiring needs
- Renderer adapter `LayoutProbe` over C3:
  - `highlight(sets)` -> `setHighlight(sets.map(s => ({paths: s.paths, style: {color: s.color, mode: s.style}})))`
  - `flyTo(paths)` -> union of `getOccurrenceBBox(p)` -> `flyTo(worldBBox)` (pad about 25%)
  - `onPick` -> click (not drag) -> `pick(x, y)[0]` (leaf) -> `{path, level}`; `null` on empty space
  - `onHover` -> throttled `pick` on pointer move (rAF), emit only on path change
  - `setSpotlight(enabled)` -> `setSpotlight`; `setOutlines(sets|null)` -> a second, faint highlight style (or drop it; it is optional)
  - `getClientRect(path)` -> `getOccurrenceBBox` projected through the current viewport to client pixels (for connector lines); `onViewChange` -> `setOnViewportChanged`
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
- Connector lines for large group selections are cluttered (see issue 6); toggle "Links" off for now.
- Per-subsystem counts (tree and report) include all descendant components and parts, so a parent row such as TX unit 1 is the sum of its child subsystems; the report table lists parents and children flat, without indentation.
- The mock probe draws boxes only; container cells (modulator electrodes, PD absorbers) cannot be highlighted separately, and a pick inside them maps to the nearest ancestor component, as intended.
- Touch pan/zoom in the schematic pane is not implemented (mouse and wheel only).
