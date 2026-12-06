# DevLog-008-09: Layer Properties (KLayout `.lyp`), Layer Style Model and Layer Panel

**Date**: 2026-12-05
**Status**: In progress
**Branch / worktree**: `feature/devlog-008-layerprops` / `gdsjam-layerprops`, from trunk `96e1b47`
**Master plan**: [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md), contract C5 (binding)
**Depends on**: W9 (`feature/devlog-008-patterns`, DevLog-008-08): pattern registry `src/lib/layers/patterns.ts` and the renderer style API. Used behind capability checks.
**Related**: W11 creates and uploads the Infinera `.lyp` (`infinera_pic_layout_20261205.lyp` on the HF dataset).

## Request

Wentao: "Enable loading layer properties file so layers could show display names as well as hiding some layers by default. Create such layer properties file for the infinera PIC and upload it and load it by default." W11 makes the file; this workstream loads it.

## Scope

- `src/lib/layers/lyp.ts`: KLayout `.lyp` parser (DOMParser XML, hand-written validation, no new dependency).
- `src/lib/layers/lypApply.ts`: resolve parsed entries against the loaded layer keys (wildcards, groups, unused entries).
- `src/lib/layers/layerVisibility.ts`: one visibility path for panel toggles, `.lyp` defaults and reset (gdsStore, layerStore, `layer-visibility-changed`, LayerSync broadcast).
- `src/lib/layers/styleAdapter.ts`: thin adapter to W9 (renderer `setLayerStyles` / `setFillMode`, registry `renderPatternPreview` / `registerCustomPattern`), each behind a capability check.
- `src/lib/layers/lypSession.ts`, `src/lib/layers/lypIntegration.ts`: load paths (example `lypUrl`, `?lyp=`, Files tab handler, drag-drop), ordering and cancellation, errors to the existing toast.
- `src/stores/layerStore.ts`: per-key style model, fill mode, applied-file summary, reset. Existing API and fields kept.
- `src/components/ui/LayerPanel.svelte`: display names, groups, search, pattern picker, fill-mode selector, load and reset actions, tooltips.
- `src/lib/examples/**`: `lypUrl` on `Example`, Infinera entry.
- Tests: `tests/layers/lyp*`, `e2e/layers/**`.

ViewerCanvas: one line (pass `renderer` to `LayerPanel`). Everything else lives in owned files.

## Design

### `.lyp` format (as written by KLayout 0.30.5)

Checked against a file saved by KLayout itself (`tests/layers/lyp-fixtures/klayout_saved.lyp`, generator `generate_klayout_lyp.py` next to it):

- Root `<layer-properties>` with `<properties>` entries; groups are entries that hold `<group-members>` children (same fields, nested to any depth). A tabbed file has root `<layer-properties-tabs>` with one `<layer-properties>` per tab.
- Per entry: `frame-color`, `fill-color` (`#rrggbb`, empty = auto), `frame-brightness`, `fill-brightness`, `dither-pattern` (`I<n>` built-in, `C<n>` custom, empty = auto), `line-style`, `valid`, `visible`, `transparent`, `width` (empty = default), `marked`, `xfill`, `animation`, `expanded`, `name`, `source`.
- `<custom-dither-pattern>` holds `<pattern>` with `<line>` rows of `*` (set) and `.` (clear), `<order>` and `<name>`. `C<n>` refers to the pattern with `order = n + 1` (KLayout writes order 1 for `C0`). Rows are written top row first; bit 0 is the leftmost character.
- `source`: `L/D@cv` where `@1` is the first (only) layout; KLayout writes `*/*@*` on group nodes.

### Parser output

```
parseLyp(text, { maxBytes }) -> LypDocument {
  entries: LypEntry[]           // leaf entries, file order, groups flattened
  customPatterns: LypCustomPattern[]  // id "C<n>", name, rows (strings of * and .), width, height
  diagnostics: { unknownFields: Record<tag, count>, unknownCount, ignoredFields: Record<tag, count>, warnings: LypIssue[], extraTabs }
}
LypEntry { index, line, source: { raw, layer|null(*), datatype|null(*), cellView: number|"*"|null, supported, reason? },
           name, fillColor, frameColor, pattern, visible, valid, transparent, width, group (path "A / B") }
```

