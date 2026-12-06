# DevLog-008-04: Side Panel and Frontend Simplification

**Date**: 2026-12-05
**Status**: Implemented, gate green, handed back to the orchestrator (2026-12-05)
**Workstream**: W4 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md), requirements (e) and (f), contract C4 (example metadata `lvsUrl`, `folder`)
**Branch / worktree**: `feature/devlog-008-sidepanel` / `gdsjam-sidepanel`, forked from trunk `feature/devlog-008-integration@086757d`
**Dev/E2E port**: 48141

## Scope

Owned files: `src/components/sidepanel/**` (new), `src/lib/examples/**`, `src/components/ui/FileUpload.svelte`, `src/App.svelte`, `package.json`, `pnpm-lock.yaml`, styling config (`tailwind.config.js`, `postcss.config.js`, `src/app.css`), `scripts/generate-previews.*`, `public/previews/**`, `tests/sidepanel/**`, `e2e/sidepanel/**`. Also allowed: `scripts/devlog-007/capture_diagnostics.mjs` (puppeteer swap only).

Not touched: renderer, parser, overlays, minimap, HeaderBar, stores, `src/lib/tauri/**`, `src-tauri/**`. Requests for those go under "Cross-workstream requests".

## Design

### Layout

- `App.svelte`: `main.app-main` (column) = HeaderBar, `div.app-body` (row), footer. `app-body` = `SidePanel` + `div.viewer-wrapper` (flex 1, `min-width: 0`). The landing page (`upload-overlay`, absolute inside `viewer-wrapper`) and the viewer both sit to the right of the panel.
- The panel is in normal flow (pushes the viewer), not an overlay. The floating panels (layers, minimap, performance, participants, comments) stay `position: fixed` with their own z-index and can be dragged over it.
- Hidden in fullscreen mode (fullscreen means viewer only) and in code-editor mode (the editor layout covers the window). Hidden in embed mode unless `?sidepanel=1` (or `true`) is in the URL.
- Viewer resize: a `ResizeObserver` on `viewer-wrapper` in `App.svelte` dispatches the existing `viewer-resize` CustomEvent on `.viewer-container`, the same mechanism the code editor toggle already uses. No ViewerCanvas change is needed with the Pixi renderer.

### Panel

- Left icon rail (32 px, always visible while the panel is shown) with one button per registered tab. Clicking the active tab collapses the panel; clicking another tab opens it on that tab.
- Content area with a 4 px drag handle on its right edge. Width clamped to [200, min(640, 60% of the window)] px. Double-click on the handle resets the default width (280 px).
- Persisted in `localStorage` key `gdsjam_side_panel` as `{ width, collapsed, activeTabId }`. With no stored state, the panel starts open on windows at least 1024 px wide and collapsed below that.
- Styling matches the floating panels: `rgba(0,0,0,0.9)`-class dark background, `#333/#444` borders, monospace 12 px, `#4a9eff` accent, no border radius, details in `title` tooltips or a hover card.

### Tab registration API

Module `src/components/sidepanel/sidePanelRegistry.ts` (re-exported from `src/components/sidepanel/index.ts`). Svelte stores, so it works from `.ts` and `.svelte` files.

