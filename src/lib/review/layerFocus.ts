/**
 * "Show only these layers": hide the others, and bring back exactly what was shown before. A
 * switch: while on, every item opened shows its own layers.
 */

import { get, writable } from "svelte/store";
import { gdsStore } from "../../stores/gdsStore";
import { applyLayerVisibility, currentVisibility } from "../layers/layerVisibility";

let previous: { document: unknown; visibility: { [key: string]: boolean } } | null = null;

/** The switch; it stays on from item to item until the user turns it off. */
export const layerFocusOn = writable(false);

/** Of `layers` ("layer/datatype"), the document's layer keys ("layer:datatype"). */
export function layerKeysInLayout(layers: readonly string[]): string[] {
	const document = get(gdsStore).document;
	return layers.map((l) => l.replace("/", ":")).filter((key) => document?.layers.has(key));
}

/** Show only `layers`; none of them in the layout: the layers shown before. */
export function focusLayers(layers: readonly string[]): void {
	const shown = new Set(layerKeysInLayout(layers));
	if (shown.size === 0) {
		restoreLayers();
		return;
	}
	const document = get(gdsStore).document;
	// from one item to the next: keep what was shown before the first
	if (previous?.document !== document) previous = { document, visibility: currentVisibility() };
	applyLayerVisibility(
		Object.fromEntries(Object.keys(currentVisibility()).map((key) => [key, shown.has(key)])),
	);
}

export function restoreLayers(): void {
	const saved = previous;
	previous = null;
	// another layout since: its layers are not ours to change
	if (saved && saved.document === get(gdsStore).document) applyLayerVisibility(saved.visibility);
}
