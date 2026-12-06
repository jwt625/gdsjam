/**
 * LVS tree virtual window under scrolling (DevLog-008-17).
 *
 * The tree renders only the rows in view with a keyed `{#each}`. With Svelte 5.43.10 a scroll
 * down, down, up, down over a long tree left the each block's item effects in a closed `next`
 * ring, and the next effect flush walked that ring forever (`#traverse_effect_tree`): the page
 * froze. This test drives the same window shifts through the real component; on an affected
 * Svelte it never returns, on a fixed one every step renders exactly the rows in the window.
 */
import { flushSync, mount, unmount } from "svelte";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import LvsTree from "../../src/components/lvs/LvsTree.svelte";
import { parseManifestText } from "../../src/lib/lvs/loader";
import { buildIndex } from "../../src/lib/lvs/lvsIndex";
import { buildTree, flattenTree, keysForTier } from "../../src/lib/lvs/tree";

const ROW_H = 20;
const VIEW_H = 400;

/** Synthetic manifest: one die, 12 subsystems, 3 categories x 8 components each (337 rows at All). */
function manifestText(): string {
	const cats = ["splitter", "mod", "term"];
	const hierarchy: unknown[] = [
		{ id: "die", name: "Die", kind: "die", parent: null, category: null },
	];
	const components: unknown[] = [];
	for (let s = 0; s < 12; s++) {
		hierarchy.push({
			id: `sub${s}`,
			name: `Subsystem ${s}`,
			kind: "subsystem",
			parent: "die",
			category: null,
		});
		for (const cat of cats)
			for (let c = 0; c < 8; c++)
				components.push({
					id: `sub${s}_${cat}${c}`,
					name: `${cat} ${s}.${c}`,
					category: cat,
					subsystem: `sub${s}`,
					parent: null,
					conf: "L",
					desc: "",
					labels: [],
					layout: { paths: [`/sub${s}/${cat}${c}`], match: "exact", note: "" },
				});
	}
	return JSON.stringify({
		schema: "gdsjam.lvs/1",
		design: { name: "Scroll test", gdsFile: "scroll.gds", topCell: "top", units: "um" },
		provenance: { source: "unit test", generator: "test", generatedAt: "2026-12-06" },
		categories: {
			splitter: { name: "Splitter", color: "#448aff", desc: "" },
			mod: { name: "Modulator", color: "#e040fb", desc: "" },
			term: { name: "Terminator", color: "#90a4ae", desc: "" },
		},
		hierarchy,
		components,
		connections: [],
		schematic: null,
		layoutOnly: [],
		nets: [],
	});
}

let app: ReturnType<typeof mount> | null = null;

beforeAll(() => {
	// jsdom has no layout: the tree's scroll container reports a 400 px viewport.
	Object.defineProperty(HTMLElement.prototype, "clientHeight", {
		configurable: true,
		get(this: HTMLElement) {
			return this.classList.contains("rows") ? VIEW_H : 0;
		},
	});
	// `bind:clientHeight` observes size changes.
	if (typeof ResizeObserver === "undefined")
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe(): void {}
				unobserve(): void {}
				disconnect(): void {}
			},
		);
});

afterAll(() => {
	Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
	vi.unstubAllGlobals();
});

afterEach(() => {
	if (app) unmount(app);
	app = null;
	document.body.replaceChildren();
});

describe("LvsTree virtual window", () => {
	it("renders the rows in view after scrolling down and back up repeatedly", () => {
		const { manifest, issues } = parseManifestText(manifestText());
		expect(issues.filter((i) => i.level === "error")).toEqual([]);
		const index = buildIndex(manifest);
		const roots = buildTree(index);
		const allRows = flattenTree(roots, keysForTier(roots, 9), null);
		const total = allRows.length;
		expect(total).toBe(337);

		const target = document.createElement("div");
		document.body.appendChild(target);
		app = mount(LvsTree, {
			target,
			props: { index, active: null, pin: null, onHover: () => {}, onSelect: () => {} },
		});
		flushSync();
		const tierAll = [...target.querySelectorAll<HTMLButtonElement>(".tiers button")].find(
			(b) => b.textContent === "All",
		) as HTMLButtonElement;
		tierAll.click();
		flushSync();
		const list = target.querySelector(".rows") as HTMLDivElement;
		const spacer = target.querySelector(".spacer") as HTMLDivElement;
		expect(spacer.style.height).toBe(`${total * ROW_H}px`);

		// The wheel pattern that froze the app (px per step: +300, +300, -200, +300, ...), plus
		// larger jumps both ways, over the whole list.
		const steps = [300, 300, -200, 300, 300, -200, 900, -900, 120, -120, 300, -600, 1500, -300];
		let top = 0;
		for (let round = 0; round < 6; round++) {
			for (const dy of steps) {
				top = Math.min(Math.max(0, top + dy), total * ROW_H - VIEW_H);
				list.scrollTop = top;
				list.dispatchEvent(new Event("scroll"));
				flushSync();
				// Window: the 400 px viewport plus 8 rows of overscan on each side.
				const first = Math.max(0, Math.floor(top / ROW_H) - 8);
				const last = Math.min(total, Math.ceil((top + VIEW_H) / ROW_H) + 8);
				const ids = [...target.querySelectorAll("[role='treeitem']")].map((e) => e.id);
				expect(ids).toEqual(allRows.slice(first, last).map((r) => `lvs-row-${r.node.key}`));
			}
		}
		// about 2 s locally; slower CI runners exceed the 5 s default (a regression hangs instead)
	}, 30_000);
});