```ts
import type { Component } from "svelte";

export interface SidePanelTab {
	/** Stable unique id, also used to persist the active tab. */
	id: string;
	/** Plain-words label shown in the rail tooltip and the panel header. */
	title: string;
	/** SVG path data for a 24x24 stroke icon (stroke="currentColor", fill="none"). */
	icon: string;
	/** Sort key; lower first. Built-ins: files 10, examples 20. */
	order?: number;
	/** Svelte 5 component rendered as the tab body. Receives SidePanelTabProps. */
	component: Component<SidePanelTabProps>;
}

export interface SidePanelTabProps {
	/** True while this tab is the visible one (panel open and tab active). */
	active: boolean;
}

/** Add a tab (or replace one with the same id). Returns an unregister function. */
export function registerSidePanelTab(tab: SidePanelTab): () => void;
/** Remove a tab by id. */
export function unregisterSidePanelTab(id: string): void;
/** Sorted list of registered tabs. */
export const sidePanelTabs: Readable<SidePanelTab[]>;
/** Panel state and commands. */
export const sidePanel: Readable<SidePanelState> & {
	open(tabId?: string): void;   // expand, optionally switching tab
	collapse(): void;
	toggle(tabId: string): void;  // rail-button behavior
	setWidth(px: number): void;   // clamped and persisted
	reload(): void;               // re-read localStorage
	snapshot(): SidePanelState;
};
export interface SidePanelState { collapsed: boolean; activeTabId: string; width: number }
/** The tab actually shown: the requested one if registered, else the first registered tab. */
export const activeSidePanelTab: Readable<SidePanelTab | null>;

// Files tab: openers for non-layout files (src/components/sidepanel/fileHandlers.ts)
export interface SidePanelFile { name: string; path: string; read(): Promise<ArrayBuffer> }
export interface FileHandler {
	id: string;
	label: string;                       // tooltip, e.g. "Open schematic"
	test(fileName: string): boolean;
	open(file: SidePanelFile): Promise<void>;
}
export function registerFileHandler(handler: FileHandler): () => void;
```

All of the above is exported from `src/components/sidepanel/index.ts`.

Later workstreams register from their own modules, for example in an `onMount` of a component that only exists when its data is loaded:

```ts
import { registerSidePanelTab, sidePanel } from "../sidepanel";
import LvsTab from "./LvsTab.svelte";
const unregister = registerSidePanelTab({ id: "lvs", title: "Schematic", icon: "M4 4h16v16H4z", order: 40, component: LvsTab });
sidePanel.open("lvs");
// on teardown: unregister();
```

If the active tab is unregistered, the panel falls back to the first remaining tab.

### File open path (shared)

`src/lib/examples/openInViewer.ts`:

- `openLayoutBuffer(buffer, fileName)`: gunzip when the name ends in `.gz` (native `DecompressionStream`), `loadGDSIIFromBuffer`, clear comments, then collaboration sync (host in session: `uploadFile`; not in session: `storePendingFile`; viewer in session: nothing). This is the DevLog-001-12 rule, now in one place.
- `openExampleInViewer(example)`: the landing-page card handler moved here unchanged in behavior (`loadExample` + sync). Both the landing cards and the Examples tab call it. A shared `exampleLoadingId` store disables both while one example loads.
- `canOpenFiles` derived store: false for a session viewer (only the host opens files), matching the Ctrl/Cmd+O rule.

File handlers for non-layout files (`.lvs.json`): `registerFileHandler({ id, test(name), open(file) })` in `src/components/sidepanel/fileHandlers.ts`. W6 registers the schematic manifest handler. Without a handler the Files tab shows the file disabled with a tooltip.

### Files tab

- Source adapters producing one tree node type (`dir` with lazy `loadChildren`, `file` with `size` and `read(): Promise<ArrayBuffer>`):
  - Chromium: `window.showDirectoryPicker()`, lazy per-directory listing.
  - Firefox/Safari (no picker): hidden `<input type="file" webkitdirectory multiple>`, tree built from `webkitRelativePath`.
  - Tauri: `@tauri-apps/plugin-dialog` `open({ directory: true })` and `@tauri-apps/plugin-fs` `readDir`/`readFile`, lazy listing. Needs the `fs:allow-read-dir` capability (cross-workstream request).
- Shown files: `.gds`, `.gdsii`, `.gds.gz`, `.dxf`, `.lvs.json` (case-insensitive). Dot-directories and `node_modules` are skipped.
- Recent files for this page session (in memory, max 12, newest first, de-duplicated by path). Click re-opens from the retained handle.

