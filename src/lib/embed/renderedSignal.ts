/**
 * `gdsjam:rendered` for embeds (DevLog-008-23): once per loaded layout, after its first render
 * has finished (the loading overlay is gone) and the next frame has been painted.
 */

import type { Readable } from "svelte/store";

export interface RenderStateLike {
	document: unknown;
	fileName: string | null;
	isLoading: boolean;
	isRendering: boolean;
}

/**
 * Calls `onRendered(fileName)` once per document: after the store has shown it rendering and
 * then idle, two animation frames later (the frame without the overlay is on screen). Returns an
 * unsubscribe function.
 */
export function onFirstRender(
	store: Readable<RenderStateLike>,
	onRendered: (fileName: string | null) => void,
	nextFrame: (cb: () => void) => void = (cb) => requestAnimationFrame(() => cb()),
): () => void {
	let doc: unknown = null;
	let sawRendering = false;
	let done = false;
	return store.subscribe((s) => {
		if (s.document !== doc) {
			doc = s.document;
			sawRendering = false;
			done = false;
		}
		if (!doc || done) return;
		if (s.isRendering) {
			sawRendering = true;
			return;
		}
		if (!sawRendering || s.isLoading) return;
		done = true;
		const rendered = doc;
		const fileName = s.fileName;
		nextFrame(() =>
			nextFrame(() => {
				// a newer layout replaced this one in the meantime
				if (doc === rendered) onRendered(fileName);
			}),
		);
	});
}
