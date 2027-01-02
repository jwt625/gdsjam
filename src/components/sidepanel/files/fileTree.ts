/**
 * File tree model for the Files tab, independent of where files come from
 * (File System Access API, a webkitdirectory input, or the desktop file system).
 */

/** Files shown in the tree. */
export const SUPPORTED_FILE_PATTERN =
	/\.(gds|gdsii|gds\.gz|gdsii\.gz|dxf|lvs\.json|review\.json|lyp)$/i;

/** Directories never listed. */
const SKIPPED_DIRECTORY_NAMES = new Set(["node_modules", "__pycache__"]);

export type FileKind = "gds" | "gds-gz" | "dxf" | "lvs" | "review" | "lyp";

export interface FileTreeFile {
	kind: "file";
	name: string;
	/** "/"-separated path relative to the opened folder. */
	path: string;
	fileKind: FileKind;
	size?: number;
	read(): Promise<ArrayBuffer>;
}

export interface FileTreeDirectory {
	kind: "dir";
	name: string;
	path: string;
	/** Present when the listing is already known (eager sources). */
	children?: FileTreeNode[];
	/** Lazy listing (directory handles, desktop file system). */
	loadChildren?: () => Promise<FileTreeNode[]>;
}

export type FileTreeNode = FileTreeFile | FileTreeDirectory;

export function isSupportedFileName(name: string): boolean {
	return SUPPORTED_FILE_PATTERN.test(name);
}

export function isSkippedDirectoryName(name: string): boolean {
	return name.startsWith(".") || SKIPPED_DIRECTORY_NAMES.has(name);
}

export function fileKindOf(name: string): FileKind {
	const lower = name.toLowerCase();
	if (lower.endsWith(".lvs.json")) return "lvs";
	if (lower.endsWith(".review.json")) return "review";
	if (lower.endsWith(".lyp")) return "lyp";
	if (lower.endsWith(".dxf")) return "dxf";
	if (lower.endsWith(".gz")) return "gds-gz";
	return "gds";
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Directories first, then files, each by natural name order. */
export function sortFileTreeNodes(nodes: FileTreeNode[]): FileTreeNode[] {
	return [...nodes].sort((a, b) => {
		if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
		return collator.compare(a.name, b.name);
	});
}

/** Minimal File shape (a DOM File, or a test double). */
export interface RelativeFile {
	name: string;
	size: number;
	webkitRelativePath: string;
	arrayBuffer(): Promise<ArrayBuffer>;
}

/**
 * Build a tree from a webkitdirectory FileList. Keeps supported files only; directories
 * without supported files disappear. The returned root is the selected folder, or null
 * when the list is empty.
 */
export function buildTreeFromRelativeFiles(
	files: Iterable<RelativeFile>,
): FileTreeDirectory | null {
	const list = Array.from(files);
	const first = list[0];
	if (!first) return null;
	const rootName = (first.webkitRelativePath || first.name).split("/")[0] || "Selected files";
	const root: FileTreeDirectory = { kind: "dir", name: rootName, path: rootName, children: [] };
	const directories = new Map<string, FileTreeDirectory>([[rootName, root]]);

	const ensureDirectory = (segments: string[]): FileTreeDirectory => {
		const path = segments.join("/");
		const existing = directories.get(path);
		if (existing) return existing;
		const directory: FileTreeDirectory = {
			kind: "dir",
			name: segments[segments.length - 1] ?? "",
			path,
			children: [],
		};
		directories.set(path, directory);
		ensureDirectory(segments.slice(0, -1)).children?.push(directory);
		return directory;
	};

	for (const file of list) {
		if (!isSupportedFileName(file.name)) continue;
		const segments = (file.webkitRelativePath || `${rootName}/${file.name}`)
			.split("/")
			.filter(Boolean);
		if (segments[0] !== rootName || segments.length < 2) continue;
		const directorySegments = segments.slice(0, -1);
		if (directorySegments.slice(1).some(isSkippedDirectoryName)) continue;
		ensureDirectory(directorySegments).children?.push({
			kind: "file",
			name: file.name,
			path: segments.join("/"),
			fileKind: fileKindOf(file.name),
			size: file.size,
			read: () => file.arrayBuffer(),
		});
	}

	for (const directory of directories.values()) {
		if (directory.children) directory.children = sortFileTreeNodes(directory.children);
	}
	return root;
}

/** Human-readable size: "512 B", "115 KB", "2.04 MB". */
export function formatBytes(bytes: number | undefined): string {
	if (bytes === undefined || !Number.isFinite(bytes)) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
