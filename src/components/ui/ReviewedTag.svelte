<script lang="ts">
/** Small `reviewed` tag of a reconstruction the site author checked by hand; the date is in the hover text. */
import { reviewedTitle } from "../../lib/examples/scorecard";

const { date }: { date: string } = $props();
</script>

<span class="reviewed" title={reviewedTitle(date)} data-testid="reviewed-tag">reviewed</span>

<style>
	.reviewed {
		flex-shrink: 0;
		display: inline-block;
		padding: 0 4px;
		font-size: 9px;
		font-weight: normal;
		line-height: 15px;
		letter-spacing: 0.04em;
		color: #4ade80;
		background: rgba(74, 222, 128, 0.14);
		white-space: nowrap;
		cursor: help;
	}
</style>
