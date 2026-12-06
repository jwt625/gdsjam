# DevLog-008-11: Header Fold and Help Update

**Date**: 2026-12-05
**Status**: Complete on the branch (pushed, not merged)
**Workstream**: W13 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-header-help` / `gdsjam-header-help`, from `main` 57ec466 (web-v0.3.2)
**E2E port**: 48231

## Request (2026-12-05)

1. Add a fold-up button for the top banner (the app header) for a better experience.
2. Bring the help menu up to date with the current features.

## Scope

Owned: `src/components/ui/HeaderBar.svelte`, `src/components/ui/HelpModal.svelte`, new `src/components/ui/headerFold.ts`, `e2e/ui/**`, `tests/ui/**`, this DevLog.
Not touched: `App.svelte`, `ViewerCanvas.svelte`, `LayerPanel.svelte`, `src/components/lvs/**`, README, DevLog-008-00 (other workstreams own them).

## Plan

### Header fold

- Expanded header unchanged except a fold button (inline SVG chevron, square, no radius) at the right end of the controls row.
- Folded: one slim row (target 28-32 CSS px): small logo + "GDSJam" link, loaded file name (ellipsis, full name in `title`), session indicator when in a session (role and user count, tooltip with the session id), expand button.
- Hidden while folded: subtitle, Upload File, Create Session, Copy Link, QR code, Leave Session, Tauri desktop file controls. They come back on expand. The participant list overlay (in the viewer) is not part of the header and stays visible.
- State in `localStorage` key `gdsjam_header_folded` (`"true"`/`"false"`, same `gdsjam_*` style as `gdsjam_help_modal_seen`, `gdsjam_side_panel`). Default expanded. Storage errors (private mode) fall back to expanded and are ignored on write.
- Viewer growth: `.viewer-wrapper` is `flex: 1` in `.app-main` (column); the header shrinking grows `.app-body`, App's existing `ResizeObserver` on the wrapper sends `viewer-resize`. Expected to need no App.svelte change; verified by e2e (canvas CSS height and backing-store height) and screenshots.
- No keyboard shortcut (no free key that is obviously "header"; H is help).

### Help modal

- Keep structure: Quick Start, Keyboard Shortcuts grid, collapsible sections, same styles.
- Every shortcut checked against its registration (App.svelte, ViewerCanvas.svelte, InputController, ViewerKeyModeController, measurement and Escape handlers, LvsView).
- Sections: Side panel; Selection and hierarchy; Layers and fill styles; LVS view; Measurement; Comments; Mobile and touch; Collaboration; URL parameters.
- Two lines for features landing in parallel (exact text from the orchestrator): layer panel dock, LVS divider.

## TODO

- [x] Read HeaderBar, HelpModal, App layout, key registrations, DevLogs 008-04/05/06/08/09/10
- [x] Plan (this file)
- [x] `headerFold.ts` + unit tests
- [x] HeaderBar fold button and folded bar
- [x] HelpModal rewrite
- [x] Playwright spec `e2e/ui/header-help.spec.ts`
- [x] Screenshots (1440 x 900 DPR 2, iPad, 390 x 844) reviewed
- [x] Gate
- [x] Commit, push, handoff

## Progress

- 2026-12-05 23:10 PST: worktree installed; code and DevLogs read; plan written.
- 2026-12-05 23:17 PST: `headerFold.ts` (4 unit tests), HeaderBar fold, HelpModal rewrite, e2e spec written. First e2e run: fold, reload and canvas-growth assertions passed; the console check failed only on `VITE_FILE_SERVER_URL is not configured` (dev server without a local `.env`; the Python editor backend is optional), now ignored by the spec. Fixtures now load through a routed same-origin URL (passing the 2 MB Infinera GDS as a serialized array stalled the screenshot test).
- 2026-12-05 23:23 PST: screenshot test fixed: a glob route for the `.lyp` fixture also matched the page URL (whose query carries the same path) and served the page as XML; routes now match the pathname only. Screenshots written and reviewed.
- 2026-12-05 23:30 PST: gate green (below). Biome formatting applied to the new spec; UI spec rerun after formatting: 4 passed, 2 skipped.

## Decisions

- Folded bar content: logo + "GDSJam" (link to `/`), loaded file name (ellipsis, full name in the tooltip), session indicator (role badge and user count; tooltip with the session id and a hint to expand for link, QR code and leave), expand button. Hidden while folded: subtitle, Upload File, Create Session, Copy Link, QR code, Leave Session, Tauri desktop file controls. The participant list overlay lives in the viewer, not the header, so it stays visible either way.
- Fold button: 22 x 22 px square, 1px `#333` border, muted chevron (up when expanded, down when folded), no radius. Expanded: last item in the header row on desktop; absolute top-right corner below 1024 px (the header stacks there).
- Key `gdsjam_header_folded` (`"true"`/`"false"`), default expanded; storage errors fall back to expanded and never throw.
- No keyboard shortcut: no free key is an obvious fit (H is help, F fit, and the letter keys are mostly taken).
- No App.svelte change needed: the header is a flex item of `.app-main`; folding grows `.app-body`, and App's `ResizeObserver` on `.viewer-wrapper` sends `viewer-resize`. The e2e asserts the canvas CSS height grows by the freed height and the backing store matches CSS height x DPR (within 1 px).
- Help modal: shortcuts moved into a data list; collapsible sections use one snippet and a keyed state record. Removed the stale "Click completed measurement to highlight it" (`highlightMeasurement` exists in the store but nothing calls it). Added "Hold E" (registered in ViewerKeyModeController, already listed in the mobile menu) and the Escape selection clear.

## Results

### Gate (`artifacts/devlog-008/w13-gate-20261205T232411/`, WebGL2 only)

| Step | Result |
|---|---|
| `pnpm check` | 0 errors, 0 warnings |
| `pnpm lint` | 76 warnings, 1 info (baseline 76 / 1) |
| `pnpm vitest run --exclude 'e2e/**'` | 69 files, 545 passed, 1 skipped (4 new in `tests/ui/headerFold.test.ts`) |
| `pnpm build` | OK |
| `E2E_PORT=48231 pnpm playwright test` | 63 passed, 69 skipped, 0 failed (baseline 59 / 67; new: 4 passed, 2 skipped = the screenshot test without `HEADER_HELP_SCREENSHOT_DIR`) |

### Header height (CSS px, read off the screenshots, about +-2 px; folded height is asserted 24-32 px by the e2e)

| Viewport | Expanded | Folded |
|---|---|---|
| 1440 x 900, DPR 2 | about 126 | 30 |
| 390 x 844 phone | about 179 | 30 |
| iPad Pro 11 (emulated) | about 179 | 30 |

### Screenshots (git-ignored, `artifacts/devlog-008/w13-dev-20261205T232321/screens/`)

Infinera PIC with its layer properties (`?lyp=` on a same-origin fixture path):
`chromium-desktop-1440-expanded.png`, `chromium-desktop-1440-folded.png`, `chromium-desktop-1440-help-1.png` (selection and layers sections), `chromium-desktop-1440-help-2.png` (LVS, collaboration, URL sections), `chromium-desktop-phone-expanded.png`, `chromium-desktop-phone-folded.png`, `chromium-ipad-expanded.png`, `chromium-ipad-folded.png`. Looked at all: the folded bar is one row, the layout redraws into the freed height with no blank or stretched strip, the side panel, layer panel, minimap and FAB are unaffected.

## Shortcuts verified (registration)

| Key | Where |
|---|---|
| Ctrl/Cmd+O, H, Esc (fullscreen) | App.svelte `KeyboardShortcutManager` |
| P, L, O | ViewerCanvas.svelte `KeyboardShortcutManager` |
| Arrow keys, Enter, Shift+Enter, G | `InputController` |
| F (tap/hold), C (tap/double/hold), M (tap/hold), hold E | `ViewerKeyModeController` |
| Ctrl/Cmd+K, Esc (comment/measurement) | ViewerCanvas.svelte handlers |
| Esc (clear selection), Alt/Ctrl/Shift+click, repeat click | picking (`levels.ts`, PickingLayer) |
| 1/2/3, O, F, Esc inside the LVS view | `LvsView.svelte` |
| Space+drag | `MouseController` |

## Handoff

- Branch `feature/devlog-008-header-help`, pushed, not merged.
- Two help lines describe features landing in parallel (layer panel dock, LVS column divider); the orchestrator verifies them at integration.
- Open: the folded session indicator is not covered by e2e (needs a live session server); it reuses the expanded header's stores and badge styles. On phones the expanded header still takes about 180 px; folding is the remedy.
