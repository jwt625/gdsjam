/**
 * E2E hook for picking (DevLog-008-06). Loaded only when VITE_E2E=true (dynamic
 * import behind the env check), so production bundles do not contain it.
 */

import { get } from "svelte/store";
import { pickingContext } from "./context";
import { pickDispatcher } from "./dispatcher";
import { highlightCompositor } from "./highlight";
import type { PickOverlay } from "./overlay";
import { pickingSelection } from "./selection";
import type { PickLevel, SelectionEntry } from "./types";

export interface PickingTestApi {
	getState(): {
		capability: string;
		suppressed: boolean;
		pickLevel: PickLevel;
		spotlight: boolean;
		selected: SelectionEntry[];
		primary: number;
		hover: SelectionEntry | null;
		maxDepth: number;
	};
	/** Client (page) coordinates of a world point, DBU. */
	worldToClient(x: number, y: number): { x: number; y: number } | null;
	/** World bbox of an occurrence (renderer or geometry store). */
	occurrenceBBox(
		path: string,
		rootCellName?: string,
	): { minX: number; minY: number; maxX: number; maxY: number } | null;
	/** Best chain and candidates at client coordinates (no event published). */
	pickClient(x: number, y: number): unknown;
	/** Highlight sets currently pushed to the renderer (or drawn as boxes). */
	highlightSets(): { paths: string[]; color: string; rootCellName?: string }[];
	overlayStats(): { boxes: number; polygons: number };
	setPickLevel(level: PickLevel): void;
	clear(): void;
}

declare global {
	interface Window {
		__GDSJAM_PICKING__?: PickingTestApi;
	}
}

export function installPickingTestApi(
	getOverlay: () => PickOverlay | null,
	canvas: () => HTMLCanvasElement | null,
): () => void {
	const api: PickingTestApi = {
		getState() {
			const ctx = get(pickingContext);
			const s = pickingSelection.snapshot();
			return {
				capability: ctx.capability,
				suppressed: ctx.suppressed,
				pickLevel: s.pickLevel,
				spotlight: s.spotlight,
				selected: s.selected.map((e) => ({ ...e })),
				primary: s.primary,
				hover: s.hover ? { ...s.hover } : null,
				maxDepth: ctx.model?.maxDepth() ?? 0,
			};
		},
		worldToClient(x, y) {
			const engine = get(pickingContext).engine;
			const c = canvas();
			if (!engine || !c) return null;
			const p = engine.worldToScreen(x, y);
			const r = c.getBoundingClientRect();
			return { x: r.left + p.x, y: r.top + p.y };
		},
		occurrenceBBox(path, rootCellName) {
			const engine = get(pickingContext).engine;
			if (!engine) return null;
			return engine.occurrenceBBox(path, rootCellName ?? engine.rootCellNames[0] ?? "");
		},
		pickClient(x, y) {
			return pickDispatcher.pickClient(x, y);
		},
		highlightSets() {
			return highlightCompositor.merged().map((s) => {
				const out: { paths: string[]; color: string; rootCellName?: string } = {
					paths: [...s.paths],
					color: s.color,
				};
				if (s.rootCellName !== undefined) out.rootCellName = s.rootCellName;
				return out;
			});
		},
		overlayStats() {
			return { ...(getOverlay()?.lastDrawn ?? { boxes: 0, polygons: 0 }) };
		},
		setPickLevel(level) {
			pickingSelection.setPickLevel(level);
		},
		clear() {
			pickingSelection.clear();
		},
	};
	window.__GDSJAM_PICKING__ = api;
	return () => {
		if (window.__GDSJAM_PICKING__ === api) delete window.__GDSJAM_PICKING__;
	};
}
