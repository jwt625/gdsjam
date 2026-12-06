/**
 * Directory sources for the Files tab.
 *
 * - Chromium: File System Access API (`showDirectoryPicker`), lazy listing.
 * - Firefox/Safari: `<input type="file" webkitdirectory>` (handled by the tab), eager tree.
 * - Desktop (Tauri): dialog plugin folder picker plus fs plugin `readDir`/`readFile`, lazy listing.
 */

import { isTauri } from "../../../lib/tauri";
import {
	type FileTreeDirectory,
	type FileTreeNode,
	fileKindOf,
	isSkippedDirectoryName,
	isSupportedFileName,
	sortFileTreeNodes,
} from "./fileTree";

export type DirectorySourceKind = "file-system-access" | "webkitdirectory" | "desktop";

// File System Access API types (not in TypeScript's DOM lib).
interface FsHandleBase {
	kind: "file" | "directory";
	name: string;
}
interface FsFileHandle extends FsHandleBase {
	kind: "file";
	getFile(): Promise<File>;
}
interface FsDirectoryHandle extends FsHandleBase {
	kind: "directory";
	values(): AsyncIterable<FsFileHandle | FsDirectoryHandle>;
}
type DirectoryPicker = (options?: {
	mode?: "read" | "readwrite";
	id?: string;
}) => Promise<FsDirectoryHandle>;

function getDirectoryPicker(): DirectoryPicker | null {
	if (typeof window === "undefined") return null;
	const picker = (window as unknown as { showDirectoryPicker?: DirectoryPicker })
		.showDirectoryPicker;
	return typeof picker === "function" ? picker.bind(window) : null;
}

/** Which source the "Open folder" button uses in this runtime. */
export function detectDirectorySource(): DirectorySourceKind {
	if (isTauri()) return "desktop";
	if (getDirectoryPicker()) return "file-system-access";
	return "webkitdirectory";
}

function joinPath(parent: string, name: string): string {
	return parent ? `${parent}/${name}` : name;
}

async function listHandle(handle: FsDirectoryHandle, path: string): Promise<FileTreeNode[]> {
	const nodes: FileTreeNode[] = [];
	for await (const entry of handle.values()) {
		const entryPath = joinPath(path, entry.name);
		if (entry.kind === "directory") {
			if (isSkippedDirectoryName(entry.name)) continue;
			const child = entry;
			nodes.push({
				kind: "dir",
				name: entry.name,
				path: entryPath,
				loadChildren: () => listHandle(child, entryPath),
			});
		} else if (isSupportedFileName(entry.name)) {
			const fileHandle = entry;
			let size: number | undefined;
			try {
				size = (await fileHandle.getFile()).size;
			} catch {
				size = undefined;
			}
			nodes.push({
				kind: "file",
				name: entry.name,
				path: entryPath,
				fileKind: fileKindOf(entry.name),
				size,
				read: async () => (await fileHandle.getFile()).arrayBuffer(),
			});
		}
	}
	return sortFileTreeNodes(nodes);
}

/**
 * Ask for a folder with the File System Access API. Resolves null when the user cancels.
 */
export async function pickDirectoryWithFileSystemAccess(): Promise<FileTreeDirectory | null> {
	const picker = getDirectoryPicker();
	if (!picker) throw new Error("Folder picker is not available in this browser");
	let handle: FsDirectoryHandle;
	try {
		handle = await picker({ mode: "read", id: "gdsjam-files" });
	} catch (error) {
		if (error instanceof DOMException && error.name === "AbortError") return null;
		throw error;
	}
	return {
		kind: "dir",
		name: handle.name,
		path: handle.name,
		loadChildren: () => listHandle(handle, handle.name),
	};
}

interface DesktopDirEntry {
	name: string;
	isDirectory: boolean;
	isFile: boolean;
}

async function listDesktopDirectory(absolutePath: string, path: string): Promise<FileTreeNode[]> {
	const [{ readDir, readFile }, { join }] = await Promise.all([
		import("@tauri-apps/plugin-fs"),
		import("@tauri-apps/api/path"),
	]);
	const entries = (await readDir(absolutePath)) as DesktopDirEntry[];
	const nodes: FileTreeNode[] = [];
	for (const entry of entries) {
		const entryPath = joinPath(path, entry.name);
		const absolute = await join(absolutePath, entry.name);
		if (entry.isDirectory) {
			if (isSkippedDirectoryName(entry.name)) continue;
			nodes.push({
				kind: "dir",
				name: entry.name,
				path: entryPath,
				loadChildren: () => listDesktopDirectory(absolute, entryPath),
			});
		} else if (entry.isFile && isSupportedFileName(entry.name)) {
			nodes.push({
				kind: "file",
				name: entry.name,
				path: entryPath,
				fileKind: fileKindOf(entry.name),
				read: async () => {
					const bytes = await readFile(absolute);
					return bytes.buffer.slice(
						bytes.byteOffset,
						bytes.byteOffset + bytes.byteLength,
					) as ArrayBuffer;
				},
			});
		}
	}
	return sortFileTreeNodes(nodes);
}

/** Desktop folder picker (Tauri). Resolves null when the user cancels. */
export async function pickDirectoryOnDesktop(): Promise<FileTreeDirectory | null> {
	const { open } = await import("@tauri-apps/plugin-dialog");
	const selected = await open({ directory: true, multiple: false });
	if (typeof selected !== "string" || !selected) return null;
	const name = selected.split(/[\\/]/).filter(Boolean).pop() ?? selected;
	return {
		kind: "dir",
		name,
		path: name,
		loadChildren: () => listDesktopDirectory(selected, name),
	};
}