### Examples tab

- Tree from the new `folder` field (`photonics/gdsfactory`, `photonics/reconstructions`, `digital/tinytapeout`, `digital/ihp`, `demo`), folders expanded by default.
- Row: type icon (photonics, digital, demo), name, size, badges `GZ` (compressed) and `SCH` (schematic available, `lvsUrl` set), each with a `title` tooltip. Hover card (250 ms delay, mouse or keyboard focus, kept inside the window): preview image (hidden if it fails to load), name, description, size, source host, credit, license, schematic availability.
- Search filter over name, description, attribution, folder and id.

### FE simplification (e)

- Tailwind v4: only App.svelte used utilities (`text-sm text-gray-400`, plus the embed message `text-gray-200 max-w-2xl text-xl font-semibold mb-2`). Replace with scoped CSS. Tailwind's preflight reset is global and every component relies on it (box sizing, margins, button resets), so it is kept as plain CSS inside `@layer base` in `app.css` (same cascade position as before; MIT attribution kept).
- Remove `pnpm` from runtime dependencies.
- Replace `pako` with `DecompressionStream('gzip')`.
- Replace `puppeteer` with Playwright (`@playwright/test` already a dev dependency) in `scripts/generate-previews.js` and `scripts/devlog-007/capture_diagnostics.mjs`.
- Keep pixi.js, rbush, gdsii, dxf-parser.

## TODO

- [x] Baseline numbers (bundle gz, dependency count, gate)
- [x] Example metadata: `folder`, `lvsUrl`, Infinera example, README entry, preview PNG
- [x] `generate-previews.js` reads `examples.ts`, Playwright, local cache option
- [x] `capture_diagnostics.mjs` on Playwright
- [x] pako -> DecompressionStream, tests incl. gzip
- [x] Tailwind/postcss removal, scoped CSS, preflight kept
- [x] Remove `pnpm` runtime dependency
- [x] Side panel shell, registry, persistence, resize
- [x] Examples tab
- [x] Files tab (picker, webkitdirectory fallback, Tauri, recent)
- [x] App.svelte layout and viewer resize; FileUpload on the shared open path
- [x] Unit tests (`tests/sidepanel/**`)
- [x] E2E tests (`e2e/sidepanel/**`), screenshots desktop and iPad, landing and viewer
- [x] Gate: vitest, check, biome, build, Playwright
- [x] After numbers, remaining dependency list, handoff

## Progress

### 2026-12-05 19:05 - Baseline at 086757d

| Check | Result |
|---|---|
| Vitest | 26 files, 177 tests passed |
| `pnpm check` | 0 errors, 0 warnings |
| Biome (`./src`) | 76 warnings, 1 info |
| Build | OK |

Bundle (gzip level 9 over `dist/assets`, script in "Measurement method"):

| Item | Raw B | Gzip B |
|---|---|---|
| Main entry `index-*.js` | 864,688 | 262,873 |
| App CSS `index-*.css` | 58,825 | 11,190 |
| All JS (100 files, incl. Monaco) | 14,754,704 | 3,598,697 |
| All CSS (incl. Monaco) | 205,189 | 33,949 |

Dependencies: 14 runtime + 23 dev direct; 334 entries in `node_modules/.pnpm`.

### 2026-12-05 19:05 - Examples metadata (commit `3d07ab9`)

