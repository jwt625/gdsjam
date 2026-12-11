# DevLog-008-25: Minimap Docked by Default (Also for Older Saved States)

| Field | Value |
|---|---|
| Date | 2026-12-10 |
| Status | Implemented, gate green, merged to `main`; no release (lumped into the next release) |
| Branch / worktree | `feature/minimap-docked-default` / `gdsjam-minimap-dock`, from `main` `bd7d18c` (web-v0.3.8) |
| E2E port | 48341 (Playwright dev server), 48342 (dev server for screenshots) |
| Context | [DevLog-008-15](DevLog-008-15-Minimap-Dock.md) (minimap dock), [DevLog-008-18](DevLog-008-18-Panel-Collisions.md) (docked default for first visits), [DevLog-008-22](DevLog-008-22-Minimap-Rail.md) (minimize to the right rail) |

## Request

Owner (2026-12-10): "make gdsjam dock the minimap by default. No need to release for this update, will lump into next release."

## Findings

Since DevLog-008-18 the minimap docks when nothing is saved under `minimap-state`; any saved state was honoured as is. Cases checked (Playwright, Chromium):

| Case | Before | Cause |
|---|---|---|
| Fresh profile, 1600 x 900 | docked (column) | none; no floating frame painted before the saved state loads (requestAnimationFrame sampler) |
| Saved `{"docked":false}` from an older version | floating | the saved state wins; floating was the default before DevLog-008-18 and was saved on the first move, resize or edge follow, so earlier visitors keep a floating minimap |
| Saved state from before docking existed (no `docked` field) | floating | parsed as `docked: false` |
| Embed (`embed=true&sidepanel=1` or iframe), 1140 x 812 | fresh: docked; old saved state: floating | same as above (the iframe has its own, partitioned storage, which can hold an old state) |
| Window narrower than 1024 px, iPad, phone | floating | by design: docking is offered from `DOCK_MIN_WINDOW_WIDTH` = 1024 px (unchanged) |
| Storage unreadable (blocked third-party storage) | floating | the component's initial state was `isDocked = false` |

## Change

- `minimap-state` is saved with `version: 2` (`MINIMAP_STATE_VERSION` in `src/lib/viewer/minimapDock.ts`).
- `parseMinimapState`: default `docked: true`. A state without the current version loads docked (once); an older floating state is also shown (not minimized to the rail). A state with the current version keeps its saved `docked` flag, so a dock or undock made from now on persists. Older docked states keep their minimized migration (DevLog-008-22).
- `Minimap.svelte`: initial `isDocked = true` (unreadable storage also starts docked); `loadState` takes `docked` from the parser.
- Layer panel, narrow-window behaviour, placement rules: unchanged. Help and README text unchanged (they already say both panels start docked on wide windows).

## Tests

- [x] `tests/viewer/minimapDock.test.ts`: default docked; pre-docking and older floating states docked and shown; current-version undock kept; other version numbers treated as older; malformed fields.
- [x] `e2e/ui/minimap-dock.spec.ts` "first visits and floating states saved by older versions start docked; a later undock persists": fresh, old `{"docked":false}`, pre-docking, old floating + minimized, embed fresh and embed old state (1140 x 812); each starts in the column, shown, with only "column" painted from the first frame; undock persists over a reload, and so does docking again.
- [x] E2E seeds that want an explicitly floating minimap now write `{"version":2,"docked":false}` (`minimap-dock`, `layer-dock`, `menu-button-drag` specs).

## Verification (2026-12-10)

- [x] `biome check ./src`: 0 errors (72 warnings, all pre-existing).
- [x] `pnpm check` (svelte-check, tsc node and e2e): 0 errors.
- [x] `pnpm test -- --run`: 80 files passed, 1 skipped; 665 tests passed, 3 skipped.
- [x] `pnpm build`: ok.
- [x] Playwright `minimap-dock`, `minimap-rail`, `layer-dock`, `menu-button-drag`, `panel-collisions` with the Infinera cache: 28 passed, 20 skipped (iPad project, where docking is not offered), 0 failed.
- [x] Screenshots of the PIC Component Showcase example (fresh 1600 x 900, old floating state 1600 x 900, iframe 1140 x 812 with the side panel, iframe with an old floating state): minimap docked at the bottom of the layer column in all four.
