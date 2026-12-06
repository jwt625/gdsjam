/**
 * Folder tree for the Examples tab, built from each example's `folder` field.
 */

import type { Example } from "../../../lib/examples/types";

export interface ExampleFolderNode {
	kind: "folder";
	name: string;
	/** "/"-separated folder path; "" for the root. */
	path: string;
	children: ExampleTreeNode[];
	/** Number of examples below this folder. */
	count: number;
}

export interface ExampleLeafNode {
	kind: "example";
	example: Example;
}

export type ExampleTreeNode = ExampleFolderNode | ExampleLeafNode;

/** Case-insensitive match over the fields a user would search for. */
export function exampleMatches(example: Example, query: string): boolean {
	const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return true;
	const haystack = [
		example.name,
		example.description,
		example.attribution,
		example.folder ?? "",
		example.id,
		example.category,
		example.license,
	]
		.join(" ")
		.toLowerCase();
	return terms.every((term) => haystack.includes(term));
}

/**
 * Build the tree. Folders keep the order in which they first appear in `examples`;
 * inside a folder, subfolders come before examples. Folders with no matching examples are dropped.
 */
export function buildExampleTree(examples: readonly Example[], query = ""): ExampleFolderNode {
	const root: ExampleFolderNode = { kind: "folder", name: "", path: "", children: [], count: 0 };
	const folders = new Map<string, ExampleFolderNode>([["", root]]);

	const ensureFolder = (segments: string[]): ExampleFolderNode => {
		const path = segments.join("/");
		const existing = folders.get(path);
		if (existing) return existing;
		const parent = ensureFolder(segments.slice(0, -1));
		const folder: ExampleFolderNode = {
			kind: "folder",
			name: segments[segments.length - 1] ?? "",
			path,
			children: [],
			count: 0,
		};
		folders.set(path, folder);
		parent.children.push(folder);
		return folder;
	};

	for (const example of examples) {
		if (!exampleMatches(example, query)) continue;
		const segments = (example.folder ?? "").split("/").filter(Boolean);
		const folder = ensureFolder(segments);
		folder.children.push({ kind: "example", example });
		for (let depth = 0; depth <= segments.length; depth++) {
			const ancestor = folders.get(segments.slice(0, depth).join("/"));
			if (ancestor) ancestor.count++;
		}
	}

	for (const folder of folders.values()) {
		folder.children.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "folder" ? -1 : 1));
	}
	return root;
}

/** Visible rows in display order, honoring collapsed folders. */
export interface ExampleTreeRow {
	node: ExampleTreeNode;
	depth: number;
}

export function flattenExampleTree(
	root: ExampleFolderNode,
	collapsed: ReadonlySet<string>,
): ExampleTreeRow[] {
	const rows: ExampleTreeRow[] = [];
	const visit = (folder: ExampleFolderNode, depth: number) => {
		for (const child of folder.children) {
			rows.push({ node: child, depth });
			if (child.kind === "folder" && !collapsed.has(child.path)) visit(child, depth + 1);
		}
	};
	visit(root, 0);
	return rows;
}

/** "115 KB" below 1 MB, else "2.04 MB" (sizes in the examples list are MB). */
export function formatExampleSize(fileSizeMB: number): string {
	if (fileSizeMB < 1) return `${Math.round(fileSizeMB * 1000)} KB`;
	return `${fileSizeMB.toFixed(2)} MB`;
}
