# DevLog-008-00: Instanced Renderer, Hierarchy Picking, and Interactive LVS (Master Plan)

**Date**: 2026-12-05
**Status**: Waves 0-1 complete; W6 landed; web-v0.3.1 deployed to gdsjam.com; W7 running; W8 pending
**Base**: `main` at `29b8636`; unmerged DevLog-007 work on `feature/devlog-007-integration` at `84f14b5`
**Role split**: the primary session is the orchestrator (plans, contracts, branch/worktree management, integration review, this tracker). All implementation is delegated to subagents, one workstream each, with exclusive file ownership.
**Related**: [DevLog-007-00](DevLog-007-00-Semantic-Chipmap-and-EDA-Analysis-Roadmap.md), [DevLog-007-02](DevLog-007-02-Execution-Decisions-and-Plan.md)

## Goals

Project 1: interactive LVS (layout vs schematic cross-probing) in the example library.

- When schematic information exists for a layout, offer an LVS view: left half shows the component/subsystem hierarchy and the schematic with a breadcrumb path to the selected schematic level; right half shows the layout with the corresponding geometry highlighted. Cross-probing works in both directions.
- Reference interaction: the blog page `infinera-pic-map` (outside5sigma.com/infinera-pic-map/, source in `jwt625.github.io/infinera-pic-map/`).
- First dataset: the hierarchical gdsfactory reconstruction in `PlayGround/20261205_infinera_pic_layout` (`outputs/layout.gds`, top cell `infinera_pic`, 576 cells, depth 7, ~210k flat shapes, 1,640 named instance paths).
- Preserve the component/subsystem hierarchy as far as the data allows.

Project 2: viewer engine and UI.

| Id | Requirement | Replaces |
|---|---|---|
| a | Typed-array, pre-triangulated, hierarchy-preserving in-memory geometry; arrays (AREF) kept compact | one JS object per point, eager AREF expansion at parse |
| b | Hand-written WebGL2 renderer, one instanced draw per (cell, layer) | pixi.js 8 `Graphics`, each cell re-tessellated per placement |
| c | Bounding-box culling, proxy boxes for cells below a screen-size threshold, no polygon gaps | 100k polygon budget, depth-3 limit, partial-render banner |
| d | Picking by hierarchy path and level | none (no picking today) |
| e | Simplify the FE stack where possible | pixi.js, rbush, gdsii, pako, tailwind, puppeteer, stray deps |
| f | Tabbed side panel with directories and a file-directory-like example list | landing-page example cards only |

Hard constraint: all existing functionality keeps working (regression checklist below).

## Decisions (2026-12-05, answered by Wentao)

1. **Base branch**: land `feature/devlog-007-integration` on `main` first (Wave 0: merge `main` into it, resolve conflicts, validate, merge to `main`). New work forks from or merges in that result.
2. **Renderer scope**: full replacement; drop pixi.js. Main view, minimap, and grid/scale-bar/coordinates/FPS/measurement overlays move to WebGL2 plus Canvas2D/DOM. The new renderer sits behind the existing `PixiRenderer` public API (renamed later), and the collaboration viewport wire format `{x, y, scale, width, height}` stays unchanged. The Pixi path remains behind a flag until parity tests pass, then is removed.
3. **LVS data path**: emit a sidecar manifest from the layout build in `20261205_infinera_pic_layout` using gdsfactory instance names plus an alias table. gdsjam loads it next to the GDS and parses GDS instance-name properties.
4. **Hosting**: the agent uploads the Infinera GDS and its manifest to the Hugging Face dataset `jwt625/gdsii` (CLI is authenticated as `jwt625`). The example card credits the siliconpr0n micrograph by evilmonkeyz, and the license field states "derived reconstruction, educational use".

Orchestrator decisions (defaults, revisit on evidence):

5. This supersedes the DevLog-007-00 direction "stay on Pixi; raster coverage tiles plus overview pyramid for intermediate zoom". Proxy boxes plus exact instanced vectors replace the raster pyramid. The complete-overview prototype stays as an evidence/oracle tool only.
6. "Path to the corresponding schematic layer" is interpreted as a breadcrumb (die > subsystem > component > part). Selecting a hierarchy node zooms the schematic to that node's group and highlights its members, and highlights the matching layout occurrences. Confirm with Wentao at the first LVS inspection point.
7. "LVS" here means correspondence and cross-probing: schematic component <-> layout instance path, plus a correspondence report (matched / schematic-only / layout-only / connection endpoints matched). Extraction-based LVS (device and net extraction from polygons) is out of scope, and the UI must not imply it.
8. "Done" for the engine means it is the default renderer, Pixi is removed, and all regression items pass in browser tests.
9. Branches are pushed to `origin` as milestones. Pull requests are opened only on request. No `web-v*` release tag or deploy without asking.

## Contracts (owned by the orchestrator; change only via this document)

### C1. Instance path

- A path is a sequence of segments from the selected top cell: `/tx1/mod_te/mmi`.
- Segment = the instance name when the SREF/AREF carries one and it is unique among its siblings. Otherwise it is `@<ordinal>`, or `<name>@<ordinal>` for a duplicated name.
- `ordinal` = 0-based index of the SREF/AREF record within its parent cell, in GDS file record order.
- Array element suffix: `[<col>,<row>]`, 0-based, for example `/fill/dots@0[12,3]`. A path that ends at an AREF without a suffix addresses the whole array.
- Instance-name source: GDS PROPATTR/PROPVALUE on the SREF/AREF record, as written by gdsfactory/KLayout. W1 must confirm which attribute key gdsfactory 9.23 writes on the Infinera GDS. Record the finding in DevLog-008-01.
- **Level** = number of segments; level 0 = the top cell itself, written `/`.
- Escaping (amendment 2026-12-05): the characters `%`, `/`, `[`, `]` and `@` inside an instance name are percent-encoded (`%25`, `%2F`, `%5B`, `%5D`, `%40`) when the name is formatted into a segment, and decoded when parsing. No other characters are escaped. The Infinera GDS has none of these characters.
- The same function (TS in gdsjam, Python in the exporter) must produce identical strings. A shared golden test file lists 50+ paths from the Infinera GDS with expected cell names.

### C2. Geometry store (`LayoutGeometry`, W1 implements, W2/W6/W7 consume)

Shape (names may be refined by W1; semantics may not):

- Units: `metersPerDBU`, `dbuInUserUnits` (DevLog-007-02 decisions 15-20 stay in force: integer DBU canonical, µm display, Y-up).
- Layers: dense `layerId` -> `{layer, datatype}`.
- Cells: dense `cellId`, with `nameById` and `idByName`.
- Per cell, per layer batch:
  - `positions: Float32Array`, cell-local DBU relative to the cell's local bbox origin (precision)
  - `triangles: Uint32Array`, earcut-style triangulation done once at load
  - `edges: Uint32Array`, outline line-segment pairs
  - `polygonVertexStart: Uint32Array`, `polygonTriangleStart: Uint32Array`
  - per-polygon `bbox: Float64Array(4n)`
  - source ordinal and element kind (BOUNDARY/PATH/BOX) for identity