- Fatal (throws `LypParseError` with line when known): over the size cap (2 MiB), not XML, wrong root, more than 20,000 entries.
- Warnings (located by line, entry kept): bad color, bad boolean, bad width, bad pattern id, unknown custom pattern, unsupported source form, malformed custom pattern rows (over 32 x 32, characters other than `*`/`.`, ragged rows).
- Known but unused fields (`frame-brightness`, `fill-brightness`, `line-style`, `marked`, `xfill`, `animation`, `expanded`) are counted as ignored; anything else is counted as unknown.
- Line numbers: DOM nodes carry no positions, so the parser scans the raw text for `<properties` / `<group-members` / `<custom-dither-pattern` opening tags in document order and pairs them with the DOM elements.
- Group nodes: their name forms the group path; their own `visible=false` or `valid=false` hides all members; unset member colors and pattern inherit from the group (KLayout's flattened view).

### Source forms

| Form | Handling |
|---|---|
| `L/D`, `L/D@1`, `L/D@*` | exact key `L:D` |
| `*/D`, `L/*`, `*/*` (with or without `@1`, `@*`) | wildcard, resolved against loaded layers |
| `@2` and higher | refers to another layout: listed as not in layout |
| `name L/D@1` (leading layer name) | layer name ignored, `L/D` used |
| name only, ranges `1-5/0`, transforms `(r90)`, hierarchy levels `#1..2`, cell filters `{...}` | unsupported: listed with the reason |

### Resolution (`lypApply.ts`)

- An exact entry wins over a wildcard; `L/*` and `*/D` (one wildcard) win over `*/*`; within a rank the first entry in the file wins, later competitors counted as overlapping.
- A wildcard entry contributes colors, pattern, visibility and group to every layer it covers, but its name only when it covers exactly one loaded layer (so "Datatype 7" is not stamped on ten layers).
- Layers that no entry covers keep their auto style. Entries that cover no loaded layer are listed as "not in layout".
- Visibility = `visible && valid` (and every enclosing group visible and valid).
- Frame color falls back to the fill color, fill color falls back to the auto color.

### Store (`layerStore`)

- Existing fields unchanged: `visibility`, `colors` (kept equal to each layer's fill color, for the minimap and other readers), `syncEnabled`, `updateVersion`.
- New: `styles: Record<key, LayerStyle>` with `{ name, fillColor, frameColor, pattern, group, transparent, frameWidthPx, fromFile }`, `fillMode: "solid" | "pattern" | "outline"`, `properties: AppliedLayerProperties | null` (source label, counts, not-in-layout list, warnings, unknown-field count, custom patterns).
- Visible state stays in `visibility`; `layerStyleOf(state, key)` returns the style plus `visible`.
- `setLayers(layers)` with the same `Map` object (top-cell change) keeps the styles; a new map resets them to auto.
- Names, colors, patterns and fill mode are local view state, not synced (C5 decision). Visibility from a `.lyp` goes through the shared visibility path, so a broadcasting host shares it.

### Load paths and ordering (`lypSession.ts`)

- Every new layout cancels any in-flight `.lyp` load (token + `AbortController`) and clears the applied-file summary.
- First layout after start-up: `?lyp=<url>` if given (absolute http(s) or same-origin path), else the example's `lypUrl` (example found as LVS does: the loading example id, else the file name).
- `.lyp` file from the Files tab (`registerFileHandler`), the panel's "Load layer properties..." picker, or a drop onto the viewer: applies to the current layout; with no layout, the toast says to open one first.
- The GDS always loads first; the `.lyp` applies after `layerStore` holds the document's layers (the session initialises the store for the document if the viewer has not yet).
- Errors (fetch, size cap, XML) go to the app's error toast; warnings show in the panel's summary tooltip.

### Renderer and registry adapter (`styleAdapter.ts`)

- `renderer.setLayerStyles(map)` and `renderer.setFillMode(mode)` when they are functions; otherwise solid/outline map to the existing `toggleFill()` / `isFillMode()`, and `pattern` is disabled in the selector with a tooltip.
- Registry via `import.meta.glob("./patterns.ts", { eager: true })`: present once W9 lands, empty before. `registerCustomPattern` for `C<n>` patterns, `renderPatternPreview` for the picker, `listBuiltins` for its choices.
- Styles are pushed again after each render (scene rebuild) and whenever the store changes.

### Panel

- Header: count, search box (name or `L/D`, also `L:D`), fill-mode selector, "Load..." and "Reset" actions.
- Rows: checkbox, swatch (fill color, pattern preview when available), display name (or `L/D` when unnamed) with `L/D` as secondary text, polygon count. Tooltip: name, `L/D`, group, fill/frame colors, pattern, source entry.
- Group sections from the file (collapsible headers with a group visibility toggle), then "Other layers" for layers no file entry covers, then "Not in layout" (dimmed, listed only).
- Per-layer pattern picker (popover grid of previews) when the registry is present.
- Dark, sharp corners, dense, monospace (existing look).

## TODO

- [x] Read C5, LayerSync, layer panel, examples, LVS activation; generate a KLayout-saved fixture
- [ ] Parser + fixtures + tests
- [ ] Resolution + tests
- [ ] Store model + tests
- [ ] Visibility path + style adapter
- [ ] Session, integration (example, `?lyp=`, Files tab, drag-drop) + tests
- [ ] Layer panel UI
- [ ] Example `lypUrl` (Infinera)
- [ ] Playwright spec (`e2e/layers/`), port 48201, no network
- [ ] Screenshots reviewed
- [ ] Gate: vitest, check, biome (76 baseline), build, Playwright full suite webgl + pixi
- [ ] Test with W9 merged locally (not committed)
- [ ] Handoff

## Progress

### 2026-12-05 21:30
- Worktree set up (`pnpm install`, cache symlink). W9 has no commits yet; adapter coded against C5 names with capability checks.
- KLayout fixture generated with klayout 0.30.5: confirms `C<n>` = order `n+1`, rows top-first, `@1` = first layout, empty tags = auto.

## Decisions

- Names, colors, patterns, fill mode: local only (C5). Visibility from a file: shared visibility path (broadcast when the host broadcasts).
- Wildcard names apply only when the wildcard covers exactly one loaded layer.
- Group invisibility hides members (KLayout behaviour).

## Cross-workstream requests

- (none yet)

## Handoff notes

- (pending)
