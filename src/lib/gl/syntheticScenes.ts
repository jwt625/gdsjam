/**
 * Synthetic RenderSource scenes for unit tests, the dev harness, no-gap checks
 * and benchmarks (DevLog-008-02). All coordinates are integer DBU
 * (1 DBU = 1 nm) unless a scene says otherwise.
 */

import type { RenderSource } from "./renderSource";
import { RenderSourceBuilder } from "./sourceBuilder";

export type SyntheticSceneName =
	| "aref-1000x100"
	| "deep-8"
	| "far-2e31"
	| "transforms"
	| "tiny-cells"
	| "skewed-aref"
	| "flat-30mm"
	| "layers-8";

export const SYNTHETIC_SCENES: readonly SyntheticSceneName[] = [
	"aref-1000x100",
	"deep-8",
	"far-2e31",
	"transforms",
	"tiny-cells",
	"skewed-aref",
	"flat-30mm",
	"layers-8",
];

/** Deterministic PRNG (mulberry32). */
export function prng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Concave "U" ring at (x, y) of size s (outer), wall w. */
function uShape(x: number, y: number, s: number, w: number): number[] {
	return [
		x,
		y,
		x + s,
		y,
		x + s,
		y + s,
		x + s - w,
		y + s,
		x + s - w,
		y + w,
		x + w,
		y + w,
		x + w,
		y + s,
		x,
		y + s,
	];
}

/** Asymmetric arrow/flag ring: shows rotation and mirroring. */
function flagShape(x: number, y: number, s: number): number[] {
	const w = Math.round(s / 5);
	return [
		x,
		y,
		x + w,
		y,
		x + w,
		y + 3 * w,
		x + 4 * w,
		y + 3 * w,
		x + 3 * w,
		y + 4 * w,
		x + 4 * w,
		y + 5 * w,
		x,
		y + 5 * w,
	];
}

export function arefScene(cols = 1000, rows = 100): RenderSource {
	const b = new RenderSourceBuilder(`aref-${cols}x${rows}`);
	const l1 = b.layer(1, 0);
	const l2 = b.layer(2, 0);
	const l3 = b.layer(3, 0);
	const unit = b.cell("unit");
	b.rect(unit, l1, 0, 0, 6000, 6000);
	b.rect(unit, l2, 1000, 2000, 5000, 3000);
	b.polygon(unit, l3, uShape(500, 3500, 2000, 400));
	const top = b.cell("top");
	b.rect(top, l2, -20000, -20000, cols * 10000 + 10000, -10000);
	b.aref(top, unit, {
		name: "array",
		cols,
		rows,
		colPitch: [10000, 0],
		rowPitch: [0, 12000],
	});
	return b.build();
}

export function deepScene(levels = 8): RenderSource {
	const b = new RenderSourceBuilder(`deep-${levels}`);
	const leafLayer = b.layer(10, 0);
	const leafLayer2 = b.layer(11, 0);
	const frameLayer = b.layer(20, 0);
	const leaf = b.cell("L0");
	b.polygon(leaf, leafLayer, uShape(0, 0, 1000, 200));
	b.rect(leaf, leafLayer2, 300, 600, 700, 800);
	let child = leaf;
	let size = 1000;
	const gap = 200;
	for (let level = 1; level <= levels; level++) {
		const cell = b.cell(`L${level}`);
		const s = size;
		b.sref(cell, child, { name: "q0", x: 0, y: 0 });
		b.sref(cell, child, { name: "q1", x: 2 * s + gap, y: 0, rotation: 90 });
		b.sref(cell, child, { name: "q2", x: 0, y: 2 * s + gap, mirror: true });
		b.sref(cell, child, { name: "q3", x: 2 * s + gap, y: 2 * s + gap, rotation: 180 });
		const next = 2 * s + gap;
		const t = Math.max(20, Math.round(next / 400));
		// Thin frame around the level (local geometry at every level).
		b.rect(cell, frameLayer, -t, -t, next + t, 0);
		b.rect(cell, frameLayer, -t, next, next + t, next + t);
		b.rect(cell, frameLayer, -t, 0, 0, next);
		b.rect(cell, frameLayer, next, 0, next + t, next);
		child = cell;
		size = next;
	}
	return b.build();
}

