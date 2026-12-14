# DevLog-008-27: GitHub Pages Served an Empty Main Script

| Field | Value |
|---|---|
| Date | 2026-12-13 / 2026-12-14 (UTC) |
| Status | Live site restored on web-v0.3.16; this commit exists so a new release renames the main script |
| Releases | web-v0.3.16 (a2a3e05), web-v0.3.17 (same commit, not served, see below), web-v0.3.18 (this commit) |

## What happened

- web-v0.3.16 deployed at 2026-12-13 19:54Z and was checked live at about 20:00Z (gallery radar, 0 console errors).
- By 2026-12-14 02:25Z gdsjam.com rendered without its stylesheet or script: `assets/index-CfF5LuvK.js` came back as 200 with a 0-byte body, also with a cache-busting query (GitHub request id in the response). `version.json` was empty too. No deploy ran in between. The deploy artifact holds the file at 967,025 bytes.
- Re-running the deploy (02:30Z) restored the files at GitHub. One Cloudflare edge (LAX) had cached the empty copy during the re-run window (age 226 s at 02:31Z) and served it until its 10-minute edge lifetime ran out (02:38Z). Cloudflare rewrites the browser cache lifetime to 4 h (`cache-control: max-age=14400`), so browsers that fetched the empty file keep it for up to 4 h. Embeds are cached per top-level site, so the photonics-atlas iframe kept the empty copy separately.
- web-v0.3.17 was released on the same commit to rename the main script. GitHub Pages keys a deployment by commit (`Created deployment for a2a3e05..., ID: a2a3e05...`), so it kept serving the v0.3.16 files; a re-run did not change that. A rename needs a new commit, hence this one.
- The same GitHub Pages fault hit photonics-atlas the same evening (11 empty JS files after a successful deploy). GitHub status reported no incident.

## Prevention (proposed, not in this commit)

- After the deploy step, fetch every built file from the live domain and compare sizes with the build; re-deploy once on a mismatch, then fail.
- Cloudflare Browser Cache TTL: respect the origin headers (10 min) instead of 4 h.
- After every release, size-check all live files, not one page load.