- Per cell references in structure-of-arrays form: `child: Uint32Array`, `affine: Float64Array(6n)` (a, b, c, d, tx, ty), `kind` (sref/aref), `cols`, `rows`, `colVector`, `rowVector`, `nameIndex` into a string table, `ordinal`.
- Per cell `localBBox` and `hierarchicalBBox`. Hierarchical bboxes respect absolute STRANS flags, unlike `LayoutSceneIndex.referenceBounds` today.
- TEXT labels kept semantically.
- Parsing runs in a Web Worker. The ArrayBuffer is transferred in; typed arrays are transferred back. AREFs are never expanded at load.
- A lazy compatibility adapter produces the legacy `GDSDocument` only for consumers that still need it (DXF path, Python editor, minimap until W3 lands). It does not expand AREFs.
- Memory target: at most 40 B per vertex all-in for triangulated geometry, measured, with the instance count independent of AREF size.

### C3. Renderer frame contract (W2 implements)

- Per frame, traverse from the render scope root with float64 composed transforms. Cull by hierarchical bbox against the viewport.
- An occurrence whose screen-projected bbox is below `PROXY_PX` (start at 3 px, configurable): emit a proxy box (filled bbox in the dominant layer color, or per-layer boxes) and do not descend.
- AREF: compute the visible column/row ranges from the lattice. If the projected cell pitch is below `PROXY_PX`, emit one proxy box for the visible lattice region. Never enumerate invisible elements.
- Emit per-(cell, layer) instance lists of camera-relative float32 3x2 affines (relative-to-eye: subtract the camera center in float64 before converting to float32). Issue one `drawElementsInstanced` per (cell, layer) for fill and one per (cell, layer) for outlines.
- Outlines use the edge buffer at a constant 1 CSS px width. Fill/outline toggle and zoom never rebuild geometry.
- No polygon budget, no depth limit, no partial-render banner for budget reasons. If a frame's instance count exceeds a safety cap, raise `PROXY_PX` for that frame (coarser, never gaps) and report it in telemetry.
- Completeness contract (DevLog-007-02): budget-limited states disappear. Unsupported, unresolved, cyclic and malformed diagnostics keep their banner.
- Public API: same methods as `PixiRenderer` today (`init`, `renderGDSDocument`, `fitToView`, `toggleFill`, `toggleGrid`, `getViewportState`/`setViewportState`/`setViewportCenter*`, `getPublicViewportBounds`, `setViewportLocked`, `setOnViewportChanged`, `setOnViewportBlocked`, `updateMeasurementOverlay`, `getPerformanceMetrics`, `triggerResize`, `unloadDocument`, `setPublicViewportBounds`, `destroy`), plus:
  - `pick(screenX, screenY, opts) -> PickHit[]`, ordered leaf to root, each with `{path, level, cellId, cellName, layerId?, polygonIndex?, worldBBox}`
  - `setHighlight(sets: {paths: string[], style}[])`
  - `setSpotlight(enabled)`
  - `getOccurrenceBBox(path)`
  - `flyTo(worldBBox)`
- Layer visibility keeps listening to the `layer-visibility-changed` window event (collaboration sync depends on it).

### C4. LVS manifest (`<name>.lvs.json`, W5 produces, W6 consumes)

```json
{
  "schema": "gdsjam.lvs/1",
  "design": { "name": "...", "gdsFile": "....gds", "topCell": "infinera_pic", "units": "um" },
  "provenance": { "source": "...", "generator": "...", "generatedAt": "YYYY-MM-DD", "credit": "..." },
  "categories": { "<catId>": { "name": "...", "color": "#rrggbb", "desc": "..." } },
  "hierarchy": [ { "id": "die", "name": "...", "kind": "die|subsystem|component|part", "parent": null, "category": null } ],
  "components": [ {
      "id": "tx1_te_mmi1", "name": "...", "short": "...", "category": "splitter", "subsystem": "tx1_te",
      "parent": null, "conf": "L|I", "desc": "...", "labels": [],
      "layout": { "paths": ["/tx1/mod_te/mmi"], "match": "exact|alias|geometry|none", "note": "" }
  } ],
  "connections": [ { "from": "id", "to": "id", "note": "" } ],
  "schematic": {
    "viewBox": [0, 0, 0, 0],
    "groups": [ { "id": "tx1_te", "bbox": [0, 0, 0, 0] } ],
    "items": [ { "comps": ["id"], "anchor": [0, 0], "draw": "<svg fragment>", "hit": "<svg fragment>", "highlight": "<svg fragment>" } ]
  },
  "layoutOnly": [ { "path": "/metal_tx1", "kind": "routing|fill|label|frame|other" } ],
  "nets": [ { "name": "lo1_mpd", "kind": "electrical", "labels": [ { "path": "/...", "xy": [0, 0] } ] } ]
}
```

- Additive extension (2026-12-05, accepted from W5): hierarchy nodes may carry optional `layout: { paths, match, note }` (same shape as `components[].layout`) when a GDS block clearly corresponds to a subsystem (for example `tx1_te` -> `/tx1/mod_te`). Without it, selecting a node highlights the union of its members' paths.
- Amendments 2026-12-05, after review of the W6 report:
  - Order conventions: `schematic.viewBox` is `[x, y, w, h]` (SVG convention). Every `bbox` (groups, nets) is `[x0, y0, x1, y1]`.
  - `hierarchy` may mirror components as `component`/`part` nodes. `components[]` remains the source of truth, and the UI may hide mirror nodes.
  - Optional `color` and `desc` on hierarchy nodes (subsystem colors from the registry).
  - Optional `schematic.items[].kind`: `device | wire | label | frame`. Cross-pane connector lines skip `wire` items.
  - Selecting a node that has a `layout` block highlights the union of the block paths and any member paths that lie outside the block. For example, TX TE1 highlights `/tx1/mod_te` plus its 3 members outside it.
- Amendment 2026-12-10 "schematic views" (additive; [DevLog-008-24](DevLog-008-24-Schematic-Views.md)): optional `schematic.title` (root view title) and `schematic.views: [{ id, parent, title?, viewBox, groups, items }]`. The top-level `viewBox / groups / items` are the root view; a view `id` is a hierarchy node id, unique among views; `parent` is the view it opens from (`null` = root); views form a tree. Item kinds `block` (fields `hier`, optional `open` view id, `comps` = every component inside, recursively) and `port` (boundary port of a nested view, optional `label`, not selectable). A component's home view is the view holding its `device` item; `groups` are per view. Without `views` nothing changes. URL state gains `lvsview=<view id>`.
- Paths follow C1. `match: "none"` is allowed and is shown as schematic-only, never hidden.
- SVG fragments are sanitized at load in gdsjam: elements/attributes allowlist, no script, no `on*`, no external refs.
- Example metadata gains `lvsUrl?: string` and `folder?: string` (directory path for the example tree, W4). A user-dropped `.lvs.json` next to a loaded GDS also activates LVS when `design.topCell` matches.

### C5. Layer style and fill patterns (added 2026-12-05, user request)

Requested by Wentao:
1. KLayout-like fill options: dotted, hatched (single tilted direction, different per layer), solid as today, and other styles.
2. Loading a layer properties file for display names and default-hidden layers. Create one for the Infinera PIC, upload it, and load it by default.

- **Layer style model.** `layerStore` holds a style per `layer:datatype` key: `{ name?, fillColor, frameColor, pattern, visible, transparent?, frameWidthPx? }`.
  - The existing `colors` map stays as the fill color, for compatibility.
  - Visibility keeps the existing `layer-visibility-changed` event and collaboration LayerSync.
  - Names, colors and patterns are local view state (not synced). An example's default layer properties load for every participant who opens that example.
- **Fill mode.** A global fill mode `solid | pattern | outline`, toggled with `O` and set from the layer panel.
  - `solid` is today's look and the default when no layer properties file is loaded.
  - `pattern` draws each layer's pattern plus its frame. Without a properties file, distinct patterns are auto-assigned per layer: hatch angles and densities differ between layers, plus dots and cross-hatch, in a deterministic cycle.
  - `outline` is today's outline mode.
  - A loaded properties file sets each layer's pattern and switches the mode to `pattern`.
