<div align="center">
  <a href="https://gdsjam.com"><img src="public/icon.svg" alt="GDSJam Icon" width="128" height="128"></a>

  # GDSJam

  Web-based live collaborative GDSII viewer for semiconductor layout visualization.

  [https://gdsjam.com](https://gdsjam.com)

  [![CI](https://github.com/jwt625/gdsjam/actions/workflows/ci.yml/badge.svg)](https://github.com/jwt625/gdsjam/actions/workflows/ci.yml)
  [![Deploy](https://github.com/jwt625/gdsjam/actions/workflows/deploy.yml/badge.svg)](https://github.com/jwt625/gdsjam/actions/workflows/deploy.yml)
  [![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue.svg)](https://www.typescriptlang.org/)
  [![Svelte](https://img.shields.io/badge/Svelte-5-orange.svg)](https://svelte.dev/)
</div>

## Overview

GDSJam is a GDSII and DXF file viewer available as both a web application and desktop app. Built for academics, chip design newcomers, and the photonics community to promote open-source EDA culture.

**Web Version:** Client-side processing in the browser - your files never leave your device.

**Desktop App:** Native application with file watching and auto-reload capabilities for local development workflows.


## Screenshots

<div align="center">
  <img src="https://github.com/user-attachments/assets/c0d59be0-041d-4304-bdfd-73290eb19fbb" alt="GDSJam Desktop View" height="400">
  <img src="https://github.com/user-attachments/assets/11b228d6-d98c-46f3-8a74-e3ca1c8e5257" alt="GDSJam Mobile View" height="400">
  <br>
  <sub>Desktop view (left) and mobile view (right)</sub>
</div>


<div align="center">
<img width="1200" alt="image" src="https://github.com/user-attachments/assets/972d2bff-0e26-4e63-a74a-0d8e0473cac8" />
  <br>
  <sub>A collaborative session with comments</sub>
</div>

## Features

- **GDSII/DXF viewing** with a WebGL2 renderer: complete layouts, no polygon budget or depth limit
- **Hierarchy-aware picking**: click to select an instance, choose the hierarchy level, browse and search the cell tree in the Hierarchy tab
- **Interactive LVS** (layout vs schematic correspondence) for layouts that come with a schematic manifest: component tree, schematic and report on the left, highlighted layout on the right
- **KLayout layer properties** (`.lyp`): layer names, groups, colors, fill patterns and default-hidden layers
- **Fill styles**: solid, KLayout dither and hatch patterns, or outline
- **Layer panel and minimap** docked at the right edge by default (windows at least 1024 px wide, first visit) or floating, with visibility controls and sync option; docked, they minimize to icons on a rail at the right edge; movable menu button
- **Side panel** with Files and Examples tabs, organized like a file directory
- **P2P collaboration** via WebRTC + Y.js (shareable sessions, host/viewer model, viewport sync)
- **Interactive minimap** showing all participants' viewports
- **Mobile-friendly** with touch controls
- **Desktop app** with file watching and auto-reload (macOS, Windows, Linux)

## Technology Stack

- **Frontend**: Svelte 5 + TypeScript + Vite
- **Rendering**: hand-written WebGL2 renderer, one instanced draw per cell and layer
- **GDSII Parsing**: typed-array binary reader in a Web Worker; [gdsii](https://github.com/TinyTapeout/gdsii) by TinyTapeout for the legacy parser (`VITE_PARSER=legacy` builds)
- **Triangulation**: [earcut](https://github.com/mapbox/earcut), once at load
- **Desktop**: [Tauri](https://tauri.app/) v2 (Rust + system WebView)
- **Collaboration**: [Y.js](https://yjs.dev/) over WebRTC
- **Tooling**: Biome, Vitest, Playwright, Husky

## Development

### Web Version

```bash
# Install dependencies
pnpm install

# Start dev server
pnpm dev

# Run type checking
pnpm check

# Run linter
pnpm lint

# Run unit tests
pnpm test

# Run browser tests (Playwright; first run: pnpm test:e2e:install)
pnpm test:e2e
```

## URL parameters

| Parameter | Effect |
|---|---|
| `?url=<GDS_URL>` | Load a remote GDSII file (the host must allow cross-origin fetches) |
| `?example=<id>` | Open a built-in example (for example `infinera-pic`) with its layer properties and LVS manifest; with `lvsmode`, `lvssel`, `lvssvb`, `lvsview` the LVS view opens at that selection (the address bar keeps these while the view is open) |
| `?lvs=<URL>` | Load an LVS manifest (`.lvs.json`) for the layout and enable the LVS view |
| `?lyp=<URL>` | Apply a KLayout layer properties file (`.lyp`) to the first layout loaded |
| `?embed=true` | Embed mode: viewer only (see below) |
| `?sidepanel=true` | With `embed=true`, keep the side panel |

## Embedding (iframe)

GDSJam can be embedded into any webpage as an interactive, zoomable “image-like” viewer.

### Basic embed

- Use `?embed=true` to enable embed mode (viewer-only UI)
- Use `?url=<GDS_URL>` to load a remote GDS file

Example:

```html
<iframe
  src="https://gdsjam.com/?embed=true&url=https://example.com/chip.gds"
  width="800"
  height="600"
  style="border: 1px solid #333; border-radius: 8px;"
></iframe>
```

### LVS view in an embed

With `sidepanel=1` the side panel opens on the LVS tab whenever an LVS manifest is loaded for the
layout (otherwise it behaves as before), and `lvsmode`, `lvssel`, `lvssvb`, `lvsview` in the iframe
URL open the LVS view at that selection. An embed reads them once and never writes the iframe URL. Embeds
do not show the FPS / memory readout.

```html
<iframe
  src="https://gdsjam.com/?url=https://example.com/chip.gds&lvs=https://example.com/chip.lvs.json&lyp=https://example.com/chip.lyp&sidepanel=1&lvsmode=component&lvssel=comp:tx1_gain"
  width="1200"
  height="700"
></iframe>
```

- `lvsmode`: `component` (default), `category`, `subsystem`
- `lvssel`: `comp:<component id>`, `cat:<category id>`, `hier:<hierarchy id>`, `subcat:<hierarchy id>|<category id>` (URL-encode the value)
- `lvssvb`: schematic view box `x,y,w,h` (in the coordinates of the `lvsview` view)
- `lvsview`: nested schematic view id (manifests with `schematic.views`; absent: the root view; without it a
  selection opens in the view that holds it)
- `?example=<id>` works in place of `url`/`lvs`/`lyp`

### CORS requirement for `url=`

If you use `?url=...`, the remote server hosting the `.gds/.gdsii` must allow cross-origin fetches.
If it doesn’t, the embed will fail with a CORS/network error.

### Hosting headers (required for embedding)

Embedding is controlled by **HTTP response headers** from your hosting/CDN:

- Do not send `X-Frame-Options: DENY` or `X-Frame-Options: SAMEORIGIN`
- If you use CSP, ensure `Content-Security-Policy` does not include a restrictive `frame-ancestors`
  directive (or set it to allow your embedding sites)

### Optional: postMessage API

When embedded, the iframe listens for messages from the parent page:

- Load file: `{ type: "gdsjam:loadFile", url: "https://example.com/chip.gds", lvsUrl?, lypUrl? }`
  (`lvsUrl` / `lypUrl` apply that LVS manifest / layer properties file to this layout)
- Open a built-in example: `{ type: "gdsjam:openExample", id: "infinera-pic" }`
- Select in the LVS view: `{ type: "gdsjam:lvsSelect", sel: "comp:tx1_gain", mode?: "component" }`
  (`sel` as in `lvssel`, `null` clears; with no view open it is kept and the LVS tab opens once the
  manifest is ready; send it after `fileLoaded`; needs `sidepanel=1`)
- Get state: `{ type: "gdsjam:getState" }`

The iframe sends messages to the parent:

- `{ type: "gdsjam:ready" }`
- `{ type: "gdsjam:fileLoaded", url, fileName? }` (also after `openExample`, with the example's layout URL)
- `{ type: "gdsjam:rendered", fileName? }` once per loaded layout, when its first render is on screen (loading overlay gone); later than `fileLoaded`
- `{ type: "gdsjam:error", message }` (failed loads and invalid requests)
- `{ type: "gdsjam:state", state }`
- `{ type: "gdsjam:lvsSelection", sel, mode }` when the user selects in the LVS view (`sel` as in `lvssel`, `null` when cleared; not sent for `lvsSelect`)

Example parent code:

```html
<iframe id="gds" src="https://gdsjam.com/?embed=true" width="800" height="600"></iframe>
<script>
  const iframe = document.getElementById("gds");
  window.addEventListener("message", (ev) => {
    if (!ev.data || !ev.data.type) return;
    console.log("from iframe:", ev.data);
  });
  iframe.addEventListener("load", () => {
    iframe.contentWindow.postMessage(
      { type: "gdsjam:loadFile", url: "https://example.com/chip.gds" },
      "*",
    );
  });
</script>
```

### Desktop App

**Prerequisites:**
- [Rust](https://www.rust-lang.org/tools/install) (for Tauri backend)
- All web dependencies (pnpm install)

```bash
# Run desktop app in development mode (with hot reload)
pnpm tauri:dev

# Build production desktop app
pnpm tauri:build
```

**Desktop Features:**
- Native file picker with GDS/DXF filters
- File watching with auto-reload (500ms debounce)
- Path persistence across app restarts
- All web features included

See [src-tauri/README.md](src-tauri/README.md) for detailed desktop app documentation.

## Architecture

- **Coordinate System**: Database units with Y-up Cartesian convention (typically µm, but depends on file)
- **Geometry**: typed arrays, triangulated once at load; cell hierarchy and arrays stay compact (no flattening, no array expansion)
- **Rendering**: one instanced WebGL2 draw per cell and layer, bounding-box culling, proxy boxes for cells too small to see
- **Picking**: instance paths through the hierarchy, selectable by level
- **Collaboration**: Y.js CRDT with WebRTC, host as ground truth (localStorage), viewers sync via signaling server

## Acknowledgments

This project uses the following open-source libraries:

- **[gdsii](https://github.com/TinyTapeout/gdsii)** - GDSII parser by TinyTapeout (MIT/Apache-2.0)
- **[earcut](https://github.com/mapbox/earcut)** - Polygon triangulation by Mapbox (ISC)
- **[KLayout](https://github.com/KLayout/klayout)** - Built-in dither patterns (`layDitherPattern.cc`) by Matthias Koefferlein (GPL-2.0-or-later)
- **[Y.js](https://yjs.dev/)** - CRDT for collaboration sessions (MIT)
- **[Svelte](https://svelte.dev/)** - Reactive UI framework (MIT)

## Privacy

**Without collaboration sessions:** This webapp is entirely client-side — all file processing happens in your browser and your files never leave your device.

**With collaboration sessions:** When you host or join a session:
- **Files you upload** are temporarily stored on our server for sharing with session participants
- Files are stored as content-addressed blobs (SHA-256 hash) and **automatically deleted after 7 days**
- We log **IP addresses** for rate limiting (max 10 uploads/hour) and security purposes
- **No user accounts** are created — we don't track personal information beyond what's technically necessary
- Session metadata (file name, size, uploader ID) is synchronized via WebRTC to session participants

**Recommendation:** Do not upload files containing sensitive or proprietary designs if you're not comfortable with temporary server-side storage.


## License

GNU General Public License v3.0 only (GPL-3.0-only). See [LICENSE](LICENSE).

## Author

Created by [Wentao](https://outside5sigma.com/) and Claude.
