import { describe, expect, it } from "vitest";
import { applyAffine } from "../../src/lib/gl/math";
import { prepareScene, visibilityMask } from "../../src/lib/gl/prepareScene";
import type { RenderSource } from "../../src/lib/gl/renderSource";
import { RenderSourceBuilder } from "../../src/lib/gl/sourceBuilder";
import {
	arefScene,
	deepScene,
	FAR_BASE,
	farScene,
	prng,
	skewedArefScene,
	tinyCellsScene,
	transformsScene,
} from "../../src/lib/gl/syntheticScenes";
import {
	type Camera,
	composeChildFrame,
	FrameBuilder,
	INSTANCE_STRIDE,
} from "../../src/lib/gl/traversal";
import {
	composeGDSHierarchyTransform,
	fromGDSReferenceTransform,
} from "../../src/lib/layout/AffineTransform";
import { bboxIntersect, coveredByQuads, flattenOccurrences } from "./helpers";

function fitCamera(source: RenderSource, rootCellId: number, width = 1440, height = 900): Camera {
	const hb = source.cells[rootCellId]?.hierarchicalBBox as Float64Array;
	const w = (hb[2] as number) - (hb[0] as number);
	const h = (hb[3] as number) - (hb[1] as number);
	return {
		centerX: ((hb[0] as number) + (hb[2] as number)) / 2,
		centerY: ((hb[1] as number) + (hb[3] as number)) / 2,
		scale: Math.min(width / w, height / h) * 0.9,
		widthCss: width,
		heightCss: height,
	};
}

function viewOf(camera: Camera) {
	const hw = camera.widthCss / (2 * camera.scale);
	const hh = camera.heightCss / (2 * camera.scale);
	return {
		minX: camera.centerX - hw,
		minY: camera.centerY - hh,
		maxX: camera.centerX + hw,
		maxY: camera.centerY + hh,
	};
}

interface CoverageReport {
	occurrencesInView: number;
	exact: number;
	proxied: number;
	missing: number;
	spurious: number;
	duplicates: number;
}

/**
 * Completeness oracle: every brute-force occurrence with local geometry in view
 * is an exact instance (matching transform) or lies inside one proxy box.
 */
function checkCoverage(
	source: RenderSource,
	camera: Camera,
	options: { proxyPx?: number; maxFrameItems?: number } = {},
): CoverageReport & { telemetry: ReturnType<FrameBuilder["traverse"]>; frame: FrameBuilder } {
	const scene = prepareScene(source);
	const root = source.topCellIds[0] as number;
	const frame = new FrameBuilder();
	const telemetry = frame.traverse(scene, [{ cellId: root }], camera, {
		proxyPx: options.proxyPx ?? 3,
		maxFrameItems: options.maxFrameItems ?? 1_000_000,
		visible: visibilityMask(scene, () => true),
	});
	const view = viewOf(camera);
	const key = (cellId: number, tx: number, ty: number) =>
		`${cellId}:${Math.round(tx * 8)}:${Math.round(ty * 8)}`;
	const instances = new Map<string, number>();
	for (let run = 0; run < frame.runCount; run++) {
		const cellId = frame.cellRuns[3 * run] as number;
		const first = frame.cellRuns[3 * run + 1] as number;
		const count = frame.cellRuns[3 * run + 2] as number;
		for (let k = first; k < first + count; k++) {
			const w = frame.instanceWorldAffine(k, camera);
			const k2 = key(cellId, w[4] as number, w[5] as number);
			instances.set(k2, (instances.get(k2) ?? 0) + 1);
		}
	}
	const proxies = frame.proxyWorldQuads(camera).map((proxy) => proxy.quad);
	const report: CoverageReport = {
		occurrencesInView: 0,
		exact: 0,
		proxied: 0,
		missing: 0,
		spurious: 0,
		duplicates: 0,
	};
	const matched = new Map<string, number>();
	const allKeys = new Map<string, number>();
	const occurrences = flattenOccurrences(source, root);
	const occurrenceKey = (occurrence: (typeof occurrences)[number]) => {
		const origin = source.cells[occurrence.cellId]?.origin as Float64Array;
		const t = occurrence.transform;
		const ox = origin[0] as number;
		const oy = origin[1] as number;
		return key(occurrence.cellId, t.a * ox + t.c * oy + t.e, t.b * ox + t.d * oy + t.f);
	};
	for (const occurrence of occurrences) {
		const k = occurrenceKey(occurrence);
		allKeys.set(k, (allKeys.get(k) ?? 0) + 1);
	}
	for (const occurrence of occurrences) {
		const clipped = bboxIntersect(occurrence.localWorldBBox, view);
		if (!clipped) continue;
		report.occurrencesInView++;
		const k = occurrenceKey(occurrence);
		if ((instances.get(k) ?? 0) > (matched.get(k) ?? 0)) {
			matched.set(k, (matched.get(k) ?? 0) + 1);
			report.exact++;
			continue;
		}
		const tolerance = 1e-6 * Math.max(1, Math.abs(clipped.maxX), Math.abs(clipped.maxY));
		if (coveredByQuads(clipped, proxies, tolerance)) {
			report.proxied++;
			continue;
		}
		report.missing++;
	}
	// Spurious = not an occurrence at all; duplicates = more instances than occurrences.
	for (const [k, count] of instances) {
		const available = allKeys.get(k) ?? 0;
		if (available === 0) report.spurious += count;
		else if (count > available) report.duplicates += count - available;
	}
	return { ...report, telemetry, frame };
}

