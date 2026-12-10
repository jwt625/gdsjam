/**
 * Nested schematic views (C4 amendment "schematic views", DevLog-008-24): validation, sanitizing,
 * the view index and home views, URL state, and selection-driven navigation in a mounted view.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import LvsView from "../../src/components/lvs/LvsView.svelte";
import SchematicPane from "../../src/components/lvs/SchematicPane.svelte";
import { hasLvsViewParams, searchForLayoutSource } from "../../src/lib/lvs/deepLink";
import { DOUBLE_TAP_MS, isDoubleTap } from "../../src/lib/lvs/doubleTap";
import { parseManifestText } from "../../src/lib/lvs/loader";
import { buildIndex, type LvsIndex, ROOT_VIEW } from "../../src/lib/lvs/lvsIndex";
import { schematicGroupFor } from "../../src/lib/lvs/selection";
import {
	decodeUrlState,
	encodeUrlState,
	URL_KEYS,
	viewStateFromSearch,
} from "../../src/lib/lvs/urlState";
import { validateManifest } from "../../src/lib/lvs/validate";
import { miniIndex } from "./helpers";
import { reactiveProps } from "./reactiveProps.svelte";

const VIEWS_PATH = resolve(process.cwd(), "tests/fixtures/devlog-008/lvs-views.lvs.json");
type Raw = Record<string, unknown>;
type RawSchematic = { items: Raw[]; views: Raw[]; [k: string]: unknown };

function viewsRaw(): Raw {
	return JSON.parse(readFileSync(VIEWS_PATH, "utf8")) as Raw;
}
function sch(raw: Raw): RawSchematic {
	return raw.schematic as RawSchematic;
}
function viewsIndex(raw: Raw = viewsRaw()): LvsIndex {
	return buildIndex(parseManifestText(JSON.stringify(raw)).manifest);
}
const errorsOf = (raw: Raw) => validateManifest(raw).issues.filter((i) => i.severity === "error");
const warningsOf = (raw: Raw) =>
	validateManifest(raw).issues.filter((i) => i.severity === "warning");

/** Fixture plus a third level: view `a_core` (hierarchy node under Row A) opened from Row A. */
function threeLevelRaw(): Raw {
	const raw = viewsRaw();
	(raw.hierarchy as Raw[]).push({
		id: "a_core",
		name: "Row A core",
		kind: "subsystem",
		parent: "row_a",
		category: null,
	});
	(raw.components as Raw[]).push({
		id: "a3",
		name: "Element A3",
		category: "dev",
		subsystem: "a_core",
		parent: null,
		layout: { paths: [], match: "none" },
	});
	const s = sch(raw);
	const rowA = s.views[0] as RawSchematic;
	rowA.items.push({
		comps: ["a3"],
		kind: "block",
		hier: "a_core",
		open: "a_core",
		draw: '<rect x="160" y="60" width="30" height="15" fill="none" stroke="currentColor"/>',
	});
	s.views.push({
		id: "a_core",
		parent: "row_a",
		viewBox: [0, 0, 50, 50],
		groups: [],
		items: [
			{
				comps: ["a3"],
				kind: "device",
				draw: '<rect x="10" y="10" width="20" height="20" fill="none" stroke="currentColor"/>',
			},
		],
	});
	return raw;
}

