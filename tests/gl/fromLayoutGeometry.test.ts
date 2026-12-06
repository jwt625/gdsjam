import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { formatSegment as w1FormatSegment } from "../../src/lib/geometry/instancePath";
import { toLegacyDocument } from "../../src/lib/geometry/legacyAdapter";
import {
	REF_AREF,
	REF_FLAG_ABSOLUTE_ANGLE,
	REF_FLAG_ABSOLUTE_MAGNIFICATION,
	REF_FLAG_MIRROR,
	REF_SREF,
	UNRESOLVED_CELL,
} from "../../src/lib/geometry/types";
import { renderSourceFromGDSDocument } from "../../src/lib/gl/fromGDSDocument";
import { renderSourceFromLayoutGeometry } from "../../src/lib/gl/fromLayoutGeometry";
import { cellSegments, resolvedOccurrenceBBox, resolvePath } from "../../src/lib/gl/paths";
import { prepareScene, visibilityMask } from "../../src/lib/gl/prepareScene";
import {
	NO_CELL,
	REF_FLAG_ABS_MAGNIFICATION,
	REF_FLAG_ABS_ROTATION,
	REF_FLAG_MIRROR_X,
	REF_KIND_AREF,
	REF_KIND_SREF,
	validateRenderSource,
} from "../../src/lib/gl/renderSource";
import { type Camera, FrameBuilder } from "../../src/lib/gl/traversal";

describe("LayoutGeometry adapter constants", () => {
	it("agree with W1 bit values and sentinels", () => {
		expect(REF_FLAG_MIRROR_X).toBe(REF_FLAG_MIRROR);
		expect(REF_FLAG_ABS_MAGNIFICATION).toBe(REF_FLAG_ABSOLUTE_MAGNIFICATION);
		expect(REF_FLAG_ABS_ROTATION).toBe(REF_FLAG_ABSOLUTE_ANGLE);
		expect(REF_KIND_SREF).toBe(REF_SREF);
		expect(REF_KIND_AREF).toBe(REF_AREF);
		expect(NO_CELL).toBe(UNRESOLVED_CELL);
	});
});

// The Infinera GDS is not committed: GDSJAM_INFINERA_GDS=<path>, or the shared DevLog-008 cache.
const infineraPath =
	process.env.GDSJAM_INFINERA_GDS ??
	resolve(process.cwd(), "../gdsjam/artifacts/devlog-008/cache/infinera_pic_layout.gds");
const hasInfinera = existsSync(infineraPath);

interface GoldenFile {
	topCell: string;
	paths: Array<{ path: string; level: number; cellName: string; worldBBoxDBU: number[] }>;
}

describe.skipIf(!hasInfinera)("LayoutGeometry adapter on the Infinera store", async () => {
	const bytes = hasInfinera ? new Uint8Array(await readFile(infineraPath)) : new Uint8Array();
	const geometry = hasInfinera ? readGDSGeometry(bytes) : (null as never);

	it("is zero-copy and valid", () => {
		const source = renderSourceFromLayoutGeometry(geometry);
		expect(renderSourceFromLayoutGeometry(geometry)).toBe(source);
		expect(validateRenderSource(source)).toEqual([]);
		const cell = geometry.cells.find((c) => c.batches.length > 0 && c.references.count > 0);
		const rendered = source.cells[cell?.id as number];
		expect(rendered?.batches[0]?.positions).toBe(cell?.batches[0]?.positions);
		expect(rendered?.refs.affine).toBe(cell?.references.affine);
		expect(rendered?.refs.colPitch).toBe(cell?.references.colVector);
	});

	it("formats every segment exactly like W1's formatSegment", () => {
		const scene = prepareScene(renderSourceFromLayoutGeometry(geometry));
		let compared = 0;
		for (const cell of geometry.cells) {
			const mine = cellSegments(scene, cell.id);
			for (let r = 0; r < cell.references.count; r++) {
				expect(mine[r]).toBe(w1FormatSegment(geometry, cell, r));
				compared++;
			}
		}
		expect(compared).toBeGreaterThan(1000);
	});

	it("resolves the 60 C1 golden paths to the golden cells and bboxes", async () => {
		const golden = JSON.parse(
			await readFile(
				resolve(process.cwd(), "tests/fixtures/devlog-008/infinera_golden_paths.ts.json"),
				"utf8",
			),
		) as GoldenFile;
		const scene = prepareScene(renderSourceFromLayoutGeometry(geometry));
		const top = geometry.idByName.get(golden.topCell) as number;
		for (const entry of golden.paths) {
			const occurrence = resolvePath(scene, top, entry.path);
			expect(occurrence, entry.path).not.toBeNull();
			expect(occurrence?.level).toBe(entry.level);
			expect(geometry.cellNames[occurrence?.cellId as number]).toBe(entry.cellName);
			const box = resolvedOccurrenceBBox(scene, occurrence as never) as never as Record<
				string,
				number
			>;
			const expected = entry.worldBBoxDBU;
			const scale = Math.max(1, ...expected.map(Math.abs));
			expect(Math.abs((box.minX as number) - (expected[0] as number))).toBeLessThan(
				1e-9 * scale + 1e-3,
			);
			expect(Math.abs((box.minY as number) - (expected[1] as number))).toBeLessThan(
				1e-9 * scale + 1e-3,
			);
			expect(Math.abs((box.maxX as number) - (expected[2] as number))).toBeLessThan(
				1e-9 * scale + 1e-3,
			);
			expect(Math.abs((box.maxY as number) - (expected[3] as number))).toBeLessThan(
				1e-9 * scale + 1e-3,
			);
		}
	});

	it("traverses identically to the legacy-document path", () => {
		const fromStore = prepareScene(renderSourceFromLayoutGeometry(geometry));
		const fromLegacy = prepareScene(
			renderSourceFromGDSDocument(toLegacyDocument(geometry, { expandArrays: false })),
		);
		const top = geometry.idByName.get("infinera_pic") as number;
		const legacyTop = fromLegacy.source.cellNames.indexOf("infinera_pic");
		const hb = fromStore.hbbox;
		const cx = ((hb[4 * top] as number) + (hb[4 * top + 2] as number)) / 2;
		const cy = ((hb[4 * top + 1] as number) + (hb[4 * top + 3] as number)) / 2;
		for (const scale of [2.5e-4, 2e-3, 2e-2, 0.3]) {
			const camera: Camera = { centerX: cx, centerY: cy, scale, widthCss: 1440, heightCss: 900 };
			const a = new FrameBuilder().traverse(fromStore, [{ cellId: top }], camera, {
				proxyPx: 3,
				maxFrameItems: 400_000,
				visible: visibilityMask(fromStore, () => true),
			});
			const b = new FrameBuilder().traverse(fromLegacy, [{ cellId: legacyTop }], camera, {
				proxyPx: 3,
				maxFrameItems: 400_000,
				visible: visibilityMask(fromLegacy, () => true),
			});
			expect([a.instances, a.proxies, a.drawnPolygons], `scale ${scale}`).toEqual([
				b.instances,
				b.proxies,
				b.drawnPolygons,
			]);
		}
	});
});