describe("frame traversal completeness", () => {
	it("draws every element of a zoomed-in AREF exactly and nothing else", () => {
		const source = arefScene(50, 20);
		const camera: Camera = {
			centerX: 123_456,
			centerY: 77_000,
			scale: 0.02,
			widthCss: 1440,
			heightCss: 900,
		};
		const report = checkCoverage(source, camera);
		expect(report.missing).toBe(0);
		expect(report.proxied).toBe(0);
		expect(report.exact).toBe(report.occurrencesInView);
		expect(report.duplicates).toBe(0);
		// Instances only for visible elements (AREF ranges), plus the top cell.
		expect(report.telemetry.instances).toBeLessThan(50 * 20);
	});

	it("collapses a 1000x100 AREF at fit into one lattice proxy without gaps", () => {
		const source = arefScene();
		const root = source.topCellIds[0] as number;
		const camera = fitCamera(source, root);
		const report = checkCoverage(source, camera);
		expect(report.missing).toBe(0);
		expect(report.telemetry.latticeProxies).toBe(1);
		expect(report.telemetry.proxies).toBe(1);
		expect(report.proxied).toBe(1000 * 100);
	});

	it("covers the deep 7-level hierarchy at several zooms", { timeout: 120_000 }, () => {
		const source = deepScene(7);
		const root = source.topCellIds[0] as number;
		const fit = fitCamera(source, root);
		for (const zoom of [1, 4, 32, 256]) {
			const camera = {
				...fit,
				scale: fit.scale * zoom,
				centerX: fit.centerX * 0.61,
				centerY: fit.centerY * 1.3,
			};
			const report = checkCoverage(source, camera);
			expect(report.missing, `zoom ${zoom}`).toBe(0);
			expect(report.spurious, `zoom ${zoom}`).toBe(0);
			expect(report.duplicates, `zoom ${zoom}`).toBe(0);
		}
	});

	it("covers skewed AREFs exactly (enumerated) and coarsely (collapsed)", () => {
		const source = skewedArefScene();
		const root = source.topCellIds[0] as number;
		const fit = fitCamera(source, root);
		const random = prng(7);
		for (let trial = 0; trial < 12; trial++) {
			const zoom = 2 ** (random() * 9);
			const camera = {
				...fit,
				scale: fit.scale * zoom,
				centerX: fit.centerX + (random() - 0.5) * 400_000,
				centerY: fit.centerY + (random() - 0.5) * 200_000,
			};
			const report = checkCoverage(source, camera);
			expect(report.missing, `trial ${trial} zoom ${zoom}`).toBe(0);
			expect(report.spurious, `trial ${trial}`).toBe(0);
		}
		// At fit the lattices collapse to lattice-aligned parallelograms, not AABBs.
		const report = checkCoverage(source, fit);
		expect(report.missing).toBe(0);
		expect(report.telemetry.latticeProxies).toBeGreaterThan(0);
		const quads = report.frame.proxyWorldQuads(fit).map((proxy) => proxy.quad);
		const skewed = quads.filter((q) => {
			const ex = (q[2] as number) - (q[0] as number);
			const ey = (q[3] as number) - (q[1] as number);
			return Math.abs(ex) > 1 && Math.abs(ey) > 1;
		});
		expect(skewed.length).toBeGreaterThan(0);
	}, 60_000); // heavy correctness check; slow on shared CI runners

	it("proxies many tiny cells and never misses one", () => {
		const source = tinyCellsScene(500, 20_000, 2_000_000);
		const root = source.topCellIds[0] as number;
		const fit = fitCamera(source, root);
		for (const zoom of [1, 20]) {
			const camera = { ...fit, scale: fit.scale * zoom };
			const report = checkCoverage(source, camera);
			expect(report.missing).toBe(0);
			if (zoom === 1) expect(report.telemetry.proxies).toBeGreaterThan(1000);
		}
	}, 60_000); // correctness check over 250k occurrences; slow on shared CI runners

	it("culls everything outside the view", () => {
		const source = deepScene(5);
		const scene = prepareScene(source);
		const frame = new FrameBuilder();
		const telemetry = frame.traverse(
			scene,
			[{ cellId: source.topCellIds[0] as number }],
			{ centerX: -1e9, centerY: -1e9, scale: 1, widthCss: 100, heightCss: 100 },
			{ proxyPx: 3, maxFrameItems: 1e6, visible: visibilityMask(scene, () => true) },
		);
		expect(telemetry.instances).toBe(0);
		expect(telemetry.proxies).toBe(0);
		expect(telemetry.visitedNodes).toBe(1);
	});

	it("raises proxyPx instead of dropping geometry when the cap is hit", () => {
		const source = tinyCellsScene(200, 20_000, 2_000_000);
		const root = source.topCellIds[0] as number;
		const fit = fitCamera(source, root);
		const camera = { ...fit, scale: fit.scale * 2 };
		const report = checkCoverage(source, camera, { maxFrameItems: 500 });
		expect(report.telemetry.capHits).toBeGreaterThan(0);
		expect(report.telemetry.effectiveProxyPx).toBeGreaterThan(3);
		expect(report.telemetry.proxiesCoalesced).toBe(true);
		expect(report.telemetry.instances).toBeLessThanOrEqual(500);
		expect(report.missing).toBe(0);
	});

	it("skips subtrees whose layers are all hidden", () => {
		const source = arefScene(10, 10);
		const scene = prepareScene(source);
		const frame = new FrameBuilder();
		const root = source.topCellIds[0] as number;
		const camera = fitCamera(source, root);
		const telemetry = frame.traverse(scene, [{ cellId: root }], camera, {
			proxyPx: 0,
			maxFrameItems: 1e6,
			visible: visibilityMask(scene, () => false),
		});
		expect(telemetry.instances + telemetry.proxies).toBe(0);
	});
});

