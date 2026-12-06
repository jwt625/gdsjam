import type { GDSDocument } from "../../types/gds";

/**
 * Render completeness. Every `partial-*` status means geometry may be missing or misplaced and
 * shows the warning banner. Zero-area polygons are reported as `notes` and never change the
 * status: they have no area to draw (DevLog-008-14).
 */
export type RenderCompletenessStatus =
	| "pending"
	| "complete"
	| "partial-unsupported"
	| "partial-unresolved"
	| "partial-cycle"
	| "partial-malformed"
	| "failed";

export interface RenderDiagnosticIssue {
	code: "unsupported" | "unresolved-reference" | "reference-cycle" | "malformed" | "render-failed";
	message: string;
	count?: number;
	path?: string[];
}

/** Informational finding: nothing visible is missing. */
export interface RenderDiagnosticNote {
	code: "degenerate-polygon" | "zero-area-polygon";
	message: string;
	count: number;
}

export interface RenderDiagnostics {
	status: RenderCompletenessStatus;
	issues: RenderDiagnosticIssue[];
	notes: RenderDiagnosticNote[];
	renderedPolygons?: number;
}

export const pendingRenderDiagnostics = (): RenderDiagnostics => ({
	status: "pending",
	issues: [],
	notes: [],
});

const plural = (count: number, word: string): string =>
	`${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;

function degenerateNotes(document: GDSDocument): RenderDiagnosticNote[] {
	const { skipped, zeroArea } = document.diagnostics.degenerate;
	const notes: RenderDiagnosticNote[] = [];
	if (skipped > 0) {
		notes.push({
			code: "degenerate-polygon",
			message: `${plural(skipped, "degenerate polygon")} skipped (fewer than three unique points)`,
			count: skipped,
		});
	}
	if (zeroArea > 0) {
		notes.push({
			code: "zero-area-polygon",
			message: `${plural(zeroArea, "zero-area polygon")} kept (collinear points)`,
			count: zeroArea,
		});
	}
	return notes;
}

function findReferenceProblems(document: GDSDocument): RenderDiagnosticIssue[] {
	const unresolved = new Map<string, number>();
	for (const cell of document.cells.values()) {
		for (const instance of cell.instances) {
			if (!document.cells.has(instance.cellRef)) {
				const key = `${cell.name} → ${instance.cellRef}`;
				unresolved.set(key, (unresolved.get(key) ?? 0) + 1);
			}
		}
	}

	const issues: RenderDiagnosticIssue[] = Array.from(unresolved, ([reference, count]) => ({
		code: "unresolved-reference",
		message: `Unresolved cell reference: ${reference}`,
		count,
	}));

	const visited = new Set<string>();
	const active = new Set<string>();
	const reportedCycles = new Set<string>();
	const visit = (cellName: string, path: string[]): void => {
		if (active.has(cellName)) {
			const start = path.indexOf(cellName);
			const cycle = [...path.slice(start), cellName].join(" → ");
			if (!reportedCycles.has(cycle)) {
				reportedCycles.add(cycle);
				issues.push({ code: "reference-cycle", message: `Cell reference cycle: ${cycle}` });
			}
			return;
		}
		if (visited.has(cellName)) return;
		visited.add(cellName);
		active.add(cellName);
		const cell = document.cells.get(cellName);
		if (cell) {
			for (const instance of cell.instances) {
				if (document.cells.has(instance.cellRef)) visit(instance.cellRef, [...path, cellName]);
			}
		}
		active.delete(cellName);
	};

	for (const cellName of document.cells.keys()) visit(cellName, []);
	return issues;
}

export function buildRenderDiagnostics(
	document: GDSDocument,
	options: { renderedPolygons: number },
): RenderDiagnostics {
	const parserDiagnostics = document.diagnostics;
	const hasParserReferenceDiagnostics =
		parserDiagnostics.unresolvedReferences.count > 0 || parserDiagnostics.referenceCycles.count > 0;
	const issues = hasParserReferenceDiagnostics ? [] : findReferenceProblems(document);
	for (const detail of parserDiagnostics.unresolvedReferences.details) {
		issues.push({
			code: "unresolved-reference",
			message: detail.message,
			path: detail.path,
		});
	}
	for (const detail of parserDiagnostics.referenceCycles.details) {
		issues.push({ code: "reference-cycle", message: detail.message, path: detail.path });
	}
	for (const detail of parserDiagnostics.malformed.details) {
		issues.push({ code: "malformed", message: detail.message, path: detail.path });
	}
	const unsupported = parserDiagnostics.unsupportedElements;
	if (unsupported) {
		for (const [element, count] of Object.entries(unsupported)) {
			if (count > 0) {
				// PATH variants keep an outline (|WIDTH|, flush ends); NODE/TEXTNODE are not drawn.
				const outcome = element.includes("PATH") ? "drawn approximately" : "not rendered";
				issues.push({
					code: "unsupported",
					message: `Unsupported ${element} element${count === 1 ? " was" : "s were"} ${outcome}`,
					count,
				});
			}
		}
	}

	let status: RenderCompletenessStatus = "complete";
	if (issues.some((issue) => issue.code === "malformed")) status = "partial-malformed";
	else if (issues.some((issue) => issue.code === "unsupported")) status = "partial-unsupported";
	else if (issues.some((issue) => issue.code === "unresolved-reference"))
		status = "partial-unresolved";
	else if (issues.some((issue) => issue.code === "reference-cycle")) status = "partial-cycle";

	return {
		status,
		issues,
		notes: degenerateNotes(document),
		renderedPolygons: options.renderedPolygons,
	};
}

export function failedRenderDiagnostics(error: unknown): RenderDiagnostics {
	const message = error instanceof Error ? error.message : String(error);
	return { status: "failed", issues: [{ code: "render-failed", message }], notes: [] };
}

export function renderStatusMessage(diagnostics: RenderDiagnostics): string {
	switch (diagnostics.status) {
		case "complete":
			return "Render complete";
		case "pending":
			return "Rendering…";
		case "failed":
			return "Rendering failed";
		default:
			return "Render incomplete — some geometry may be missing";
	}
}
