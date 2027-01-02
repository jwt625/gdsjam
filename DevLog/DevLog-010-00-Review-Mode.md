# DevLog-010-00: Review Mode (list of regions to check, answers exported as JSON)

| Field | Value |
|---|---|
| Date | 2027-01-01 |
| Status | Implemented; reviewed and released 2027-01-01 |
| Branch / worktree | `feat/review-mode` / `gdsjam-review-mode`, from `main` `a81d511` |
| Context | [DevLog-008-19](DevLog-008-19-LVS-Tab-Merge-and-Deep-Links.md) (tab and link pattern) |

## Request

Owner (2027-01-01): "build a review mode into gdsjam, and list these items and ROI to click and zoom onto, together with
whats uncertain and what to check, and accept my review comments, and lastly let me export to a json to get back to you."
and "reuse existing comment components if possible."

## Plan

- [x] `src/lib/review/`: file format and validation, link parameter, session state (list, selection, verdicts, drafts), units, export builder, layer focus
- [x] `review=` link parameter, drag-drop and Files tab for `*.review.json`; dropped from the URL with the layout source
- [x] "Review" tab, registered only while a list is loaded; region rectangle with its number on the layout
- [x] Comments: optional `reviewItemId` on `Comment`; thread rows moved out of `CommentPanel` into `CommentThreadList`, used by both; one factory for `ViewerCommentController`
- [x] Nothing typed is lost: drafts and verdicts in localStorage, failed writes and the 100-comment limit shown
- [x] Export JSON and Copy
- [x] Unit tests, one e2e, Help and README

## Result

- **Link and files**: `review=` follows the rules of `lvs=` / `lyp=` (http(s) or same-origin path, first layout only) and leaves the URL with the layout. The Review tab opens unless the link carries LVS view parameters. A dropped or opened `*.review.json` applies to the open layout.
- **Validation** (`parse.ts`): 2 MB, 500 items, bounded texts and coordinates; errors name the item and field and go to the error toast. Texts are rendered as text; control and text-direction characters are removed.
- **Units**: the renderer world is in database units; micrometers per unit = `document.units.database / 1e-6`. The e2e fixture has a 5 nm database unit.
- **Comments**: normal comments with `reviewItemId`, so they show as bubbles and in the comment panel and sync in a session. Review comments start as the small bubble, because a preview bubble covers the region. A list with the same item ids on the same layout file shows the earlier answers; comments of items missing from the list are exported under `general_comments` with `item_id`.
- **Verdicts and unsent text**: localStorage per layout file name and size, written on every change; not synced in a session.
- **Export**: every item, nested replies, `draft: true` for text not added (also replies), no user names or ids.

Existing behaviour changed on the way:

- `commentStore.initializeForFile` read localStorage again on every layout store change, which dropped comments that could not be saved. It now reads once per file. Failed writes show a toast, and a line in the Review tab.
- The comment dialog closed and lost its text when a comment was refused (100-comment limit, rate limit). It now stays open.
- Typing "cc" quickly in a text field counted as a double press of C and toggled the comment panel (the key-up was not checked). Fixed.

Not done: importing a result file (out of scope), editing a comment (the comment system has no edit, so `edited` is null), syncing verdicts.

## Verification (2027-01-01)

- [x] `pnpm check`, `pnpm build`, Biome: no errors
- [x] `vitest run`: 728 passed, 3 skipped
- [x] `e2e/review`: 4 passed (desktop and iPad)
- [x] `e2e/ui`, `sidepanel`, `lvs`, `layers`, `picking`, `viewer-smoke`: 88 passed, 26 skipped, 2 failed. The failing test (`side-panel.spec.ts`, example tree, both projects) expects "2.04 MB" for the Infinera example, which `examples.ts` lists as 2.15 MB; neither file is changed here
- [x] A full-size layout with an 11-item list, headless Chromium: every region inside the view, rectangle within 0.07 um of the bbox at the zoom used, answers and export identical after a reload
- [x] 2027-01-01, after first use: "Show only these layers" is a switch that stays on from item to item (it went off with every item change). Each item shows its own layers; off brings back the layers shown before the first. Checked on an 11-item list, all items; `e2e/review` 4 passed
