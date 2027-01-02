# DevLog-008-28: Layer Toggle Froze on Layouts with Tilted Dummy Fill

| Field | Value |
|---|---|
| Date | 2027-01-01 |
| Status | Fixed |
| Follows | DevLog-008-26 (coverage for axis-aligned proxies) |

## Problem

Each layer toggle redraws the whole minimap thumbnail. DevLog-008-26 made dense fill cheap by adding its proxies up as pixel coverage, but only axis-aligned ones. Proxies of rotated fill lattices still went into one Canvas2D path per layer, filled and stroked. The thumbnail was also redrawn while the minimap was minimized.

## Fix

- `CoverageRaster.addQuad` adds the exact pixel area of a tilted box. `minimapSource.ts` uses it for every tilted proxy of a filled layer, and for those under 2 px on hollow layers.
- `MinimapRenderer.setPaused`: nothing is drawn while the minimap has no box; what changed is drawn once when it is shown again.

## Measured

Longest frame per layer toggle, Apple M4 Pro, device pixel ratio 2, same layout, 1,036 instances and 93,575 proxies drawn before and after:

| | Before | After |
|---|---|---|
| Minimap shown | 1,576 to 4,862 ms | 60 to 85 ms |
| Minimap minimized | redrawn as well | 18 to 34 ms, no redraw |

The thumbnail looks the same before and after (mean difference 0.13 of 255 per channel, largest 19).
