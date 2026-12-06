# DevLog-008-10: Footer Info Icon

**Date**: 2026-12-05
**Status**: Implemented, gate green, handed back to the orchestrator (2026-12-05)
**Workstream**: W12 of [DevLog-008-00](DevLog-008-00-Instanced-Renderer-Hierarchy-and-Interactive-LVS-Plan.md)
**Branch / worktree**: `feature/devlog-008-footer` / `gdsjam-footer`, forked from trunk `7a0c717`
**E2E port**: 48211

## Request

"Simplify footnote to only keep things starting at 'Created by...', and put all the notes before into a hovering display 'i' svg icon."

## Plan

- [x] Footer keeps only "Created by ... GitHub. GDSJam vX.Y.Z · sha", unchanged.
- [x] Inline SVG "i" icon before it, muted footer color, in a new `src/components/ui/FooterInfo.svelte`.
- [x] Popover above the footer with the removed notes: controls (one shortcut per line, none dropped), touch line, client-side-only privacy note.
- [x] Opens on mouse hover, keyboard focus (Tab), and tap; Escape closes; `aria-label`, `role="tooltip"`, `aria-describedby`.
- [x] Dark, sharp corners, scoped CSS, matches side-panel colors (`#141414`, `#333` border, 12px text).
- [x] Embed mode unchanged (no footer, as before).
- [x] E2E test, screenshots at desktop and iPad, full gate.

## Change

- `src/App.svelte`: footer is one `div.footer-text.footer-note` with `<FooterInfo />` followed by the original "Created by" text and the version/commit block. Removed the "Controls: ..." paragraph and the privacy sentence from the footer, plus the now-unused `.keyboard-shortcuts` media query and `.footer-note` margin.
- `src/components/ui/FooterInfo.svelte` (new): button with a 14 px inline SVG (circle + i), `aria-label="Controls and privacy notes"`, `aria-expanded`, `aria-describedby` to the `role="tooltip"` popover (id from `$props.id()`).
  - Open state = hovered (mouse pointer only) OR keyboard-focused (`:focus-visible`) OR pinned (click/tap toggles).
  - Escape on window closes all three; pointerdown outside unpins.
  - Popover: `position: absolute; bottom: calc(100% + 6px); left: 0; z-index: 1050`, `max-width: min(30rem, 100vw - 2rem)`, `max-height: 100vh - 6rem` with scroll, no border-radius.
- The controls list was previously hidden below 1024 px (FAB on mobile); in the popover it is shown at every width, since it is only on demand.
- `e2e/footer-info.spec.ts` (new): visible footer text (innerText, excludes the hidden popover) starts with "Created by Wentao Jiang. Read or Contribute to source code on GitHub." and has no "Controls"/"client-side only"; icon visible; hover (desktop) or tap (iPad) shows the tooltip with "Ctrl/Cmd+O", "client-side only" and the touch line; popover inside the viewport; Escape closes; second tap closes on iPad; Tab focus opens; `?embed=true` renders no footer. Screenshots written when `FOOTER_INFO_SCREENSHOT_DIR` is set.
- No existing test asserted the old footer text.

## Evidence

- vitest: 53 files passed, 1 skipped; 436 tests passed, 2 skipped.
- `pnpm check`: 0 errors, 0 warnings.
- biome (`pnpm lint`): 76 warnings, unchanged from trunk; changed files clean.
- `pnpm build`: OK.
- Playwright full suite, `E2E_PORT=48211`: 39 passed, 59 skipped, 0 failed. The skips are pre-existing cache-dependent specs (`e2e/gl/no-gap`, `e2e/gl/renderer`, `infinera-top-cell`, `lvs-view`, one `overlays`), not related to the footer. New spec: 6/6 passed (3 tests x desktop, iPad).
- Screenshots (git-ignored, `artifacts/devlog-008/w12-footer/screenshots/`): `chromium-{desktop,ipad}-footer-{closed,open}.png`, with `non_default_dbu.gds` loaded. Looked at: footer is one line starting with the icon; the popover opens up from the bottom-left, fully inside the viewport, above the side panel and layout, clear of the minimap and the mobile FAB.