- `Example` gains `folder?: string` and `lvsUrl?: string`. Folders: `photonics/gdsfactory` (UBC grating coupler and Y-branch; PIC Example and PIC Component Showcase, both verified to carry kfactory/gdsfactory `$$$CONTEXT_INFO$$$` metadata: the showcase from the local cache, the PIC Example from one 8 KB range request), `photonics/reconstructions` (Infinera), `digital/tinytapeout`, `digital/ihp` (SG13G2 cells), `demo` (antennas).
- New example `infinera-pic` as specified. HEAD checks (one request each): GDS 2,136,354 B (matches the cached copy byte count, 2.04 MiB), manifest 577,692 B; both return 200 with CORS for an `Origin: https://gdsjam.com` request. Note: the master plan records the manifest at 566,238 B; the live file is the W5 re-upload.
- Display names can contain `/` ("Tb/s"). `loadExample` now replaces `\ / : * ? " < > |` with `-` in the derived file name (`Infinera_1.6_Tb-s_PIC_(reconstruction).gds`). Unit-tested.
- `EXAMPLES_README.md`: inserted an Infinera section and two steps (folder/lvsUrl, preview command) under "Adding New Examples". Nothing else changed.
- Preview `public/previews/infinera-pic.png` (1200 x 800, DPR 2, embed mode, top cell `infinera_pic` chosen automatically) generated by `scripts/generate-previews.js --only infinera-pic --offline --file infinera-pic=<cache>/infinera_pic_layout.gds` from the main checkout's cache. No network download. Looked at: full die visible.

### 2026-12-05 19:10 - Frontend simplification (commit `1221831`)