describe("schematic views: validation", () => {
	it("loads the fixture with root title, nested views, blocks and ports and no issues", () => {
		const loaded = parseManifestText(readFileSync(VIEWS_PATH, "utf8"));
		expect(loaded.issues).toEqual([]);
		const s = loaded.manifest.schematic;
		expect(s?.title).toBe("Views test die");
		expect(s?.views?.map((v) => [v.id, v.parent, v.title])).toEqual([
			["row_a", null, "Row A"],
			["row_b", null, "Row B"],
		]);
		const block = s?.items.find((i) => i.kind === "block");
		expect(block).toMatchObject({ hier: "row_a", open: "row_a", comps: ["a1", "a2"] });
		const port = s?.views?.[0]?.items.find((i) => i.kind === "port");
		expect(port).toMatchObject({ label: "in", comps: ["c0"] });
	});

	it("rejects duplicate ids, ids that are not hierarchy nodes, unknown parents and missing open targets", () => {
		const raw = viewsRaw();
		const s = sch(raw);
		s.views.push({ ...(s.views[0] as Raw) });
		s.views.push({ ...(s.views[1] as Raw), id: "ghost" });
		(s.views[1] as Raw).parent = "nowhere";
		(s.items[3] as Raw).open = "missing_view";
		const errs = errorsOf(raw).map((e) => `${e.at}: ${e.message}`);
		expect(errs).toEqual(
			expect.arrayContaining([
				'schematic.views[2].id: duplicate view id "row_a"',
				'schematic.views[3].id: view id "ghost" is not a hierarchy node',
				'schematic.views[1].parent: unknown parent view "nowhere"',
				'schematic.items[3].open: unknown view "missing_view"',
			]),
		);
		expect(validateManifest(raw).manifest).toBeNull();
	});

	it("rejects parent cycles, a non-array views field and bad view boxes", () => {
		const raw = viewsRaw();
		const s = sch(raw);
		(s.views[0] as Raw).parent = "row_b";
		(s.views[1] as Raw).parent = "row_a";
		(s.views[1] as Raw).viewBox = [0, 0, 0, 10];
		const errs = errorsOf(raw);
		expect(errs.some((e) => e.at === "schematic.views" && /cycle/.test(e.message))).toBe(true);
		expect(errs.some((e) => e.at === "schematic.views[1].viewBox[2]")).toBe(true);
		const raw2 = viewsRaw();
		sch(raw2).views = { row_a: {} } as unknown as Raw[];
		expect(errorsOf(raw2).map((e) => e.at)).toContain("schematic.views");
	});

	it("checks nested items like root items; dangling block references are warnings", () => {
		const raw = viewsRaw();
		const s = sch(raw);
		(s.items[3] as Raw).hier = "unknown_node";
		const rowB = s.views[1] as RawSchematic;
		(rowB.items[2] as Raw).comps = ["b1", "nobody"];
		(rowB.items[1] as Raw).open = "row_a";
		const r = validateManifest(raw);
		expect(r.manifest).not.toBeNull();
		const w = warningsOf(raw).map((i) => `${i.at}: ${i.message}`);
		expect(w).toEqual(
			expect.arrayContaining([
				'schematic.items[3].hier: unknown hierarchy node "unknown_node"; the block cannot be selected',
				'schematic.views[1].items[2].comps: unknown component "nobody"; dropped from the item',
				"schematic.views[1].items[1].open: only block items open a view; ignored",
			]),
		);
		expect(r.manifest?.schematic?.items[3]?.hier).toBeUndefined();
		expect(r.manifest?.schematic?.views?.[1]?.items[1]?.open).toBeUndefined();
		// a block opening a view whose parent is another view
		const raw3 = threeLevelRaw();
		(sch(raw3).items[4] as Raw).open = "a_core";
		expect(
			warningsOf(raw3).some(
				(i) =>
					i.at === "schematic.items[4].open" && /parent "row_a", not this view/.test(i.message),
			),
		).toBe(true);
	});

	it("sanitizes every view's fragments like the root's", () => {
		const raw = viewsRaw();
		const rowA = sch(raw).views[0] as RawSchematic;
		(rowA.items[2] as Raw).draw =
			'<rect x="40" y="25" width="40" height="30" onclick="alert(1)"/><script>alert(2)</script>';
		const loaded = parseManifestText(JSON.stringify(raw));
		const item = loaded.manifest.schematic?.views?.[0]?.items[2];
		expect(item?.draw).not.toMatch(/script|onclick/);
		expect(item?.draw).toContain("<rect");
		expect(loaded.issues.some((i) => i.at === "schematic.views[0].items[2].draw")).toBe(true);
	});
});

