import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { flattenTree } from "../../src/components/hierarchy/treeRows";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { HierarchyModel, RANGE_FANOUT } from "../../src/lib/picking/hierarchyModel";
import { HierarchySearch } from "../../src/lib/picking/search";
import { GDSWriter } from "../geometry/gdsWriter";
import { pickingFixture } from "./fixtures";

describe("lazy hierarchy model", () => {
	const { geometry } = pickingFixture();
	const model = new HierarchyModel(geometry, ["TOP"]);

	it("roots and children with names, ordinals, arrays and counts", () => {
		const [root] = model.roots();
		expect(root).toMatchObject({ path: "/", level: 0, cellName: "TOP", childCount: 2 });
		const top = model.children(root as never);
		expect(top.map((n) => n.path)).toEqual(["/tx1", "/lo1"]);
		const mid = model.children(top[0] as never);
		expect(mid.map((n) => [n.label, n.kind, n.childCount, n.level])).toEqual([
			["mmi", "ref", 0, 2],
			["dots", "array", 100_000, 2],
			["@2", "ref", 1, 2],
		]);
		expect(mid[1]).toMatchObject({ cols: 1000, rows: 100 });
	});

	it("arrays expand into nested ranges of at most RANGE_FANOUT", () => {
		const dots = model.children(model.children(model.roots()[0] as never)[0] as never)[1];
		const ranges = model.children(dots as never);
		expect(ranges.length).toBe(10);
		expect(ranges[0]).toMatchObject({ kind: "range", range: [0, 10_000], label: "0..9999" });
		const inner = model.children(ranges[0] as never);
		expect(inner.length).toBe(100);
		const leaves = model.children(inner[1] as never);
		expect(leaves.length).toBe(RANGE_FANOUT);
		expect(leaves[0]).toMatchObject({ kind: "element", path: "/tx1/dots[100,0]", level: 2 });
	});

	it("reveal plan expands ancestors and array ranges", () => {
		const plan = model.revealPlan("TOP", "/tx1/dots[3,57]");
		expect(plan?.target).toBe("TOP|/tx1/dots[3,57]");
		expect(plan?.expand).toEqual([
			"TOP|/",
			"TOP|/tx1",
			"TOP|/tx1/dots",
			"TOP|/tx1/dots#50000-60000",
			"TOP|/tx1/dots#57000-57100",
		]);
		const rows = flattenTree(model, new Set(plan?.expand));
		expect(rows.some((r) => r.key === plan?.target)).toBe(true);
		// Only expanded branches are materialized.
		expect(rows.length).toBeLessThan(400);
		expect(model.revealPlan("TOP", "/nope")).toBeNull();
	});

	it("entry, info, transform and depth", () => {
		expect(model.entryFor("TOP", "/tx1/mmi")).toMatchObject({
			path: "/tx1/mmi",
			level: 2,
			cellName: "LEAF",
			worldBBox: { minX: 1000, minY: 0, maxX: 1010, maxY: 10 },
		});
		const info = model.info("TOP", "/lo1/mmi");
		expect(info?.placement).toMatchObject({ rotation: 0, worldRotation: 90, worldMirror: false });
		expect(model.info("TOP", "/tx1/dots[2,3]")?.array).toEqual({
			cols: 1000,
			rows: 100,
			col: 2,
			row: 3,
		});
		expect(model.info("TOP", "/lo1")?.placement?.rotation).toBe(90);
		expect(model.maxDepth()).toBe(3);
	});

	it("pages large reference tables", () => {
		const gds = new GDSWriter().beginLibrary();
		gds.beginCell("L").rect(1, 0, 0, 0, 1, 1).endCell();
		const big = gds.beginCell("BIG");
		for (let i = 0; i < 450; i++) big.sref("L", i * 2, 0);
		big.endCell();
		const g = readGDSGeometry(gds.endLibrary().bytes());
		const m = new HierarchyModel(g, ["BIG"]);
		const root = m.roots()[0] as never;
		let kids = m.children(root);
		expect(kids.length).toBe(201);
		expect(kids[200]).toMatchObject({ kind: "more", remaining: 250 });
		m.showMore("BIG|/");
		kids = m.children(root);
		expect(kids.length).toBe(401);
		const plan = m.revealPlan("BIG", "/@449");
		expect(plan).not.toBeNull();
		expect(m.children(root).length).toBe(450);
	});
});

describe("hierarchy search", () => {
	const { geometry } = pickingFixture();

	it("finds instance and cell names, arrays as one node, below arrays via [0,0]", async () => {
		const s = new HierarchySearch(geometry, ["TOP"], "core");
		const results = await s.next(50);
		expect(results.map((r) => r.path)).toEqual(["/tx1/@2/core", "/lo1/@2/core"]);
		expect(s.done).toBe(true);
		const byCell = await new HierarchySearch(geometry, ["TOP"], "leaf").next(50);
		expect(byCell.map((r) => r.path)).toContain("/tx1/dots");
		expect(byCell.filter((r) => r.path.startsWith("/tx1/dots")).length).toBe(1);
	});

	it("pages results and can be cancelled", async () => {
		const s = new HierarchySearch(geometry, ["TOP"], "leaf");
		const first = await s.next(2);
		expect(first.length).toBe(2);
		const rest = await s.next(50);
		expect(first.length + rest.length).toBe(6);
		const c = new HierarchySearch(geometry, ["TOP"], "leaf");
		c.cancel();
		expect(await c.next(50)).toEqual([]);
	});
});

// Opt-in real data: GDSJAM_INFINERA_GDS=<path>, or the shared DevLog-008 cache next to this worktree.
const infineraPath =
	process.env.GDSJAM_INFINERA_GDS ??
	resolve(process.cwd(), "artifacts/devlog-008/cache/infinera_pic_layout.gds");

describe.skipIf(!existsSync(infineraPath))("Infinera hierarchy", () => {
	it("lazy tree, reveal, depth and search on 9,406 occurrences", async () => {
		const geometry = readGDSGeometry(new Uint8Array(await readFile(infineraPath)));
		const model = new HierarchyModel(geometry, ["infinera_pic"]);
		expect(model.maxDepth()).toBe(6);
		const plan = model.revealPlan("infinera_pic", "/tx1/mod_te/pad_q2p/@0");
		const rows = flattenTree(model, new Set(plan?.expand));
		expect(rows.some((r) => r.key === plan?.target)).toBe(true);
		expect(rows.length).toBeLessThan(400);
		const tx1 = model.info("infinera_pic", "/tx1");
		expect(tx1?.cellName).toBe("ss_tx_unit_Mauto");
		const search = new HierarchySearch(geometry, ["infinera_pic"], "pad_q2p");
		const hits = await search.next(50);
		expect(hits.map((h) => h.path)).toContain("/tx1/mod_te/pad_q2p");
		const all = new HierarchySearch(geometry, ["infinera_pic"], "zzz_no_match");
		await all.next(50);
		expect(all.done).toBe(true);
		expect(all.visits).toBeGreaterThan(5000);
	});
});
