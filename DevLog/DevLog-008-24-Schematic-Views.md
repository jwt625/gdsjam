# DevLog-008-24: Schematic Views (Nested, Drill-Down Schematic in the LVS View)

| Field | Value |
|---|---|
| Date | 2026-12-10 |
| Status | Implemented, gate green, branch pushed, no PR (2026-12-10) |
| Branch / worktree | `feature/schematic-views` / `gdsjam-schematic-views`, from `main` `88b7a4f` |
| E2E port | 47411 (Playwright dev server) |
| Context | [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md) C4 (manifest), [DevLog-008-23](DevLog-008-23-Embed-LVS-State-and-API.md) (embed LVS state) |

## Request

The silicon AWG reconstruction (441 components) has one flat schematic of 616 x 8357 (aspect 1:13.6), which cannot be
read in the LVS pane. Requested: "high level show rows of AWG first, and click to further expand? Similar to simulink
blocks." The generator (photonics-atlas harness) emits nested views in a separate stream; this DevLog is the viewer side.

## Contract (C4 amendment "schematic views", additive)

Given by the coordinator; binding. Summary:

- `schematic.title` (optional root view title) and `schematic.views` (optional). The top-level `viewBox / groups / items`
  are the root view; each `views[]` entry `{ id, parent, title?, viewBox, groups, items }` is a nested view. `id` is a
  hierarchy node id, unique among views; `parent` is the view it opens from (`null` = root).
- Item kinds `block` and `port` join `device | wire | label | frame`.
  - `block`: `hier` (hierarchy node it stands for), `open` (view it opens; optional), `comps` (every component inside,
    recursively, so a component highlight lights the block).
  - `port`: boundary in / out port of a nested view; `comps` empty or the component on the other side; optional
    `label`; not selectable on its own.
- Home view of a component: the view holding its `device` item. `groups` bboxes are per view.
- Viewer: opens on the root; block hover = hover of its hierarchy node, click = select that node (as the tree),
  double-click or Enter opens its view; a view path (root > ... > current) with Up, each entry clickable; a selection
  from outside the pane moves the pane to its home view and zooms as before; a view the user navigated to is kept while
  the selection does not change; the current view joins the LVS URL state (read once in embeds, `lvssvb` then applies
  to that view).
- Validation: view ids unique and hierarchy nodes, parents exist and form a tree rooted at the root view, `open`
  targets exist, every view's fragments sanitized like the root's.

## Plan

1. Types (`types.ts`): `LvsSchematicView`, `LvsSchematic.title?` / `views?`, item kinds `block` / `port`, item fields
   `hier?`, `open?`, `label?`.
2. Validation (`validate.ts`): views validated with the root's item / group rules (locations `schematic.views[i]...`);
   errors for: views not an array, view id missing / duplicate / not a hierarchy node, unknown parent, parent cycle,
   `open` target that is not a view; warnings (consistent with other dangling references): block `hier` unknown
   (dropped), block without `hier`, `hier` / `open` on a non-block item (ignored), a block opening a view whose
   `parent` is another view.