describe("schematic views: index and home views", () => {
	it("indexes the root and nested views with titles and paths", () => {
		const index = viewsIndex();
		expect(index.hasViews).toBe(true);
		expect([...index.views.keys()]).toEqual([ROOT_VIEW, "row_a", "row_b"]);
		expect(index.views.get(ROOT_VIEW)?.title).toBe("Views test die");
		expect(index.viewPath("row_b").map((v) => v.id)).toEqual([ROOT_VIEW, "row_b"]);
		expect(index.viewPath("nope")).toEqual([]);
		// the info card's "drawn" check sees nested items
		expect(index.itemsByComp.get("b2")?.length).toBeGreaterThan(0);
		const deep = viewsIndex(threeLevelRaw());
		expect(deep.viewPath("a_core").map((v) => v.title)).toEqual([
			"Views test die",
			"Row A",
			"Row A core",
		]);
	});

	it("finds the home view of components, hierarchy nodes and subsystem categories", () => {
		const index = viewsIndex();
		expect(index.homeView({ type: "comp", key: "b1" })).toBe("row_b");
		expect(index.homeView({ type: "comp", key: "c0" })).toBe(ROOT_VIEW);
		expect(index.homeView({ type: "hier", key: "row_a" })).toBe(ROOT_VIEW);
		expect(index.homeView({ type: "hier", key: "die" })).toBe(ROOT_VIEW);
		expect(index.homeView({ type: "subcat", key: "row_b|dev" })).toBe(ROOT_VIEW);
		expect(index.homeView({ type: "cat", key: "dev" })).toBeNull();
		expect(index.homeView({ type: "comp", key: "nobody" })).toBeNull();
		expect(index.homeView(null)).toBeNull();
		const deep = viewsIndex(threeLevelRaw());
		expect(deep.homeView({ type: "comp", key: "a3" })).toBe("a_core");
		expect(deep.homeView({ type: "hier", key: "a_core" })).toBe("row_a");
	});

	it("keeps the shown view for a hierarchy node whose own view is it or one of its ancestors", () => {
		const index = viewsIndex();
		// inside Row A, a Subsystem-mode pick of Row A keeps the row view
		expect(index.homeView({ type: "hier", key: "row_a" }, "row_a")).toBe("row_a");
		expect(index.homeView({ type: "subcat", key: "row_a|dev" }, "row_a")).toBe("row_a");
		expect(index.homeView({ type: "hier", key: "row_a" }, ROOT_VIEW)).toBe(ROOT_VIEW);
		expect(index.homeView({ type: "hier", key: "row_a" }, "row_b")).toBe(ROOT_VIEW);
		const deep = viewsIndex(threeLevelRaw());
		expect(deep.homeView({ type: "hier", key: "row_a" }, "a_core")).toBe("a_core");
		expect(deep.homeView({ type: "hier", key: "a_core" }, "a_core")).toBe("a_core");
		expect(deep.homeView({ type: "hier", key: "a_core" }, "row_a")).toBe("row_a");
		// components are unaffected
		expect(deep.homeView({ type: "comp", key: "a1" }, "a_core")).toBe("row_a");
	});

	it("uses the view of a wire drawing a component that has no device item", () => {
		const raw = viewsRaw();
		const rowB = sch(raw).views[1] as RawSchematic;
		// b2 drawn only as the wire after b1 (as waveguides are drawn in generated views)
		rowB.items = rowB.items.filter(
			(i) => !((i.comps as string[]).includes("b2") && i.kind === "device"),
		);
		(rowB.items[3] as Raw).comps = ["b2"];
		const index = viewsIndex(raw);
		expect(index.homeView({ type: "comp", key: "b2" })).toBe("row_b");
	});

	it("falls back to the subsystem's block view for a component without a device", () => {
		const raw = viewsRaw();
		const rowB = sch(raw).views[1] as RawSchematic;
		rowB.items = rowB.items.filter((i) => !(i.comps as string[]).includes("b2"));
		const index = viewsIndex(raw);
		expect(index.homeView({ type: "comp", key: "b2" })).toBe(ROOT_VIEW);
	});

	it("uses the shown view's groups for the schematic level", () => {
		const index = viewsIndex();
		const rowA = index.views.get("row_a");
		expect(schematicGroupFor(index, { type: "comp", key: "a1" }, rowA?.groupBBox)).toBe("a1");
		expect(schematicGroupFor(index, { type: "hier", key: "row_a" })).toBe("row_a");
		expect(schematicGroupFor(index, { type: "hier", key: "row_a" }, rowA?.groupBBox)).toBeNull();
	});

	it("leaves a manifest without views as one root view", () => {
		const { index } = miniIndex();
		expect(index.hasViews).toBe(false);
		expect([...index.views.keys()]).toEqual([ROOT_VIEW]);
		expect(index.homeView({ type: "comp", key: "mzm" })).toBe(ROOT_VIEW);
		expect(index.manifest.schematic?.views).toBeUndefined();
		expect(index.manifest.schematic?.title).toBeUndefined();
	});
});

