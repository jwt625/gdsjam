/**
 * One path for layer visibility changes made on this client (DevLog-008-09): panel toggles,
 * show/hide all, layer properties defaults and reset.
 *
 * 1. gdsStore (source of truth for document state)
 * 2. layerStore (UI state)
 * 3. `layer-visibility-changed` (renderers, minimap)
 * 4. LayerSync broadcast when this client is the host and broadcasts layers
 */

import { get } from "svelte/store";
import { collaborationStore } from "../../stores/collaborationStore";
import { gdsStore } from "../../stores/gdsStore";
import { layerStore } from "../../stores/layerStore";

/** Visibility of every layer of the open document, from gdsStore. */
export function currentVisibility(): { [key: string]: boolean } {
	const visibility: { [key: string]: boolean } = {};
	const doc = get(gdsStore).document;
	if (doc) for (const [key, layer] of doc.layers) visibility[key] = layer.visible;
	return visibility;
}

/** Notify the renderer and, for a broadcasting host, the session. */
export function publishVisibility(visibility: { [key: string]: boolean }): void {
	window.dispatchEvent(new CustomEvent("layer-visibility-changed", { detail: { visibility } }));
	const collab = get(collaborationStore);
	if (collab.isInSession && collab.isHost && collab.isLayerBroadcasting) {
		collaborationStore.getSessionManager()?.broadcastLayerVisibility(visibility);
	}
}

/**
 * Set the visibility of the given layers (keys not in the document are ignored) and publish the
 * full visibility map. Returns the published map.
 */
export function applyLayerVisibility(changes: { [key: string]: boolean }): {
	[key: string]: boolean;
} {
	const doc = get(gdsStore).document;
	const applied: { [key: string]: boolean } = {};
	if (doc) {
		for (const [key, visible] of Object.entries(changes)) {
			const layer = doc.layers.get(key);
			if (!layer) continue;
			applied[key] = visible;
			if (layer.visible !== visible) gdsStore.toggleLayerVisibility(key);
		}
	}
	layerStore.setVisibilityMap(applied);
	const visibility = currentVisibility();
	publishVisibility(visibility);
	return visibility;
}
