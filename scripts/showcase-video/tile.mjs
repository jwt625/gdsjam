// Generic 15 s grid-tile loop (DevLog-009-00): starts and ends on the fitted layout, root view, no selection.
// Picks two blocks by component count (manifest), skipping pads, ground, fill and edge blocks, and goes down to the
// first view with a device whose click flies the layout (at most 3 levels). Flat schematics click devices instead.

import { flyViewport } from "./director.mjs";
import { blk, center, nextFrame, panSweep, scaled, toScreen, UP } from "./common.mjs";

const T = 15;
const SKIP = /pad|gnd|ground|field|fill|trench|edge|align|loop|unused|label|lead|bond|dummy|test|floorplan|text|mark/i;
const DEV_SKIP = /link|route|wire|wg|guide|straight|bend|taper|trace|bus|line/i;
const OVERRIDES = {
	// hero cell after 30 s: start where the hero clip ends (cursor on the Ring 1 centre)
	"geravand2025-si-mrm-iq-tx": { startHier: "mrm1", startOffset: [0, 0] },
	// flat schematic: the four largest parts are the four identical 90-degree hybrids; click one of each kind instead
	"infinera-pic": { devices: ["tx1_gain", "tx1_te_mod_I1", "tx1_te_soa", "rxsig_te1_pd_o1"] },
};

const area = (b) => Math.max(1, (b.maxX - b.minX) * (b.maxY - b.minY));

/** Hittable schematic targets of the current view (centre not covered), largest first. */
async function contents(page) {
	return page.evaluate(([skipSrc, devSkipSrc]) => {
		const skip = new RegExp(skipSrc, "i");
		const devSkip = new RegExp(devSkipSrc, "i");
		const pane = document.querySelector("[data-testid='lvs-schematic']");
		const pr = pane.getBoundingClientRect();
		const top = pr.y + 24;
		const list = (sel, key, minSide) =>
			[...pane.querySelectorAll(sel)]
				.map((e) => {
					const r = e.getBoundingClientRect();
					const x = r.x + r.width / 2;
					const y = r.y + r.height / 2;
					const inside = r.x >= pr.x && r.right <= pr.right && r.y >= top && r.bottom <= pr.bottom;
					const h = inside ? document.elementFromPoint(x, y) : null;
					return {
						id: e.dataset[key],
						name: e.getAttribute("aria-label") ?? "",
						ok: inside && Math.min(r.width, r.height) >= minSide && !!h && e.contains(h),
						area: r.width * r.height,
						x,
						y,
					};
				})
				.filter((d) => d.ok && !skip.test(d.id) && !skip.test(d.name))
				.sort((a, b) => b.area - a.area);
		const devs = list("[data-comp]:not([data-block])", "comp", 8);
		// waveguide-like items make dull layout zooms: use them only when nothing else is there
		const parts = devs.filter((d) => !devSkip.test(d.id));
		return { devices: parts.length ? parts : devs, blocks: list("[data-block][data-open]", "hier", 8) };
	}, [SKIP.source, DEV_SKIP.source]);
}

async function clickAt(page, p, dbl = false) {
	await page.evaluate(() => {
		window.__videoFly = null;
	});
	if (dbl) await page.mouse.dblclick(p.x, p.y);
	else await page.mouse.click(p.x, p.y);
	await nextFrame(page);
	return page.evaluate(() => window.__videoFly ?? null);
}

async function setup(page) {
	await page.evaluate(() => document.activeElement?.blur());
	await page.keyboard.press("l");
	await nextFrame(page);
}

/** Component count of every block item, from the manifest (all views). */
async function blockSizes(page, lvsUrl) {
	return page.evaluate(async (u) => {
		const m = await (await fetch(u)).json();
		const s = m.schematic ?? {};
		const out = {};
		for (const v of [s, ...(s.views ?? [])])
			for (const it of v.items ?? []) if (it.kind === "block" && it.hier) out[it.hier] = (it.comps ?? []).length;
		return out;
	}, lvsUrl);
}

