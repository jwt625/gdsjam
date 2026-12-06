# DevLog-008-04: Side Panel and Frontend Simplification

**Date**: 2026-12-05
**Status**: In progress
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
- Hidden in fullscreen mode (fullscreen means viewer only). Hidden in embed mode unless `?sidepanel=1` (or `true`) is in the URL.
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
export const sidePanel: Readable<{ collapsed: boolean; activeTabId: string; width: number }> & {
	open(tabId?: string): void;   // expand, optionally switching tab
	collapse(): void;
	toggle(tabId: string): void;  // rail-button behavior
	setWidth(px: number): void;   // clamped and persisted
};
```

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
- Row: type icon (photonics, digital, demo), name, size, badges `gz` (compressed) and `sch` (schematic available, `lvsUrl` set). Hover card: preview image, description, source, attribution, license.
- Search filter over name, description, attribution, folder and id.

### FE simplification (e)

- Tailwind v4: only App.svelte used utilities (`text-sm text-gray-400`, plus the embed message `text-gray-200 max-w-2xl text-xl font-semibold mb-2`). Replace with scoped CSS. Tailwind's preflight reset is global and every component relies on it (box sizing, margins, button resets), so it is kept as plain CSS inside `@layer base` in `app.css` (same cascade position as before; MIT attribution kept).
- Remove `pnpm` from runtime dependencies.
- Replace `pako` with `DecompressionStream('gzip')`.
- Replace `puppeteer` with Playwright (`@playwright/test` already a dev dependency) in `scripts/generate-previews.js` and `scripts/devlog-007/capture_diagnostics.mjs`.
- Keep pixi.js, rbush, gdsii, dxf-parser.

## TODO

- [ ] Baseline numbers (bundle gz, dependency count, gate)
- [ ] Example metadata: `folder`, `lvsUrl`, Infinera example, README entry, preview PNG
- [ ] `generate-previews.js` reads `examples.ts`, Playwright, local cache option
- [ ] `capture_diagnostics.mjs` on Playwright
- [ ] pako -> DecompressionStream, tests incl. gzip
- [ ] Tailwind/postcss removal, scoped CSS, preflight kept
- [ ] Remove `pnpm` runtime dependency
- [ ] Side panel shell, registry, persistence, resize
- [ ] Examples tab
- [ ] Files tab (picker, webkitdirectory fallback, Tauri, recent)
- [ ] App.svelte layout and viewer resize; FileUpload on the shared open path
- [ ] Unit tests (`tests/sidepanel/**`)
- [ ] E2E tests (`e2e/sidepanel/**`), screenshots desktop and iPad, landing and viewer
- [ ] Gate: vitest, check, biome, build, Playwright
- [ ] After numbers, remaining dependency list, handoff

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

## Measurement method

`node <scratch>/measure.mjs .` sums file sizes in `dist/assets` and gzips each file with Node `zlib.gzipSync(level 9)`. Dependency counts: keys of `dependencies`/`devDependencies` in `package.json`, and `ls node_modules/.pnpm | wc -l` after `pnpm install`.

## Cross-workstream requests

(filled in below as found)

## Handoff notes

(filled in at the end)
