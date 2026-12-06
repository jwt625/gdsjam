import { describe, expect, it } from "vitest";
import { applyAffine } from "../../src/lib/gl/math";
import {
	cellSegments,
	decodeInstanceName,
	encodeInstanceName,
	parsePath,
	resolvedOccurrenceBBox,
	resolvePath,
} from "../../src/lib/gl/paths";
import { pick, pickAll } from "../../src/lib/gl/picking";
import { prepareScene, visibilityMask } from "../../src/lib/gl/prepareScene";
import { RenderSourceBuilder } from "../../src/lib/gl/sourceBuilder";
import { arefScene, deepScene, skewedArefScene } from "../../src/lib/gl/syntheticScenes";

function context(
	source: ReturnType<typeof deepScene>,
	worldX: number,
	worldY: number,
	scale: number,
) {
	const scene = prepareScene(source);
	const layerRank = new Int32Array(scene.layerCount);
	scene.layerDrawOrder.forEach((layerId, rank) => {
		layerRank[layerId] = rank;
	});
	return {
		scene,
		roots: [source.topCellIds[0] as number],
		worldX,
		worldY,
		scale,
		proxyPx: 3,
		visible: visibilityMask(scene, () => true),
		layerRank,
	};
}

describe("C1 paths", () => {
	it("names unique, duplicated and unnamed references per C1", () => {
		const b = new RenderSourceBuilder("names");
		const layer = b.layer(1, 0);
		const leaf = b.cell("leaf");
		b.rect(leaf, layer, 0, 0, 10, 10);
		const top = b.cell("top");
		b.sref(top, leaf, { name: "a", x: 0 });
		b.sref(top, leaf, { name: "dup", x: 20 });
		b.sref(top, leaf, { x: 40 });
		b.sref(top, leaf, { name: "dup", x: 60 });
		b.aref(top, leaf, {
			name: "arr",
			x: 100,
			cols: 4,
			rows: 3,
			colPitch: [20, 0],
			rowPitch: [0, 20],
		});
		const source = b.build();
		const scene = prepareScene(source);
		expect(cellSegments(scene, top)).toEqual(["a", "dup@1", "@2", "dup@3", "arr"]);
		expect(parsePath("/arr[2,1]")).toEqual([{ base: "arr", element: [2, 1] }]);
		expect(parsePath("")).toEqual([]);
		const element = resolvePath(scene, top, "/arr[2,1]");
		expect(element?.level).toBe(1);
		expect(element?.frame[4]).toBe(100 + 2 * 20);
		expect(element?.frame[5]).toBe(20);
		const whole = resolvePath(scene, top, "/arr");
		expect(whole?.wholeArray).toBeDefined();
		expect(whole && resolvedOccurrenceBBox(scene, whole)).toEqual({
			minX: 100,
			minY: 0,
			maxX: 170,
			maxY: 50,
		});
		expect(resolvePath(scene, top, "/dup")).toBeNull();
		expect(resolvePath(scene, top, "/dup@3")?.frame[4]).toBe(60);
		expect(resolvePath(scene, top, "/arr[4,0]")).toBeNull();
		expect(parsePath("/")).toEqual([]);
	});

	it("percent-encodes the five C1 characters in instance names", () => {
		expect(encodeInstanceName("a/b[1]@x%y")).toBe("a%2Fb%5B1%5D%40x%25y");
		expect(decodeInstanceName("a%2Fb%5B1%5D%40x%25y")).toBe("a/b[1]@x%y");
		expect(encodeInstanceName("plain_name-1.2 (x)")).toBe("plain_name-1.2 (x)");
		const b = new RenderSourceBuilder("escape");
		const layer = b.layer(1, 0);
		const leaf = b.cell("leaf");
		b.rect(leaf, layer, 0, 0, 10, 10);
		const top = b.cell("top");
		b.sref(top, leaf, { name: "w/g[0]", x: 0 });
		b.sref(top, leaf, { name: "", x: 20 });
		b.aref(top, leaf, {
			name: "a@b",
			x: 40,
			cols: 2,
			rows: 1,
			colPitch: [20, 0],
			rowPitch: [0, 0],
		});
		const scene = prepareScene(b.build());
		expect(cellSegments(scene, top)).toEqual(["w%2Fg%5B0%5D", "@1", "a%40b"]);
		expect(resolvePath(scene, top, "/w%2Fg%5B0%5D")?.frame[4]).toBe(0);
		expect(resolvePath(scene, top, "/@1")?.frame[4]).toBe(20);
		expect(resolvePath(scene, top, "/a%40b[1,0]")?.frame[4]).toBe(60);
	});
});