- Tailwind v4 usage audit: of the 41 utilities Tailwind emitted (it scans every word in the sources), only 7 were used as classes without a scoped definition, all in `App.svelte` (`text-sm text-gray-400` on the footer; `text-gray-200 max-w-2xl`, `text-xl font-semibold mb-2` on the embed placeholder). Replaced with scoped classes using the same v4 values (oklch colors, line heights). Checked with a script over `class=`, `class:`, `classList` and `className` in `src/**`; no dynamic class expressions exist.
- Tailwind preflight is a global reset that every component depends on. It is kept as plain CSS in `@layer base` in `app.css` (same cascade position as Tailwind's `@layer base`, so unlayered component and Monaco styles still win). The `--theme()` font stacks were resolved to the literal default stacks. One biome-ignore comment for the preflight `[hidden] { display: none !important }`.
- Removed `tailwindcss`, `@tailwindcss/postcss`, `postcss`, `postcss.config.js`, `tailwind.config.js`, `pnpm` (runtime dependency; `tauri.conf.json` calls the global `pnpm` CLI, unaffected), `pako`, `@types/pako`, `puppeteer`.
- `pako.inflate` replaced by `src/lib/examples/gunzip.ts` (`DecompressionStream("gzip")` via `new Response(bytes).body`; `Blob.stream()` is missing in jsdom). Clear error if the API is absent. New tests: gzip round trip, gzip example load, corrupt gzip -> `DecompressionError`.
- Puppeteer -> Playwright (`chromium` from `@playwright/test`, already a dev dependency) in `scripts/generate-previews.js` and `scripts/devlog-007/capture_diagnostics.mjs`. Straightforward: `networkidle0` -> `networkidle`, `uploadFile` -> `setInputFiles`, `setViewport` -> context viewport.
- `generate-previews.js` now imports `src/lib/examples/examples.ts` (Node type stripping) instead of a hand-kept list; writes to the file named by `previewOverviewUrl`; skips existing previews unless `--force` (protects the hand-captured ones); `--only`, `--cache-dir`, `--file id=path`, `--offline`; serves local files through `page.route`; embed mode so the canvas is the whole 600 x 400 viewport; picks the single design top cell when the top-cell prompt appears.

#### Tauri webview check for `DecompressionStream("gzip")`

Source: MDN browser-compat-data `api/DecompressionStream.json` (fetched 2026-12-05): constructor and `gzip` format added in Chrome 80, Edge mirrors Chrome, Firefox 113, Safari 16.4, Safari iOS mirrors Safari.

| Webview | Engine | Result |
|---|---|---|
| Windows | WebView2 (Chromium, evergreen) | Supported (Chromium 80+) |
| macOS | WKWebView = the system WebKit, which tracks the installed Safari | Supported with Safari 16.4+: built into macOS 13.3+, and installable on macOS 11 Big Sur and 12 Monterey (Apple security note HT213671, Safari 16.4, 2023-03-27, "Available for: macOS Big Sur and macOS Monterey"). Not available on macOS 10.15 and earlier. |
| Linux | WebKitGTK | Not checked (out of scope) |

`tauri.conf.json` sets no `minimumSystemVersion`, so the Tauri default applies (value not checked here). On a macOS without Safari 16.4, opening a `.gz` example shows "This browser cannot decompress .gz files ..."; uncompressed files are unaffected.

### 2026-12-05 19:15 - Side panel (commit `59dd7bc`)

- Files: `src/components/sidepanel/` (`SidePanel.svelte`, `sidePanelRegistry.ts`, `builtinTabs.ts`, `fileHandlers.ts`, `icons.ts`, `index.ts`, `examples/ExamplesTab.svelte`, `examples/exampleTree.ts`, `files/FilesTab.svelte`, `files/fileTree.ts`, `files/directorySources.ts`, `files/recentFiles.ts`), `src/lib/examples/openInViewer.ts`.
- `FileUpload.svelte` example cards now call `openExampleInViewer` (moved, unchanged behavior); the loading id is a shared store, so cards and the Examples tab disable together.
- `App.svelte`: `app-body` row with `SidePanel` + `viewer-wrapper`; `ResizeObserver` on `viewer-wrapper` dispatches `viewer-resize` on `.viewer-container` (rAF-debounced). ViewerCanvas is unchanged.
- Files tab opens layouts through `openLayoutBuffer` (gunzip `.gz`, load, reset comments like Ctrl/Cmd+O, collaboration sync). Session viewers see rows disabled with "Only the session host can open files".
- Tauri folder listing: `@tauri-apps/plugin-dialog` `open({ directory: true })` and `@tauri-apps/plugin-fs` `readDir`/`readFile`, path joining with `@tauri-apps/api/path` `join`. Type-checks (`pnpm check` covers `src/lib/tauri` and the new code). Not run in a desktop build; needs `fs:allow-read-dir` (see requests). No file sizes on desktop (would need `stat` and another permission).
- Verified visually (screenshots below): sharp corners, dense rows, panel beside the landing page and beside the viewer, hover card inside the window, iPad starts collapsed.

### 2026-12-05 19:20 - Gate (log `artifacts/devlog-008/w4-sidepanel/gate-20261205-191953.log`, git-ignored)

| Check | Baseline 086757d | After 59dd7bc |
|---|---|---|
| Vitest | 26 files, 177 tests | 30 files, 206 tests, all pass |
| `pnpm check` | 0 / 0 | 0 errors, 0 warnings |
| Biome `./src` | 76 warnings, 1 info | 76 warnings, 1 info (none in W4 files) |
| Build | OK | OK |
| Playwright (`E2E_PORT=48141`, desktop + iPad) | 12 | 24 passed (12 existing + 12 new) |
| Production test-API audit | 0 markers | 0 markers in 105 assets |

New E2E (`e2e/sidepanel/side-panel.spec.ts`, both projects): open/collapse/tab switch/drag-resize/persist across reload/landing beside panel; Examples tree folders, badges, size, search, hover card (desktop), click loads the Infinera entry (URL routed to a committed fixture; all other external requests aborted), canvas widens on collapse; gzip example through the native decompressor; Files tab webkitdirectory fallback (`showDirectoryPicker` removed, real temp folder through the file chooser: filters `.txt` and `.git/`, `.lvs.json` disabled without handler, nested `.gds.gz` opens, recent list); File System Access path with a stubbed picker (lazy folders, skips `.cache`); embed mode hides the panel unless `?sidepanel=1`. The tests ignore one console error that appears only without a local `.env` ("VITE_FILE_SERVER_URL is not configured").

Screenshots (git-ignored, `artifacts/devlog-008/w4-sidepanel/screenshots/`, written when `SIDE_PANEL_SCREENSHOT_DIR` is set): `chromium-{desktop,ipad}-landing.png`, `-viewer.png`, `-viewer-collapsed.png`, `-files.png`, `chromium-desktop-examples-hover.png`.

### Bundle and dependencies (gzip level 9, see method)

| Item | Baseline 086757d | Deps removed 1221831 | Final 59dd7bc |
|---|---|---|---|
| Main entry JS raw / gz (B) | 864,688 / 262,873 | 843,421 / 255,326 | 870,879 / 264,493 |
| App CSS raw / gz (B) | 58,825 / 11,190 | 49,601 / 9,493 | 56,713 / 10,730 |
| All JS raw / gz (B) | 14,754,704 / 3,598,697 | 14,733,437 / n/a | 14,770,077 / 3,602,465 |
| All CSS raw / gz (B) | 205,189 / 33,949 | n/a | 203,077 / 33,489 |
| Direct dependencies (runtime + dev) | 14 + 23 = 37 | 12 + 18 = 30 | 12 + 18 = 30 |
| Packages in `pnpm-lock.yaml` | 416 | 314 | 314 |

- Simplification alone: entry JS -21.3 KB raw / -7.5 KB gz (pako), app CSS -9.2 KB raw / -1.7 KB gz (Tailwind theme/utility layers; preflight kept), -7 direct and -102 locked packages.
- Side panel: +27.5 KB raw / +9.2 KB gz JS, +7.1 KB raw / +1.2 KB gz CSS. Two new lazy chunks (6.3 KB fs plugin, 0.2 KB dialog plugin) load only in the desktop app.

### Remaining dependencies and their users

| Dependency | Kind | Used by |
|---|---|---|
| `@tauri-apps/api` | runtime | `src/lib/tauri` (invoke, events), side panel desktop folder listing (`path.join`) |
| `@tauri-apps/plugin-dialog` | runtime | side panel desktop folder picker (previously no TS user; Rust side uses the plugin) |
| `@tauri-apps/plugin-fs` | runtime | `src/lib/tauri` `readFile`, side panel desktop `readDir`/`readFile` |
| `dxf-parser` | runtime | `src/lib/converters` (DXF import); W1/W8 retire later |
| `gdsii` | runtime | `src/lib/gds` parser, `tests/gds`; W1 retires |
| `monaco-editor` | runtime | `src/components/code` (Python editor) |
| `pixi.js` | runtime | `src/lib/renderer/**` (main view, overlays, overview, viewport), `tests/renderer`; W2/W3/W8 retire |
| `qrcode` | runtime | `src/components/ui/HeaderBar` (session QR) |
| `rbush` | runtime | `src/lib/spatial`; W1/W2 retire |
| `y-protocols`, `y-webrtc`, `yjs` | runtime | `src/lib/collaboration`, `tests/collaboration` |
| `@biomejs/biome` | dev | lint/format |
| `@playwright/test` | dev | E2E, preview and diagnostics scripts, bench |
| `@sveltejs/vite-plugin-svelte`, `svelte`, `svelte-check`, `@tsconfig/svelte`, `typescript`, `vite` | dev | build and type check |
| `vitest`, `@vitest/ui`, `jsdom` | dev | unit tests (`jsdom` is the environment, `@vitest/ui` for `pnpm test:ui`) |
| `@tauri-apps/cli` | dev | desktop build |
| `@types/node`, `@types/qrcode`, `@types/rbush` | dev | types |
| `husky`, `lint-staged` | dev | pre-commit |
| `ws` | dev | `server/` signaling code |

## Measurement method

After `pnpm build`, sum file sizes in `dist/assets` and gzip each file with Node `zlib.gzipSync(buffer, { level: 9 })`; "main entry" is the largest `index-*.js`. The script (not committed, no owned location for it):

```js
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const dir = path.resolve(process.argv[2], "dist/assets"); let js = 0, jsgz = 0, css = 0, cssgz = 0;
for (const f of fs.readdirSync(dir)) { const b = fs.readFileSync(path.join(dir, f)); const g = zlib.gzipSync(b, { level: 9 }).length;
  if (f.endsWith(".js")) { js += b.length; jsgz += g; } if (f.endsWith(".css")) { css += b.length; cssgz += g; }
  if (f.startsWith("index-")) console.log(f, b.length, g); }
console.log({ js, jsgz, css, cssgz });
```

Dependency counts: keys of `dependencies`/`devDependencies` in `package.json`; locked packages = entries under `packages:` in `pnpm-lock.yaml`. (`node_modules/.pnpm` kept 334 entries after `pnpm remove`, so it is not used.) The intermediate column was built from `git archive 1221831` with the same `node_modules`.

## Cross-workstream requests

1. **ViewerCanvas: no change needed.** The panel resizes the viewer through the existing `viewer-resize` CustomEvent on `.viewer-container` (dispatched by `App.svelte` from a `ResizeObserver`). Request to W2/W8: the WebGL2 renderer wiring in ViewerCanvas must keep handling `viewer-resize` (or observe its own container) so docking, collapsing and resizing the panel resizes the canvas.
2. **W2/W3 (renderer, overlays):** after `triggerResize()` the Pixi canvas grows, but the grid is not redrawn for the new width until the next pan/zoom (seen after collapsing the panel on iPad: grid stops at the old right edge). Same code path as the code-editor toggle. The new renderer and overlays should redraw on resize.
3. **Orchestrator (`src-tauri/capabilities/default.json`):** add `{ "identifier": "fs:allow-read-dir", "allow": [{ "path": "$HOME/**" }] }` so the desktop Files tab can list folders. Without it the tab shows "Could not list <folder>: ...". `dialog:allow-open` already covers the folder picker; `fs:allow-read-file` on `$HOME/**` covers reading.
4. **W6 (LVS):** register the schematic manifest opener for the Files tab with `registerFileHandler({ id: "lvs", label: "Open schematic", test: (n) => n.toLowerCase().endsWith(".lvs.json"), open })`, read `Example.lvsUrl` for examples, and add the LVS tab with `registerSidePanelTab`. Until then `.lvs.json` rows are listed but disabled with "No viewer for this file type yet".
5. **W7 (picking):** add the Hierarchy tab with `registerSidePanelTab({ id: "hierarchy", order: 30, ... })`.
6. **W2/W3, observed, pre-existing:** on the iPad E2E project a white rectangle is drawn inside the Pixi canvas at the top right (about 240 x 150 CSS px). It also appears in embed mode where the side panel is absent, so it is not caused by this branch. The E2E server runs with `VITE_ENABLE_COMPLETE_OVERVIEW=true`; not investigated further.

## Handoff notes

- Branch `feature/devlog-008-sidepanel`, commits `ec3a6d7` (plan), `1221831` (deps), `3d07ab9` (examples), `59dd7bc` (side panel), plus this DevLog update. Merges cleanly onto the trunk at `086757d` (it is a descendant).
- Tab API and file-handler API: see "Tab registration API" and `src/components/sidepanel/index.ts`.
- Open issues:
  - Desktop (Tauri) folder listing is untested at runtime and needs request 3.
  - Touch devices get no hover card (the details are in the landing cards); rows still show name, size and badges.
  - The floating participant list defaults to `left: 10px`, so it covers the rail when a session starts; it is draggable (floating panels were not changed).
  - Example folder labels are lower-case path segments (`gdsfactory`, `tinytapeout`, `ihp`). Rename in `examples.ts` if other wording is wanted.
  - `generate-previews.js` needs Node 23.6+ or `--experimental-strip-types` on Node 22 (prints an ExperimentalWarning on 23).

