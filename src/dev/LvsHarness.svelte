<script lang="ts">
/** Dev harness: loads a manifest and a path -> bbox map, mounts LvsView with the mock layout probe. */
import { onDestroy } from "svelte";
import LvsView from "../components/lvs/LvsView.svelte";
import { loadManifestFromUrl } from "../lib/lvs/loader";
import { buildIndex, type LvsIndex } from "../lib/lvs/lvsIndex";
import { MockLayoutProbe } from "../lib/lvs/mockProbe";
import type { LvsBBox, LvsIssue } from "../lib/lvs/types";

interface Props {
	manifestUrl: string;
	bboxesUrl: string | null;
}

const { manifestUrl, bboxesUrl }: Props = $props();

let index = $state<LvsIndex | null>(null);
let issues = $state<LvsIssue[]>([]);
let error = $state<string | null>(null);
let probe = $state<MockLayoutProbe | null>(null);
let bboxes: Record<string, LvsBBox> = {};
let loadMs = $state(0);

async function load(): Promise<void> {
	const t0 = performance.now();
	try {
		const [m, b] = await Promise.all([
			loadManifestFromUrl(manifestUrl),
			bboxesUrl ? fetch(bboxesUrl).then((r) => (r.ok ? r.json() : {})) : Promise.resolve({}),
		]);
		bboxes = b as Record<string, LvsBBox>;
		issues = m.issues;
		index = buildIndex(m.manifest);
		loadMs = performance.now() - t0;
		document.body.dataset.lvsReady = "1";
	} catch (e) {
		error = (e as Error).message;
		document.body.dataset.lvsReady = "error";
	}
}
load();

function onLayoutHost(el: HTMLDivElement): void {
	probe = new MockLayoutProbe(el, bboxes);
	(window as unknown as { __LVS_HARNESS__: unknown }).__LVS_HARNESS__ = { probe };
}

const hasBoxes = () => Object.keys(bboxes).length > 0;

onDestroy(() => probe?.destroy());
</script>

{#if error}
	<pre class="err" data-testid="lvs-harness-error">{error}</pre>
{:else if index}
	<LvsView
		{index}
		{issues}
		{probe}
		{onLayoutHost}
		syncUrl={true}
		pathExists={hasBoxes() ? (p: string) => probe?.hasPath(p) ?? false : null}
	/>
	<span class="stat" title="Manifest load, validation, sanitizing and indexing time">{index.manifest.components.length} components, {loadMs.toFixed(0)} ms</span>
{:else}
	<div class="loading">Loading manifest</div>
{/if}

<style>
	.err {
		color: #ef9a9a;
		padding: 12px;
		font-size: 12px;
		white-space: pre-wrap;
	}
	.loading {
		color: #8a929e;
		padding: 12px;
		font: 12px monospace;
	}
	.stat {
		position: fixed;
		right: 6px;
		bottom: 4px;
		color: #5c6570;
		font: 10px monospace;
		pointer-events: none;
	}
</style>