async function scan(page, { lvsUrl, example }) {
	const home = await page.evaluate(() => window.__GDSJAM_TEST__.getWorldViewport());
	const sizes = lvsUrl ? await blockSizes(page, lvsUrl) : {};
	const up = async (n) => {
		for (let i = 0; i < n; i++) await page.locator(UP).click();
		await nextFrame(page);
	};
	const root = await contents(page);
	const blocks = root.blocks.map((b) => ({ ...b, comps: sizes[b.id] ?? 0 })).sort((a, b) => b.comps - a.comps);
	const cands = [];
	for (const b of blocks.slice(0, 8)) {
		const box = await clickAt(page, b);
		await clickAt(page, b, true);
		const path = [];
		let devComp = null;
		for (let level = 1; level <= 3 && !devComp; level++) {
			const c = await contents(page);
			for (const dv of c.devices.slice(0, 6)) {
				if (await clickAt(page, dv)) {
					devComp = dv.id;
					break;
				}
			}
			if (devComp || level === 3) break;
			const subs = c.blocks.map((x) => ({ ...x, comps: sizes[x.id] ?? 0 })).sort((p, q) => q.comps - p.comps);
			if (!subs.length) break;
			await clickAt(page, subs[0], true);
			path.push(subs[0].id);
		}
		await up(path.length + 1);
		if (box && devComp) cands.push({ hier: b.id, name: b.name, comps: b.comps, box, path, devComp, frac: area(box) / area(home) });
	}
	const devices = [];
	const pick = OVERRIDES[example]?.devices;
	if (pick) {
		for (const id of pick) {
			const dv = await page.evaluate((c) => {
				const e = document.querySelector(`[data-testid='lvs-schematic'] [data-comp="${c}"]:not([data-block])`);
				if (!e) return null;
				const r = e.getBoundingClientRect();
				const x = r.x + r.width / 2;
				const y = r.y + r.height / 2;
				const h = document.elementFromPoint(x, y);
				return h && e.contains(h) ? { id: c, x, y } : null;
			}, id);
			const box = dv ? await clickAt(page, dv) : null;
			if (box) devices.push({ comp: id, box, x: dv.x, y: dv.y });
			else console.error(`override device ${id} not hittable or no fly`);
		}
	} else if (!cands.length) {
		for (const dv of root.devices.slice(0, 8)) {
			const box = await clickAt(page, dv);
			if (box) devices.push({ comp: dv.id, box, x: dv.x, y: dv.y });
			if (devices.length === 4) break;
		}
	}
	await page.keyboard.press("Escape");
	return { cands, devices };
}

/** Time of one block beat at depth d (s): enter, optional deeper levels, device, Up. */
const beat = (first, depth) => (first ? 2.3 : 1.6) + (depth - 1) * 0.95 + 1.6 + 0.6 + 0.3 + (depth - 1) * 0.25;

/** Two blocks with the most components whose beats fit in the loop (with the layout pan when there is room). */
function pickBlocks(cands) {
	const ok = cands.filter((c) => c.frac > 0.0005 && c.frac < 0.6);
	const pool = ok.length ? ok : cands;
	const fixed = 0.5 + 1.4 + 0.2 + 1.2; // open hold, zoom, settle, closing fit
	for (const A of pool) {
		const rest = pool.filter((c) => c !== A);
		for (const B of rest) {
			const t = fixed + beat(true, A.path.length + 1) + beat(false, B.path.length + 1);
			if (t + 1.5 <= T - 0.2) return { blocks: [A, B], pan: true };
			if (t <= T - 0.2) return { blocks: [A, B], pan: false };
		}
		if (fixed + beat(true, A.path.length + 1) + 1.5 <= T - 0.2) return { blocks: [A], pan: false };
	}
	return { blocks: [], pan: false };
}

