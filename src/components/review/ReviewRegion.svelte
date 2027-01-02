<script lang="ts">
/** The selected review item's rectangle and number on the layout. */
import { worldBoxToScreen } from "../../lib/lvs/rendererProbe";
import type { ReviewBBox } from "../../lib/review/types";
import { bboxToWorld, umPerDbu } from "../../lib/review/units";
import type { ViewerRenderer } from "../../lib/viewer/initializeViewerRenderer";

interface Props {
	bbox: ReviewBBox;
	number: number;
	databaseMeters: number;
	renderer: ViewerRenderer;
	/** Changes with every view change. */
	viewportVersion: number;
}

const { bbox, number, databaseMeters, renderer, viewportVersion }: Props = $props();

/** Edges outside the view are moved just past it, so deep zooms do not make huge elements. */
const MARGIN_PX = 20;

const rect = $derived.by(() => {
	void viewportVersion;
	const screen = renderer.getScreenDimensions();
	const r = worldBoxToScreen(
		bboxToWorld(bbox, umPerDbu(databaseMeters)),
		renderer.getViewportState(),
	);
	const clampX = (x: number) => Math.min(screen.width + MARGIN_PX, Math.max(-MARGIN_PX, x));
	const clampY = (y: number) => Math.min(screen.height + MARGIN_PX, Math.max(-MARGIN_PX, y));
	const left = clampX(r.x);
	const top = clampY(r.y);
	return { left, top, width: clampX(r.x + r.width) - left, height: clampY(r.y + r.height) - top };
});
</script>

<div
	class="region"
	style:left="{rect.left}px"
	style:top="{rect.top}px"
	style:width="{rect.width}px"
	style:height="{rect.height}px"
	data-testid="review-region"
>
	<span class="number">{number}</span>
</div>

<style>
	.region {
		position: absolute;
		box-sizing: border-box;
		border: 2px solid #ffe14d;
		outline: 1px solid rgba(0, 0, 0, 0.8);
		pointer-events: none;
		z-index: 50;
	}
	.number {
		position: absolute;
		left: -2px;
		bottom: 100%;
		padding: 1px 6px;
		background: #ffe14d;
		color: #111;
		font: 600 12px/16px monospace;
	}
</style>
