# DevLog-008-01: Geometry Store and Worker Parser (W1)

**Date**: 2026-12-05
**Status**: Wave 0 complete; Wave 1 wiring done on this branch (loader and store use the geometry store; renderer unchanged). Not landed: the orchestrator merges into the trunk.
**Branch / worktree**: `feature/devlog-008-geometry` / `gdsjam-geometry`, based on `feature/devlog-007-integration@84f14b5`, merged with `feature/devlog-008-integration@086757d` at 18:58
**Master plan**: [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md) (contracts C1 instance path, C2 geometry store)
**Inherited decisions**: [DevLog-007-02](DevLog-007-02-Execution-Decisions-and-Plan.md) 15-38 (integer DBU canonical, `metersPerDBU` physical truth, Y-up, deterministic source-ordinal identity, BOX/TEXT semantics, completeness diagnostics)

## Goal

Replace "one JS object per point, eager AREF expansion" with a typed-array, pre-triangulated, hierarchy-preserving `LayoutGeometry` (C2), read directly from the GDSII binary in a Web Worker. Provide C1 instance-path utilities and a compatibility adapter to the legacy `GDSDocument`, so W8 can switch the parser before the renderer.

Wave 0 adds new files only. `GDSParser.ts`, `PixiRenderer.ts`, `GDSRenderer.ts`, `ViewerCanvas.svelte` and `App.svelte` stay untouched; `package.json` gains one dependency (`earcut`).

## Design

### Files

| File | Role |
|---|---|
| `src/lib/geometry/types.ts` | `LayoutGeometry`, `CellGeometry`, `LayerBatch`, `ReferenceTable`, constants |
| `src/lib/geometry/binaryReader.ts` | `readGDSGeometry(buffer, options)`: DataView record loop, element state machine, per-cell finalize |
| `src/lib/geometry/triangulate.ts` | fan fast path for strictly convex rings, earcut otherwise, area check |
| `src/lib/geometry/growable.ts` | doubling typed-array builders |
| `src/lib/geometry/hierarchy.ts` | child resolution, unresolved/cycle diagnostics (legacy order), top cells, absolute-STRANS-aware affine composition, hierarchical bboxes |
| `src/lib/geometry/instancePath.ts` | C1 format/parse/resolve, lazy child enumeration, occurrence bbox |
| `src/lib/geometry/legacyAdapter.ts` | `toLegacyDocument(geometry)` |
| `src/lib/geometry/transfer.ts` | transferable buffer collection |
| `src/workers/gdsParse.worker.ts`, `src/workers/gdsParseClient.ts` | worker entry and client (progress, cancellation, transferables, main-thread fallback) |

### Reader

- One pass over records with `DataView`; big-endian integers read in place; XY coordinates go straight into a per-cell `Float64` scratch buffer (no per-point objects). PATH spines go through the existing tested `pathToPolygon` (transient point objects for PATH elements only).
- Record index counting identical to the legacy record list, so diagnostic `recordIndex` values match.
- Stops at ENDLIB (subsumes `trimTrailingPadding`). Structural corruption (record length < 4 or odd, first record not HEADER) throws like the legacy parser.
- Legacy-compatible element semantics, including LAYER/DATATYPE carry-over between elements, BOX datatype = BOXTYPE, TEXT layer key `layer:texttype`, BOUNDARY/BOX with fewer than three unique points dropped with a malformed diagnostic, PATH accepted when its outline has at least two points.
- Main parser rules (merged at 18:58): PATH width and pathtype reset per element; absolute (negative) WIDTH and PATHTYPE outside 0..2 are recorded as unsupported diagnostics (outline uses `|WIDTH|`; PATHTYPE 4 is drawn flush like the legacy parser); hierarchy bbox caching only for acyclic hierarchies.
- PROPATTR/PROPVALUE on SREF/AREF: attribute `0` is the instance name (finding below). Names are stored in a document string table.
- AREF: stored once with both lattice vectors, cols and rows. Never expanded.

### Per-cell finalize (at ENDSTR)

1. Local bbox = union of shape bboxes and TEXT origins (legacy cell-bbox semantics). Empty cell = `[+Inf, +Inf, -Inf, -Inf]`.
2. Origin = `(localBBox.minX, localBBox.minY)` as Float64.
3. Shapes grouped by dense `layerId`, source order preserved within a batch.
4. Per shape: closing duplicate vertex removed; Float32 positions relative to the origin; triangulation on Float64 origin-relative coordinates; triangle-area sum compared to the shoelace area; outline edges appended.

