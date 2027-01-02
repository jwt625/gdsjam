/** Review lists are in micrometers, the viewer world is in database units (DBU), both y up. */

import type { BoundingBox } from "../../types/gds";
import type { ReviewBBox } from "./types";

/** Micrometers per database unit; `databaseMeters` is `document.units.database`. */
export function umPerDbu(databaseMeters: number): number {
	return databaseMeters / 1e-6;
}

export function bboxToWorld(bbox: ReviewBBox, um: number): BoundingBox {
	return { minX: bbox[0] / um, minY: bbox[1] / um, maxX: bbox[2] / um, maxY: bbox[3] / um };
}

export function bboxCenterWorld(bbox: ReviewBBox, um: number): { worldX: number; worldY: number } {
	return { worldX: (bbox[0] + bbox[2]) / 2 / um, worldY: (bbox[1] + bbox[3]) / 2 / um };
}

/** World coordinate in micrometers without floating-point noise (1 pm steps). */
export function worldToUm(value: number, um: number): number {
	return Math.round(value * um * 1e6) / 1e6;
}