export const TILE = {
	setup,
	scan,
	async run(d, { cands, devices, example }) {
		const page = d.page;
		const ov = OVERRIDES[example] ?? {};
		const rect = await page.locator("canvas.viewer-canvas").boundingBox();
		const home = d.home;
		const { blocks, pan } = pickBlocks(cands);
		d.log(
			`plan ${JSON.stringify(blocks.map((b) => ({ hier: b.hier, name: b.name, comps: b.comps, path: b.path, dev: b.devComp, frac: +b.frac.toFixed(4) })))} pan ${pan} devices ${devices.map((x) => x.comp)}`,
		);
		const targets = blocks.length ? blocks.map((b) => b.box) : devices.map((x) => x.box);
		if (!targets.length) throw new Error("nothing to click");
		const startBox = ov.startHier ? (cands.find((c) => c.hier === ov.startHier)?.box ?? targets[0]) : targets[0];
		const [ox, oy] = ov.startOffset ?? [30, 60];
		const start = toScreen(rect, home, center(startBox));
		start.x += ox;
		start.y += oy;
		d.cursor = { ...start };
		const vA = scaled(flyViewport(targets[0], d.aspect), 1.25);
		const vB = scaled(flyViewport(targets[targets.length > 1 ? 1 : 0], d.aspect), 1.25);

		await d.wait(0.5);
		// browse: zoom onto the first target, pan to the second when there is room
		// the glide is set first, so it also takes the opening wait (the cursor moves from frame 0)
		d.glide(toScreen(rect, vA, center(targets[0])), 1.3);
		await d.camTo(vA, 1.3);
		await d.wait(1.4);
		if (pan || !blocks.length) {
			// the cursor sweeps toward the second target and comes back with it as the camera pans
			const t1 = targets[targets.length > 1 ? 1 : 0];
			const rest = await panSweep(d, d.cursor, toScreen(rect, vA, center(t1)), toScreen(rect, vB, center(t1)), 1.5);
			await d.camTo(vB, 1.4);
			await rest();
		}
		await d.camTo(home, 1.0);
		await d.wait(0.2);

		const find = async (kind, id) => {
			const c = await contents(page);
			return (kind === "dev" ? c.devices : c.blocks).find((x) => x.id === id) ?? null;
		};
		const enter = async (b, first) => {
			await d.glideTo(await d.el(blk(b.hier)), first ? 0.8 : 0.5, 0.2);
			if (first) {
				await d.clickFly(0.9);
				await d.wait(0.9);
				await d.dblclick();
				await d.wait(0.4);
			} else {
				await d.dblclickFly(0.9);
				await d.wait(0.5);
			}
			for (const sub of b.path) {
				const p = await find("blk", sub);
				if (!p) break;
				await d.glideTo(p, 0.45, 0.15);
				await d.dblclickFly(0.9);
				await d.wait(0.35);
			}
			const dv = await find("dev", b.devComp);
			if (dv) {
				await d.glideTo(dv, 0.5, 0.15);
				await d.clickFly(0.9);
				await d.wait(0.95);
			} else d.log(`device ${b.devComp} not found`);
			await d.glideTo(await d.el(UP), 0.45, 0.15);
			for (let i = 0; i <= b.path.length; i++) {
				await d.click();
				await d.wait(i < b.path.length ? 0.25 : 0.3);
			}
		};

		if (blocks.length) {
			for (let i = 0; i < blocks.length; i++) await enter(blocks[i], i === 0);
		} else {
			for (const dv of devices) {
				await d.glideTo({ x: dv.x, y: dv.y }, 0.6, 0.25);
				await d.clickFly(0.9);
				await d.wait(1.1);
			}
		}
		// clear, tree back to tier 1, fit; the closing move takes up the rest of the loop
		await d.key("Escape");
		await page.evaluate(() => document.querySelector("[data-testid='lvs-tree'] .tiers button:nth-child(2)")?.click());
		const dur = Math.min(2.2, Math.max(1.1, T - d.t - 0.4));
		await d.camTo(home, dur);
		d.glide(start, dur);
		await d.padTo(T);
	},
};
