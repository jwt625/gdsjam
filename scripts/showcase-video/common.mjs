// Shared helpers for the showcase capture scripts (DevLog-009-00).
export const S = "[data-testid='lvs-schematic']";
export const blk = (h) => `${S} [data-block][data-hier="${h}"]`;
export const dev = (c) => `${S} [data-comp="${c}"]`;
export const UP = "[data-testid='lvs-view-up']";

export async function nextFrame(page) {
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** Click a selector and return the fly box the app asked for. */
export async function flyBoxOf(page, selector, dbl = false) {
	await page.evaluate(() => {
		window.__videoFly = null;
	});
	const loc = page.locator(selector).first();
	if (dbl) await loc.dblclick();
	else await loc.click();
	await nextFrame(page);
	return page.evaluate(() => window.__videoFly ?? null);
}

export function union(...bs) {
	const b = bs.filter(Boolean);
	return {
		minX: Math.min(...b.map((x) => x.minX)),
		minY: Math.min(...b.map((x) => x.minY)),
		maxX: Math.max(...b.map((x) => x.maxX)),
		maxY: Math.max(...b.map((x) => x.maxY)),
	};
}

/** Viewport `v` scaled by `k` about its centre (k < 1 zooms in). */
export function scaled(v, k) {
	const cx = (v.minX + v.maxX) / 2;
	const cy = (v.minY + v.maxY) / 2;
	const w = ((v.maxX - v.minX) * k) / 2;
	const h = ((v.maxY - v.minY) * k) / 2;
	return { minX: cx - w, maxX: cx + w, minY: cy - h, maxY: cy + h };
}

/**
 * Pan sweep (owner, 2026-12-19: the cursor never parks). A camera pan keeps its target at screen centre, so a plain
 * glide would not move the cursor: sweep toward where the next target is in the current view (at most `reach` px),
 * then come back to centre as the camera brings it there.
 */
export async function panSweep(d, cur, toward, back, dur, reach = 180) {
	const dx = toward.x - cur.x;
	const dy = toward.y - cur.y;
	const L = Math.hypot(dx, dy);
	const k = L > 10 ? Math.min(L * 0.6, reach) / L : 0;
	const mid = k ? { x: cur.x + dx * k, y: cur.y + dy * k } : { x: cur.x + reach * 0.5, y: cur.y - reach * 0.3 };
	d.glide(mid, dur * 0.45);
	return async () => {
		await d.wait(dur * 0.45);
		d.glide(back, dur * 0.55);
		await d.wait(dur * 0.55);
	};
}

export const center = (b) => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });

/** Screen point of world point `p` under viewport `v`, given the layout canvas rect. */
export function toScreen(rect, v, p) {
	return {
		x: rect.x + ((p.x - v.minX) / (v.maxX - v.minX)) * rect.width,
		y: rect.y + ((v.maxY - p.y) / (v.maxY - v.minY)) * rect.height,
	};
}
