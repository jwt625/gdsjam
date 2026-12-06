/**
 * Handlers for non-layout files opened from the Files tab (for example `.lvs.json`
 * schematic manifests). Layout files (.gds, .gdsii, .dxf, optionally .gz) always open
 * in the viewer; other supported files need a registered handler.
 */

import { type Readable, writable } from "svelte/store";

export interface SidePanelFile {
	/** File name with extension. */
	name: string;
	/** Path relative to the opened folder ("/"-separated), or an absolute path on desktop. */
	path: string;
	/** Read the file contents. */
	read(): Promise<ArrayBuffer>;
}

export interface FileHandler {
	/** Stable unique id. */
	id: string;
	/** Plain-words description shown in the row tooltip, e.g. "Open schematic". */
	label: string;
	/** Whether this handler opens the file (by name). */
	test(fileName: string): boolean;
	/** Open the file. Report errors through the app's error toast. */
	open(file: SidePanelFile): Promise<void>;
}

const handlersStore = writable<FileHandler[]>([]);

/** Registered handlers, in registration order. */
export const fileHandlers: Readable<FileHandler[]> = { subscribe: handlersStore.subscribe };

/** Register a handler (replacing one with the same id). Returns an unregister function. */
export function registerFileHandler(handler: FileHandler): () => void {
	handlersStore.update((list) => [...list.filter((h) => h.id !== handler.id), handler]);
	return () => handlersStore.update((list) => list.filter((h) => h !== handler));
}

/** First handler that accepts the name, or undefined. */
export function findFileHandler(list: FileHandler[], fileName: string): FileHandler | undefined {
	return list.find((handler) => handler.test(fileName));
}