describe("relative-to-eye precision", () => {
	it("reconstructs translations near 2^31 DBU exactly from hi/lo float32", () => {
		const source = farScene();
		const scene = prepareScene(source);
		const frame = new FrameBuilder();
		const root = source.topCellIds[0] as number;
		const camera: Camera = {
			centerX: FAR_BASE + 100.5,
			centerY: FAR_BASE + 100.25,
			scale: 2,
			widthCss: 1440,
			heightCss: 900,
		};
		frame.traverse(scene, [{ cellId: root }], camera, {
			proxyPx: 3,
			maxFrameItems: 1e6,
			visible: visibilityMask(scene, () => true),
		});
		const comb = source.cellNames.indexOf("comb");
		let checked = 0;
		for (let run = 0; run < frame.runCount; run++) {
			if (frame.cellRuns[3 * run] !== comb) continue;
			const first = frame.cellRuns[3 * run + 1] as number;
			const count = frame.cellRuns[3 * run + 2] as number;
			for (let k = first; k < first + count; k++) {
				const o = k * INSTANCE_STRIDE;
				const hi = frame.instanceData[o + 4] as number;
				const lo = frame.instanceData[o + 6] as number;
				// RTE value must be small near the camera and exact to well under 1e-3 DBU.
				const world = hi + lo + camera.centerX;
				expect(Math.abs(world - Math.round(world))).toBeLessThan(1e-3);
				expect(Math.abs(hi)).toBeLessThan(1e4);
				checked++;
			}
		}
		expect(checked).toBe(3);
	});
});

