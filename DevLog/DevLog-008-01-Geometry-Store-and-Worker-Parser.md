# DevLog-008-01: Geometry Store and Worker Parser (W1)

**Date**: 2026-12-05
**Status**: In progress (Wave 0: new files only)
**Branch / worktree**: `feature/devlog-008-geometry` / `gdsjam-geometry`, based on `feature/devlog-007-integration@84f14b5`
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

GDS absolute magnification/angle mean the instance's world magnification/angle does not inherit from ancestors. Translation and lattice still transform with the parent. World linear part = `s_eff * Rot(theta_eff) * F^(m_parent xor m_ref)`, with `theta_eff = absAngle ? theta_ref : theta_parent + (m_parent ? -theta_ref : theta_ref)` and `s_eff = absMag ? mag_ref : s_parent * mag_ref`. Hierarchical bboxes are computed with each cell as the root (identity context): context-free memoized bboxes for subtrees without absolute flags, context traversal for subtrees with them. gdstk and KLayout do not implement absolute flags, so these tests use hand-derived expectations.

### Instance paths (C1)

- Segment: unique sibling name, else `name@ordinal`; unnamed `@ordinal`. Array element suffix `[col,row]`.
- Level 0 (the top cell itself) formats as `/`; `""` also parses as level 0.
- Names containing `/`, `@`, `[` or `]` cannot be represented unambiguously and are treated as unnamed (cross-workstream note for W5).
- Utilities: `formatInstancePath`, `parseInstancePath`, `resolveInstancePath -> {cellId, worldAffine, level, ...}`, `childrenOf` (lazy generator, one entry per SREF/AREF), `arrayElements` (lazy), `occurrenceBBox`.

## TODO

- [x] Read master plan, DevLog-007-02, legacy parser, layout modules, types
- [x] Determine the instance-name PROPATTR key on the Infinera GDS
- [x] Add `earcut` dependency
- [ ] Types, growable builders, triangulation
- [ ] Binary reader with diagnostics parity
- [ ] Hierarchy: resolution, unresolved/cycle diagnostics, top cells, absolute-aware bboxes
- [ ] Instance-path utilities
- [ ] Legacy adapter
- [ ] Worker and client
- [ ] Tests: legacy equivalence on all fixtures, triangle area, path round-trip, absolute STRANS, AREF O(1), paths, adapter, worker fallback
- [ ] Golden paths file from the Infinera GDS
- [ ] Benchmark (Node; headless Chromium worker smoke)
- [ ] Wiring plan, handoff notes

## Progress

- 2026-12-05 18:40: Read contracts and legacy code. Plan written.

## Findings

### Instance-name property key (C1)

Scanned every PROPATTR/PROPVALUE in the Infinera `outputs/layout.gds` (read in place, not copied):

- 795 SREFs in design cells carry exactly one property, PROPATTR `0`, whose PROPVALUE is the instance name (for example `spiral`, `lead`, `taper_iiiv`, `core`, `electrode`).
- No AREF carries a property. 5,497 AREFs exist, mostly `1 x N` (kfactory/KLayout writes regular instance arrays as AREFs).
- `$$$CONTEXT_INFO$$$` carries KLayout/kfactory META strings in PROPATTR `0..64` on its SREFs and in PROPATTR `0..143` on BOUNDARYs. These are not instance names and are ignored for naming.
- Source of the key: kfactory 2.1.0 (`kfactory/conf.py`, `class PROPID(IntEnum): NAME = 0, PURPOSE = 1`), used by gdsfactory 9.23.0 with KLayout 0.30.5 (versions confirmed in the layout project's venv and the file's META records).
- Decision: instance name = PROPVALUE of PROPATTR `0` on SREF/AREF outside `$$$`-prefixed context cells.

## Cross-workstream requests

(filled in as work proceeds)

## Wiring plan (Wave 1)

(filled in at handoff)
