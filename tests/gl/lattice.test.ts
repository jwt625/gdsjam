import { describe, expect, it } from "vitest";
import {
	bruteForceVisible,
	type LatticeQuery,
	latticeRegion,
	visibleElements,
} from "../../src/lib/gl/lattice";
import { prng } from "../../src/lib/gl/syntheticScenes";

function randomQuery(random: () => number, overrides: Partial<LatticeQuery> = {}): LatticeQuery {
	const angle = random() * Math.PI * 2;
	const skew = (random() - 0.5) * 1.6;
	const pitchC = 5 + random() * 50;
	const pitchR = 5 + random() * 50;
	const cpx = Math.cos(angle) * pitchC;
	const cpy = Math.sin(angle) * pitchC;
	const rpx = Math.cos(angle + Math.PI / 2 + skew) * pitchR;
	const rpy = Math.sin(angle + Math.PI / 2 + skew) * pitchR;
	const box = 2 + random() * 40;
	const vx = (random() - 0.5) * 1500;
	const vy = (random() - 0.5) * 1500;
	const vw = 20 + random() * 600;
	const vh = 20 + random() * 600;
	return {
		cols: 1 + Math.floor(random() * 40),
		rows: 1 + Math.floor(random() * 40),
		cpx,
		cpy,
		rpx,
		rpy,
		boxMinX: -box * random(),
		boxMinY: -box * random(),
		boxMaxX: box,
		boxMaxY: box * 0.7,
		viewMinX: vx,
		viewMinY: vy,
		viewMaxX: vx + vw,
		viewMaxY: vy + vh,
		...overrides,
	};
}

describe("AREF visible ranges", () => {
	it("matches brute force for random skewed lattices", () => {
		const random = prng(1234);
		for (let trial = 0; trial < 400; trial++) {
			const q = randomQuery(random);
			const fast = visibleElements(q);
			const brute = bruteForceVisible(q);
			expect(fast, `trial ${trial}`).not.toBeNull();
			// Conservative superset, and in practice exact.
			for (const key of brute) expect(fast?.has(key), `trial ${trial} missing ${key}`).toBe(true);
			expect(fast?.size, `trial ${trial}`).toBe(brute.size);
		}
	});

	it("handles 1-D arrays with zero or collinear unused vectors", () => {
		const random = prng(99);
		for (let trial = 0; trial < 100; trial++) {
			const base = randomQuery(random);
			const rowsOnly = trial % 2 === 0;
			const q: LatticeQuery = rowsOnly
				? {
						...base,
						rows: 1,
						rpx: trial % 4 === 0 ? 0 : base.cpx * 2,
						rpy: trial % 4 === 0 ? 0 : base.cpy * 2,
					}
				: { ...base, cols: 1, cpx: 0, cpy: 0 };
			const fast = visibleElements(q);
			const brute = bruteForceVisible(q);
			expect(fast).not.toBeNull();
			expect(fast?.size, `trial ${trial}`).toBe(brute.size);
		}
	});

	it("reports degenerate 2-D lattices instead of guessing", () => {
		const q: LatticeQuery = {
			cols: 4,
			rows: 3,
			cpx: 10,
			cpy: 0,
			rpx: 20,
			rpy: 0,
			boxMinX: 0,
			boxMinY: 0,
			boxMaxX: 5,
			boxMaxY: 5,
			viewMinX: 0,
			viewMinY: 0,
			viewMaxX: 100,
			viewMaxY: 100,
		};
		expect(latticeRegion(q).ok).toBe(false);
	});

	it("enumerates only the visible window of a 1000x100 lattice", () => {
		const q: LatticeQuery = {
			cols: 1000,
			rows: 100,
			cpx: 10000,
			cpy: 0,
			rpx: 0,
			rpy: 12000,
			boxMinX: 0,
			boxMinY: 0,
			boxMaxX: 6000,
			boxMaxY: 6000,
			viewMinX: 2_000_000,
			viewMinY: 500_000,
			viewMaxX: 2_050_000,
			viewMaxY: 530_000,
		};
		const fast = visibleElements(q);
		expect(fast?.size).toBe(bruteForceVisible(q).size);
		expect(fast?.size).toBeLessThan(30);
	});
});
