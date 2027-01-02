/**
 * Link preview data (title, text and card image per example), built into `og/index.json` and read by the edge
 * worker in `edge/link-previews/`, which puts it into the page head for links that open an example.
 * Cards: `public/og/<id>.jpg`, made by `scripts/link-preview-cards.mjs`.
 */
import type { Example } from "./types";

/** Example that old LVS links without `example=` open (they date from when it was the only one). */
export const LEGACY_LVS_EXAMPLE_ID = "infinera-pic";

export interface LinkPreview {
	title: string;
	description: string;
	/** Path of the 1200 x 630 card image */
	image: string;
}

export interface LinkPreviewIndex {
	examples: Record<string, LinkPreview>;
	/** Layout file URL to example id, for `?url=` links to an example's file */
	urls: Record<string, string>;
	/** Example opened by old links that carry only an LVS selection */
	legacy: string;
}

export function linkPreviewIndex(examples: readonly Example[], legacy: string): LinkPreviewIndex {
	const index: LinkPreviewIndex = { examples: {}, urls: {}, legacy };
	for (const e of examples) {
		index.examples[e.id] = {
			title: `${e.name} - GDSJam`,
			description: e.description,
			image: `/og/${e.id}.jpg`,
		};
		index.urls[e.url] = e.id;
	}
	return index;
}
