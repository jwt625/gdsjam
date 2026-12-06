# DevLog-008-17: Hierarchy Click Freeze

**Date**: 2026-12-06
**Status**: Fixed, gate green, branch pushed, not merged (2026-12-06)
**Workstream**: W19 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-freeze` / `gdsjam-freeze`, from `main` `d9a48cd` (web-v0.3.3)
**E2E port**: 48291

## Request

User report (2026-12-05): "Clicking some of the hierarchy elements freezes the page, e.g. the terminator, and the freeze could be delayed." Reproduce first, find the root cause, fix it, add unit and e2e regression tests, sweep the tree rows before and after.

## Plan

1. Reproduce in Chromium (Playwright) on the Infinera example with a freeze watchdog: page-side 10 ms heartbeat (largest gap), `longtask` observer, and a Node-side responsiveness check (`page.evaluate` raced against a timer). On a hang, `Debugger.pause` (debugger enabled before the hang) gives the stuck stack; `Debugger.evaluateOnCallFrame` inspects the stuck state.
2. Click the terminator rows in the LVS tree (category "Terminator" groups, `term` components and parts) and in the Hierarchy tab (`curl_terminator_*` cells: `hook_*`, `dummy_curl`, `curl*`, `mpd_term`), row click and double-click (fly), then other rows, tiers, scroll, schematic and layout clicks (random fuzz).
3. Profile and read the stuck stack; fix the root cause; add guards for the class of bug only where they do not hide it.
4. Unit test for the failing function, e2e regression test (terminator rows, heartbeat gap under 500 ms, highlight and fly complete), sweep table before and after.
5. Gate (WebGL2): check, lint, vitest, build, Playwright main config and `e2e/gl` config; real browser check with screenshots.

## TODO

- [x] Watchdog scripts (heartbeat, long tasks, unresponsive page, CDP pause with effect-list inspection)
- [x] Terminator rows, LVS tree and Hierarchy tab, real GPU (Apple M4 Pro, ANGLE Metal) and SwiftShader
- [x] Reproduce a hard hang and capture the stuck stack
- [x] Root cause confirmed against the fixed dependency (5.43.12 and 5.60.2 both clear the repro)
- [x] Fix: Svelte 5.43.10 -> 5.60.2
- [x] Unit test (`tests/lvs/treeVirtualScroll.test.ts`) and e2e regression test (`e2e/lvs/lvs-tree-freeze.spec.ts`), both shown to fail on 5.43.10
- [x] Representative rows before and after (orchestrator rule 2026-12-06: no full sweep; about 15 rows, one per property class)
- [x] Gate and real browser check
- [x] Handoff

## Progress

- 2026-12-05 23:53 PST: worktree installed (`pnpm install --frozen-lockfile`), dev server `VITE_E2E=true` on 48291. Debug scripts and logs in `artifacts/devlog-008/w19-debug-20261205T235346/` (git-ignored).
- 2026-12-05 23:55 PST: LVS tree, filter "termin", 44 rows clicked, headless SwiftShader: no hang; long tasks of 0.1 to 2.9 s on large selections (die, TX units, TX TM1). Same clicks with the real GPU (headed, Apple M4 Pro): worst gap 68 ms, so the SwiftShader long tasks are software rasterization cost, not the reported freeze.
- 2026-12-06 00:00 PST: Hierarchy tab, search "terminator" (31 occurrences of `curl_terminator_*` cells), result click, row click and row double-click (fly) on each, real GPU: worst gap 18 ms, no hang. LVS tree tier 2 (59 rows) and tier All with the clicked row at the bottom edge (reveal scroll), real GPU, DPR 2: worst gap 59 ms, no hang. Clicks alone on a fresh page do not freeze.
- 2026-12-06 00:20 PST: DevLog-008-06 D9 records a main-thread hang in `#traverse_effect_tree` with a keyed `{#each}` in the virtualized Hierarchy tab (Svelte 5.43.10), worked around there by an unkeyed `{#each}`. `LvsTree.svelte` still renders its virtual window with a keyed `{#each visible as row, j (row.node.key)}`. Svelte issue sveltejs/svelte#17184 ("Drastic perf decrease in {#each} block performance from v5.43.8+", a VirtualList freezes after scrolling up and down) was fixed in 5.43.12 by sveltejs/svelte#17191 ("maintain correct linked list of effects when updating each blocks"); further each-block linking fixes followed in 5.44.1 (#17238, #17244), 5.45.1 (#17240), 5.45.5 (#17258) and 5.48.5 (#17550). The repo pins 5.43.10.
- 2026-12-06 00:32 PST: reproduced a hard hang: LVS view, tier All, mouse wheel over the tree (+300, +300, +300, -300, -300, -300, +900, -900, +120, -120 px, 30 ms apart). The page stops answering in the second cycle (about 7 s after the start), every run. Paused stack: `#traverse_effect_tree` (batch.js) <- `Batch.process` <- `flush_effects` <- `Batch.flush` <- microtask. In the stuck frame the effect being walked belongs to a closed ring of 13 sibling branch effects (one parent, `next` of the last points back to the first; `next.prev` consistent all around), whose DOM nodes are LVS tree rows (`lvs-row-c:tx1_phase`, `lvs-row-c:tx1_pad_phase`, `lvs-row-sc:tx1_laser|wg`, ...). The traversal revisits the same effect every 65 steps and never ends.
- 2026-12-06 00:35 PST: user path, same page: wheel +300, +300, -200 px over the tree (each step answered), then the next +300 freezes, 3 runs of 3. Forward-only scrolling (+100 or +200 px steps, 60 steps, 12 to 18 terminator rows clicked on the way) never froze. The step that breaks the effect list (a window shift after scrolling back) does not freeze by itself; the freeze starts at a later flush that walks the tree rows. That is the "delayed" freeze: the user scrolls the tree to find a terminator (down, back up, down), and the page stops at the next scroll or click.
- 2026-12-06 00:40 PST: Svelte 5.43.12 (the #17191 fix) clears both repros (60 scroll-and-click steps, 30 scroll cycles). 5.43.12 introduced other each-block regressions (sveltejs/svelte#17201 index after `unshift`, #17239 freezes), fixed in 5.44.1/5.45.1, and later each-block linking fixes landed up to 5.48.5, so the fix moves to the current release, 5.60.2 (2026-12-04). Both repros clean on 5.60.2 (40 scroll cycles, worst gap 12 ms; 60 scroll-and-click steps).
- 2026-12-06 00:46 PST: unit test `tests/lvs/treeVirtualScroll.test.ts` mounts the real `LvsTree` (jsdom) on a synthetic 337-row manifest and scrolls the virtual window with the same pattern plus large jumps (84 steps), checking the rendered rows each step. 5.60.2: passes in 2.2 s. 5.43.10: never returns (killed by `timeout 90`, exit 124). Needs `resolve.conditions: ["browser"]` in `vitest.config.ts` (Svelte's `mount` is only in its browser entry); full unit suite still green with it.
- 2026-12-06 00:50 PST: e2e `e2e/lvs/lvs-tree-freeze.spec.ts`: (1) LVS tree, tier All, scroll +300, +300, -200 px through the list, click every terminator component that comes into view (at least 15), each step must answer within 8 s with the heartbeat block under the limit, and each click must pin the component, highlight its path and fly the layout to it; (2) Hierarchy tab, search `curl_terminator`, every sixth result: result click, row click, double-click (iPad: Fly button), fly check. 5.60.2: 4/4 passed (desktop and iPad). 5.43.10: LVS test fails with "page froze: no answer 8000 ms after scroll 3 (300 px)", Hierarchy test passes.
- 2026-12-06 00:52 PST: block limit. Headless runs use SwiftShader; with 4 parallel workers a single terminator click blocked the main thread for 3.0 to 4.9 s (software rasterization of the highlight and spotlight frames; the main thread waits on the GPU process). The same clicks on the hardware GPU block 11 to 68 ms. The spec uses 500 ms on a hardware GPU and 5 s on a software rasterizer; the freeze is caught by the 8 s step timeout in both.
- 2026-12-06 01:00 PST: orchestrator (from the user): stop full sweeps; test about 15 representative rows, one per property class, before and after. The Hierarchy-tab full sweep was stopped at 136 rows (5.43.10, hardware GPU, DPR 2: no hang, worst gap 20 ms).

## Root cause

- Svelte 5.43.8 to 5.43.11 (`each.js` `reconcile`, changed by sveltejs/svelte#17150) kept the each block's item list and the item branch effects' `prev`/`next` links in two places and set `each_effect.first/last` and the last item's `next` only for the on-screen items. In a keyed `{#each}` whose input is a moving window, a window shift after scrolling back moves and removes items so that the sibling effects form a closed ring (last `next` points to an earlier sibling, `prev` links consistent all round). `Batch.#traverse_effect_tree` walks `effect.next` and never reaches `null`: an endless loop in a microtask, the tab freezes and never recovers.
- In gdsjam the only keyed `{#each}` over a moving window is `LvsTree.svelte` (`{#each visible as row, j (row.node.key)}`, `visible = rows.slice(start, end)`). The Hierarchy tab had the same hang and was changed to an unkeyed `{#each}` in DevLog-008-06 (D9), so it is not affected; the other keyed lists (Examples, Files, Layers, comments) render whole arrays, not windows.
- Not a property of the terminator rows: any LVS tree row reached by scrolling down and back up triggers it. The terminators sit deep in the TX and RX units of the tier-All list, so reaching them takes exactly that scrolling. Row clicks on a fresh page (59 rows at tier 2, 101 at the bottom edge, 31 Hierarchy terminators with fly) never froze.
- Why delayed: the reconcile that corrupts the links returns normally; the loop starts at the next flush that traverses the tree's row effects (the next scroll step, a click that changes row classes, a hover).
- Evidence: `artifacts/devlog-008/w19-debug-20261205T235346/repro-scroll-20261206T003225.log` (paused stack, ring of 13 siblings, row ids), `repro-click-*.log`, `e2e-freeze-before-svelte54310-*.log`, `unit-before-svelte54310-*.log`.

## Fix

- `svelte` `^5.43.5` (locked 5.43.10) -> `^5.60.2` (locked 5.60.2) in `package.json` and `pnpm-lock.yaml`. Transitive updates: acorn 8.19.0, esrap 2.4.2, `@sveltejs/acorn-typescript` 1.0.13, aria-query 5.3.1, devalue 6.0.4 (new), `@jridgewell/sourcemap-codec` 1.6.0. No app source change.
- `LvsTree.svelte` keeps its keyed `{#each}`, so the regression tests exercise the case that broke.
- No flyTo or bbox guard added: no non-finite or degenerate extent was involved (the GDS has no empty cells; all fly targets in the repros resolved to finite boxes).

## Results

Representative rows (orchestrator rule: about 15 rows, one per property class). Hardware GPU (Apple M4 Pro, ANGLE Metal), headed Chromium 1512 x 945. LVS rows are reached from the top of the tier-All tree with a forward-and-back wheel pattern, then clicked; "scroll" is the worst block while scrolling to the row. Hierarchy rows: search the cell, click the result, click the row, double-click (fly). Worst main-thread block (10 ms heartbeat), ms.

| Tree | Row | Property class | Before (5.43.10) | After (5.60.2) |
|---|---|---|---|---|
| LVS | `sc:tx1_te\|term` Terminator group | trigger, group | freeze while scrolling to it (scroll step 3) | scroll 41, click 17 |
| LVS | `c:tx1_te_term_mmi1` | trigger, terminator component (alias) | not reached (page frozen) | scroll 17, click 16 |
| LVS | `c:tx2_te_term_im` | trigger, terminator part of a PD | not reached | scroll 25, click 17 |
| LVS | `h:infinera_pic` | die, bbox spans the die | not reached | click 33 |
| LVS | `h:tx_unit_1` | subsystem group, many occurrences | not reached | click 19 |
| LVS | `c:tx1_pad_gain_w` | geometry match, no named instance | not reached | click 16 |
| LVS | `c:tx1_wg_cavity` | 7 layout paths | not reached | scroll 14, click 16 |
| LVS | every terminator component that scrolls into view (at least 15, TX and RX units) | trigger, all terminators | e2e: freeze at scroll 3 | e2e: each clicked with pin, highlight and fly checks, passed |
| Hier | `/tx1/mod_te/mmi/dummy_curl` | trigger, terminator cell placed at R180 | 24 / 15 / 11 | 24 / 12 / 16 |
| Hier | `/tx1/mod_te/soa/electrode` | AREF parent (406 x 17 vias) | 17 / 16 / 12 | 20 / 12 / 12 |
| Hier | `/tx1/mod_te/mmi` | mirrored child placements | 24 / 12 / 16 | 19 / 12 / 12 |
| Hier | `/die_frame` | layout-only frame, spans the die | 21 / 11 / 13 | 19 / 12 / 13 |

- Hierarchy columns: result click / row click / double-click.
- Zero or degenerate bbox: the GDS has no cell without geometry or children (parsed: 8527 references, 5497 AREF, 58 mirrored, 241 rotated), so the class is empty.
- Schematic-only components (`tx2_te_xarr`, 3 in total) and layout-only paths are not separate tree rows with layout links; not measured.
- Check on the trigger itself (not per row): the unit test drives the real `LvsTree` window through 84 shifts and checks the rendered rows; the e2e scrolls the full tier-All tree with the trigger pattern.

## Gate (WebGL2, `artifacts/devlog-008/w19-gate-20261206T013428/`)

| Step | Result | Baseline |
|---|---|---|
| `pnpm check` | 0 errors, 3 warnings | 0 errors, 0 warnings (main, Svelte 5.43.10) |
| `pnpm lint` | 72 warnings, 1 info | 72 warnings, 1 info |
| `pnpm vitest run --exclude 'e2e/**'` | 67 files, 516 passed, 1 skipped | 515 passed |
| `pnpm build` | OK | OK |
| `E2E_PORT=48291 pnpm playwright test` | 73 passed, 71 skipped | 69 passed |
| `E2E_PORT=48292 pnpm playwright test -c e2e/gl/playwright.config.ts` | 33 passed | 33 passed |

- The 3 `pnpm check` warnings are new compiler diagnostics of Svelte 5.60, not new code: `state_referenced_locally` in `CommentInputModal.svelte:24` (`$state(initialContent)`) and `UnitSelectionDialog.svelte:16` (`$state(defaultUnit)`), both intentional initial-value captures, and `a11y_no_static_element_interactions` in `FooterInfo.svelte:73`. Left unchanged (outside this fix's scope).
- Real check on the production build (`vite preview`, headed Chromium, hardware GPU, 1440 x 900 DPR 2): LVS tree tier All, wheel +300, +300, -200 px, 6 rows clicked including the TE1 and TM1 Terminator groups and two terminator components, worst block 22 ms; Hierarchy tab `/tx1/mod_te/hook_cpd` result click and double-click (fly), 18 ms. Console errors: only "VITE_FILE_SERVER_URL is not configured". Screenshots: `real-check-20261206T013742/` (`lvs-terminator-1.png`, `lvs-terminator-6.png`, `hierarchy-terminator-fly.png`).

## Handoff

- Fix = dependency bump only (`package.json`, `pnpm-lock.yaml`). Tests: `tests/lvs/treeVirtualScroll.test.ts` (+ `resolve.conditions: ["browser"]` in `vitest.config.ts`), `e2e/lvs/lvs-tree-freeze.spec.ts`.
- 5.43.12 also clears the repro but carries other each-block regressions; 5.60.2 is the current release (2 days old at the time of the fix). If a regression from the jump shows up, the fallback is the newest release that still contains sveltejs/svelte#17191, #17244, #17258 and #17550 (5.48.5 or later).
- The Hierarchy tab's unkeyed `{#each}` (DevLog-008-06 D9) was a workaround for the same Svelte bug; it can be keyed again now, not done here.
- Debug scripts (watchdog, repro, representatives, real check) are in `artifacts/devlog-008/w19-debug-20261205T235346/` (git-ignored).
