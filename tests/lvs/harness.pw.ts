import { expect, test } from "@playwright/test";

const SHOTS = "test-results/lvs-harness";

test("mini fixture: tree, schematic, report and cross-probe", async ({ page }) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (m) => {
		if (m.type() === "error") errors.push(m.text());
	});
	await page.goto("/lvs-harness.html");
	await page.waitForFunction(() => document.body.dataset.lvsReady === "1");
	await expect(page.getByTestId("lvs-tree")).toBeVisible();
	await page.waitForTimeout(300);
	await page.screenshot({ path: `${SHOTS}/01-initial.png` });

	// tree: expand all, select the MZM component -> schematic zooms to its group, layout flies
	await page.getByRole("button", { name: "All", exact: true }).click();
	await page.getByRole("treeitem", { name: /Mach-Zehnder modulator/ }).click();
	await page.waitForTimeout(700);
	await expect(page.getByTestId("lvs-breadcrumb")).toContainText("Mini PIC");
	await expect(page.getByTestId("lvs-breadcrumb")).toContainText("MZM");
	await expect(page.getByTestId("lvs-info")).toContainText("/tx/mzm");
	await page.screenshot({ path: `${SHOTS}/02-pin-mzm.png` });

	// URL state
	expect(new URL(page.url()).searchParams.get("lvssel")).toBe("comp:mzm");

	// category mode: hovering one PD in the schematic lights every PD in both panes
	await page.getByRole("button", { name: "Category", exact: true }).click();
	await page.keyboard.press("Escape");
	await page.getByRole("button", { name: "Fit", exact: true }).click();
	await page.waitForTimeout(600);
	const pdIndex = await page.evaluate(() => {
		return Array.from(
			document.querySelectorAll<SVGGElement>("[data-testid=lvs-schematic] g.hit > g"),
		).findIndex((g) => g.dataset.comp === "rx_pd1");
	});
	expect(pdIndex).toBeGreaterThanOrEqual(0);
	await page.locator("[data-testid=lvs-schematic] g.hit > g").nth(pdIndex).hover();
	await page.waitForTimeout(250);
	await expect(page.getByTestId("lvs-info")).toContainText("Photodetector");
	await expect(page.getByTestId("lvs-info")).toContainText("3 components");
	await page.screenshot({ path: `${SHOTS}/03-category-hover.png` });

	// layout pick on a deep occurrence maps to its nearest ancestor component
	await page.getByRole("button", { name: "Component", exact: true }).click();
	const r = await page.evaluate(() => {
		const h = (
			window as unknown as {
				__LVS_HARNESS__: { probe: { getClientRect(p: string): DOMRect | null } };
			}
		).__LVS_HARNESS__;
		return h.probe.getClientRect("/tx/mzm/arm_a/seg@2");
	});
	if (!r) throw new Error("no rect for deep path");
	await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
	await page.waitForTimeout(150);
	await page.screenshot({ path: `${SHOTS}/04-layout-hover-deep.png` });
	await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
	await page.waitForTimeout(700);
	await expect(page.getByTestId("lvs-breadcrumb")).toContainText("arm A");
	await expect(page.getByTestId("lvs-info")).toContainText("matched by bbox overlap");
	await page.mouse.move(1200, 14);
	await page.screenshot({ path: `${SHOTS}/05-layout-pick-deep.png` });

	// report tab
	await page.getByRole("button", { name: "Report", exact: true }).click();
	await expect(page.getByTestId("lvs-report")).toContainText("Correspondence check");
	await expect(page.getByTestId("lvs-report")).toContainText("schematic only");
	await page.getByRole("button", { name: "Subsystem", exact: true }).click();
	await page.getByTestId("lvs-report").getByText("RX unit").click();
	await page.waitForTimeout(700);
	await page.screenshot({ path: `${SHOTS}/06-report-rx.png` });

	expect(errors).toEqual([]);
});
