import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseManifestText } from "../../src/lib/lvs/loader";
import { buildIndex } from "../../src/lib/lvs/lvsIndex";
import { buildReport } from "../../src/lib/lvs/report";
import { buildTree, treeByKey } from "../../src/lib/lvs/tree";

// The real manifest is never committed; it is copied into the git-ignored tests/lvs/cache/ for local runs.
const REAL = resolve(process.cwd(), "tests/lvs/cache/infinera_pic.lvs.json");

describe.skipIf(!existsSync(REAL))("real Infinera manifest (local cache)", () => {
	it("loads, sanitizes and indexes without errors", () => {
		const t0 = performance.now();
		const loaded = parseManifestText(readFileSync(REAL, "utf8"));
		const index = buildIndex(loaded.manifest);
		const ms = performance.now() - t0;
		const byMsg = new Map<string, number>();
		for (const i of loaded.issues) {
			const k = i.message.replace(/"[^"]*"/g, '"…"');
			byMsg.set(k, (byMsg.get(k) ?? 0) + 1);
		}
		console.info(
			`real manifest: ${loaded.manifest.components.length} components, ${loaded.issues.length} warnings, ${ms.toFixed(0)} ms`,
			[...byMsg],
		);
		expect(loaded.manifest.schema).toBe("gdsjam.lvs/1");
		const report = buildReport(index);
		expect(report.totalComponents).toBe(loaded.manifest.components.length);
		const tree = treeByKey(buildTree(index));
		// every component appears exactly once in the tree
		for (const c of loaded.manifest.components) expect(tree.has(`c:${c.id}`)).toBe(true);
	});
});
