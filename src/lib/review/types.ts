/**
 * Review lists (DevLog-010-00): regions of a layout to look at, each with what is uncertain and
 * what to check. File format `gdsjam-review/1` (`*.review.json`); answers leave the viewer as
 * `gdsjam-review-result/1`.
 */

export const REVIEW_SCHEMA = "gdsjam-review/1";
export const REVIEW_RESULT_SCHEMA = "gdsjam-review-result/1";

/** [x0, y0, x1, y1] in micrometers, y up (layout coordinates), x0 < x1 and y0 < y1. */
export type ReviewBBox = [number, number, number, number];

export interface ReviewItem {
	/** Stable id; answers are kept per layout file and item id. */
	id: string;
	title: string;
	bbox: ReviewBBox;
	uncertain: string;
	check: string;
	/** "layer/datatype" */
	layers: string[];
	repeats: string | null;
}

export interface ReviewList {
	title: string;
	/** Layout file the list was made for, when given. */
	layout: string | null;
	created: string | null;
	items: ReviewItem[];
}

export const VERDICTS = ["ok", "wrong", "unsure"] as const;
export type Verdict = (typeof VERDICTS)[number];
