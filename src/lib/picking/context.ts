/**
 * Current picking context (DevLog-008-06): the engine and hierarchy model of
 * the loaded layout, set by PickingLayer, read by the Hierarchy tab.
 */

import { writable } from "svelte/store";
import type { LayoutGeometry } from "../geometry/types";
import type { PickEngine } from "./engine";
import type { HierarchyModel } from "./hierarchyModel";
import type { PickCapability } from "./types";

export interface PickingContext {
	engine: PickEngine | null;
	/** Lazy hierarchy over the geometry store; null without one (DXF, legacy parser). */
	model: HierarchyModel | null;
	geometry: LayoutGeometry | null;
	capability: PickCapability;
	/** True while another tool owns clicks (measurement, comments, follow lock). */
	suppressed: boolean;
}

export const pickingContext = writable<PickingContext>({
	engine: null,
	model: null,
	geometry: null,
	capability: "none",
	suppressed: false,
});
