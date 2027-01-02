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

GDSJam is a GDSII (`.gds`, `.gds.gz`) and DXF viewer that runs in the browser at [gdsjam.com](https://gdsjam.com), with optional peer-to-peer collaboration sessions, an interactive LVS (layout vs schematic) view for layouts that ship a schematic manifest, and an examples gallery. Files are parsed and rendered client-side; nothing leaves the browser unless you start a collaboration session or run the code editor (see [Privacy](#privacy)). A Tauri desktop build adds file watching. Built for academics, chip design newcomers and the photonics community, to promote open-source EDA culture.

## Screenshots

<div align="center">
  <img src="docs/images/infinera-pic-layers.png" alt="Infinera PIC reconstruction with the Examples tab and the docked layer panel and minimap" width="800">
  <br>
  <sub>Infinera 1.6 Tb/s PIC reconstruction: Examples tab (left), KLayout layer properties in the docked layer panel, docked minimap</sub>
  <br><br>
  <img src="docs/images/awg-lvs-root-view.png" alt="LVS view of the silicon AWG example, root schematic view" width="800">
  <br>
  <sub>LVS view, silicon AWG example: component hierarchy, root schematic view with the selected spiral row block, highlighted layout</sub>
  <br><br>
  <img src="docs/images/awg-lvs-block-view.png" alt="LVS view of the silicon AWG example, nested block view" width="800">
  <br>
  <sub>Nested schematic view of spiral row 5: selecting arm 86 flies the layout to its delay spiral</sub>
  <br><br>
  <img src="docs/images/infinera-detail-minimap.png" alt="Zoomed layout detail with the docked minimap" width="800">
  <br>
  <sub>Layout detail with KLayout hatch fills; the minimap shows the viewport</sub>
  <br><br>
  <img src="docs/images/examples-gallery.png" alt="Examples gallery with hover preview" width="800">
  <br>
  <sub>Examples gallery: hover a row for its preview, size, source, credit and license</sub>
</div>

Captured 2026-12-10 from a local production build of `main` at 2a4e71c (web-v0.3.8 plus the AWG r4 example files and the docked-minimap default fix), 1600 x 900, headless Chromium.

## Features

- **Rendering**: hand-written WebGL2 renderer (replaced the Pixi.js renderer in web-v0.3.0; Pixi.js dependency removed in web-v0.3.3), one instanced draw per cell and layer, bounding-box culling, proxy boxes for cells too small to see; complete layouts, no polygon budget or depth limit
- **Formats**: GDSII, gzipped GDSII, DXF (converted to GDSII on load); open by drag and drop, file picker, the Files tab (local folder), `?url=` or the examples gallery
- **Hierarchy-aware picking**: click to select an instance, choose the hierarchy level (Auto, 0..n, Polygon), cycle overlapping instances, spotlight; Hierarchy tab with instance tree, search and zoom-to
- **Interactive LVS** for layouts with an LVS manifest (`.lvs.json`): component tree and correspondence report, schematic, info card and layout side by side; hover or select on either side highlights the other; Component / Category / Subsystem modes; nested schematic views (double-click a block to open the subsystem, view path with Up); selection state in the URL for deep links
- **KLayout layer properties** (`.lyp`): layer names, groups, colors, fill patterns, default-hidden layers; fill styles solid, KLayout dither and hatch patterns, or outline
- **Docked panels**: on windows at least 1024 px wide the layer panel docks at the right edge and the minimap docks below it by default; resizable column, minimize to icons on a right rail, or float; left icon rail for the side panel (Files, Examples, Hierarchy, LVS), resizable; foldable header; movable menu button
- **Examples gallery** (side panel, Examples tab): folders by field, search, hover preview with size, source, credit and license; `SCH` marks examples with an LVS manifest, `GZ` compressed files (table below)
- **Collaboration**: P2P sessions over WebRTC + Y.js (host/viewer, link and QR code, viewport and layer-visibility broadcast, follow host, participant viewports on the minimap); comments synced in sessions
- **Tools**: measurement mode with 45-degree snap, comments, grid, scale bar, coordinates, performance and file info panel, keyboard shortcuts (press `H` in the app)
- **Python code editor** (hold `E`): Monaco editor, loaded on first open; runs gdsfactory scripts on the GDSJam server and loads the resulting GDS
- **Embedding**: iframe embed mode with URL parameters and a postMessage API, including LVS state (see [Embedding](#embedding-iframe))
- **Mobile**: touch pan, pinch zoom, tap to select, floating action menu
- **Desktop app** (Tauri v2): native file picker, file watching with auto-reload; build from source (the desktop v0.1.0 release of 2025-11-30 is a draft, no published installers)

## Examples

Layouts are fetched on demand from the [jwt625/gdsii](https://huggingface.co/datasets/jwt625/gdsii) Hugging Face dataset or from the source repository; list in [`src/lib/examples/examples.ts`](src/lib/examples/examples.ts). Open one with `?example=<id>`.

| Folder | Example | `id` | Size | LVS |
|---|---|---|---|---|
| photonics/gdsfactory | Grating Coupler TE (UBC PDK) | `grating-coupler` | 115 KB | |
| photonics/gdsfactory | Y-Branch Splitter (UBC PDK) | `y-splitter` | 12 KB | |
| photonics/gdsfactory | PIC Example | `pic-example-20251213` | 0.5 MB | |
| photonics/gdsfactory | PIC Component Showcase | `pic-component-showcase` | 0.5 MB | |
| photonics/reconstructions | 4 x 4 silicon programmable circuit with InGaAsP membrane phase shifters (Akazawa et al., arXiv:2609.24611 (2026)) | `akazawa2026-ingaasp-si-mesh` | 0.22 MB | yes |
| photonics/reconstructions | Barium titanate field-programmable photonic gate array, 58 unit cells (Catala-Lahoz et al., Nature Photonics (2026)) | `catalalahoz2026-bto-fppga` | 0.75 MB | yes |
| photonics/reconstructions | 8 x 8 broadband silicon switch-and-select optical switch (Chen and Chen, Optics Express 20(17), 18977 (2012)) | `chen2012a-si-8x8-switch` | 0.85 MB | yes |
| photonics/reconstructions | InGaAsP/InP 4 x 4 dilated Benes hybrid MZI-SOA switch (Ding et al., IEEE J. Sel. Topics Quantum Electron. 24(1), 3600108 (2018)) | `ding2017-inp-4x4-mzi-soa-switch` | 0.66 MB | yes |
| photonics/reconstructions | Silicon seven-core fiber, two-wavelength, polarization-diversity receiver (Doerr and Taunay, IEEE Photonics Technology Letters 23(9), 597 (2011)) | `doerr2011b-si-mcf-diversity-rx` | 0.48 MB | yes |
| photonics/reconstructions | Silicon dual-polarization DQPSK receiver (Doerr, Frontiers in Physics 3:37 (2015); chip: Doerr and Chen, ECOC 2010) | `doerr2015-si-dqpsk-rx` | 0.16 MB | yes |
| photonics/reconstructions | Monolithic InP microwave photonic filter (Fandino et al., Nature Photonics (2016)) | `fandino2016-inp-mwp-filter` | 0.94 MB | yes |
| photonics/reconstructions | 11-channel 1 GHz silicon AWG with 35 thermal phase shifters (Gehl et al., Optics Express 25(6), 6320 (2017)) | `gehl2017-si-awg-1ghz` | 2.76 MB | yes |
| photonics/reconstructions | Silicon I/Q transmitter with four microring modulators (Geravand et al., Nature Photonics 19, 740 (2025)) | `geravand2025-si-mrm-iq-tx` | 0.53 MB | yes |
| photonics/reconstructions | Silicon photonic MEMS 64 x 64 Benes switch, 352 switch cells (Hu et al., Nature Communications (2025)) | `hu2025a-mems-benes-switch` | 8.77 MB | yes |
| photonics/reconstructions | 2 x 2 16-channel silicon wavelength-selective switch with contra-directional couplers (Ikeda et al., Optics Express 28(18), 26861 (2020)) | `ikeda2020-si-wss-16ch` | 2.89 MB | yes |
| photonics/reconstructions | Infinera 1.6 Tb/s PIC (reconstruction from the siliconpr0n.org micrograph) | `infinera-pic` | 2.15 MB | yes |
| photonics/reconstructions | 16 x 16 silicon microring crossbar switch with photoconductive heaters (Jayatilleka et al., Optica 6(1), 84 (2019)) | `jayatilleka2019-si-16x16-ring-switch` | 0.34 MB | yes |
| photonics/reconstructions | TFLN 4-channel WDM transmitter (Liu et al., Light: Advanced Manufacturing 4, 13 (2023)) | `liu2023-tfln-wdm-tx` | 0.27 MB | yes |
| photonics/reconstructions | Silicon 127-arm AWG spectrometer, passive die (Murakowski et al., IEEE JSTARS 17, 16100 (2024)); nested schematic views | `murakowski2024-si-awg` | 15.17 MB | yes |
| photonics/reconstructions | POET 800G 2x400G-FR4 receive optical engine (from a vendor product picture, no paper) | `poet-800g-2xfr4-rx` | 0.46 MB | yes |
| photonics/reconstructions | Kerr comb-driven 32-channel DWDM silicon photonic receiver (Rizzo et al., Nature Photonics 17, 781-790 (2023)) | `rizzo2023-kerr-dwdm-rx` | 3.17 MB | yes |
| photonics/reconstructions | DWDM transmitter with 32 microdisk modulators, Kerr comb-driven (Rizzo et al., Nature Photonics 17, 781-790 (2023)) | `rizzo2023-kerr-dwdm-tx` | 2.59 MB | yes |
| photonics/reconstructions | O-band InP 4 x 4 SOA broadcast-and-select switch (Rombouts et al., J. Lightwave Technol. 43(7), 3141 (2025)) | `rombouts2024-inp-bs-switch` | 0.55 MB | yes |
| photonics/reconstructions | O-band InP 8 x 8 SOA broadcast-and-select switch (Rombouts et al., J. Lightwave Technol. 43(22), 10079 (2025)) | `rombouts2025-inp-8x8-bs-switch` | 2.28 MB | yes |
| photonics/reconstructions | InP 4 x 4 crosspoint switch matrix of third-order ring resonators (Stabile et al., IEEE Photonics Technology Letters 28(24), 2874 (2016)) | `stabile2016-inp-4x4-ring-switch` | 0.46 MB | yes |
| digital/tinytapeout | FPGA on Chip (TinyTapeout 02) | `tt02-fpga` | 0.7 MB (gz) | |
| digital/tinytapeout | RISC-V SERV Core (TinyTapeout 02) | `tt02-riscv` | 0.55 MB (gz) | |
| digital/tinytapeout | Digital Clock (TinyTapeout 02) | `tt02-clock` | 0.3 MB (gz) | |
| digital/ihp | ASICONE SG13G2 (cell) | `asicone-sg13g2` | 1.5 MB | |
| demo | Superconducting Dipole Antennas | `superconducting-antennas` | 0.45 MB | |

The reconstructions are hierarchical gdsfactory layouts rebuilt from published die pictures or a vendor product picture (derived reconstructions, educational use); each ships its LVS manifest and layer properties. Credits and licenses per example are in the hover details and in `examples.ts`.

## Technology Stack

- **Frontend**: Svelte 5 + TypeScript + Vite
- **Rendering**: WebGL2, instanced draws; minimap and overlays (grid, scale bar, coordinates, measurement) on 2D canvas
- **GDSII parsing**: typed-array binary reader in a Web Worker; [gdsii](https://github.com/TinyTapeout/gdsii) by TinyTapeout for the legacy parser (`VITE_PARSER=legacy` builds)
- **DXF**: [dxf-parser](https://github.com/gdsestimating/dxf-parser), converted to GDSII
- **Triangulation**: [earcut](https://github.com/mapbox/earcut), once at load
- **Collaboration**: [Y.js](https://yjs.dev/) over WebRTC; signaling, TURN credentials, file and Python execution server in [`server/`](server/README.md)
- **Code editor**: [Monaco](https://github.com/microsoft/monaco-editor), lazy-loaded
- **Desktop**: [Tauri](https://tauri.app/) v2 (Rust + system WebView)
- **Tooling**: pnpm, Biome, svelte-check, Vitest, Playwright, Husky + lint-staged

## Development

```bash
pnpm install             # install dependencies
pnpm dev                 # dev server (Vite)
pnpm build               # production build to dist/
pnpm preview             # serve dist/ (add --port <port>)
pnpm check               # svelte-check + tsc (app, node, e2e configs)
pnpm lint                # Biome check of src/ (pnpm lint:fix to apply fixes)
pnpm test -- --run       # unit tests (Vitest), single run
pnpm test:e2e:install    # once: Playwright Chromium
pnpm test:e2e            # browser tests; starts a dev server on E2E_PORT (default 4173)
pnpm test:production-api # production build must not ship the e2e test API
```

CI (`.github/workflows/ci.yml`) runs Biome, `pnpm check`, unit tests and the build. Environment variables for collaboration (signaling, TURN, file server) and debug flags: [`.env.example`](.env.example). Design notes and change history: [`DevLog/`](DevLog/).

**Releases**: publishing a GitHub release tagged `web-vX.Y.Z` deploys gdsjam.com (`.github/workflows/deploy.yml`); `desktop-v*` tags build the desktop installers (`.github/workflows/release.yml`).

### Desktop app

Requires [Rust](https://www.rust-lang.org/tools/install) and the web dependencies.

```bash
pnpm tauri:dev    # development mode with hot reload
pnpm tauri:build  # production desktop app
```

Native file picker with GDS/DXF filters, file watching with auto-reload (500 ms debounce), path persistence across restarts. Details: [src-tauri/README.md](src-tauri/README.md).

## URL parameters

| Parameter | Effect |
|---|---|
| `?url=<GDS_URL>` | Load a remote GDSII file (the host must allow cross-origin fetches) |
| `?room=<id>` | Join a collaboration session (the shared session link) |
| `?example=<id>` | Open a built-in example (for example `infinera-pic`) with its layer properties and LVS manifest; with `lvsmode`, `lvssel`, `lvssvb`, `lvsview` the LVS view opens at that selection (the address bar keeps these while the view is open) |
| `?lvs=<URL>` | Load an LVS manifest (`.lvs.json`) for the layout and enable the LVS view |
| `?lyp=<URL>` | Apply a KLayout layer properties file (`.lyp`) to the first layout loaded |
| `?review=<URL>` | Load a review list (`.review.json`, see below) for the first layout loaded and open the Review tab |
| `?embed=true` | Embed mode: viewer only (see below) |
| `?sidepanel=true` | With `embed=true`, keep the side panel |

### Review lists

A review list names regions of a layout to look at. The Review tab zooms to each region, takes a verdict and comments, and exports them as JSON (`gdsjam-review-result/1`). Link it with `?review=`, open it from the Files tab, or drop it on the viewer.

```json
{
  "schema": "gdsjam-review/1",
  "title": "Coupler check",
  "layout": "chip.gds",
  "units": "um",
  "created": "2027-01-01",
  "items": [
    {
      "id": "input-coupler",
      "title": "Input coupler",
      "bbox": [10, 20, 60, 45],
      "uncertain": "The gap is an estimate.",
      "check": "Is the gap plausible?",
      "layers": ["1/0", "3/10"],
      "repeats": "one per channel"
    }
  ]
}
```

- `bbox`: `[x0, y0, x1, y1]` in micrometers, y up; `layout`, `created`, `layers` and `repeats` are optional
- Answers stay in the browser per layout file (name and size) and item `id`: keep ids when a list is revised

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

**Without collaboration sessions or the code editor:** This webapp is entirely client-side — all file processing happens in your browser and your files never leave your device.

**With collaboration sessions:** When you host or join a session:
- **Files you upload** are temporarily stored on our server for sharing with session participants
- Files are stored as content-addressed blobs (SHA-256 hash) and **automatically deleted after 7 days**
- We log **IP addresses** for rate limiting (max 10 uploads/hour) and security purposes
- **No user accounts** are created — we don't track personal information beyond what's technically necessary
- Session metadata (file name, size, uploader ID) is synchronized via WebRTC to session participants

**Python code editor:** running a script sends its code to the GDSJam server (gdsfactory, module whitelist, time and rate limits); the resulting GDS is stored there like session uploads.

**Recommendation:** Do not upload files containing sensitive or proprietary designs if you're not comfortable with temporary server-side storage.


## License

GNU General Public License v3.0 only (GPL-3.0-only). See [LICENSE](LICENSE).

## Author

Created by [Wentao](https://outside5sigma.com/) and Claude.
