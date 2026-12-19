// Interaction scripts for the showcase capture (DevLog-009-00): the hero clip.

import { blk, center, dev, flyBoxOf, nextFrame, panSweep, scaled, toScreen, UP, union } from "./common.mjs";
import { TILE } from "./tile.mjs";

export const SCRIPTS = {
	tile: TILE,
	// Hero: geravand2025 silicon microring I/Q transmitter, about 21 s
	"hero-geravand": {
		async scan(page) {
			const out = {};
			for (const h of ["mrm1", "mrm4"]) out[h] = await flyBoxOf(page, blk(h));
			await flyBoxOf(page, blk("mrm1"), true);
			out.mrm1_mod = await flyBoxOf(page, dev("mrm1_mod"));
			await page.locator(UP).click();
			await flyBoxOf(page, blk("mrm4"), true);
			out.mrm4_mod = await flyBoxOf(page, dev("mrm4_mod"));
			// fit of the wider layout once the layer panel is hidden
			await page.keyboard.press("Escape");
			await page.evaluate(() => document.activeElement?.blur());
			await page.keyboard.press("l");
			await nextFrame(page);
			const homeWide = await page.evaluate(() => window.__GDSJAM_TEST__.fitToView());
			return { boxes: out, homeWide };
		},
		async run(d, { boxes, homeWide }) {
			const page = d.page;
			const home = d.home;
			const { flyViewport } = await import("./director.mjs");
			const rect0 = await page.locator("canvas.viewer-canvas").boundingBox();
			const start = toScreen(rect0, home, center(boxes.mrm1));
			start.x += 40;
			start.y += 90;
			d.cursor = { ...start };
			const section = (name) => `[data-testid='layer-section'][data-section='${name}'] input[type=checkbox]`;

			// opening hold on the fitted layout
			await d.wait(0.7);
			// layer toggles: metal off, implants off (optical only), back on; then hide the panel (L)
			await d.glideTo(await d.el(section("Heaters and metal")), 0.8, 0.25);
			await d.click();
			await d.wait(0.6);
			await d.glideTo(await d.el(section("Implants")), 0.45, 0.2);
			await d.click();
			await d.wait(0.9);
			await d.click();
			await d.wait(0.35);
			await d.glideTo(await d.el(section("Heaters and metal")), 0.45, 0.2);
			await d.click();
			await d.wait(0.6);
			// shortcuts are ignored while a checkbox has focus
			await page.evaluate(() => document.activeElement?.blur());
			await d.key("l");
			await d.resync();
			const rect = await page.locator("canvas.viewer-canvas").boundingBox();
			const rings = union(boxes.mrm1, boxes.mrm4);
			const vRings = flyViewport(rings, d.aspect, 0.06);
			const vRing1 = scaled(flyViewport(boxes.mrm1_mod, d.aspect), 1.6);
			const vRing4 = scaled(flyViewport(boxes.mrm4_mod, d.aspect), 1.6);
			// settle on the wider fit, cursor back onto the layout
			await d.camTo(homeWide, 0.8);
			await d.glideTo(toScreen(rect, homeWide, center(boxes.mrm1)), 0.8, 0.2);
			// browse the layout: into the ring row, onto ring 1, pan to ring 4
			await d.camTo(vRings, 1.5);
			d.glide(toScreen(rect, vRings, center(boxes.mrm1_mod)), 1.5);
			await d.wait(1.6);
			await d.camTo(vRing1, 1.3);
			d.glide(toScreen(rect, vRing1, center(boxes.mrm1_mod)), 1.3);
			await d.wait(1.6);
			// the cursor sweeps toward ring 4 and comes back with it as the camera pans
			const rest = await panSweep(
				d,
				d.cursor,
				toScreen(rect, vRing1, center(boxes.mrm4_mod)),
				toScreen(rect, vRing4, center(boxes.mrm4_mod)),
				2.2,
			);
			await d.camTo(vRing4, 2.0);
			await rest();
			// back out while the cursor moves to the schematic
			await d.camTo(homeWide, 1.4);
			await d.wait(0.3);
			await d.glideTo(await d.el(blk("mrm1")), 1.0, 0.7);
			// click Ring 1: layout flies to it
			await d.clickFly(1.0);
			await d.wait(1.1);
			// double-click into Ring 1, click the ring and the photodetector
			await d.dblclick();
			await d.wait(0.5);
			await d.glideTo(await d.el(dev("mrm1_mod")), 0.6, 0.4);
			await d.clickFly(1.0);
			await d.wait(1.1);
			await d.glideTo(await d.el(dev("mrm1_pd")), 0.5, 0.3);
			await d.clickFly(0.9);
			await d.wait(1.0);
			// out
			await d.glideTo(await d.el(UP), 0.6, 0.2);
			await d.click();
			await d.wait(0.5);
			// two levels down: Tunable couplers > Tunable coupler 3 > heater
			await d.glideTo(await d.el(blk("split")), 0.6, 0.5);
			await d.dblclickFly(1.0);
			await d.wait(0.6);
			await d.glideTo(await d.el(blk("tc3")), 0.5, 0.4);
			await d.dblclickFly(1.0);
			await d.wait(0.6);
			await d.glideTo(await d.el(dev("tc3_ht")), 0.5, 0.3);
			await d.clickFly(1.0);
			await d.wait(1.1);
			// out, out
			await d.glideTo(await d.el(UP), 0.6, 0.2);
			await d.click();
			await d.wait(0.4);
			await d.click();
			await d.wait(0.5);
			// clear and fit: back to the opening frame
			await d.key("Escape");
			// tree back to its opening state (tier 1), a DOM click so the pointer stays put
			await page.evaluate(() => document.querySelector("[data-testid='lvs-tree'] .tiers button:nth-child(2)")?.click());
			await d.camTo(homeWide, 1.4);
			await d.glideTo(toScreen(rect, homeWide, center(boxes.mrm1)), 1.4, 0.5);
		},
	},
};