describe("schematic views: double tap", () => {
	it("pairs two taps on the same target close in time and space", () => {
		const a = { key: "row_a#3", t: 1000, x: 50, y: 50 };
		expect(isDoubleTap(null, a)).toBe(false);
		expect(isDoubleTap(a, { ...a, t: 1000 + DOUBLE_TAP_MS - 1, x: 56, y: 53 })).toBe(true);
		expect(isDoubleTap(a, { ...a, t: 1000 + DOUBLE_TAP_MS + 1 })).toBe(false);
		expect(isDoubleTap(a, { ...a, t: 1100, x: 70 })).toBe(false);
		expect(isDoubleTap(a, { ...a, t: 1100, key: "row_a#4" })).toBe(false);
		expect(isDoubleTap(a, { ...a, t: 900 })).toBe(false);
	});
});

describe("schematic views: URL state", () => {
	it("reads and writes lvsview next to the other parameters", () => {
		expect(URL_KEYS.view).toBe("lvsview");
		expect(decodeUrlState("?lvsview=row_a&lvssvb=1,2,3,4")).toEqual({
			view: "row_a",
			svb: [1, 2, 3, 4],
		});
		expect(decodeUrlState(`?lvsview=${"x".repeat(300)}`).view).toBeUndefined();
		expect(encodeUrlState({ view: "row_b" }, "?url=a")).toBe("url=a&lvsview=row_b");
		expect(encodeUrlState({ view: null }, "?url=a&lvsview=row_b")).toBe("url=a");
		expect(encodeUrlState({ svb: [0, 0, 1, 1] }, "?lvsview=row_b")).toBe(
			"lvsview=row_b&lvssvb=0%2C0%2C1%2C1",
		);
		// embeds read it once like the others; a link with only lvsview opens the LVS view
		expect(viewStateFromSearch("?embed=true&lvsview=row_a")).toEqual({ view: "row_a" });
		expect(hasLvsViewParams("?lvsview=row_a")).toBe(true);
		expect(searchForLayoutSource("?url=a&lvsview=row_a", { kind: "local" })).toBe("");
	});
});

// ---------- mounted view ----------

beforeAll(() => {
	if (!("ResizeObserver" in globalThis))
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe(): void {}
				unobserve(): void {}
				disconnect(): void {}
			},
		);
});

let mounted: ReturnType<typeof mount> | null = null;
let target: HTMLDivElement | null = null;
afterEach(() => {
	if (mounted) unmount(mounted);
	mounted = null;
	target?.remove();
	target = null;
});

function mountViews(props: Record<string, unknown> = {}, index: LvsIndex = viewsIndex()) {
	target = document.createElement("div");
	document.body.appendChild(target);
	mounted = mount(LvsView, { target, props: { index, docked: true, ...props } });
	flushSync();
	const root = target.querySelector<HTMLElement>("[data-testid='lvs-view']") as HTMLElement;
	const pane = target.querySelector<HTMLElement>("[data-testid='lvs-schematic']") as HTMLElement;
	const api = mounted as unknown as { applyState(s: unknown): void };
	const pathText = () =>
		[...pane.querySelectorAll("[data-testid='lvs-view-path'] [data-view-id]")].map(
			(b) => b.textContent,
		);
	return { root, pane, api, pathText };
}