/** Geometry near the int32 limit (2^31 - 1 DBU). */
export const FAR_BASE = 2_147_000_000;

export function farScene(): RenderSource {
	const b = new RenderSourceBuilder("far-2e31");
	const l1 = b.layer(1, 0);
	const l2 = b.layer(2, 0);
	const comb = b.cell("comb");
	// 1-DBU features: teeth of width 1 DBU with 1-DBU gaps, and a 3-DBU notch.
	for (let k = 0; k < 20; k++) b.rect(comb, l1, 2 * k, 0, 2 * k + 1, 10);
	b.rect(comb, l2, 0, 12, 39, 15);
	b.rect(comb, l2, 0, 18, 18, 21);
	b.rect(comb, l2, 21, 18, 39, 21);
	const top = b.cell("top");
	// Flat local geometry far from the origin.
	for (let k = 0; k < 10; k++) {
		b.rect(top, l1, FAR_BASE + 100 + 2 * k, FAR_BASE + 100, FAR_BASE + 101 + 2 * k, FAR_BASE + 110);
	}
	// Hierarchical placement far from the origin, plus a mirrored/rotated copy.
	b.sref(top, comb, { name: "c0", x: FAR_BASE, y: FAR_BASE });
	b.sref(top, comb, { name: "c1", x: FAR_BASE + 200, y: FAR_BASE, rotation: 90 });
	b.sref(top, comb, { name: "c2", x: FAR_BASE, y: FAR_BASE + 200, mirror: true });
	// A near-origin marker so fit-to-view spans the full int32 range.
	b.rect(top, l2, 0, 0, 1000, 1000);
	return b.build();
}

export function transformsScene(): RenderSource {
	const b = new RenderSourceBuilder("transforms");
	const l1 = b.layer(1, 0);
	const l2 = b.layer(5, 0);
	const l3 = b.layer(7, 1);
	const flag = b.cell("flag");
	b.polygon(flag, l1, flagShape(0, 0, 1000));
	b.rect(flag, l2, 0, 0, 100, 100);
	const top = b.cell("top");
	const step = 2500;
	const variants: { name: string; rotation?: number; mirror?: boolean; magnification?: number }[] =
		[
			{ name: "r0" },
			{ name: "r90", rotation: 90 },
			{ name: "r180", rotation: 180 },
			{ name: "r270", rotation: 270 },
			{ name: "m", mirror: true },
			{ name: "m_r90", mirror: true, rotation: 90 },
			{ name: "mag2", magnification: 2 },
			{ name: "r30", rotation: 30 },
		];
	variants.forEach((variant, index) => {
		b.sref(top, flag, { ...variant, x: 1500 + index * step, y: 1500 });
		b.rect(top, l3, index * step + 200, 200, index * step + 2300, 260);
	});
	// Absolute STRANS: a holder rotated 90 and magnified 2 places the flag with
	// absolute rotation 0 and absolute magnification 1, so it renders unrotated
	// at unit size at the transformed origin.
	const holder = b.cell("holder");
	b.rect(holder, l3, 0, 0, 1200, 60);
	b.sref(holder, flag, {
		name: "abs",
		x: 300,
		y: 300,
		absoluteRotation: true,
		absoluteMagnification: true,
	});
	b.sref(holder, flag, { name: "rel", x: 300, y: -1500 });
	b.sref(top, holder, { name: "h", x: 3000, y: 6000, rotation: 90, magnification: 2 });
	return b.build();
}

export function tinyCellsScene(
	distinct = 5000,
	placements = 100_000,
	extent = 20_000_000,
): RenderSource {
	const b = new RenderSourceBuilder("tiny-cells");
	const layers = [b.layer(1, 0), b.layer(2, 0), b.layer(3, 0), b.layer(4, 0), b.layer(6, 0)];
	const random = prng(42);
	const cells: number[] = [];
	for (let i = 0; i < distinct; i++) {
		const cell = b.cell(`tiny_${i}`);
		const size = 50 + Math.floor(random() * 450);
		const layer = layers[i % layers.length] as number;
		b.rect(cell, layer, 0, 0, size, size);
		if (i % 3 === 0)
			b.rect(
				cell,
				layers[(i + 1) % layers.length] as number,
				Math.round(size / 4),
				Math.round(size / 4),
				Math.round((3 * size) / 4),
				Math.round((3 * size) / 4),
			);
		cells.push(cell);
	}
	const top = b.cell("top");
	for (let k = 0; k < placements; k++) {
		const cell = cells[Math.floor(random() * cells.length)] as number;
		b.sref(top, cell, {
			x: Math.floor(random() * extent),
			y: Math.floor(random() * extent),
			rotation: 90 * Math.floor(random() * 4),
		});
	}
	return b.build();
}

