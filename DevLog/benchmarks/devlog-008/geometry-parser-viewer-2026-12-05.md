# DevLog-008 Benchmark: Viewer with the Geometry Parser Wired In (2026-12-05)

**Code under test**: `feature/devlog-008-geometry` with Wave 1 wiring ([DevLog-008-01](../../DevLog-008-01-Geometry-Store-and-Worker-Parser.md)): `gdsLoader` parses through the worker geometry store plus `toLegacyDocument`; the Pixi renderer is unchanged. Context cells are excluded from top-cell detection in both parsers.
**Script**: `scripts/devlog-008/bench_viewer.mjs --run-id 2026-12-05-geometry-parser --port 48111 --layouts infinera,tt02-riscv` with labels `geometry-parser`, `legacy-parser-ab` (`--env VITE_PARSER=legacy`), `env-match-check` and `env-match-legacy` (see Environment).
**Raw logs (git-ignored)**: `artifacts/devlog-008/2026-12-05-geometry-parser/` (`samples-*.jsonl`, `summary-*.json`, `bench-*.log`, fit screenshots). File timestamps are UTC.

## Method

Same as the [Pixi baseline](baseline-pixi-2026-12-05.md): production build with `VITE_E2E=true`, `vite preview`, Chromium 151 headless with ANGLE Metal, 1440 x 900 at DPR 2, fresh context per sample, CDP heap after GC. Parse ms is `FileStatistics.parseTimeMs`: for the geometry path it is the wall time of the worker parse, the result transfer and the legacy adapter.

## Environment caveat

The baseline ran in the main checkout, whose untracked `.env`/`.env.local` set `VITE_FILE_SERVER_URL` and `VITE_DEBUG_PARSER`/`VITE_DEBUG_EDITOR_LAYOUT`/`VITE_DEBUG_CODE_EDITOR`. This worktree has neither. Without them, tt02 heap is 2,202 MiB with either parser; with them passed through `--env` (`env-match-*` runs, one sample each), tt02 returns to 1,966.5 MiB, equal to the baseline. Compare parsers only within the same environment.

## Results

| Layout | Run | Parser | Samples | Parse ms | First frame ms | Heap after GC MiB | Zoom p95 ms | Pan p95 ms |
|---|---|---|---:|---:|---:|---:|---:|---:|
| Infinera PIC | Pixi baseline (main checkout) | legacy | 3 | 202 | 1,988 | 539 | 33.4 | 33.7 |
| Infinera PIC | env-match-legacy | legacy | 1 | 215.9 | 2,047 | 621.4 | 33.3 | 33.4 |
| Infinera PIC | env-match-check | geometry | 1 | 83.9 | 1,851 | 625.5 | 33.4 | 33.8 |
| Infinera PIC | legacy-parser-ab (worktree env) | legacy | 3 | 209.8 | 2,093 | 647.9 | 33.5 | 33.6 |
| Infinera PIC | geometry-parser (worktree env) | geometry | 3 | 85.5 | 1,924 | 625.5 | 33.4 | 34.3 |
| tt02-riscv | Pixi baseline (main checkout) | legacy | 3 | 152 | 2,979 | 1,966 | 17.5 | 17.5 |
| tt02-riscv | env-match-check | geometry | 1 | 68.5 | 2,687 | 1,966.5 | 17.1 | 17.1 |
| tt02-riscv | legacy-parser-ab (worktree env) | legacy | 3 | 151.8 | 3,058 | 2,201.8 | 17.2 | 17.5 |
| tt02-riscv | geometry-parser (worktree env) | geometry | 3 | 66.3 | 2,986 | 2,202.3 | 17.5 | 17.6 |

All runs: status `partial-depth` (the Pixi renderer's depth limit; unchanged), banner visible, render scope `single`.

## Readings

- Parse: 2.4x faster on Infinera (209.8 to 85.5 ms) and 2.3x on tt02 (151.8 to 66.3 ms), same environment, same build.
- Heap with the same environment is parser-neutral: Infinera 621.4 (legacy) vs 625.5 MiB (geometry, +4.1 MiB, consistent with the retained `LayoutGeometry` of 5.4 MiB measured in Node); tt02 2,201.8 vs 2,202.3 MiB. The heap is dominated by the Pixi renderer; the parse-output saving cannot show until W2 replaces it.
- Infinera heap is about 86 MiB above the Pixi baseline with both parsers. It follows the context-cell top-cell decision, not the parser. Before, `$$$CONTEXT_INFO$$$` was a second top cell and its hierarchy bbox (it references design cells through META SREFs) extended the document bbox to about (-3.24, -3.69) to (5.28, 5.29) mm; now the document bbox is the design only, (0.27, 0.27) to (5.28, 5.29) mm. The smaller extent changes the 1% `skipInMinimap` threshold and other bbox-derived state. Which consumer takes the extra memory was not measured (inference).
- Infinera now opens with `infinera_pic` selected and no top-cell selector; the fit view is identical to the baseline screenshot.
- First frame and frame-time percentiles are unchanged within sample noise.