describe("absolute STRANS", () => {
	it("ignores parent rotation and magnification for absolute references", () => {
		const source = transformsScene();
		const scene = prepareScene(source);
		const frame = new FrameBuilder();
		const root = source.topCellIds[0] as number;
		const camera: Camera = {
			centerX: 3000,
			centerY: 6000,
			scale: 0.05,
			widthCss: 1440,
			heightCss: 900,
		};
		frame.traverse(scene, [{ cellId: root }], camera, {
			proxyPx: 0,
			maxFrameItems: 1e6,
			visible: visibilityMask(scene, () => true),
		});
		const flag = source.cellNames.indexOf("flag");
		const affines: number[][] = [];
		for (let run = 0; run < frame.runCount; run++) {
			if (frame.cellRuns[3 * run] !== flag) continue;
			const first = frame.cellRuns[3 * run + 1] as number;
			const count = frame.cellRuns[3 * run + 2] as number;
			for (let k = first; k < first + count; k++)
				affines.push(frame.instanceWorldAffine(k, camera));
		}
		// holder at (3000, 6000) rot 90 mag 2: holder-local (300, 300) -> (3000 - 600, 6000 + 600).
		const [ox, oy] = applyAffine([0, 2, -2, 0, 3000, 6000], 0, 300, 300);
		const abs = affines.find(
			(a) => Math.abs((a[4] as number) - ox) < 1e-6 && Math.abs((a[5] as number) - oy) < 1e-6,
		);
		expect(abs).toBeDefined();
		expect(abs?.slice(0, 4).map((v) => v + 0)).toEqual([1, 0, 0, 1]);
		// The relative sibling inherits rotation 90 and magnification 2.
		const [rx, ry] = applyAffine([0, 2, -2, 0, 3000, 6000], 0, 300, -1500);
		const rel = affines.find(
			(a) => Math.abs((a[4] as number) - rx) < 1e-6 && Math.abs((a[5] as number) - ry) < 1e-6,
		);
		expect(rel?.slice(0, 4).map((v) => v + 0)).toEqual([0, 2, -2, 0]);
	});
});

describe("hierarchy guards", () => {
	it("breaks reference cycles and skips unresolved references", () => {
		const b = new RenderSourceBuilder("cycle");
		const layer = b.layer(1, 0);
		const a = b.cell("A");
		const c = b.cell("B");
		b.rect(a, layer, 0, 0, 10, 10);
		b.rect(c, layer, 0, 0, 5, 5);
		b.sref(a, c, { x: 20 });
		b.sref(c, a, { x: 20 });
		b.unresolved(a);
		const source = b.build();
		const scene = prepareScene(source);
		expect(scene.cycleRefs).toBe(1);
		expect(scene.unresolvedRefs).toBe(1);
		const frame = new FrameBuilder();
		const telemetry = frame.traverse(
			scene,
			[{ cellId: a }],
			{ centerX: 0, centerY: 0, scale: 1, widthCss: 400, heightCss: 400 },
			{ proxyPx: 0, maxFrameItems: 1e6, visible: visibilityMask(scene, () => true) },
		);
		expect(telemetry.instances).toBe(2);
	});
});

