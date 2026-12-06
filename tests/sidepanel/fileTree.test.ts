import { get } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import {
	buildTreeFromRelativeFiles,
	type FileTreeDirectory,
	type FileTreeFile,
	fileKindOf,
	formatBytes,
	isSupportedFileName,
	type RelativeFile,
} from "../../src/components/sidepanel/files/fileTree";
import {
	addRecentFile,
	clearRecentFiles,
	RECENT_FILES_LIMIT,
	recentFiles,
} from "../../src/components/sidepanel/files/recentFiles";

function file(path: string, size = 10): RelativeFile {
	return {
		name: path.split("/").pop() ?? path,
		size,
		webkitRelativePath: path,
		arrayBuffer: async () => new ArrayBuffer(size),
	};
}

function names(directory: FileTreeDirectory | undefined): string[] {
	return (directory?.children ?? []).map((n) => (n.kind === "dir" ? `${n.name}/` : n.name));
}

describe("supported files", () => {
	it("accepts layout, dxf and schematic manifest names", () => {
		for (const name of ["a.gds", "B.GDS", "c.gdsii", "d.gds.gz", "e.dxf", "f.lvs.json"]) {
			expect(isSupportedFileName(name), name).toBe(true);
		}
		for (const name of ["notes.txt", "a.json", "a.gz", "a.gds.zip", "lvs.json.bak"]) {
			expect(isSupportedFileName(name), name).toBe(false);
		}
		expect(fileKindOf("x.gds.gz")).toBe("gds-gz");
		expect(fileKindOf("x.lvs.json")).toBe("lvs");
		expect(fileKindOf("x.DXF")).toBe("dxf");
		expect(fileKindOf("x.gdsii")).toBe("gds");
	});
});

describe("buildTreeFromRelativeFiles", () => {
	it("builds a sorted tree of supported files, skipping hidden and dependency folders", () => {
		const root = buildTreeFromRelativeFiles([
			file("chips/readme.md"),
			file("chips/top10.gds"),
			file("chips/top2.gds"),
			file("chips/sub/b.gds.gz", 2048),
			file("chips/sub/deep/c.dxf"),
			file("chips/.git/objects/x.gds"),
			file("chips/node_modules/pkg/y.gds"),
			file("chips/empty/notes.txt"),
			file("chips/top.lvs.json"),
		]);
		expect(root?.name).toBe("chips");
		expect(names(root ?? undefined)).toEqual(["sub/", "top.lvs.json", "top2.gds", "top10.gds"]);
		const sub = root?.children?.[0] as FileTreeDirectory;
		expect(names(sub)).toEqual(["deep/", "b.gds.gz"]);
		const gz = sub.children?.[1] as FileTreeFile;
		expect(gz).toMatchObject({ path: "chips/sub/b.gds.gz", fileKind: "gds-gz", size: 2048 });
	});

	it("returns null for an empty selection and an empty root when nothing matches", () => {
		expect(buildTreeFromRelativeFiles([])).toBeNull();
		const root = buildTreeFromRelativeFiles([file("docs/a.txt")]);
		expect(root?.name).toBe("docs");
		expect(root?.children).toEqual([]);
	});

	it("reads file contents through the original File", async () => {
		const root = buildTreeFromRelativeFiles([file("d/a.gds", 7)]);
		const leaf = root?.children?.[0] as FileTreeFile;
		expect((await leaf.read()).byteLength).toBe(7);
	});
});

describe("formatBytes", () => {
	it("formats B, KB and MB", () => {
		expect(formatBytes(undefined)).toBe("");
		expect(formatBytes(512)).toBe("512 B");
		expect(formatBytes(115 * 1024)).toBe("115 KB");
		expect(formatBytes(2136354)).toBe("2.04 MB");
	});
});

describe("recent files", () => {
	beforeEach(() => clearRecentFiles());

	const leaf = (path: string): FileTreeFile => ({
		kind: "file",
		name: path,
		path,
		fileKind: "gds",
		read: async () => new ArrayBuffer(0),
	});

	it("keeps newest first, de-duplicates by folder and path, and caps the list", () => {
		addRecentFile("A", leaf("x.gds"), 1);
		addRecentFile("B", leaf("x.gds"), 2);
		addRecentFile("A", leaf("x.gds"), 3);
		expect(get(recentFiles).map((r) => `${r.folder}:${r.file.path}`)).toEqual([
			"A:x.gds",
			"B:x.gds",
		]);
		for (let i = 0; i < RECENT_FILES_LIMIT + 5; i++) addRecentFile("C", leaf(`${i}.gds`), 10 + i);
		expect(get(recentFiles)).toHaveLength(RECENT_FILES_LIMIT);
		expect(get(recentFiles)[0]?.file.path).toBe(`${RECENT_FILES_LIMIT + 4}.gds`);
	});
});
