/**
 * Shared "open in viewer" path for examples and local files.
 *
 * Landing-page example cards, the side-panel Examples tab and the side-panel Files tab
 * all load through here, so collaboration sync (DevLog-001-12) behaves the same everywhere:
 * - host in a session: upload the file to the session
 * - not in a session: keep it as the pending file for a session created later
 * - viewer in a session: nothing (only the host opens files)
 */

import { derived, get, writable } from "svelte/store";
import { collaborationStore } from "../../stores/collaborationStore";
import { commentStore } from "../../stores/commentStore";
import { gdsStore } from "../../stores/gdsStore";
import { loadGDSIIFromBuffer } from "../utils/gdsLoader";
import { ExampleLoadError, loadExample } from "./exampleLoader";
import { gunzip } from "./gunzip";
import type { Example } from "./types";

/** Custom error for collaboration sync failures */
export class CollaborationSyncError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "CollaborationSyncError";
	}
}

/** Id of the example currently loading, or null. Shared by every example list. */
export const exampleLoadingId = writable<string | null>(null);

/** False for a viewer in a session: only the host (or a solo user) opens files. */
export const canOpenFiles = derived(
	collaborationStore,
	($collab) => !$collab.isInSession || $collab.isHost,
);

/**
 * Sync a loaded file to the collaboration session.
 * @throws CollaborationSyncError if the upload fails (the file is still loaded locally)
 */
export async function syncFileToCollaboration(
	arrayBuffer: ArrayBuffer,
	fileName: string,
): Promise<void> {
	const collab = get(collaborationStore);
	if (collab.isInSession && collab.isHost) {
		try {
			await collaborationStore.uploadFile(arrayBuffer, fileName);
		} catch (error) {
			console.error("[openInViewer] Failed to upload file to session:", error);
			throw new CollaborationSyncError(error instanceof Error ? error.message : String(error));
		}
	} else if (!collab.isInSession) {
		try {
			collaborationStore.storePendingFile(arrayBuffer, fileName);
		} catch (error) {
			// The file is loaded locally; it just will not be shareable.
			console.error("[openInViewer] Failed to store pending file:", error);
		}
	}
}

/**
 * Load an example into the viewer and sync it to the session.
 * Errors are reported through gdsStore. Returns true when the layout loaded.
 */
export async function openExampleInViewer(example: Example): Promise<boolean> {
	if (get(exampleLoadingId) !== null) return false;
	exampleLoadingId.set(example.id);

	try {
		gdsStore.setLoading(true, `Loading ${example.name}...`, 0);

		const { arrayBuffer, fileName } = await loadExample(example, (progress, message) => {
			gdsStore.updateProgress(progress, message);
		});

		try {
			await syncFileToCollaboration(arrayBuffer, fileName);
		} catch (syncError) {
			if (syncError instanceof CollaborationSyncError) {
				// Loaded locally; the sync is retried on the next action.
				console.warn("[openInViewer] Sync failed but file loaded locally:", syncError.message);
			} else {
				throw syncError;
			}
		}
		return true;
	} catch (error) {
		console.error("[openInViewer] Failed to load example:", error);
		if (error instanceof ExampleLoadError) {
			gdsStore.setError(`Failed to load example: ${error.message}`);
		} else {
			gdsStore.setError(
				`Failed to load example: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		return false;
	} finally {
		exampleLoadingId.set(null);
	}
}

/** Layout files the viewer opens directly. */
export const LAYOUT_FILE_PATTERN = /\.(gds|gdsii|dxf)(\.gz)?$/i;

/** True for names the viewer opens as layouts (.gds, .gdsii, .dxf, optionally .gz). */
export function isLayoutFileName(fileName: string): boolean {
	return LAYOUT_FILE_PATTERN.test(fileName);
}

/**
 * Open a local layout file (already read into memory): gunzip `.gz`, load, clear comments
 * (as Ctrl/Cmd+O does), then sync to the session.
 * Errors are reported through gdsStore. Returns true when the layout loaded.
 */
export async function openLayoutBuffer(
	arrayBuffer: ArrayBuffer,
	fileName: string,
): Promise<boolean> {
	try {
		gdsStore.setLoading(true, "Reading file...", 0);
		let buffer = arrayBuffer;
		let name = fileName;
		if (/\.gz$/i.test(name)) {
			gdsStore.updateProgress(30, "Decompressing...");
			buffer = await gunzip(buffer);
			name = name.replace(/\.gz$/i, "");
		}

		await loadGDSIIFromBuffer(buffer, name);
		commentStore.reset();

		try {
			await syncFileToCollaboration(buffer, name);
		} catch (syncError) {
			gdsStore.setError(
				`File loaded locally but failed to upload to session: ${syncError instanceof Error ? syncError.message : String(syncError)}`,
			);
		}
		return true;
	} catch (error) {
		console.error("[openInViewer] Failed to open file:", error);
		gdsStore.setError(
			`Failed to open ${fileName}: ${error instanceof Error ? error.message : String(error)}`,
		);
		return false;
	}
}