- **Pattern registry** (`src/lib/layers/patterns.ts`, owned by W9). A pattern is a bitmap up to 32 x 32 (rows of bits). One pattern texel maps to one CSS pixel and is screen-anchored, as in KLayout.
  - Built-in ids are KLayout's `I0..I<n>` dither indices, mapped by their documented names (solid, hollow, dotted, hatched left/right at several densities, cross-hatched, grid, and so on).
  - Bitmaps are our own drawings: KLayout source is GPL and gdsjam has no compatible license file, so no bitmap is copied from KLayout source.
  - `C<n>` custom patterns defined inside a `.lyp` file are rendered exactly as given.
  - API:
    - `getPattern(id)`
    - `registerCustomPattern(id, rows)`
    - `listBuiltins()`
    - `autoPatternFor(layerIndex)`
    - `renderPatternPreview(ctx, id, size)` (for the UI picker)
- **Rendering** (W9): a WebGL2 array texture of patterns, sampled with `gl_FragCoord`. Per-layer uniforms set fill color, frame color and pattern index. The frame is drawn with the edge buffer in `pattern` mode. The minimap uses Canvas2D `createPattern` with the same bitmaps. Pixi (temporary fallback) shows solid fills only.
- **Layer properties file.** KLayout `.lyp` XML (W10 parses it).
  - Fields used: `source` (`L/D@1`, with wildcards resolved against loaded layers where unambiguous), `name`, `fill-color`, `frame-color`, `dither-pattern`, `visible`, `transparent`, `width`, `valid` (false means hidden), and `custom-dither-pattern`.
  - Nested `group-members` are flattened, and the group name is kept as a panel section.
  - Unknown fields are ignored with a diagnostic count.
  - Loading paths: example metadata `lypUrl`, `?lyp=<url>`, the Files tab file handler, and drag-drop.
  - Layers missing from the file keep their auto style. File entries missing from the layout are listed as unused.
- **Infinera file** (W11): generated in the layout project from `config/layers.yaml` and `config/render.yaml`, validated by loading it into KLayout's Python module, and uploaded to HF as `infinera_pic_layout_20261205.lyp`. The example gets `lypUrl`.

## Workstreams

Worktrees live next to the main checkout in `PlayGround/20251117_GDSJam/gdsjam-<name>`. Each agent creates and maintains its own sub-DevLog on its branch. That sub-DevLog holds the detailed design, TODOs, timestamped progress, benchmark evidence and handoff notes. This master document is edited only by the orchestrator, on `main`.