export function skewedArefScene(): RenderSource {
	const b = new RenderSourceBuilder("skewed-aref");
	const l1 = b.layer(1, 0);
	const l2 = b.layer(4, 0);
	const dot = b.cell("dot");
	b.polygon(dot, l1, [0, -300, 300, 0, 0, 300, -300, 0]);
	b.rect(dot, l2, -60, -60, 60, 60);
	const top = b.cell("top");
	b.aref(top, dot, {
		name: "skew",
		cols: 300,
		rows: 200,
		colPitch: [1000, 200],
		rowPitch: [-300, 900],
	});
	b.aref(top, dot, {
		name: "skew_rot",
		x: 400_000,
		y: 0,
		rotation: 45,
		mirror: true,
		cols: 120,
		rows: 80,
		colPitch: [700, -350],
		rowPitch: [350, 1100],
	});
	return b.build();
}

/**
 * One flat cell about 30 mm wide at 1 nm DBU (3e7 DBU, beyond float32's
 * 2^24 exact-integer range) with `grid`^2 rectangles on three layers
 * (grid 708: 501,264 polygons). Coordinates are odd, non-round integers so
 * float32 rounding is visible. `chunks` false emits one batch per layer
 * relative to the cell origin (no batch origins, like an unchunked store).
 */
export function flatScene(grid = 708, chunks = true): RenderSource {
	const b = new RenderSourceBuilder(`flat-30mm-${grid}`, undefined, chunks);
	const layers = [b.layer(1, 0), b.layer(2, 0), b.layer(3, 0)];
	const cell = b.cell("flat");
	const pitch = 42_373;
	for (let j = 0; j < grid; j++) {
		for (let i = 0; i < grid; i++) {
			const x = i * pitch + 1 + 2 * (i % 7);
			const y = j * pitch + 3 + 2 * (j % 5);
			const w = 20_001 + 2 * ((i + j) % 11);
			const h = 10_001 + 2 * ((i * 3 + j) % 13);
			b.rect(cell, layers[(i + j) % 3] as number, x, y, x + w, y + h);
		}
	}
	return b.build();
}

/**
 * Fill-pattern fixture (DevLog-008-08): layers 1..8 (datatype 0), one
 * 100 x 100 um square each in a 4 x 2 grid (layer n at column (n-1) % 4, row
 * (n-1) / 4 from the top), plus a 200 x 4 array of 1 um cells on layer 3
 * below the grid (proxies at fit).
 */
export function multiLayerScene(): RenderSource {
	const b = new RenderSourceBuilder("layers-8");
	const layers: number[] = [];
	for (let n = 1; n <= 8; n++) layers.push(b.layer(n, 0));
	const dot = b.cell("dot");
	b.rect(dot, layers[2] as number, 0, 0, 1000, 1000);
	const top = b.cell("top");
	const size = 100_000;
	const pitch = 120_000;
	for (let n = 0; n < 8; n++) {
		const x = (n % 4) * pitch;
		const y = (1 - Math.floor(n / 4)) * pitch;
		b.rect(top, layers[n] as number, x, y, x + size, y + size);
	}
	b.aref(top, dot, {
		name: "dots",
		cols: 200,
		rows: 4,
		colPitch: [2300, 0],
		rowPitch: [0, 2300],
		x: 0,
		y: -20_000,
	});
	return b.build();
}

export function buildSyntheticScene(name: SyntheticSceneName): RenderSource {
	switch (name) {
		case "aref-1000x100":
			return arefScene();
		case "deep-8":
			return deepScene(8);
		case "far-2e31":
			return farScene();
		case "transforms":
			return transformsScene();
		case "tiny-cells":
			return tinyCellsScene();
		case "skewed-aref":
			return skewedArefScene();
		case "flat-30mm":
			return flatScene();
		case "layers-8":
			return multiLayerScene();
	}
}