3. Sanitize (`sanitize.ts`): every view's items, same rules, locations per view.
4. Index (`lvsIndex.ts`): `views` (root under `ROOT_VIEW = ""` plus nested), `viewPath`, `homeView(sel)`, per-view group
   bboxes; `itemsByComp` covers every view (info card "not drawn" check).
   Home view: component -> its device's view (else the nearest parent component's, else its subsystem's); hierarchy
   node -> the view holding its block (else the nearest ancestor's, else root); subsystem-category -> its node's;
   category -> none (stay).
5. URL state (`urlState.ts`): `lvsview=<view id>` (absent = root). `viewStateFromSearch` counts it, so embeds read it
   once like the rest.
6. `SchematicPane.svelte`: renders the current view; view path bar (Up + entries) only when the manifest has views;
   per-view pan and zoom (fit on first entry); blocks: hover / click / double-click / Enter; ports not hit-tested;
   `showView(id)`, `currentView()`; `data-view` attribute.
7. `LvsView.svelte`: block hover and click as hierarchy-node hover and select; a pinned-selection change from outside
   the pane switches to its home view before the zoom (under the Fly toggle, like the zoom); initial view from
   `lvsview` (else the pin's home view); URL writes include the view.
8. README embed section, help modal LVS list.
9. Tests: unit (validation, home-view index, selection-driven navigation in a mounted view, URL state), e2e on a small
   fixture (root + 2 nested views, `non_default_dbu.gds` with the manifest's top cell set to match), existing suite
   and the Infinera e2e for backward compatibility.
10. C4 amendment line in DevLog-008-00.

## Design (as built)

- `lvsIndex.views`: `Map<viewId, { id, parent, title, viewBox, groups, items, groupBBox }>`, root under `ROOT_VIEW = ""`
  (nested ids are hierarchy ids, never empty). Root title: `schematic.title`, else `design.name`; nested title: the
  view's `title`, else its hierarchy node's name. `hasViews` is true only with nested views; without them `homeView`
  always answers the root and nothing in the pane changes.
- Home view (`index.homeView(sel)`): first `device` item (or an item without `kind`) holding the component, scanning
  the root first, then views in manifest order; else the first wire, label or frame item holding it (generated views
  draw waveguides as wires); ports and blocks never count. With the shown view passed in (`homeView(sel, current)`), a
  hierarchy node or subsystem category whose own view is the shown view or one of its ancestors keeps the shown view.
- `SchematicPane`: one view at a time. `enter(id)` saves the framed box of the view left, rebuilds the item DOM for the
  new view (sanitized node trees are cached per item) and restores its saved box, else fits it. Block hit targets are
  focusable (`tabindex=0`, `role=button`, `aria-label` = node name); keyboard focus (`:focus-visible`) hovers the node;
  Space pins the node like a click; Enter opens; double-click opens (elsewhere double-click still fits the view). Touch
  and pen: a double tap (two pointer-up taps on the same block within 350 ms and 10 px, `lib/lvs/doubleTap.ts`) opens
  it; a `dblclick` arriving within 1 s after a double-tap open is ignored. Mouse keeps using `dblclick`. After Up or a
  view-path click, focus moves to the LVS view root, so F, Esc and 1-3 stay with the view. Ports get no hit target. Block base
  color is the muted hierarchy color; lit color comes from the highlighted components in `comps`, as for devices.
  The view path bar replaces the "Schematic (functional, not to scale)" tag (moved to the bar's tooltip) only when the
  manifest has views; the current entry has a stronger fill, no edge bar. With the bar, the SVG stage starts below it
  (22 px) and fit, pan, zoom and pinch use the stage's own rectangle, so a fit never puts content under the bar;
  without views the stage is the whole pane as before.
- `LvsView`: block hover = hover `{ type: "hier" }` (tooltip: node name, component count, "double-click to open");
  block click = pin the node with source `schematic` and no toggle (layout flies, the pane does not jump; a toggle
  would clear the pin on the first click of a double-click). In `setPin`, a changed selection from any source other
  than the pane calls `showView(homeView)` before `zoomTo`, under the Fly toggle like the zoom itself. Re-applying the
  same selection keeps the current view.
- URL: `lvsview` is written with the other parameters (absent at the root) and removed with them when the view closes.
  At mount: `lvsview` if the manifest has it (then `lvssvb` applies to it); else the root if `lvssvb` is given (older
  links); else the pinned selection's home view. An unknown `lvsview` falls back to the root and drops `lvssvb`.

## Progress

- 2026-12-10: plan written.
- 2026-12-10: implemented as planned (types, validation, sanitize, index, URL state, pane, view, README, help, C4
  amendment). Gate: `pnpm check` 0 errors; `pnpm test -- --run` 81 files, 659 passed, 1 skipped (the Infinera
  `realManifest` unit test ran, cache present); biome: no new warnings (72 before and after); `pnpm build` ok.
- Tests added:
  - `tests/lvs/schematicViews.test.ts` (16): fixture loads with no issues; errors for duplicate ids, ids that are not
    hierarchy nodes, unknown parents, parent cycles, a non-array `views`, bad nested view boxes, `open` targets that
    are not views; warnings for unknown block `hier`, unknown nested comps, `open` on a non-block, a block opening a view
    of another parent; nested fragments sanitized; view index, titles and paths (three levels); home views; per-view
    groups; flat manifest unchanged; `lvsview` decode / encode / embed read-once / link source cleanup; mounted view:
    outside selection moves to the home view, a navigated view is kept while the selection is unchanged, Enter opens,
    view path and Up, initial view from state and from the pinned selection, no view path without views.
  - `e2e/lvs/lvs-schematic-views.spec.ts` (desktop, about 3-5 s): `?url=&lvs=` with `non_default_dbu.gds` and
    `tests/fixtures/devlog-008/lvs-views.lvs.json` (root with 2 blocks, 2 nested views with ports); click a block pins
    `hier:row_a`, double-click opens `row_a` (URL `lvsview=row_a`), tree selection of B1 moves to `row_b`, Up returns
    to the root with the block lit and `lvsview` removed, Enter on a focused block opens it.
- Backward compatibility: all 12 desktop specs in `e2e/lvs/` pass (Infinera view, embed, deep links, tree freeze, the
  new spec), with the Infinera cache copied into this worktree's git-ignored `artifacts/devlog-008/cache/`. A first run
  had one failure in `lvs-tree-freeze` (6 of 15 terminator rows clicked) while the working tree was briefly stashed
  for a lint baseline; the rerun without touching the tree passed 12/12.
- 2026-12-10: real data, AWG manifest with views (stream H, `murakowski2024-si-awg_layout_20261210r2.lvs.json`; root
  with 16 blocks, 15 nested views: input star, rows 1-11, output star, PD bus, active devices). The branch loader
  reports 0 issues (no errors, no warnings). Found: 305 of 441 components (arm input and output routes, PD-bus
  waveguides) are drawn only as `wire` items with `comps`, so the device-only home rule sent them to the root. Fix:
  fall back to the view of a wire, label or frame item drawing the component (unit test added). After the fix every
  drawn component's home view is the view that draws it (rows 24-57, PD bus 51, stars, active); only the 4 logos
  resolve to the root. Browser check on a local dev server with the published GDS served under the `r2` name: root
  view, double-click on the row 5 block opens it (URL `lvsview=row05`), from the root a tree selection of the arm 41
  delay spiral moves the pane to row 9 and of PD waveguide 1 to the PD bus view; no console errors.
  Gate after the fix: `pnpm check` 0 errors, unit 81 files 660 passed 1 skipped, schematic-views e2e passed, build ok.
- 2026-12-10: fresh-context audit fixes (coordinator relay):
  1. Subsystem mode jump-out: inside row 5, a layout pick in Subsystem mode selects `hier:row05`, whose block lives in
     the root, so the pane jumped out. `homeView(sel, current)` now keeps the shown view for a hierarchy node (and a
     subsystem category) whose own view is the shown view or one of its ancestors; `LvsView` passes its current view.
  2. Focus loss on Up: Up at the root disables the focused button and focus fell to the page. Up and view-path clicks
     now focus the LVS view root. Space on a focused block pins it. No Escape navigation exists in the pane (Escape
     clears the selection in `LvsView` and keeps focus), so there was nothing to change for "Escape-out".
  3. Touch: double-tap detection from pointer events for touch and pen (one detector, `isDoubleTap`); mouse unchanged.
  4. Index swap: `initialViewBox` applies only when the view shown is `initialView` (an index swap shows the root
     fitted unless the initial view is the root, as before).
  5. Embed `lvsSelect` before mount vs a link's `lvsview`: the pending selection now drops the link's `lvsview` and
     its `lvssvb`, so the view opens at the selection's home. Without `lvsview` in the link, `lvssvb` stays as before.
  Tests: unit +6 (home view with the shown view, Subsystem-mode keep in a mounted view, Space and focus after Up,
  double-tap detector, initial box after an index swap via reactive props, `lvsSelect` vs link view in the embed
  bridge); e2e: iPad-project double-tap test (swallows `dblclick` in the capture phase, since Chromium's touch emulation
  fires it; with the detector disabled it fails, restored it passes). Gate: biome no new warnings (72), `pnpm check` 0,
  unit 81 files 666 passed 1 skipped, build ok, `e2e/lvs/` desktop 12 passed 1 skipped (the touch test), new spec on
  iPad passed.
- 2026-12-10: real-AWG re-run on the regenerated r2 manifest (sha256 `c17fa613...`, 598,940 B; no in-view titles, no
  `<title>` in block hit fragments) at 1600x900 and at 1140x812 (the iframe size of the atlas Chips page at a
  1600x900 window), `sidepanel=1`. Validation: 0 issues. Found: at 1140x812 the LVS view stacks the tree above the
  schematic (pane 549x191) and the view path bar (absolute, 22 px) covered the top of the drawing at fit (first
  drawn element 14.7 px above the bar's bottom at the root, 6.2 px in row 5, 14.4 px in the PD bus view). Fix: the
  stage starts below the bar (see Design); e2e asserts the stage top is at the bar's bottom. After the fix, gap from
  the bar's bottom to the first drawn element at fit: 1600x900 root 106.6, row 5 104.0, PD bus 37.3 px; 1140x812 root
  3.2, row 5 13.6, PD bus 7.1 px. Label text boxes at fit (min / median px): 1600x900 root 8.0 / 8.2, row 5
  9.0 / 11.0; 1140x812 root 8.0 / 8.2, row 5 7.0 / 9.0. Block hover for 2 s: one LVS tooltip, no `title` attribute or
  `<title>` element on the hovered hit target or its ancestors (the 16 block draw fragments carry `<title>`, below the
  hit layer). Tree selection from the root: arm 41 delay spiral -> row 9, PD waveguide 1 -> PD bus. No console errors.
  Gate: `pnpm check` 0, unit 81 files 666 passed 1 skipped, build ok, `e2e/lvs/` desktop 12 passed 1 skipped, the
  views spec on iPad passed.