| WS | Scope | Branch / worktree | Sub-DevLog | Depends on | Wave |
|---|---|---|---|---|---|
| W0 | Land DevLog-007 integration on `main`; capture perf baseline | `feature/devlog-007-integration` / `gdsjam-devlog007-integration` | append to DevLog-007-02 | none | 0 |
| W1 | (a) Geometry store, worker parser, triangulation, instance names, compat adapter | `feature/devlog-008-geometry` / `gdsjam-geometry` | DevLog-008-01 | C1, C2 | 0 (new files), 1 (wiring) |
| W2 | (b)(c) WebGL2 instanced renderer, culling, proxies, highlight | `feature/devlog-008-webgl` / `gdsjam-webgl` | DevLog-008-02 | C2, C3 | 0 (new files), 1 (wiring) |
| W3 | Minimap and overlays off pixi (Canvas2D/DOM), measurement overlay | `feature/devlog-008-overlays` / `gdsjam-overlays` | DevLog-008-03 | W0, C3 viewport | 1 |
| W4 | (e)(f) FE simplification, tabbed side panel, example directory tree | `feature/devlog-008-sidepanel` / `gdsjam-sidepanel` | DevLog-008-04 | W0 | 1 |
| W5 | LVS manifest exporter in the layout project; HF upload | PlayGround repo, folder `20261205_infinera_pic_layout` | that project's `DevLog/DevLog-002-lvs-manifest-export.md` | C1, C4 | 0 |
| W6 | Interactive LVS UI in gdsjam (schema, loader, sanitizer, tree, schematic pane, breadcrumb, report, cross-probe) | `feature/devlog-008-lvs` / `gdsjam-lvs` | DevLog-008-05 | C3 pick/highlight API (mock first), C4 | 0 (new files), 2 (wiring) |
| W7 | (d) Picking UI: hierarchy tab, level selector, breadcrumbs, hover/click info | `feature/devlog-008-picking` / `gdsjam-picking` | DevLog-008-06 | W1, W2, W4 | 2 |
| W9 | Fill-pattern rendering (C5 registry, GL array texture, frame pass, minimap patterns) | `feature/devlog-008-patterns` / `gdsjam-patterns` | DevLog-008-08 | C5 | 2 |
| W10 | Layer properties: `.lyp` parser, layer style store, layer panel (names, pattern picker, fill mode), load paths, `lypUrl` | `feature/devlog-008-layerprops` / `gdsjam-layerprops` | DevLog-008-09 | C5, W9 registry | 2 |
| W11 | Infinera `.lyp` generation, KLayout validation, HF upload | PlayGround `20261205_infinera_pic_layout` | that project's `DevLog/DevLog-003-layer-properties.md` | C5 | 2 |
| W12 | Footer: keep text from "Created by" onward; move controls, touch and privacy notes into an "i" info popover (user request) | `feature/devlog-008-footer` / `gdsjam-footer` | DevLog-008-10 | none | 2 |
| W8 | Integration, default switch, Pixi removal, regression, perf comparison, audits | `feature/devlog-008-integration` / `gdsjam-devlog008-integration` | DevLog-008-07 | all | 3 |
| W13 | Header fold-up button; help menu brought up to date | `feature/devlog-008-header-help` / `gdsjam-header-help` (port 48231) | DevLog-008-11 | none | 3 |
| W14 | Layer panel dockable to the right edge of the viewer | `feature/devlog-008-layer-dock` / `gdsjam-layer-dock` (port 48241) | DevLog-008-12 | none | 3 |
| W15 | LVS view: resizable Hierarchy/Report column | `feature/devlog-008-lvs-resize` / `gdsjam-lvs-resize` (port 48251) | DevLog-008-13 | none | 3 |
| W8a | Pixi removal (first part of W8) | `feature/devlog-008-final` / `gdsjam-final` (port 48181) | DevLog-008-07 | all | 3 |
| W16 | False partial-render notice for degenerate polygons; e2e timeouts sized for WebGL2 | `feature/devlog-008-diagnostics` / `gdsjam-diagnostics` (port 48261) | DevLog-008-14 | none | 4 |
| W17 | Minimap dockable to the bottom right (corner, or bottom of the docked layer column) | `feature/devlog-008-minimap-dock` / `gdsjam-minimap-dock` (port 48271) | DevLog-008-15 | W14 | 4 |
| W18 | Movable three-dot menu button (drag within the viewer, persisted) | `feature/devlog-008-fab-drag` / `gdsjam-fab-drag` (port 48281) | DevLog-008-16 | W17 store at integration | 4 |
| W19 | Page freeze after clicking some hierarchy rows (e.g. terminator), possibly delayed: reproduce, profile, root-cause fix | `feature/devlog-008-freeze` / `gdsjam-freeze` (port 48291) | DevLog-008-17 | none | 4 |
| W20 | Panel collisions: menu button avoids docked minimap, auto-fold squeezed layer column, readout placement, docked-by-default layer panel and minimap, rail active style, help/README lines | `feature/devlog-008-panel-fit` / `gdsjam-panel-fit` (port 48301) | DevLog-008-18 | W17, W18 | 4 |
| W21 | Merge the LVS side-panel tab and LVS view (no open/close click; summary as hover details); self-contained LVS deep links | `feature/devlog-008-lvs-merge` / `gdsjam-lvs-merge` (port 48311) | DevLog-008-19 | W6, W15 | 4 |
| W22 | Integration fixes after the W20/W21 merges: viewer keeps 240 px beside the widest LVS pane, compact LVS toolbar and root card, stable schematic deep links, panel placement at 1280 x 720 | `feature/devlog-008-int-fix` / `gdsjam-int-fix` | DevLog-008-20 | W20, W21 | 4 |
| W23 | Fixes from the fresh-context audit of `d9a48cd..02553cd` (deep-link source params, startup race, rail toggle, URL sync in rooms/embeds, reset width, drag effects, phone width, README) | `feature/devlog-008-audit-fix` / `gdsjam-audit-fix` (ports 48321-48322) | DevLog-008-21 | W19, W22 | 4 |
| W24 | Docked minimap minimizes to an icon at the bottom of the right icon rail (one shared rail with the layer column's); rail only when a docked panel is minimized | `feature/devlog-008-minimap-rail` / `gdsjam-minimap-rail` (ports 48331-48333) | DevLog-008-22 | W17, W20 | 4 |

### Waves

- **Wave 0** (parallel): W0, W1-core, W2-core, W5, W6-core. W1, W2 and W6 branch from `feature/devlog-007-integration@84f14b5`. They only add new files and tests, and do not edit `GDSParser.ts`, `PixiRenderer.ts`, `GDSRenderer.ts`, `ViewerCanvas.svelte` or `App.svelte` until W0 lands and they merge the new `main`.
- **Trunk**: finished workstreams land on `feature/devlog-008-integration` (worktree `gdsjam-devlog008-integration`) after orchestrator review and a green gate, not directly on `main`. Active branches merge the trunk to stay current. `main` receives the trunk at W8. This master document is still committed on `main` and merged into the trunk.
- **Wave 1** (after W0 is on `main`): W1/W2 merge `main` and wire in behind a flag `VITE_RENDERER=webgl|pixi`. W3 and W4 start.
- **Wave 2**: W6 wiring into the viewer and the example library, W7 picking, Infinera example live from HF.
- **Wave 3**: W8 integration, default to WebGL2, remove pixi, full regression, perf comparison, two fresh-context audits, merge to `main`.

### File ownership (no two concurrent agents edit the same file)

| Owner | Files |
|---|---|
| W1 | `src/lib/geometry/**` (new), `src/workers/**` (new), `src/lib/gds/**` (Wave 1+), `src/types/gds.ts` (Wave 1+, additive) |
| W2 | `src/lib/gl/**` (new), `src/lib/renderer/PixiRenderer.ts` and `rendering/**`, `lod/**` (Wave 1+) |
| W3 | `src/lib/renderer/MinimapRenderer.ts`, `src/lib/renderer/overlays/**`, `src/components/ui/Minimap.svelte` |
| W4 | `src/components/sidepanel/**` (new), `src/lib/examples/**`, `src/components/ui/FileUpload.svelte`, `App.svelte`, `package.json`, styling config, `scripts/generate-previews.*` |
| W6 | `src/lib/lvs/**` (new), `src/components/lvs/**` (new) |
| W7 | `src/lib/picking/**` (new), `src/components/hierarchy/**` (new) |
| W8 / orchestrator | `ViewerCanvas.svelte`, `src/stores/**` conflicts, CI workflows, `README.md`, this file |
| W3 (until W3 lands) then W2 | overlay construction/teardown inside `PixiRenderer.ts` (W3 removes pixi overlays; W2 wiring starts after W3 lands) |
| W2 (Wave 1), then W8 | `src/lib/testing/**` (gated E2E test API; additive changes only) |

An agent that needs a change in a file it does not own records the request in its sub-DevLog under "Cross-workstream requests". The orchestrator routes it.

### Dev-server and test ports (avoid collisions between worktrees)

- Playwright `baseURL`/`webServer` must read `E2E_PORT` (default 4173). W0 adds this.
- Assigned ports: W0 48101, W1 48111, W2 48121, W3 48131, W4 48141, W6 48161, W7 48171, W8 48181. Check that a port is free before binding. Kill only servers the agent itself started.

## Regression checklist (must pass at W8; each workstream keeps its slice green)

- [ ] Open file: drag/drop, file picker, `?url=`, examples (gz and plain), Tauri desktop open
- [ ] DXF import renders
- [ ] Top-cell selector (single auto, multi required, Show all)
- [ ] Layer panel: visibility, colors, collab layer sync via `layer-visibility-changed`
- [ ] Fill/outline toggle, grid, scale bar, coordinates readout, FPS counter
- [ ] Fit to view, zoom limits, pan/zoom mouse, touch/pinch, keyboard shortcuts, help modal
- [ ] Minimap: render, click-to-navigate, viewport outline, participant viewports
- [ ] Measurement mode with snapping
- [ ] Comments: floating, threaded conversations, world anchoring under zoom/pan
- [ ] Collaboration: host/join, file transfer, viewport follow/broadcast (wire format unchanged), fullscreen sync, viewport lock
- [ ] Embed mode `?embed=true&url=` and postMessage API
- [ ] Mobile controls
- [ ] Python code editor (Monaco) and server execution path
- [ ] Diagnostics banner for unsupported/unresolved/cyclic/malformed (budget banner removed)
- [ ] Performance panel shows new metrics (instances, draw calls, proxies, frame ms)
- [ ] Vitest, svelte-check, biome (no new warnings), build, Playwright desktop and iPad, production test-API audit

## Performance evidence plan

- Baseline (W0, before the engine switch) and after (W8). Same machine, Chromium, DPR 2, 1440 x 900.
- Layouts: Infinera PIC, `sg13g2.gds`, `tt02-riscv`, `pic-component-showcase`, and a synthetic 1000 x 100 AREF.
- Download examples once into the git-ignored `artifacts/devlog-008/cache/` with one request each (rate-limited), and reuse them.
- Metrics: parse ms, JS heap after load, time to first complete frame, frame ms at fit/zoom-in/pan, draw calls, instances, proxies, gaps vs the reference raster on small fixtures.
- Raw logs go in `artifacts/devlog-008/<run-id>/` with a timestamp in the filename. Reviewed summaries go in `DevLog/benchmarks/devlog-008/`.

## Progress tracker

### Wave 0
- [x] W0 integration landed on `main` (fast-forward to `209df0f`; bench `cf25489`, docs `258e4eb`; CI green). Vitest 26 files / 177 tests, check 0/0, biome 76 warnings (no new), build OK, Playwright 12/12, test-API audit 0 markers.
- [x] W0 baseline perf captured: `DevLog/benchmarks/devlog-008/baseline-pixi-2026-12-05.md`, script `scripts/devlog-008/bench_viewer.mjs`
- [x] W1 geometry core: `feature/devlog-008-geometry`.
  - Golden paths match the Python exporter 60/60 (max bbox delta 0.0005 DBU); 543/543 manifest paths resolve.
  - Node retained memory, legacy vs store: Infinera 73.8 vs 5.4 MiB; tt02 51.9 vs 7.0 MiB; 1000 x 100 AREF 71.1 vs 0.013 MiB.
  - Parse: Infinera 187 vs 37 ms.
  - 40 B/vertex budget met on large layouts; sg13g2 51.2 and tt02 40.6 accepted (per-batch overhead, small absolute size).
- [x] W2 WebGL2 core: `feature/devlog-008-webgl` at `4e916d0`.
  - Tests: 27 unit, 24 browser.
  - No-gap check against the reference raster: 0 missing pixels over 19 crops (aliased and MSAA x4).
  - Harness first frame vs Pixi: Infinera 342 vs 1,988 ms; sg13g2 77 vs 3,572 ms; AREF 1000 x 100 128 ms vs Pixi `failed`. Harness heap 3-20 MB (not like-for-like; the app also keeps the document).
  - Zoom/pan p95 at the 60 Hz cap.
  - Open: fit traversal 6.4 ms on synthetic deep/tiny stress scenes; sg13g2 GPU p95 14.3 ms; two unexplained Infinera long frames; large flat cells not chunked.
- [x] W5 manifest exporter, golden paths, HF upload (PlayGround commit `3696d20`, not pushed; HF dataset commit `76d2680`). 489 components: exact 97, alias 339, geometry 50, none 3; 543 paths all resolve; 406 layout-only paths; 257 nets; 451 schematic items, 15 groups. Manifest 566,238 B.
- [x] W5 follow-up: hierarchy-node `layout` field on 16 nodes, re-uploaded (PlayGround `ec21ca2`, HF `0ffd53b`, 568,289 B)
- [x] W5 follow-up 2: hierarchy `color`/`desc` (15 subsystems), `items[].kind` (device 181, wire 176, label 85, frame 9), C1 escaping in Python with unit checks, no path changes. PlayGround `ae42081`; HF `34eb30f`; manifest 577,692 B, sha256 `bc9f33d4...59ec`.
- [x] W6 LVS core: commits `1d1fb93`, `e742b8b`, `b42a210` on `feature/devlog-008-lvs`.
  - Tests: 84 LVS tests, 255/255 suite. Two Playwright harness runs, on the mini fixture and the real Infinera manifest (489 components, 0 warnings, fetch to index in 33 ms).
  - Open for Wave 2: touch pan/zoom in the schematic, nested subsystem rows in the report, key-scope rules while LVS is open, and keeping LVS URL state out of collaboration sync.

### Wave 1
- [x] W1 wired: the worker geometry parser is the default (`VITE_PARSER=legacy` escape hatch). `gdsStore.geometry` is available. A new load aborts the previous one. Context cells are no longer top cells. Landed on the trunk.
  - Browser parse: Infinera 210 -> 86 ms; tt02 152 -> 66 ms.
  - Heap is unchanged: Pixi dominates it.
- [x] W2 wired behind `VITE_RENDERER` (default pixi until W8); landed on the trunk `72a790c`.
  - Playwright 35/35 in both modes, gl suite 27/27, vitest 324 passed.
  - App benchmark, Pixi -> WebGL2:

    | Layout | First frame ms | Heap after GC MB |
    |---|---|---|
    | Infinera | 1,988 -> 719 | 539 -> 36 |
    | sg13g2 | 3,572 -> 628 | 1,957 -> 18.5 |
    | tt02 | 2,979 -> 734 | 1,966 -> 37.5 |
    | AREF 1000 x 100 | 1,332 -> 607 | 382 -> 24 (`failed` -> complete) |

  - p95 frame about 18 ms, at the machine floor (blank page 18.6 ms).
  - Per-frame allocation 5.27 -> 0.10 MB.
  - Large flat cells are split into spatial chunks with float64 origins: exact at 3e7 DBU.
- [x] W3 minimap and overlays off pixi, landed on the trunk `c56f779`.
  - Canvas2D `OverlayLayer`, which implements the W2 `OverlayHost`. `MinimapSource` is identical to W2's.
  - Infinera: first frame about 1,930 -> 1,440 ms and heap about 640 -> 414 MB (second Pixi app removed).
  - Minimap area-weighted IoU vs a gdstk flatten: 0.772 -> 0.970.
  - Fixed: grid not redrawn after resize; iPad white box (the Pixi FPS text broke when the second Pixi app was present).
  - Gate: vitest 285 passed / 1 skipped, Playwright 35 passed / 1 skipped.
- [x] W4 side panel and FE simplification, landed on the trunk `3759fe3`.
  - Files and Examples tabs, a tab-registration API, a shared open path with collaboration sync, the Infinera example and its preview.
  - Removed Tailwind, PostCSS, pako, puppeteer and the pnpm runtime dependency: 37 -> 30 direct dependencies, 416 -> 314 locked packages.
  - Playwright 24/24.

### Wave 2
- [x] W6 LVS wired; Infinera example live. Landed on the trunk `c55ce95`.
  - LVS side-panel tab; split view (left: tree, schematic, breadcrumb, info; right: layout).
  - Activation via `lvsUrl`, `?lvs=`, file handler and drag-drop; top-cell check.
  - WebGL2 exact highlight; Pixi box-highlight fallback.
  - Connector lines removed (user decision).
  - Gate: vitest 437 passed, Playwright 37/37 in both modes (LVS spec about 10 s on WebGL2 vs 2.7-3.4 min on Pixi).
- [x] W7 picking by path and level, landed on the trunk `867a77c`.
  - Shared `pickDispatcher` and `highlightCompositor` (owners: hover, lvs, selection).
  - Hierarchy tab: lazy tree, AREF ranges, search.
  - Level selector Auto/0..n/Polygon; Alt/Ctrl+click goes up a level; Shift adds; repeated click cycles.
  - The LVS probe uses the dispatcher; with the LVS view open, one click gives one selection in both places.
  - Auto ranking never selects the die outline (15 x 15 grid test); pick 3.5 ms mean, 15 ms max on Infinera.
  - Picking spec 8/8 in both modes.
- [x] W10 KLayout `.lyp` loading, landed on the trunk `362e6cf`.
  - Names, groups, colors, patterns, `visible`/`valid`, wildcards, custom patterns.
  - Layer panel: names, sections, search, pattern picker, fill-mode selector, load and reset.
  - Load paths: `lypUrl`, `?lyp=`, Files tab, drag-drop.
  - Fixed a race where a fast `.lyp` load hid layers in the panel but not on the canvas.
  - Gate: 481 vitest; Playwright 49 passed in both modes.
- [x] W11 Infinera `.lyp` (PlayGround `ec30365`, not pushed; HF `6e39124`, 9,512 B, sha256 `865d9795...3994`).
  - 26 layers in 4 groups.
  - Hidden by default: 83/0 dummy fill, 84/0 fill keep-out, 85/0 window, 87/0 mark band, 88/0 test window, 90/0 net labels.
  - Validated in KLayout 0.30.5.
  - 7 `render.yaml` colors lightened to contrast ratio 3.0 on the dark canvas (to confirm with Wentao).
- [x] W12 footer info popover, landed on the trunk `a8ac04d`.
- [x] W9 fill patterns, landed on the trunk `567c79f` (fast-forward), plus `71fc2ef` (O shortcut text: "Cycle fill: solid, pattern, outline").
  - KLayout dither bitmaps I0..I46 (GPL-2.0-or-later, attributed), WebGL2 pattern array texture, frame pass, minimap patterns; fill modes solid/pattern/outline.
  - KLayout fidelity on Infinera with its `.lyp`: 96.5% of pixels match KLayout 0.30.5.
  - GPU cost: pattern mode 2.5-5x solid (Infinera fit 10.73 vs 2.24 ms median); app zoom/pan stays vsync bound.
  - Open, moved to W8: frame-pass cost and frame LOD, solid proxies in pattern mode, `transparent` has no effect, exact stipple offsets need the parser node index.
  - Trunk gate 2026-12-05 22:43 (`71fc2ef`): check, lint (76 warnings, baseline), vitest 541 passed, build OK; Playwright WebGL2 59 passed (33 s), Pixi 59 passed (6.9 min), gl config 33 passed (35 s).

### Wave 3
- [x] W13 header fold-up and help menu, `627814a`, merged `0ae51d2`. Header folds to a 30 px bar (`gdsjam_header_folded`); help sections: Side Panel, Selection and Hierarchy, Layers and Fill Styles, LVS View, URL Parameters; every shortcut checked against its registration.
- [x] W14 dockable layer panel, `17d4c22` + `18f9f47`, merged `1eb731d`, `76ff313`. Dock button and edge snap; docked column 300 px, viewer shrinks; collapsed while docked = 32 px rail like the left side-panel rail (user request); floating panels follow the column edge; desktop >= 1024 px only.
- [x] W15 LVS resizable Hierarchy/Report column, `e9bfd17`, merged `5687e6a`. Splitter in side-by-side and stacked layouts; persisted; fixed schematic zoom drift on resize and narrow-report overflow.
- [x] README brought up to date (features, stack, URL parameters, architecture, acknowledgments)
- [x] web-v0.3.3 released from `c4bcbd3` (W13, W14, W15, W8a, README); deploy run 47623100925 succeeded.
- [x] W8a Pixi removal, `d704aa5`, merged `e32868a` (plus `35f99a0` e2e helper fix). pixi.js, rbush and `VITE_RENDERER` gone; vitest 541 -> 492 (Pixi-only tests); lint 76 -> 72 warnings.
- [ ] W8 default WebGL2, pixi removed, regression checklist green
- [ ] Fresh-context audit 1 and fixes
- [ ] Fresh-context audit 2 and fixes
- [ ] Merged to `main` (SHA: )

## Decision log

### 2026-12-05
- Recon: only the correctness foundation (PR #81) is on `main`. Scene index, top-cell UI, Playwright, parser diagnostics, overview prototype and reference raster live on `feature/devlog-007-integration` (13 ahead, 11 behind; conflicts in parser, renderer, types).
- Recon: the Infinera GDS keeps its full hierarchy, and instance names are SREF properties. gdsjam currently ignores PROPVALUE, and `CellInstance` has no name field. 420 of the 489 registry components (86%) map to instance paths via an alias table; the gaps are mostly internal waveguides (48), pads (15), ports and terminations.
- Recon: the blog schematic is generated in code (`schematic.js`, role templates, wires computed by BFS over waveguide components). There are 329 optical connections and no electrical nets in the registry. The GDS has 289 NET_LABEL texts.
- Decisions 1-4 answered by Wentao. Orchestrator decisions 5-9 recorded.
- W0: integration landed. In both the merged parser and the new store, keep these rules: PATH width and pathtype reset per element; absolute-width PATH and pathtype outside 0..2 recorded as unsupported; TEXT bounds composed through the hierarchy transform; bounds cache valid only for acyclic hierarchies. Absolute STRANS is still inconsistent: `LayoutSceneIndex.referenceBounds` and `CompleteOverview` do not compose it, while the parser and GDSRenderer do via `composeGDSHierarchyTransform`. New code reuses those semantics.
- Pixi baseline headline (Chromium, M4 Pro, DPR 2):
  - sg13g2 (0.87 MB, 10,164 polygons) holds 1.96 GB of JS heap after GC; tt02-riscv 1.97 GB.
  - The 1000 x 100 AREF ends `failed`, with a memory-limit page error after the pan.
  - Only sg13g2 is complete at fit.
  - Infinera: 202 ms parse, 1,988 ms to first frame, 539 MB heap, partial-depth.
- W5: the instance name is PROPATTR 0 on SREF (795 named; no AREF names; no duplicate sibling names). Ordinals follow file record order (raw reader is the source of truth; KLayout agrees). Ignore the `$$$CONTEXT_INFO$$$` top structure. AREF `[col,row]` follows GDS COLROW. Non-orthogonal rotations exist, so the golden diff tolerance is 2 DBU.
- W5 judgment call: TM modulator parts mapped with the die-label I/Q swap (88 of 92 confirmed by overlap; 4 are guesses). The UI shows match type and note for every component.
- Open item for Wentao: the HF dataset `jwt625/gdsii` card says `license: mit`; the Infinera files carry the note "derived reconstruction, educational use" only in the gdsjam example metadata.
- Trunk `feature/devlog-008-integration` created from `main`; W3/W4 started.
- W6 schema questions resolved as amendments to C1 and C4 (root `/`, percent-escaping, bbox order, mirror nodes allowed, optional hierarchy color/desc, item kind, block-plus-outside-members highlight).
- W1 decision: `$$$CONTEXT_INFO$$$` (KLayout/kfactory metadata) is never a top cell unless it is the only candidate. This fixes Infinera opening as a multi-top design. Document bounds now cover the design only.
- W1: polygon ids are deterministic (`c<cellId>:p<ordinal>`), no longer UUIDs.
- User decision: the LVS view shows no dashed cross-pane connector lines between schematic and layout. Highlighting alone is enough. The connector code and the "Links" toggle are removed, and the C4 `items[].kind` field is kept but no longer needed for connectors.
- W2 deviations accepted:
  - Proxies are convex quads, not boxes (skewed lattices).
  - Outline width 1 CSS px vs Pixi 2 px (configurable).
  - `pickAll` added.
  - Proxy/polygon/occurrence hit kinds.
  - The only possible gap: a truncated frame for AREF enumerations above 1e6 elements of absolute-STRANS cells after 12 cap retries, flagged in telemetry.
- Open performance decision: sg13g2 GPU fit time is 9.7 ms in the app. The cause is translucent fill overdraw (about 30 fragments per pixel from 75 library cells stacked at the origin, MSAA x4, DPR 2). Two options, both changing the image: a per-layer stencil (each pixel blended once per layer, so same-layer overlaps stop darkening) or MSAA off at DPR >= 2. Default: no change.
- 2026-12-05: at the user's request the trunk defaults to the WebGL2 renderer (`ab95d6e`). `VITE_RENDERER=pixi` is a temporary fallback until W8 removes Pixi. Gate: Playwright 35/35 in both modes (15.7 s vs 1.3 min).
- 2026-12-05, deploy at the user's request (an exception to decision 9; see below).
  - Trunk merged to `main` at `37f9d98` (CI green).
  - Release `web-v0.3.0` failed in the deploy build: `tests/gl/traversal.test.ts` "proxies many tiny cells" exceeded the 5 s Vitest default on the runner (2.7 s locally).
  - Explicit 60 s timeouts added to the three heavy gl correctness tests (`7b271bb`, `72d81e0`).
  - Released `web-v0.3.1` and deployed to gdsjam.com. `version.json` reports v0.3.1 at commit `72d81e0`.
  - Live headless smoke on the Infinera example via `?url=` + `?lvs=`: no console errors, LVS view 486/489 matched, 329/329 connections.
  - The `web-v0.3.0` notes are marked "not deployed".
  - Rollback: re-run the deploy workflow on `web-v0.2.0`.
  - Decision 9 updated: `main` and gdsjam.com now carry DevLog-008 work. Subsequent landings go trunk -> `main` -> `web-v0.3.x` releases, each with the user's go-ahead.
- 2026-12-05, user request: the repo is licensed GPL-3.0-only (`7a0c717`). Added the LICENSE (GitHub's GPL-3.0 text), `package.json` and `Cargo.toml` license fields, and changed the README badge and section from MIT to GPL-3.0-only.
  - Variant chosen to match `lithium-niobate`.
  - The README previously stated MIT with no LICENSE file. 4 commits are by an outside contributor (Quentin Wach) made under that MIT statement; MIT code may be included in a GPL work.
  - This lifts the C5 restriction: KLayout dither bitmaps may be reused if KLayout's license is compatible, with attribution (W9 checks).
- Deferred to W8, from the LVS review:
  - Infinera shows "Layout is partially rendered" for a degenerate BOUNDARY (fewer than 3 unique points). Degenerate geometry that draws nothing must be informational, not a partial-render warning (requirement c).
  - Auto-collapse the side panel to its tab rail when the LVS split view opens; the layout pane is only about 480 px at 1280 wide.
  - Collapse or dock floating panels (layers, minimap, banner) when the viewer is narrower than about 600 px.
  - The viewer resets to the whole die after the split view closes, instead of keeping the last fly-to view.
  - Export `exampleFileName()` from exampleLoader (LVS activation duplicates it).
  - A W6 `git stash pop` mistake briefly applied the user's pre-existing stash `stash@{0}` ("WIP on main: 95958cc") in the LVS worktree. It was restored from HEAD; the stash is intact (verified). Rule for all agents: never use `git stash`, because stashes are shared across worktrees.
- Deferred to W8:
  - `expandArrays: false` in `geometryParse` when webgl is active (the expanded legacy document is most of the remaining heap).
  - Exact per-tile origins for store cells wider than 2^24 DBU.
  - Layer color edits not reaching the WebGL2 view and minimap.
  - PerformancePanel total vs visible polygon semantics.
  - Tauri fs scope for the desktop Files tab: prefer dialog-granted scope over a blanket `$HOME/**`.
  - The participant list overlaps the side-panel tab strip.
  - `VITE_PARSER`/`VITE_RENDERER` are not declared in `vite-env.d.ts`.
  - Start-up console errors are not asserted in e2e.
  - Infinera e2e takes 23 s (desktop) and 66 s (iPad) to reach render idle under Pixi, the number to beat.
- 2026-12-05, user request: removed the 15 branches already in `main`, on origin and locally, and their 14 worktrees, after checking that each was clean, pushed and matched origin.
  - DevLog-007 sub-branches were not ancestors of `main` (rebased), but `git cherry` matched every commit; `473da91` adds the same lines as `9483ec1` in `main`.
  - Untracked evidence (183 MB) moved from the worktrees into the main checkout's `artifacts/devlog-008/` (no collisions); the W6 LVS test cache is in `artifacts/devlog-008/w6-lvs-test-cache/`.
  - Deleted tips (restore with `git branch <name> <sha>`): devlog-007 correctness-foundation `244a041`, integration `209df0f`, overview-prototype `111f218`, parser-diagnostics `0452f45`, parser-e2e `1ceec99`, playwright `c7b8b1b`, reference-raster `126c976`, scene-benchmarks `c1930b0`, scene-index `98ad6c6`, top-cell-ui `da966d6`; devlog-008 geometry `93416b9`, webgl `26cf24d`, overlays `4ac8835`, sidepanel `f7d4675`, lvs `8373631`.
  - Remaining: trunk, picking, layerprops, footer, patterns (in the trunk, not yet in `main`).
- 2026-12-05, gate time: the Pixi Playwright run takes 6.9 min against 33 s for WebGL2 (Infinera specs 1-6 min each on Pixi). Production has been WebGL2 since `web-v0.3.1`; proposed to gate on WebGL2 only and drop Pixi in W8 (awaiting Wentao).
- 2026-12-05, user request: released `web-v0.3.2` (trunk `57ec466` fast-forwarded to `main`; deploy run 47620342310 succeeded; production smoke: v0.3.2 at `57ec466`, Infinera example with its `.lyp`, 26 layers, O cycles fill, LVS 486/489 and 329/329, no console errors).
- 2026-12-05, user decision: deprecate Pixi now that WebGL2 is tested; gates run WebGL2 only from now on (no `VITE_RENDERER=pixi` pass). W8a removes Pixi on `feature/devlog-008-final`.
- 2026-12-05, user request: README update; UI: header fold-up button, help menu update, layer panel dockable to the right edge, resizable Hierarchy/Report column in the LVS view. Commit, merge and release independent of the Pixi removal (planned `web-v0.3.3`).
  - "Top banner" read as the app header (logo, Upload File, Create Session, loaded file line; about 210 CSS px at 1440 x 900). The partial-render notice already folds.
  - W13, W14, W15 run in parallel from `main` `57ec466` with disjoint files; HelpModal lines for W14/W15 features are specified by the orchestrator. W8a told not to edit README and to keep App/ViewerCanvas changes minimal.
- 2026-12-05, trunk gate after merging W15, W8a, W14 (+ rail follow-up), W13 at `0ae51d2` (WebGL2 only): check 0 errors, lint 72 warnings, vitest 515 passed, build OK, Playwright 69 passed, gl config 33 passed; about 2.5 min end to end.
  - Merge fixes: the W15 LVS e2e helper still queried the removed `getRendererKind` (dropped); Minimap import conflict between W8a and W14 (kept the dock follower, dropped the unused document minimap source).
  - W8a included in `web-v0.3.3` because it finished before the UI work; nothing waited on it.
- 2026-12-05, `web-v0.3.3` released (`c4bcbd3`, deploy run 47623100925). Production smoke (1440 x 900, DPR 2): version v0.3.3; header fold grows the canvas 734 -> 831 CSS px; docking the layer panel narrows it 1127 -> 827 px (300 px column); LVS view 486/489 matched; no console errors.
- 2026-12-05, cleanup after `web-v0.3.3` (same procedure as the earlier cleanup): removed 8 branches merged into `main`, on origin and locally, with their worktrees; untracked evidence moved into the main checkout's `artifacts/devlog-008/` (now 436 MB). Deleted tips: picking `0891b0c`, layerprops `7a4c17f`, footer `2acb713`, patterns `567c79f`, header-help `627814a`, layer-dock `18f9f47`, lvs-resize `e9bfd17`, final `d704aa5`. Remaining: `main` and the trunk (kept for the rest of W8).
- 2026-12-05, user decisions after `web-v0.3.3`:
  - The 7 lightened Infinera `render.yaml` colors are accepted (W11 item closed).
  - The layout pane width with the LVS view open and the layer panel docked (about 580 px at 1440) is fine (closed).
  - The "Layout is partially rendered" notice on Infinera is a bug, not a W8 deferral: trigger is `binaryReader.finishShapeElement` dropping a BOUNDARY with fewer than 3 unique points and reporting it as malformed, which `buildRenderDiagnostics` turns into `partial-malformed`. A zero-area polygon draws nothing, so nothing is missing. W16 fixes it (informational count, no banner) and removes the Pixi-era budget/depth statuses.
  - Fix the e2e timeouts (W16), make the minimap dockable to the bottom right (W17), make the menu button draggable (W18). Release only on the user's go-ahead.
- 2026-12-05, user report: clicking some hierarchy elements (e.g. the terminator) freezes the page, sometimes after a delay. W19 debugs it; the user asked for it as the next bugfix and deployment (deploy authorized for this fix). W18 (movable menu button) merged on the trunk `af52c88`. Added to W17 scope: the docked layer column gets the same resize splitter as the other docked panes, and the corner-docked minimap a resize grip (user: UI elements must be consistent).
- 2026-12-06, merged on the trunk: W16 (`822459a`, plus `bb7f2ea` menu spec timeouts), W17 (`27fcdd5`). Trunk gate at `bb7f2ea`: vitest 539, Playwright 75, gl 33, lint 72.
- 2026-12-06, user decisions:
  - A docked layer column squeezed below its minimum folds to its rail (automatic collapse, undone only if automatic).
  - Layer panel and minimap are docked by default (no saved state, window >= 1024 px).
  - Help and README lines concise.
  - Remove the bright edge bar on active rail icons (left rail and the docked layer rail); show active state by a stronger background only. Rule for the project: no accent edge bars on icon rails or buttons.
  - LVS: no open/close view button; selecting the LVS tab shows the view; summary info moves to hover details; merge the tab and the view (W21).
  - Bug: LVS deep links (`lvssel`, `lvssvb`) open the main page in a new tab because the URL has no layout/manifest source (W21).
- 2026-12-06, W22 merged on the trunk by fast-forward (`13c89f8`): the 3 desktop e2e failures after the W20/W21 merges are fixed (layer-dock viewer width, LVS scale test, performance panel placement at 1280 x 720). Screenshots reviewed at 1440 x 900, 1280 x 720 and 1100 x 1000.
- 2026-12-06, W19 root cause (DevLog-008-17): Svelte 5.43.10 keyed `{#each}` bug (sveltejs/svelte#17184, fixed upstream from 5.43.12 with follow-ups to 5.48.5). Scrolling the virtualized LVS tree down and back up links the row effects into a closed ring and `#traverse_effect_tree` never ends; the hang starts at the next update (scroll step, click or hover), hence "delayed". Terminator rows are only where the scrolling leads. Fix: Svelte 5.60.2. Unit and e2e regression tests fail on 5.43.10 and pass on 5.60.2. Merged on the trunk `c42b05d`; the freeze spec's removed open-view click dropped.
- 2026-12-06, trunk `02553cd`: removed the remaining edge-bar accents (LVS tree keyboard focus now a full 1 px outline shown only on keyboard focus; LVS report verification notes and code console errors use fills), and cleared the 4 new Svelte 5.60 check warnings (`untrack` initial values in two dialogs, `role="group"` on two hover containers). Gate (WebGL2): check 0 errors 0 warnings, lint 72, vitest 587, build OK, Playwright 101 passed, gl 33 passed.
- 2026-12-06, local production-build smoke on the trunk (1440 x 900 and 1280 x 720, DPR 2, real GPU): the W19 scroll pattern answers in 0-4 ms (the same script crashed the browser on the pre-fix trunk); terminator rows click without blocking; no partial-render banner; no open-view button; LVS 486/489; rail active state is a background fill (no border, no pseudo-element); the user's old link and the `example=` link both restore the pinned selection.
- 2026-12-06, fresh-context audit of `d9a48cd..02553cd`: no blockers; 2 should-fix (example links carrying `lvs`/`lyp`; an old LVS link replacing a file opened during its manifest check) and 6 nits. All 8 go to W23 before `web-v0.3.4` (no known issues shipped for small clear bugs).
- 2026-12-06, W23 merged on the trunk (`d1adcde`): all 8 audit findings fixed, none skipped (DevLog-008-21). Trunk gate (WebGL2): check 0 errors 0 warnings, lint 72, vitest 596, build OK, Playwright 101 passed, gl 33 passed.
- 2026-12-06, release: `web-v0.3.4` was tagged at `d1adcde` but never deployed. The deploy workflow's unit-test step timed out on the new LvsTree virtual-scroll test (5.0-6.0 s on the CI runner, 1.2-2.1 s locally, against the 5 s vitest default). Release tags are protected by a repository rule, so the tag could not be moved; the `web-v0.3.4` release notes now say it was not deployed and is superseded. `fccdea6` gives that test a 30 s timeout (a regression hangs it outright, so the test still catches it).
- 2026-12-06, `web-v0.3.5` released (`fccdea6`, deploy run 47639259037). Production smoke (1440 x 900 and 1280 x 720, DPR 2, real GPU): version.json and footer v0.3.5 at `fccdea6`; Infinera example docked by default (layer column, minimap); LVS tab is the view (no open-view button), 486/489; no partial-render banner; rail active state is a background fill only; the freeze scroll pattern and 11 tree clicks (terminators included) answer in at most 4 ms; the user's original link (no source) and the `example=` link both open Infinera with `subcat:tx1_te|combiner` pinned and highlighted; no console errors.
- 2026-12-06, cleanup after `web-v0.3.5`: removed 8 merged branches on origin and locally with their worktrees (all tips reachable from `main`, no uncommitted tracked changes); evidence moved into the main checkout's `artifacts/devlog-008/` (now 617 MB); `cache` symlinks removed. Deleted tips: audit-fix `2f99612`, diagnostics `c7cfb46`, fab-drag `a4b370f`, freeze `7c84f1a`, int-fix `13c89f8`, lvs-merge `6c28bcf`, minimap-dock `8a75603`, panel-fit `e7448dd`. Remaining: `main` and the trunk.
- 2026-12-06, open after `web-v0.3.5`:
  - Awaiting Wentao: collinear (zero-area) polygons are drawn as nothing; draw them as hairlines instead? NODE/TEXTNODE records: banner or informational note?
  - Accepted residuals: at 1280 x 720 the performance panel overlaps the docked layer column by about 11 px when there is no free spot; at a 240 px viewer the coordinate readout sits under the corner minimap; at phone width (390 px) the floating minimap overlaps the LVS pane by about 7 px and the LVS pane is fixed at its maximum width; an LVS view already open when a collaboration session starts keeps writing LVS URL state until reopened.
  - Optional: key the Hierarchy tab's virtual list again (the unkeyed list was a workaround for the same Svelte bug).
  - Remaining W8 cleanup (`expandArrays:false`, per-tile origins, layer color edits reaching WebGL2).
- 2026-12-06, user request: the docked minimap minimizes to an icon near the bottom of the right icon rail, like the layer column's rail, instead of collapsing to a bar on the bottom edge. User decision: the right rail appears only when a docked panel is minimized (expanded column + minimized minimap: a rail at the far right with the Layers icon active at top and the minimap icon at bottom). Floating minimap unchanged. W24 implements it from `main` `282a49c`.
- 2026-12-06, CI on `main` failed from `d1adcde` on (lint-and-typecheck): the workflow ran `svelte-check --tsconfig ./tsconfig.json`, the references-only root config, whose defaults ignore package `exports` and check lib files; Svelte 5.60.2's types import `esrap/languages/ts`, which resolves only through `exports`. CI now runs `pnpm check` (app, node and e2e configs, same as the gate); CI green at `8c3766c`. Deploys were unaffected (no type-check step).
- 2026-12-06, W24 merged on the trunk (`b8549a3`, DevLog-008-22): shared right rail (`RightRail.svelte`, `rightRail.ts`), docked minimap minimizes to its bottom icon, saved `collapsed` docked minimaps migrate to minimized. Plus a fix for a long-standing keyboard bug W24 found: Enter/Space on a focused button or ARIA control was taken by the viewer's zoom/pan shortcuts (`activationKey.ts`). Trunk gate (WebGL2): check 0/0, lint 72, vitest 609, build OK, Playwright 108 passed, gl 33 passed. Not released (awaiting Wentao).