describe("picking", () => {
	it("returns the leaf-to-root chain for a polygon in a deep hierarchy", () => {
		const source = deepScene(4);
		const scene = prepareScene(source);
		const top = source.topCellIds[0] as number;
		const path = "/q1/q2/q3/q0";
		const occurrence = resolvePath(scene, top, path);
		expect(occurrence).not.toBeNull();
		// A point inside the left wall of the leaf "U" (local 100, 500).
		const [wx, wy] = applyAffine(occurrence?.frame as Float64Array, 0, 100, 500);
		const hits = pick(context(source, wx, wy, 1), { tolerancePx: 0.5 });
		expect(hits.map((hit) => hit.path)).toEqual([path, "/q1/q2/q3", "/q1/q2", "/q1", "/"]);
		expect(hits.map((hit) => hit.level)).toEqual([4, 3, 2, 1, 0]);
		expect(hits[0]?.kind).toBe("polygon");
		expect(hits[0]?.cellName).toBe("L0");
		expect(source.layers[hits[0]?.layerId as number]?.layer).toBe(10);
		expect(hits[4]?.cellName).toBe("L4");
	});

	it("misses the U-shape notch and hits within tolerance of an edge", () => {
		const source = deepScene(1);
		const top = source.topCellIds[0] as number;
		const scene = prepareScene(source);
		const occurrence = resolvePath(scene, top, "/q0");
		const [nx, ny] = applyAffine(occurrence?.frame as Float64Array, 0, 500, 950);
		expect(pick(context(source, nx, ny, 1), { tolerancePx: 1 })[0]?.kind).not.toBe("polygon");
		// 3 DBU right of the inner wall edge at x = 800 with a 5 px tolerance at 1 px/DBU.
		const [ex, ey] = applyAffine(occurrence?.frame as Float64Array, 0, 797, 600);
		const hit = pick(context(source, ex, ey, 1), { tolerancePx: 5 })[0];
		expect(hit?.kind).toBe("polygon");
		expect(hit?.path).toBe("/q0");
	});

	it("picks AREF elements with [col,row] suffixes and proxies collapsed arrays", () => {
		const source = arefScene(1000, 100);
		const x = 10000 * 417 + 3000;
		const y = 12000 * 63 + 3000;
		const zoomed = pick(context(source, x, y, 0.05));
		expect(zoomed[0]?.path).toBe("/array[417,63]");
		expect(zoomed[0]?.kind).toBe("polygon");
		const far = pick(context(source, x, y, 0.0001));
		expect(far[0]?.kind).toBe("proxy");
		expect(far[0]?.path).toBe("/array");
		expect(far.at(-1)?.level).toBe(0);
	});

	it("finds skewed and rotated array elements", () => {
		const source = skewedArefScene();
		const scene = prepareScene(source);
		const top = source.topCellIds[0] as number;
		for (const path of ["/skew[123,45]", "/skew_rot[77,13]"]) {
			const occurrence = resolvePath(scene, top, path);
			const [wx, wy] = applyAffine(occurrence?.frame as Float64Array, 0, 0, 0);
			const hits = pickAll(context(source, wx, wy, 0.5), { tolerancePx: 0.5 });
			expect(hits[0]?.[0]?.path).toBe(path);
		}
	});

	it("does not pick a collapsed array from empty space beyond its last element", () => {
		const b = new RenderSourceBuilder("row");
		const layer = b.layer(1, 0);
		const dot = b.cell("dot");
		b.rect(dot, layer, 0, 0, 10, 10);
		const top = b.cell("top");
		b.aref(top, dot, { name: "row", cols: 1000, rows: 1, colPitch: [20, 0], rowPitch: [0, 0] });
		const source = b.build();
		// 0.1 px/DBU: pitch 2 px, element 1 px -> collapsed. Last element ends at x = 19990.
		expect(pickAll(context(source, 25_000, 5, 0.1))).toEqual([]);
		expect(pick(context(source, 10_000, 5, 0.1))?.[0]?.path).toBe("/row");
	});
});
