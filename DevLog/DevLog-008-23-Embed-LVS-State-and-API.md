# DevLog-008-23: LVS State in Embeds, Lazy Monaco, postMessage Additions, Embed Polish

| Field | Value |
|---|---|
| Date | 2026-12-09 |
| Status | Implemented, gate green, PR open, not merged (2026-12-09) |
| Branch / worktree | `feature/embed-lvs-api` / `gdsjam-embed-lvs-api`, from `main` `549eb70` |
| E2E ports | 47391 (Playwright dev server), 47392 (dev server for screenshots), 47393 (production preview) |
| Context | [DevLog-008-19](DevLog-008-19-LVS-Tab-Merge-and-Deep-Links.md) (deep links), [DevLog-008-21](DevLog-008-21-Audit-Fixes.md) (no LVS URL state in embeds or sessions) |

## Request

An external static site embeds gdsjam.com in an iframe to show layouts with their LVS view, e.g. `/?url=<gds>&lvs=<lvs.json>&lyp=<lyp>&sidepanel=1&lvsmode=...&lvssel=...`. Three changes, nothing else:

1. Embeds ignored `lvsmode` / `lvssel` / `lvssvb`: DevLog-008-21 turned URL sync off in embeds, and the view read the URL only with sync on. Read them once as the view's initial state; URL writes stay off.
2. Every load (embeds included) downloaded the 3.8 MB Monaco chunk: index.html modulepreloaded it.
3. postMessage: `openExample`, `loadFile` with `lvsUrl` / `lypUrl`, `lvsSelect` in; `lvsSelection` out. Existing messages unchanged.

Scope addition (same PR, embed mode only; from a screenshot of the embedding site):

4. With `sidepanel=1` and an LVS manifest, the side panel opened on the Examples gallery. Open the LVS tab by default when a manifest is active (and with `lvsmode` / `lvssel`); without LVS, unchanged.
5. `gdsjam:rendered` once the first frame of a loaded file is drawn: `fileLoaded` arrived about 0.6-0.7 s before the progress overlay cleared, and the host waited a fixed 900 ms. `fileLoaded` unchanged.
6. Hide the FPS / Mem readout in embeds. No existing debug flag for it, so no `?perf=1` override was added.

## Design

- `urlState.viewStateFromSearch(search)`: the decoded state, or null without LVS view parameters.
- `lvsIntegration.ts` embed bridge: at install, an embedded page (`embed=true` or in an iframe) with LVS view parameters stores the decoded state as pending; `LvsDock` takes it once at mount (`takePendingViewState`) and passes it as `initialState` when URL sync is off. The start-up "open the LVS tab when ready" subscription is now `openViewWhenReady(firstLayoutOnly)`, shared with `lvsSelect`.
- `lvsSelect`: `requestViewState` applies it to the mounted view (`LvsView.applyState`, registered by `LvsDock`), or keeps it pending and opens the LVS tab once the manifest is ready (side panel shown). Unknown selections are ignored; `null` clears.
- `lvsSelection`: `LvsView` calls `onSelectionChange` when the user changes the pinned selection (not for `applyState`, so a parent that answers with `lvsSelect` does not loop); `LvsDock` forwards it to `notifyLvsSelection`; App posts it in embed mode.
- `loadFile` side files: `LvsSession.useForNextLayout(url)` and `LypSession.useForNextLayout(url)` set the pending URL that `?lvs=` / `?lyp=` already use for the first layout; cleared again when the layout load fails. A `loadFile` without side files calls the loader exactly as before.
- `openExample`: `openExampleInViewer`; `fileLoaded` with the example's layout URL, or `error`.
- LVS tab by default (item 4): `openLvsTabInEmbed` in `lvsIntegration.ts`, installed only when `isEmbeddedPage()`: once per layout, when the session is `loading` or `ready` for it, `sidePanel.open("lvs")` (if the side panel is shown). The tab shows the loading line, then the view. `isEmbeddedPage()` (`src/lib/embed/embedMode.ts`) is App's rule (`embed=true` or inside an iframe), shared with the LVS wiring and the renderer setup.
- `rendered` (item 5): `onFirstRender(gdsStore, ...)` (`src/lib/embed/renderedSignal.ts`) fires once per document after the store showed it rendering and then neither loading nor rendering (the moment the loading overlay is removed; the viewer clears `isRendering` 500 ms after progress 100), two animation frames later; skipped if another layout replaced it meanwhile. Payload `{ fileName }`.
- FPS readout (item 6): `OverlayLayer` option `showFps` (default true); `initializeViewerRenderer` passes `!isEmbeddedPage()`. The snapshot and `data-fps` keep the value; only the drawing (and `data-fps-rect`) is skipped.
- Monaco: removed the `manualChunks: { monaco: [...] }` entry. CodeEditor already imports Monaco dynamically; the manual chunk had also received Vite's preload helper, so the entry imported the chunk statically and index.html modulepreloaded it with its CSS.

