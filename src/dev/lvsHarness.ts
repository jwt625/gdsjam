/**
 * Dev-only harness for the LVS view (served by `pnpm dev` at /lvs-harness.html; not part of the
 * production build, which only bundles index.html).
 *
 * Query parameters:
 * - `manifest`: manifest URL (default: the synthetic mini fixture)
 * - `bboxes`: path -> bbox JSON for the mock layout (default: the mini fixture bboxes)
 */
import { mount } from "svelte";
import LvsHarness from "./LvsHarness.svelte";

const target = document.getElementById("lvs-harness");
if (!target) throw new Error("harness root missing");
const q = new URLSearchParams(location.search);
mount(LvsHarness, {
	target,
	props: {
		manifestUrl: q.get("manifest") ?? "/tests/fixtures/devlog-008/lvs-mini.lvs.json",
		bboxesUrl:
			q.get("bboxes") ??
			(q.has("manifest") ? null : "/tests/fixtures/devlog-008/lvs-mini.bboxes.json"),
	},
});