describe("schematic views: navigation in the LVS view", () => {
	it("opens on the root; a selection from outside moves to its home view", () => {
		const { root, pane, api, pathText } = mountViews();
		expect(pane.dataset.view).toBe(ROOT_VIEW);
		expect(pathText()).toEqual(["Views test die"]);
		api.applyState({ sel: { type: "comp", key: "b1" } });
		flushSync();
		expect(root.dataset.pin).toBe("comp:b1");
		expect(pane.dataset.view).toBe("row_b");
		expect(pathText()).toEqual(["Views test die", "Row B"]);
		// a component's highlight lights the block that holds it in the root view
		api.applyState({ sel: { type: "hier", key: "row_a" } });
		flushSync();
		expect(pane.dataset.view).toBe(ROOT_VIEW);
	});

	it("keeps a view the user opened while the selection does not change", () => {
		const { pane, api } = mountViews();
		api.applyState({ sel: { type: "comp", key: "a2" } });
		flushSync();
		expect(pane.dataset.view).toBe("row_a");
		pane.querySelector<HTMLButtonElement>("[data-testid='lvs-view-up']")?.click();
		flushSync();
		expect(pane.dataset.view).toBe(ROOT_VIEW);
		api.applyState({ sel: { type: "comp", key: "a2" } });
		flushSync();
		expect(pane.dataset.view).toBe(ROOT_VIEW);
		api.applyState({ sel: { type: "comp", key: "b2" } });
		flushSync();
		expect(pane.dataset.view).toBe("row_b");
	});

	it("opens a block's view with Enter and goes back through the view path", () => {
		const { pane, pathText } = mountViews();
		const block = pane.querySelector<SVGGElement>("[data-hier='row_a']");
		expect(block?.getAttribute("tabindex")).toBe("0");
		expect(block?.getAttribute("aria-label")).toBe("Row A");
		block?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		flushSync();
		expect(pane.dataset.view).toBe("row_a");
		expect(pathText()).toEqual(["Views test die", "Row A"]);
		// ports are not hit targets
		expect(pane.querySelectorAll(".hit [data-i]").length).toBe(2);
		pane.querySelector<HTMLButtonElement>("[data-view-id='']")?.click();
		flushSync();
		expect(pane.dataset.view).toBe(ROOT_VIEW);
		expect(pane.querySelector<HTMLButtonElement>("[data-testid='lvs-view-up']")?.disabled).toBe(
			true,
		);
	});

	it("keeps a row view when the row itself is selected from outside (Subsystem mode)", () => {
		const { pane, api } = mountViews();
		api.applyState({ sel: { type: "comp", key: "a1" } });
		flushSync();
		expect(pane.dataset.view).toBe("row_a");
		api.applyState({ mode: "subsystem", sel: { type: "hier", key: "row_a" } });
		flushSync();
		expect(pane.dataset.view).toBe("row_a");
		api.applyState({ sel: { type: "hier", key: "row_b" } });
		flushSync();
		expect(pane.dataset.view).toBe(ROOT_VIEW);
	});

	it("Space on a focused block pins its node; focus stays in the view after Up", () => {
		const { root, pane } = mountViews();
		const block = pane.querySelector<SVGGElement>("[data-hier='row_b']");
		block?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
		flushSync();
		expect(root.dataset.pin).toBe("hier:row_b");
		expect(pane.dataset.view).toBe(ROOT_VIEW);
		block?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		flushSync();
		expect(pane.dataset.view).toBe("row_b");
		const up = pane.querySelector<HTMLButtonElement>("[data-testid='lvs-view-up']");
		up?.focus();
		up?.click();
		flushSync();
		expect(pane.dataset.view).toBe(ROOT_VIEW);
		expect(up?.disabled).toBe(true);
		expect(document.activeElement).toBe(root);
	});

	it("starts in the view the state names, else in the pinned selection's home view", () => {
		expect(mountViews({ initialState: { view: "row_b" } }).pane.dataset.view).toBe("row_b");
		unmount(mounted as ReturnType<typeof mount>);
		mounted = null;
		expect(
			mountViews({ initialState: { sel: { type: "comp", key: "a1" } } }).pane.dataset.view,
		).toBe("row_a");
		unmount(mounted as ReturnType<typeof mount>);
		mounted = null;
		expect(mountViews({ initialState: { view: "no_such_view" } }).pane.dataset.view).toBe(
			ROOT_VIEW,
		);
	});

	it("shows no view path for a manifest without views", () => {
		const { pane } = mountViews({}, miniIndex().index);
		expect(pane.querySelector("[data-testid='lvs-view-path']")).toBeNull();
		expect(pane.textContent).toContain("Schematic (functional, not to scale)");
		expect(pane.dataset.view).toBe(ROOT_VIEW);
	});
});

describe("schematic views: initial view box", () => {
	it("applies only to the initial view, not to the root after an index swap", () => {
		target = document.createElement("div");
		document.body.appendChild(target);
		const seen: [number[], string][] = [];
		const props = reactiveProps({
			index: viewsIndex(),
			lit: new Map<string, string>(),
			spotlight: false,
			onHoverComp: () => {},
			onClickComp: () => {},
			onViewChange: (vb: number[], view: string) => seen.push([vb, view]),
			initialViewBox: [1, 2, 3, 4] as [number, number, number, number],
			initialView: "row_a",
		});
		mounted = mount(SchematicPane, { target, props });
		flushSync();
		expect(seen.at(-1)).toEqual([[1, 2, 3, 4], "row_a"]);
		props.index = viewsIndex();
		flushSync();
		expect(seen.at(-1)).toEqual([[0, 0, 300, 120], ROOT_VIEW]);
	});
});
