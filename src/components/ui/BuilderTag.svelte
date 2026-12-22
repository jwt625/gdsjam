<script lang="ts">
/** Small tag naming the model that did a reconstruction; the full name is in the hover text. */
import { builderLabel, builderTitle } from "../../lib/examples/scorecard";

const { model }: { model: string } = $props();
</script>

<span class="builder" title={builderTitle(model)} data-testid="builder-tag">{builderLabel(model)}</span>

<style>
	.builder {
		flex-shrink: 0;
		display: inline-block;
		padding: 0 4px;
		font-size: 9px;
		font-weight: normal;
		line-height: 15px;
		letter-spacing: 0.04em;
		color: #b8b8b8;
		background: rgba(184, 184, 184, 0.14);
		white-space: nowrap;
		cursor: help;
	}
</style>