describe("canonical GDS hierarchy composition", () => {
	it("composeChildFrame matches composeGDSHierarchyTransform (incl. absolute STRANS)", () => {
		const random = prng(2026);
		for (let trial = 0; trial < 500; trial++) {
			const b = new RenderSourceBuilder("compose");
			const layer = b.layer(1, 0);
			const leaf = b.cell("leaf");
			b.rect(leaf, layer, 0, 0, 10, 10);
			const top = b.cell("top");
			const pick = <T>(values: T[]) => values[Math.floor(random() * values.length)] as T;
			const ref = {
				x: Math.round((random() - 0.5) * 1e6),
				y: Math.round((random() - 0.5) * 1e6),
				rotation: pick([0, 90, 180, 270, 30, 45, 123.5]),
				mirror: random() < 0.5,
				magnification: pick([1, 2, 0.5, 3.25]),
				absoluteRotation: random() < 0.3,
				absoluteMagnification: random() < 0.3,
			};
			b.sref(top, leaf, ref);
			const source = b.build();
			const parent = {
				rotationDegrees: pick([0, 90, 180, 270, 60]),
				reflectAcrossX: random() < 0.5,
				magnification: pick([1, 2, 0.25]),
			};
			const px = (random() - 0.5) * 1e7;
			const py = (random() - 0.5) * 1e7;
			const parentAffine = fromGDSReferenceTransform({ x: px, y: py, ...parent });
			const canonical = composeGDSHierarchyTransform(
				{ affine: parentAffine, ...parent },
				{
					x: ref.x,
					y: ref.y,
					rotationDegrees: ref.rotation,
					reflectAcrossX: ref.mirror,
					magnification: ref.magnification,
					absoluteRotation: ref.absoluteRotation,
					absoluteMagnification: ref.absoluteMagnification,
				},
			);
			const frame = new Float64Array([
				parentAffine.a,
				parentAffine.b,
				parentAffine.c,
				parentAffine.d,
				parentAffine.e,
				parentAffine.f,
				parent.rotationDegrees,
				parent.magnification,
				parent.reflectAcrossX ? 1 : 0,
			]);
			const out = new Float64Array(9);
			composeChildFrame(frame, 0, source.cells[top]?.refs as never, 0, 0, 0, out, 0);
			const c = canonical.affine;
			const expected = [c.a, c.b, c.c, c.d, c.e, c.f];
			for (let k = 0; k < 6; k++) {
				const tolerance = 1e-9 * Math.max(1, Math.abs(expected[k] as number));
				expect(
					Math.abs((out[k] as number) - (expected[k] as number)),
					`trial ${trial} k ${k}`,
				).toBeLessThan(k < 4 ? 1e-12 * 4 : tolerance * 10);
			}
		}
	});

	it("covers the mirrored/rotated/magnified and absolute-STRANS scene", () => {
		const source = transformsScene();
		const root = source.topCellIds[0] as number;
		const fit = fitCamera(source, root);
		for (const zoom of [1, 3, 10]) {
			const report = checkCoverage(source, { ...fit, scale: fit.scale * zoom });
			expect(report.missing, `zoom ${zoom}`).toBe(0);
			expect(report.spurious, `zoom ${zoom}`).toBe(0);
		}
	});

	it("bounds AREF enumeration of absolute-STRANS cells (never unbounded stack)", () => {
		const b = new RenderSourceBuilder("tainted-array");
		const layer = b.layer(1, 0);
		const leaf = b.cell("leaf");
		b.rect(leaf, layer, 0, 0, 10, 10);
		const via = b.cell("via");
		b.sref(via, leaf, { name: "abs", rotation: 90, absoluteRotation: true });
		const top = b.cell("top");
		b.aref(top, via, {
			name: "vias",
			cols: 3000,
			rows: 3000,
			colPitch: [20, 0],
			rowPitch: [0, 20],
		});
		const source = b.build();
		const scene = prepareScene(source);
		const frame = new FrameBuilder();
		const camera: Camera = {
			centerX: 30_000,
			centerY: 30_000,
			scale: 0.02,
			widthCss: 1440,
			heightCss: 900,
		};
		const t0 = performance.now();
		const telemetry = frame.traverse(scene, [{ cellId: top }], camera, {
			proxyPx: 3,
			maxFrameItems: 10_000,
			maxCapRetries: 2,
			visible: visibilityMask(scene, () => true),
		});
		expect(telemetry.capHits).toBe(2);
		expect(telemetry.truncated).toBe(true);
		expect(performance.now() - t0).toBeLessThan(20_000);
	}, 60_000);
});
