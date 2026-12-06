# DevLog-008-05: Interactive LVS (Correspondence and Cross-Probing)

**Date**: 2026-12-05
**Status**: Wave 0 core in progress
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
- [ ] Types, loader, validation, tests
- [ ] Sanitizer and hostile-input tests
- [ ] Index, prefix resolution, selection, report, URL state, tests
- [ ] Mini fixture manifest and bbox JSON
- [ ] Components: view, toolbar, tree, schematic pane, breadcrumb, info card, report
- [ ] Mock probe, harness page, Playwright screenshots
- [ ] Real Infinera manifest exercised (if W5 output exists)
- [ ] svelte-check, biome, vitest, build green
- [ ] Handoff notes, schema issues, Wave 2 wiring needs

## Progress

### 2026-12-05 18:34
- Worktree clean at `84f14b5`; `pnpm install` done. Port 48161 free.
- W5 output `outputs/lvs/infinera_pic.lvs.json` does not exist yet; building against the mini fixture.
- `artifacts/` is not git-ignored in this branch, so a real-data cache goes to `tests/lvs/cache/` with its own `.gitignore`.

## Cross-workstream requests

(none yet)

## Handoff notes

(filled at the end)