## Results

Build (`pnpm build`, Vite 7.2.2), index.html head:

| | Before (`549eb70`) | After |
|---|---|---|
| Entry script | `index-*.js` 916.13 kB (gzip 295.17 kB) | `index-*.js` 920.47 kB (gzip 296.83 kB) |
| modulepreload | `monaco-*.js` 3,773.08 kB (gzip 972.58 kB) | none |
| Stylesheets at load | `monaco-*.css` 146.36 kB, `index-*.css` 88.39 kB | `index-*.css` 88.39 kB |
| Monaco chunk | loaded at start | `editor.main-*.js` 3,772.74 kB (gzip 972.27 kB) and `editor-*.css` 146.36 kB, loaded when the code editor opens |

Production preview check: a top-level `?url=` load requested only the entry, its CSS, the parse worker, `WebGLRenderer` and `OverlayLayer` chunks; holding E opened the editor, which then loaded `editor.main-*.js` and its CSS and showed the default script highlighted.

Tests:

- Full CI-equivalent run before the final commit: biome (src) exit 0 with the 72 warnings already on main, `pnpm check` exit 0, `pnpm test -- --run` 79 files, 640 passed, 3 skipped, `pnpm build` ok with no modulepreload in index.html.
- Unit: `tests/embed/embedApi.test.ts` (16: old messages unchanged, side files, `openExample`, `lvsSelect` validation, `lvsSelection`, `rendered`), `tests/embed/renderedSignal.test.ts` (2: once per layout after render and two frames, not for a replaced layout, not before rendering), `tests/lvs/embedBridge.test.ts` (11: decoding, read-once pending state with no URL write, top-level page unaffected, `lvsSelect` to open view or pending, selection listeners, LVS tab by default with a manifest only and only in embeds), `tests/lvs/viewInitialState.test.ts` (3: `LvsView` initial state, `applyState` without a user-selection report), `tests/overlays/OverlayLayer.test.ts` (+1: no FPS readout with `showFps: false`).
- E2E `e2e/lvs/lvs-embed.spec.ts` (desktop, about 4 s per test; parent page `e2e/lvs/embed-parent.html` served by the dev server on `localhost`, app on `127.0.0.1`, cross-origin and both loopback so Chromium's local-network-access check does not block the iframe): iframe `?example=infinera-pic&sidepanel=1&lvsmode=category&lvssel=comp:tx1_gain` opens the view with that pin, mode and layout highlight, iframe URL unchanged, no FPS readout; parent `lvsSelect` changes it without an echo; a tree click posts `lvsSelection`. Second test: `loadFile` with `lvsUrl` / `lypUrl` plus an immediate `lvsSelect` (pending, applied when the view opens), `rendered` after `fileLoaded` with the overlay gone (1331 ms after `fileLoaded` on the dev server), invalid requests, and `openExample` reopening the LVS tab by default after the user switched to Examples. With the initial-state line reverted the first test fails (`data-pin` empty).
- Screenshot check (dev server, 1400x850 parent): `?url=&lvs=&lyp=&sidepanel=1` in an iframe shows the LVS tab, the fitted layout and no FPS readout at the moment `rendered` arrives (`fileLoaded` at 840 ms, `rendered` at 1872 ms after page start).

## Not done

- No origin allowlist for incoming messages (outgoing still posts to `"*"`), as before.
- `lvsSelect` sent while a `loadFile` is in flight but before its loading state starts may open the view on the previous layout; parents should send it after `fileLoaded` (README says so).