### Layout of `LayoutGeometry` (C2)

- `units`: `metersPerDBU`, `dbuInUserUnits`, `userUnitMeters`, `declared`.
- `layers[layerId] = {layer, datatype}` dense, first-occurrence order (same as the legacy layer map).
- `cellNames[cellId]`, `idByName`, `cells[cellId]`.
- `LayerBatch` per (cell, layer): `positions: Float32Array` (2/vertex, relative to cell origin), `triangles: Uint32Array` (batch-local vertex indices), `edges: Uint32Array` (pairs), `polygonVertexStart`/`polygonTriangleStart: Uint32Array` (length n+1, prefix offsets; triangle offsets count index entries), `polygonBBox: Float64Array(4n)` in absolute cell-local DBU, `polygonOrdinal: Uint32Array` (index among the cell's emitted shapes, equal to the legacy `cell.polygons` index), `polygonKind: Uint8Array` (0 BOUNDARY, 1 PATH, 2 BOX), `polygonFlags: Uint8Array` (issue bits).
- Edge invariant: polygon `i` owns edges `[vertexStart[i], vertexStart[i+1])`, one edge per vertex. Closed rings close back to their first vertex; open polylines (zero-width PATH) pad with one zero-length edge.
- `ReferenceTable` per cell (SoA): `child: Uint32Array` (`UNRESOLVED_CELL` sentinel), `affine: Float64Array(6n)` as `(a, b, c, d, tx, ty)` with `x' = a x + c y + tx`, `y' = b x + d y + ty`, `kind: Uint8Array` (0 SREF, 1 AREF), `cols`/`rows: Uint16Array`, `colVector`/`rowVector: Float64Array(2n)` per-element lattice steps in the parent frame, `nameIndex: Int32Array` (-1 = unnamed), `ordinal: Uint32Array`, `flags: Uint8Array` (mirror, absolute magnification, absolute angle), `rotation`/`magnification: Float64Array`.
- `localBBox`, `hierarchicalBBox: Float64Array(4)` per cell; `subtreeHasAbsoluteTransform` per cell.
- TEXT labels as a small per-cell object list (content, layerId, origin, transform, presentation, ordinal).
- All typed arrays are views into a few document-wide buffers, so the worker transfers a handful of `ArrayBuffer`s.

### Absolute STRANS semantics (decision)

GDS absolute magnification/angle mean the instance's world magnification/angle does not inherit from ancestors. Translation and lattice still transform with the parent. World linear part = `s_eff * Rot(theta_eff) * F^(m_parent xor m_ref)`, with `theta_eff = absAngle ? theta_ref : theta_parent + (m_parent ? -theta_ref : theta_ref)` and `s_eff = absMag ? mag_ref : s_parent * mag_ref`. Hierarchical bboxes are computed with each cell as the root (identity context): context-free memoized bboxes for subtrees without absolute flags, context traversal for subtrees with them. gdstk and KLayout do not implement absolute flags, so these tests use hand-derived expectations. Since the 18:58 merge the canonical implementation is `composeGDSHierarchyTransform` (`src/lib/layout/AffineTransform.ts`); `composeReferenceAffine` calls it whenever a reference carries an absolute flag, and a randomized test checks agreement.

### Instance paths (C1)

- Segment: unique sibling name, else `name@ordinal`; unnamed `@ordinal`. Array element suffix `[col,row]`.
- Level 0 (the top cell itself) formats as `/`; `""` also parses as level 0.
- C1 amendment (master plan `b609680`): instance names are percent-encoded in segments, `%` `/` `[` `]` `@` as `%25` `%2F` `%5B` `%5D` `%40`, decoded on parse (hex case-insensitive). Nothing else is escaped; an empty PROPVALUE counts as unnamed.
- Utilities: `formatInstancePath`, `parseInstancePath`, `resolveInstancePath -> {path (canonical), level, cellId, worldAffine, parentWorldAffine, steps, wholeArray}`, `childrenOf` (lazy generator, one entry per SREF/AREF), `arrayElementPaths` (lazy), `arrayElementAffine`, `occurrenceBBox`.

## TODO

- [x] Read master plan, DevLog-007-02, legacy parser, layout modules, types
- [x] Determine the instance-name PROPATTR key on the Infinera GDS
- [x] Add `earcut` dependency
- [x] Types, growable builders, triangulation
- [x] Binary reader with diagnostics parity
- [x] Hierarchy: resolution, unresolved/cycle diagnostics, top cells, absolute-aware bboxes
- [x] Instance-path utilities (plus C1 percent-encoding amendment)
- [x] Legacy adapter
- [x] Worker and client
- [x] Tests: legacy equivalence on all fixtures, triangle area, path round-trip, absolute STRANS, AREF O(1), paths, adapter, worker fallback
- [x] Golden paths file from the Infinera GDS; cross-check against the Python golden list and LVS manifest
- [x] Merge `feature/devlog-008-integration`, adopt main parser rules and `composeGDSHierarchyTransform`
- [x] Benchmark (Node) and headless Chromium worker smoke (Vite dev and build)
- [x] Wiring plan, handoff notes
- [x] Wave 1 wiring (reassigned to W1 by the orchestrator): loader, store, abort, `VITE_PARSER=legacy` escape hatch, context-cell top-cell decision, gate, viewer benchmark

## Progress

- 2026-12-05 18:40: Read contracts and legacy code. Plan written.
- 2026-12-05 18:58 (`add3607`): reader, triangulation, hierarchy, instance paths, adapter, worker and client, tests, golden file. Legacy equivalence passes on every committed fixture and the Infinera GDS.
- 2026-12-05 18:58 (`b6ad384`): merged `feature/devlog-008-integration` (DevLog-007 landed on main).
- 2026-12-05 19:00 (`b44a337`): aligned with the main parser rules (per-element PATH reset, unsupported PATH diagnostics, acyclic-only bbox cache, cycle bbox semantics) and switched absolute STRANS composition to `composeGDSHierarchyTransform`; 200 random chains agree with it.
- 2026-12-05 19:08 (`94362f9`): C1 percent-encoding with hostile-name round-trip tests; one shared empty reference table and unresolved-name map for leaf cells; benchmark script; golden file conventions mention the encoding (paths unchanged).
- 2026-12-05 19:10: benchmark, worker smoke, checks recorded below.
- 2026-12-05 19:12: orchestrator decisions: (1) drop context cells from top-cell detection in both parsers; (2) `.gitignore` cleanup accepted; (3) the 40 B/vertex overshoot on sg13g2/tt02 is accepted as small-file per-batch overhead, no repacking now. Wave 1 wiring assigned to W1.
- 2026-12-05 19:13: merged `feature/devlog-008-integration` (`d7f4471`, contract amendments `b609680`).
- 2026-12-05 19:14 (`b56f583`): context cells excluded from top-cell detection in `GDSParser` and `findTopCells` (shared predicate `src/lib/gds/contextCells.ts`).
- 2026-12-05 19:26: loader/store wiring, loader tests, Infinera e2e test, gate and viewer benchmark (Wave 1 section below).

## Findings

### Instance-name property key (C1)

Scanned every PROPATTR/PROPVALUE in the Infinera `outputs/layout.gds` (read in place, not copied):

- 795 SREFs in design cells carry exactly one property, PROPATTR `0`, whose PROPVALUE is the instance name (for example `spiral`, `lead`, `taper_iiiv`, `core`, `electrode`).
- No AREF carries a property. 5,497 AREFs exist, mostly `1 x N` (kfactory/KLayout writes regular instance arrays as AREFs).
- `$$$CONTEXT_INFO$$$` carries KLayout/kfactory META strings in PROPATTR `0..64` on its SREFs and in PROPATTR `0..143` on BOUNDARYs. These are not instance names and are ignored for naming.
- Source of the key: kfactory 2.1.0 (`kfactory/conf.py`, `class PROPID(IntEnum): NAME = 0, PURPOSE = 1`), used by gdsfactory 9.23.0 with KLayout 0.30.5 (versions confirmed in the layout project's venv and the file's META records).
- Decision: instance name = PROPVALUE of PROPATTR `0` on SREF/AREF outside `$$$`-prefixed context cells.

### Infinera hierarchy facts (TS store)

- 577 cells, 1,992 polygons, 8,527 references, 78,031 AREF elements stored as lattices (legacy expands them to 81,061 instances).
- 9,406 occurrences under `infinera_pic`, max level 6 (by level: 26, 340, 7,945, 774, 320, 1). No duplicate sibling names.
- Non-orthogonal rotations exist (263.02, 137.1155, 245 deg), so some occurrence bboxes are non-integer.
- Wave 0 legacy top-cell detection returned `[$$$CONTEXT_INFO$$$, infinera_pic]`: the context cell's own references are ignored, and nothing references it. Resolved by decision D-W1-1 below: both parsers now return `[infinera_pic]`.

### Python cross-check

`scripts/devlog-008/geometry-crosscheck-golden.mjs` against the layout project's `outputs/lvs/golden_paths.json` and `outputs/lvs/infinera_pic.lvs.json` (read in place, not committed):

- 60 / 60 golden paths resolve to the same cell, level and world bbox; max bbox delta 0.00047 DBU (tolerance 2 DBU).
- 543 / 543 `components[].layout.paths` resolve, and each formats back to the same canonical string.

## Decisions and deviations from C2

1. Closing vertex stripped: stored rings have no repeated closing vertex; the adapter re-adds it for closed rings, so `cell.polygons` stays identical to the legacy parser.
2. Empty bbox is `[+Inf, +Inf, -Inf, -Inf]` in the store (`isEmptyBBox`); the adapter maps it to zeros like the legacy parser.
3. `colVector`/`rowVector` are per-element lattice steps (GDS displacement / count), not the GDS displacement points. The adapter re-multiplies for the legacy `references`.
4. Hierarchical bboxes are nested: each child's hierarchical bbox is transformed into the parent (same as the Python exporter). Equivalent to the legacy flat traversal on every file tested; with non-orthogonal rotations a nested bbox can be slightly looser than a flat one.
5. TEXT origins are included in local and hierarchical bboxes (legacy parity). The Python exporter excludes them; none of the 60 golden paths changes.
6. Absolute WIDTH PATH: outline uses `|WIDTH|`, flagged unsupported (the parent-magnification exemption is not modeled). PATHTYPE 4: flush outline plus unsupported diagnostic, like the main parser.
7. Leaf cells share one empty `ReferenceTable` and one empty unresolved-name map (read-only).
8. Edge invariant: one edge per stored vertex; zero-width PATH polylines are flagged `POLY_FLAG_POLYLINE` and pad with one zero-length edge.
9. `float32-precision` issue when a cell's local extent exceeds 2^24 DBU (positions are origin-relative, so only very large single cells hit it; none in the corpus).
10. Degenerate shapes are kept and flagged (`ZERO_AREA`, `AREA_MISMATCH` for self-intersecting rings, `DUPLICATE_VERTEX`, `UNCLOSED`) and listed in `geometry.issues`, never silently dropped. BOUNDARY/BOX with fewer than three unique points remain dropped with a malformed diagnostic (legacy parity).
11. Instance names inside `$$$`/`CONTEXT_INFO` cells are not read as names.
12. Worker: one worker per parse, terminated on result, error or abort (abort = `terminate()`); progress throttled to one message per 50 ms. Vitest and other non-browser hosts fall back to the main thread.

## Evidence

- Tests (2026-12-05 19:07): full suite 31 files, 222 tests passed, with the opt-in `GDSJAM_INFINERA_GDS` and `GDSJAM_LOCAL_GDS` (Infinera, TLS08C) set. Geometry suite alone without opt-in files: 5 files, 40 passed, 1 skipped.
- `pnpm check`: 0 errors, 0 warnings. Biome on all W1 files: clean. `pnpm build`: passes (the worker is not yet imported by the app, so it is not in the app bundle).
- Legacy equivalence (adapter vs `parseGDSII`, all cells, polygons, texts, references, instances, diagnostics, bboxes): every committed fixture, synthetic coverage files, Infinera (577 cells), PIC_example, TLS08C (141,595 polygons, 80,152 PATHs).
- Benchmark: [geometry-2026-12-05.md](benchmarks/devlog-008/geometry-2026-12-05.md). Parse 1.8x to 5.1x faster than legacy on real layouts; parse output 5.6x to 13.7x smaller; the 1000 x 100 AREF stays 13.2 kB. 40 B/vertex all-in met on TLS08C (32.9), Infinera (37.6), pic-component-showcase (40.0); exceeded on tt02 (40.6) and sg13g2 (51.2) from per-batch object overhead.
- Worker smoke in headless Chromium (Playwright), raw output in `artifacts/devlog-008/2026-12-05-geometry-worker-smoke/`:

| Host | File | Worker ms | Main-thread ms | Input transferred | Polygons worker = main | Triangles match | Abort |
|---|---|---:|---:|---|---|---|---|
| Vite dev (port 48111) | Infinera | 83.4 | 77.4 | yes | 1,992 | yes | AbortError |
| Vite dev (port 48111) | TLS08C | 115.8 | 234.0 | yes | 141,595 | yes | AbortError |
| Vite build + preview | Infinera | 57.3 | 74.3 | yes | 1,992 | yes | AbortError |
| Vite build + preview | TLS08C | 95.9 | 233.7 | yes | 141,595 | yes | AbortError |

  The build emits the worker as its own chunk (`gdsParse.worker-*.js`, 32.4 kB). No console errors. Worker ms includes structured-clone transfer of the result.

## Cross-workstream requests

- W2 (renderer): compose instance transforms with `composeReferenceAffine` (absolute STRANS via `composeGDSHierarchyTransform`); use `subtreeHasAbsoluteTransform` to decide when a cell's instances cannot share a context-free transform. `colVector`/`rowVector` are per-element steps: element `(i, j)` offset = `i * colVector + j * rowVector` in the parent frame. Positions are relative to `cell.origin`, so the instance transform is `world * translate(origin)`.
- W5 (LVS): TEXT origins are inside the TS bboxes (Python excludes them); the golden file states this. Use the percent-encoded segment form for names with reserved characters.
- Orchestrator decisions (answered 2026-12-05):
  1. D-W1-1, top-cell detection: context cells (`isContextCellName`: name contains `CONTEXT_INFO` or starts with `$$$`) are never top cells, in both the legacy parser and the store. Fallback: if a library has no other unreferenced cell, the context cells stay top cells, so such a file still opens. Reason: the context cell made Infinera look multi-top and forced the selector.
  2. Root `.gitignore` already ignores `artifacts/devlog-008/`; the extra `artifacts/devlog-008/.gitignore` from this branch was removed (accepted).
  3. D-W1-2: the 40 B/vertex overshoot on sg13g2 (51.2) and tt02 (40.6) is accepted as small-file per-batch overhead (absolute MiB is small). Batches are not repacked now.
- W4 / package.json owner: `earcut ^3.2.4` added (ships its own types).
- Note for later (not scheduled, D-W1-2): packing per-cell batch tables into SoA arrays would remove the about 1 kB per-batch object overhead.

## Wiring plan (Wave 0 proposal; executed in Wave 1 below)

1. `src/lib/utils/gdsLoader.ts`: replace `parseGDSII(arrayBuffer, fileName, onProgress)` with `parseGeometry(arrayBuffer, {onProgress, signal})` from `src/workers/gdsParseClient.ts`, then `toLegacyDocument(geometry)` while the legacy renderer is in use. Build `FileStatistics` from `geometry.statistics` (cells, polygons, vertices, references, AREF elements, parse ms), per-layer counts from the batches (`polygonCount` per `layerId`), plus file name and size. Cancel the previous load's `AbortController` when a new file is opened. The DXF branch is unchanged.
2. `src/stores/gdsStore.ts`: `setDocument` also stores the `LayoutGeometry` (new field) next to the adapted `GDSDocument`. Statistics `totalInstances` comes from the adapter (`instances` count) until the renderer stops needing expanded AREFs.
3. Top cells: from `geometry.topCellIds` mapped through `cellNames`, after the orchestrator decision on context cells.
4. Diagnostics banner: `geometry.diagnostics` (identical to the legacy diagnostics, verified) plus a separate list for `geometry.issues` (degenerate shapes, malformed AREF, duplicate names, unknown records, Float32 precision).
5. Minimap, Python editor, `LayoutSceneIndex` and the complete overview keep consuming the adapted `GDSDocument` until W2 lands; then `LayoutSceneIndex` is rebuilt on `LayoutGeometry` (hierarchical bboxes and references are already there) and the adapter's AREF expansion is dropped (`toLegacyDocument(geometry, {expandArrays: false})`).
6. W2's renderer consumes `LayoutGeometry` directly: batches are upload-ready (`positions`, `triangles`, `edges`); `collectTransferables` lists the buffers if the geometry must move again (for example to a render worker).
7. Remove the legacy parser only after W2 renders from the store and the E2E baseline passes; keep `tests/geometry/legacyEquivalence.test.ts` until then.

## Open issues

- 40 B/vertex all-in exceeded on batch-heavy files (sg13g2 51.2, tt02 40.6): accepted (D-W1-2).
- Progress during the record loop is coarse for files under about 100 ms (two messages); acceptable, since the parse is short.
- Absolute-width PATH and PATHTYPE 4 extensions remain unsupported (diagnostic), as in the main parser.

## Wave 1: wiring (2026-12-05)

### Changes

| File | Change |
|---|---|
| `src/lib/utils/gdsLoader.ts` | GDSII goes through `parseGDSIIGeometry` (worker) by default; `VITE_PARSER=legacy` (build or dev env) selects `parseGDSII`. Every load aborts the previous one (`AbortController`); a superseded load's result or error is discarded (also for DXF and the legacy parser, which cannot be interrupted). DXF conversion unchanged. |
| `src/lib/gds/geometryParse.ts` (new) | Same 1 GB limit, `validateGDSIIFormat` messages and out-of-memory mapping as `parseGDSII`; worker parse (input copied, never detached, because collaboration and examples keep using the buffer); falls back to the main thread only when the worker itself fails to start (`GDSParseWorkerError`); `toLegacyDocument` (AREFs expanded, legacy renderer only); statistics. |
| `src/lib/gds/fileStatistics.ts` (new) | `buildFileStatistics`, now used by both `parseGDSII` and the geometry path, so statistics are identical by construction. |
| `src/lib/gds/contextCells.ts` (new) | `isContextCellName`, shared by `GDSParser` and `findTopCells`. |
| `src/lib/gds/GDSParser.ts` | Top cells exclude context cells (D-W1-1); `validateGDSIIFormat` exported; statistics through `buildFileStatistics`. |
| `src/stores/gdsStore.ts` | `geometry: LayoutGeometry \| null` next to `document` (null for DXF and the legacy escape hatch); `setDocument(document, fileName, statistics, geometry)`. |
| `src/workers/gdsParseClient.ts` | Worker start-up failures carry the name `GDSParseWorkerError`. |
| `tests/geometry/gdsLoader.test.ts` (new) | Statistics, diagnostics and top cells equal to `parseGDSII` on every devlog-007 fixture; invalid input message; store holds the geometry and the input stays attached; a newer load aborts the older one (one `setDocument`); a stale failure does not overwrite the newer document. |
| `e2e/infinera-top-cell.spec.ts` (new) | Loads the cached Infinera GDS (git-ignored `artifacts/devlog-008/cache/`, or `GDSJAM_E2E_CACHE`; skipped when absent) through the test API: single top cell `infinera_pic`, auto-selected, no selector, 577 cells, 1,992 polygons, a `gdsParse` worker was created, no console errors. |

Collaboration: every entry point (file picker, drag and drop, URL, examples, Python output, collaboration download and session recovery, e2e API) calls `loadGDSIIFromBuffer`, so a participant receiving a file goes through the same path.

### Gate (2026-12-05 19:16-19:24, logs in `artifacts/devlog-008/2026-12-05-wave1-gate/`)

- Vitest: 32 files, 230 passed, 1 skipped (opt-in golden check without the env var).
- `pnpm check`: 0 errors, 0 warnings (svelte-check, node and e2e tsconfigs).
- `pnpm lint` (biome on `src`): 76 warnings, 1 info, unchanged from the trunk.
- `pnpm build`: passes; the app bundle now contains `gdsParse.worker-*.js` (32.5 kB).
- Playwright, `E2E_PORT=48111`, desktop and iPad projects: 14 passed (12 existing plus the Infinera test in both). With `VITE_PARSER=legacy`, desktop: 7 passed.
- Infinera e2e timings under the dev server: load 271 ms (desktop), 732 ms (iPad); render idle 23 s and 66 s with the Pixi renderer, hence the 180 s test timeout.

### Viewer benchmark

[geometry-parser-viewer-2026-12-05.md](benchmarks/devlog-008/geometry-parser-viewer-2026-12-05.md). Same build and environment, legacy vs geometry parser: parse 209.8 to 85.5 ms (Infinera), 151.8 to 66.3 ms (tt02); heap neutral (+4 MiB on Infinera, the stored geometry). Against the Pixi baseline: tt02 heap equal (1,966.5 MiB) once the main checkout's env is matched; Infinera +86 MiB with both parsers, following the context-cell decision (document bbox no longer includes the context cell's extent).

### Behavior differences

- Infinera (and any KLayout/kfactory file with `$$$CONTEXT_INFO$$$`) opens directly in its design top cell; no selector. The document bbox and fit view cover only the design.
- Polygon ids are deterministic (`c<cellId>:p<ordinal>`) instead of random UUIDs; still unique.
- Opening a file while another is loading cancels the earlier parse; previously both completed and the last to finish won.
- Parse progress messages differ ("Reading records... N%", "Building hierarchy...", "Preparing document...").
- Known, unchanged: the app logs `VITE_FILE_SERVER_URL is not configured` at start-up when the env var is absent; the e2e specs capture console output only after `beforeEach`, so start-up errors are not asserted.
