import { describe, expect, it } from "vitest";
import { prng } from "../../src/lib/gl/syntheticScenes";
import { ringArea2, triangulateRing } from "../../src/lib/gl/triangulate";

function triangleAreaSum(xy: number[], indices: number[]): number {
	let sum = 0;
	for (let t = 0; t < indices.length; t += 3) {
		const a = indices[t] as number;
		const b = indices[t + 1] as number;
		const c = indices[t + 2] as number;
		const ax = xy[2 * a] as number;
		const ay = xy[2 * a + 1] as number;
		sum += Math.abs(
			((xy[2 * b] as number) - ax) * ((xy[2 * c + 1] as number) - ay) -
				((xy[2 * b + 1] as number) - ay) * ((xy[2 * c] as number) - ax),
		);
	}
	return sum;
}

describe("triangulateRing", () => {
	it("covers random star polygons exactly (grid-accelerated ear test)", () => {
		const random = prng(11);
		for (let trial = 0; trial < 40; trial++) {
			const n = 20 + Math.floor(random() * 3000);
			const xy: number[] = [];
			for (let i = 0; i < n; i++) {
				const angle = (2 * Math.PI * i) / n;
				const radius = 1000 + Math.floor(random() * 9000);
				xy.push(Math.round(radius * Math.cos(angle)), Math.round(radius * Math.sin(angle)));
			}
			if (trial % 2) {
				// Clockwise input.
				const reversed: number[] = [];
				for (let i = n - 1; i >= 0; i--)
					reversed.push(xy[2 * i] as number, xy[2 * i + 1] as number);
				xy.splice(0, xy.length, ...reversed);
			}
			const result = triangulateRing(xy);
			expect(result.fallback, `trial ${trial} n ${n}`).toBe(false);
			expect(triangleAreaSum(xy, result.indices)).toBeCloseTo(Math.abs(ringArea2(xy)), 3);
		}
	});

	it("covers a long comb (many reflex vertices) exactly", () => {
		const xy: number[] = [0, 0, 4000, 0, 4000, 10];
		for (let k = 199; k >= 0; k--)
			xy.push(20 * k + 15, 10, 20 * k + 15, 500, 20 * k + 5, 500, 20 * k + 5, 10);
		xy.push(0, 10);
		const result = triangulateRing(xy);
		expect(result.fallback).toBe(false);
		expect(triangleAreaSum(xy, result.indices)).toBeCloseTo(Math.abs(ringArea2(xy)), 6);
	});
});
