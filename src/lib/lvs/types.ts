/**
 * LVS manifest types (`gdsjam.lvs/1`, contract C4 in DevLog-008-00).
 *
 * "LVS" in gdsjam means correspondence and cross-probing between schematic
 * components and layout instance paths. It is not extraction-based LVS.
 */

export const LVS_SCHEMA = "gdsjam.lvs/1";

export type LvsHierarchyKind = "die" | "subsystem" | "component" | "part";
export type LvsMatchType = "exact" | "alias" | "geometry" | "none";
export type LvsConfidence = "L" | "I";
export type LvsLayoutOnlyKind = "routing" | "fill" | "label" | "frame" | "other";
/** [x0, y0, x1, y1] */
export type LvsBBox = [number, number, number, number];

export interface LvsDesign {
	name: string;
	gdsFile: string;
	topCell: string;
	units: string;
}

export interface LvsProvenance {
	source?: string;
	generator?: string;
	generatedAt?: string;
	credit?: string;
}

export interface LvsCategory {
	name: string;
	color: string;
	desc?: string;
}

export interface LvsHierarchyNode {
	id: string;
	name: string;
	kind: LvsHierarchyKind;
	parent: string | null;
	category?: string | null;
	/** Not in C4; accepted when present (subsystem color and description, as in the blog). */
	color?: string;
	desc?: string;
	/** Additive C4 extension: layout block claimed by this node itself (for example /tx1/mod_te). */
	layout?: LvsLayoutRef;
}

export interface LvsLayoutRef {
	paths: string[];
	match: LvsMatchType;
	note?: string;
}

export interface LvsComponent {
	id: string;
	name: string;
	short?: string;
	category: string;
	subsystem: string | null;
	parent: string | null;
	conf?: LvsConfidence;
	desc?: string;
	labels?: string[];
	layout: LvsLayoutRef;
}

export interface LvsConnection {
	from: string;
	to: string;
	note?: string;
}

export interface LvsSchematicGroup {
	id: string;
	bbox: LvsBBox;
}

/**
 * Optional schematic item role (C4 amendment). `block` and `port` belong to nested schematic views
 * (C4 amendment "schematic views", DevLog-008-24).
 */
export type LvsItemKind = "device" | "wire" | "label" | "frame" | "block" | "port";
export const LVS_ITEM_KINDS: readonly LvsItemKind[] = [
	"device",
	"wire",
	"label",
	"frame",
	"block",
	"port",
];

export interface LvsSchematicItem {
	comps: string[];
	kind?: LvsItemKind;
	anchor?: [number, number];
	draw: string;
	hit?: string;
	highlight?: string;
	/** `block` only: the hierarchy node the block stands for. */
	hier?: string;
	/** `block` only: the view the block opens (absent: a plain box). */
	open?: string;
	/** `port` only: optional port name. */
	label?: string;
}

/** One nested schematic view (C4 amendment "schematic views"). */
export interface LvsSchematicView {
	/** Hierarchy node id, unique among views. */
	id: string;
	/** View this one opens from; null is the root view. */
	parent: string | null;
	title?: string;
	viewBox: [number, number, number, number];
	groups: LvsSchematicGroup[];
	items: LvsSchematicItem[];
}

export interface LvsSchematic {
	viewBox: [number, number, number, number];
	groups: LvsSchematicGroup[];
	items: LvsSchematicItem[];
	/** Root view title (C4 amendment "schematic views"). */
	title?: string;
	/** Nested views; the top-level viewBox / groups / items are the root view. */
	views?: LvsSchematicView[];
}

export interface LvsLayoutOnly {
	path: string;
	kind: LvsLayoutOnlyKind;
	note?: string;
}

export interface LvsNetLabel {
	path: string;
	xy: [number, number];
}

export interface LvsNet {
	name: string;
	kind: string;
	labels: LvsNetLabel[];
}

export interface LvsManifest {
	schema: typeof LVS_SCHEMA;
	design: LvsDesign;
	provenance: LvsProvenance;
	categories: Record<string, LvsCategory>;
	hierarchy: LvsHierarchyNode[];
	components: LvsComponent[];
	connections: LvsConnection[];
	schematic: LvsSchematic | null;
	layoutOnly: LvsLayoutOnly[];
	nets: LvsNet[];
}

export type LvsIssueSeverity = "error" | "warning";

export interface LvsIssue {
	severity: LvsIssueSeverity;
	/** Location inside the manifest, for example `components[12].layout.paths[0]`. */
	at: string;
	message: string;
}

/** Highlight set handed to a layout probe (maps to C3 `setHighlight`). */
export interface LayoutHighlightSet {
	paths: string[];
	color: string;
	style: "fill" | "outline" | "both";
}

/** One picked layout occurrence (subset of C3 `PickHit`). */
export interface LayoutPickHit {
	path: string;
	level: number;
}

export interface ClientRectLike {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** What a probe can do. `exact` means polygon-exact (renderer pick and highlight). */
export interface LayoutProbeCapabilities {
	highlight: "exact" | "none";
	pick: "exact" | "none";
}

/**
 * Cross-probe interface between the LVS view and a layout viewer.
 * Adapters: `rendererProbe.ts` (C3 renderer) and the harness mock.
 */
export interface LayoutProbe {
	/** Absent means exact highlight and pick (mock and test probes). */
	readonly capabilities?: LayoutProbeCapabilities;
	/** Replace all highlight sets. An empty array clears highlights. */
	highlight(sets: LayoutHighlightSet[]): void;
	clear(): void;
	/** Animate the layout view to the union bbox of the given occurrence paths. */
	flyTo(paths: string[]): void;
	/** Click on the layout. `null` means a click on empty space. Returns an unsubscribe function. */
	onPick(cb: (hit: LayoutPickHit | null) => void): () => void;
	/** Hover over the layout. `null` means nothing under the cursor. Returns an unsubscribe function. */
	onHover(cb: (hit: LayoutPickHit | null) => void): () => void;
	/** Dim everything outside the highlight sets. */
	setSpotlight?(enabled: boolean): void;
	/** Faint outlines of all matched occurrences, or `null` to hide them. */
	setOutlines?(sets: { paths: string[]; color: string }[] | null): void;
	/** Client-space rectangle of an occurrence (locating occurrences on screen, e.g. in tests). */
	getClientRect?(path: string): ClientRectLike | null;
	/** True when the occurrence path exists in the loaded layout (report verification). */
	pathExists?(path: string): boolean;
	/** Release listeners and overlays. */
	destroy?(): void;
}
