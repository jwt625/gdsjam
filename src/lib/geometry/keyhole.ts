import earcut from "earcut";

/**
 * Keyhole rings (DevLog-008-26).
 *
 * GDS BOUNDARY records cannot hold holes, so a ring with a hole is stored as
 * one outline that runs in along a cut line, around the hole in the opposite
 * orientation, and back out along the same cut. Ear clipping on that outline
 * can fill the hole (earcut filled the 4-arm crossing inside a trench ring:
 * triangle area 232.6 um2 for a 153.6 um2 ring). Splitting the outline at its
 * cut edges gives the outer loop and the hole loops, which earcut handles
 * exactly.
 */

/**
 * Split a ring at its cut edges: edges traversed once in each direction (same
 * end points, reversed). Returns the loops left after removing every such
 * pair, each as ring vertex indices, or null when the ring has no cut edge or
 * the loops cannot be traced.
 */
export function splitKeyholeLoops(coords: ArrayLike<number>, count: number): number[][] | null {
	if (count < 6) return null;
	const partner = new Int32Array(count).fill(-1);
	const open = new Map<string, number[]>();
	let pairs = 0;
	for (let i = 0; i < count; i++) {
		const j = (i + 1) % count;
		const x1 = coords[2 * i] as number;
		const y1 = coords[2 * i + 1] as number;
		const x2 = coords[2 * j] as number;
		const y2 = coords[2 * j + 1] as number;
		if (x1 === x2 && y1 === y2) continue;
		const reverse = open.get(`${x2},${y2},${x1},${y1}`);
		const k = reverse?.pop();
		if (k !== undefined) {
			partner[i] = k;
			partner[k] = i;
			pairs++;
			continue;
		}
		const key = `${x1},${y1},${x2},${y2}`;
		const list = open.get(key);
		if (list) list.push(i);
		else open.set(key, [i]);
	}
	if (pairs === 0) return null;
	const visited = new Uint8Array(count);
	const loops: number[][] = [];
	for (let s = 0; s < count; s++) {
		if (partner[s] !== -1 || visited[s]) continue;
		const loop: number[] = [];
		let e = s;
		do {
			visited[e] = 1;
			loop.push(e);
			// Next edge from the end vertex of e; a cut edge is skipped together with its partner.
			let k = (e + 1) % count;
			let hops = 0;
			while (partner[k] !== -1) {
				k = ((partner[k] as number) + 1) % count;
				if (++hops > count) return null;
			}
			e = k;
		} while (e !== s && !visited[e]);
		if (e !== s) return null;
		loops.push(loop);
	}
	return loops.length > 0 ? loops : null;
}

function loopArea2(coords: ArrayLike<number>, loop: readonly number[]): number {
	let sum = 0;
	for (let i = 0, j = loop.length - 1; i < loop.length; j = i, i++) {
		const a = 2 * (loop[j] as number);
		const b = 2 * (loop[i] as number);
		sum +=
			(coords[a] as number) * (coords[b + 1] as number) -
			(coords[b] as number) * (coords[a + 1] as number);
	}
	return sum;
}

function contains(
	coords: ArrayLike<number>,
	loop: readonly number[],
	px: number,
	py: number,
): boolean {
	let inside = false;
	for (let i = 0, j = loop.length - 1; i < loop.length; j = i, i++) {
		const xi = coords[2 * (loop[i] as number)] as number;
		const yi = coords[2 * (loop[i] as number) + 1] as number;
		const xj = coords[2 * (loop[j] as number)] as number;
		const yj = coords[2 * (loop[j] as number) + 1] as number;
		if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
	}
	return inside;
}

/**
 * Triangulate a keyhole ring as outer loops with holes. Returns ring vertex
 * indices (3 per triangle), or null when the ring has no cut edges or its loops
 * cannot be classified (the caller keeps its own result).
 */
export function triangulateKeyholeRing(coords: ArrayLike<number>, count: number): number[] | null {
	const loops = splitKeyholeLoops(coords, count);
	if (!loops) return null;
	let total = 0;
	for (let i = 0; i < count; i++) {
		const j = (i + 1) % count;
		total +=
			(coords[2 * i] as number) * (coords[2 * j + 1] as number) -
			(coords[2 * j] as number) * (coords[2 * i + 1] as number);
	}
	if (total === 0) return null;
	const sign = total > 0 ? 1 : -1;
	const outers: { loop: number[]; area: number; holes: number[][] }[] = [];
	const holes: number[][] = [];
	for (const loop of loops) {
		if (loop.length < 3) continue;
		const area = loopArea2(coords, loop) * sign;
		if (area > 0) outers.push({ loop, area, holes: [] });
		else if (area < 0) holes.push(loop);
	}
	if (outers.length === 0) return null;
	for (const hole of holes) {
		let owner = outers.length === 1 ? outers[0] : undefined;
		if (!owner) {
			const v = 2 * (hole[0] as number);
			const px = coords[v] as number;
			const py = coords[v + 1] as number;
			for (const outer of outers) {
				if ((!owner || outer.area < owner.area) && contains(coords, outer.loop, px, py)) {
					owner = outer;
				}
			}
		}
		if (!owner) return null;
		owner.holes.push(hole);
	}
	const indices: number[] = [];
	for (const outer of outers) {
		const map: number[] = [...outer.loop];
		const holeStarts: number[] = [];
		for (const hole of outer.holes) {
			holeStarts.push(map.length);
			map.push(...hole);
		}
		const flat = new Float64Array(2 * map.length);
		for (let k = 0; k < map.length; k++) {
			flat[2 * k] = coords[2 * (map[k] as number)] as number;
			flat[2 * k + 1] = coords[2 * (map[k] as number) + 1] as number;
		}
		const local = earcut(flat, holeStarts.length > 0 ? holeStarts : undefined);
		for (let t = 0; t < local.length; t++) indices.push(map[local[t] as number] as number);
	}
	return indices;
}

/** Sum of twice the absolute triangle areas of `indices` over ring `coords`. */
export function trianglesDoubleArea(coords: ArrayLike<number>, indices: ArrayLike<number>): number {
	let sum = 0;
	for (let t = 0; t + 2 < indices.length; t += 3) {
		const a = 2 * (indices[t] as number);
		const b = 2 * (indices[t + 1] as number);
		const c = 2 * (indices[t + 2] as number);
		const ax = coords[a] as number;
		const ay = coords[a + 1] as number;
		sum += Math.abs(
			((coords[b] as number) - ax) * ((coords[c + 1] as number) - ay) -
				((coords[c] as number) - ax) * ((coords[b + 1] as number) - ay),
		);
	}
	return sum;
}
