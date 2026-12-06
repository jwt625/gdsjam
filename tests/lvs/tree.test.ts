import { describe, expect, it } from "vitest";
import {
	ancestorKeys,
	buildTree,
	flattenTree,
	keyForSel,
	keysForTier,
	searchKeys,
	treeByKey,
} from "../../src/lib/lvs/tree";
import { miniIndex } from "./helpers";

describe("LVS hierarchy tree", () => {
	const { index } = miniIndex();
	const roots = buildTree(index);
	const byKey = treeByKey(roots);

	it("builds die > subsystem > category > component > part", () => {
		expect(roots.map((r) => r.key)).toEqual(["h:die", "u:"]);
		const chain = ancestorKeys(byKey, "c:mzm_arm_a");
		expect(chain).toEqual(["h:die", "h:tx", "h:tx_mod", "sc:tx_mod|mod", "c:mzm"]);
		expect(byKey.get("c:mzm_arm_a")?.kind).toBe("part");
		expect(byKey.get("h:die")).toMatchObject({ total: 15, matched: 13 });
		expect(byKey.get("sc:rx|pd")).toMatchObject({
			total: 2,
			matched: 2,
			sel: { type: "subcat", key: "rx|pd" },
		});
		expect(byKey.get("u:")?.children.map((c) => c.key)).toEqual(["sc:|mark"]);
	});

	it("opens tiers and flattens visible rows", () => {
		const t1 = flattenTree(roots, keysForTier(roots, 1), null).map((r) => r.node.key);
		expect(t1).toEqual(["h:die", "h:tx", "h:rx", "u:", "sc:|mark"]);
		const all = flattenTree(roots, keysForTier(roots, 9), null);
		expect(all).toHaveLength(byKey.size);
		expect(flattenTree(roots, new Set(), null).map((r) => r.node.key)).toEqual(["h:die", "u:"]);
	});

	it("filters by name, id or path and keeps ancestors", () => {
		const f = searchKeys(roots, "pd_array");
		const rows = flattenTree(roots, new Set(), f).map((r) => r.node.key);
		expect(rows).toEqual(["h:die", "h:rx", "sc:rx|pd", "c:rx_pd1", "c:rx_pd2"]);
		expect(searchKeys(roots, "  ")).toBeNull();
		expect(flattenTree(roots, new Set(), searchKeys(roots, "zzzz"))).toEqual([]);
	});

	it("maps selections to tree keys", () => {
		expect(keyForSel({ type: "comp", key: "a" })).toBe("c:a");
		expect(keyForSel({ type: "subcat", key: "rx|pd" })).toBe("sc:rx|pd");
		expect(keyForSel({ type: "cat", key: "pd" })).toBeNull();
	});
});
