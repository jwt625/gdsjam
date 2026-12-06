import type { GDSParserDiagnostics, ParserDiagnosticDetail } from "../../types/gds";

/**
 * Zero-area BOUNDARY/BOX classification shared by both GDS parsers.
 *
 * - `too-few-points`: fewer than three unique points. No area, nothing to fill; the parsers skip it.
 *   KLayout-written libraries carry one on purpose: the `$$$CONTEXT_INFO$$$` cell holds a BOUNDARY
 *   on 0/0 whose points are all (0, 0), used only to carry metadata properties.
 * - `collinear`: three or more unique points on one line. No area; the parsers keep it.
 *
 * Both are informational parser diagnostics, never a partial-render condition.
 */
export type RingDegeneracy = "none" | "too-few-points" | "collinear";

/** Details kept per document; the counts stay exact. */
export const DEGENERATE_DETAIL_LIMIT = 100;

const EXACT = 2 ** 53;

/** Exact `a * b === c * d` for integer coordinates of any int32 magnitude. */
function productsEqual(a: number, b: number, c: number, d: number): boolean {
	const left = a * b;
	const right = c * d;
	if (Math.abs(left) < EXACT && Math.abs(right) < EXACT) return left === right;
	return BigInt(a) * BigInt(b) === BigInt(c) * BigInt(d);
}

/** Classify the ring `coords[2 * start .. 2 * (start + count))` (xy pairs, integer DBU). */
export function classifyRing(
	coords: ArrayLike<number>,
	start: number,
	count: number,
): RingDegeneracy {
	if (count === 0) return "too-few-points";
	const x0 = coords[2 * start] as number;
	const y0 = coords[2 * start + 1] as number;
	let second = -1;
	let dx1 = 0;
	let dy1 = 0;
	let third = false;
	for (let i = 1; i < count; i++) {
		const x = coords[2 * (start + i)] as number;
		const y = coords[2 * (start + i) + 1] as number;
		if (x === x0 && y === y0) continue;
		if (second < 0) {
			second = i;
			dx1 = x - x0;
			dy1 = y - y0;
			continue;
		}
		const dx = x - x0;
		const dy = y - y0;
		if (!productsEqual(dx1, dy, dy1, dx)) return "none";
		if (dx !== dx1 || dy !== dy1) third = true;
	}
	return third ? "collinear" : "too-few-points";
}

/** Record one degenerate BOUNDARY/BOX in `diagnostics.degenerate`. */
export function addDegenerateDiagnostic(
	diagnostics: GDSParserDiagnostics,
	kind: Exclude<RingDegeneracy, "none">,
	elementType: "BOUNDARY" | "BOX",
	recordIndex: number,
	cellName: string | undefined,
): void {
	const group = diagnostics.degenerate;
	if (kind === "too-few-points") group.skipped++;
	else group.zeroArea++;
	if (group.details.length >= DEGENERATE_DETAIL_LIMIT) return;
	const detail: ParserDiagnosticDetail =
		kind === "too-few-points"
			? {
					code: "degenerate-polygon",
					cellName,
					elementType,
					recordIndex,
					message: `${elementType} has fewer than three unique points (zero area, skipped)`,
				}
			: {
					code: "zero-area-polygon",
					cellName,
					elementType,
					recordIndex,
					message: `${elementType} points are collinear (zero area, kept)`,
				};
	group.details.push(detail);
}
