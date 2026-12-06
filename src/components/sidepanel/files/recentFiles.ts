/**
 * Recent files for this page session (in memory only; nothing is stored on disk or sent anywhere).
 */

import { type Readable, writable } from "svelte/store";
import type { FileTreeFile } from "./fileTree";

export const RECENT_FILES_LIMIT = 12;

export interface RecentFile {
	/** Folder name the file came from (for the tooltip). */
	folder: string;
	file: FileTreeFile;
	openedAt: number;
}

const store = writable<RecentFile[]>([]);

export const recentFiles: Readable<RecentFile[]> = { subscribe: store.subscribe };

/** Add (or move to the top) a file. De-duplicated by folder + path. */
export function addRecentFile(folder: string, file: FileTreeFile, openedAt = Date.now()): void {
	store.update((list) =>
		[
			{ folder, file, openedAt },
			...list.filter((entry) => !(entry.folder === folder && entry.file.path === file.path)),
		].slice(0, RECENT_FILES_LIMIT),
	);
}

export function clearRecentFiles(): void {
	store.set([]);
}
