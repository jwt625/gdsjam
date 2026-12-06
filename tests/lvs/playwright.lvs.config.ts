import { defineConfig, devices } from "@playwright/test";

// Dev-harness screenshots for the LVS view. Run: pnpm exec playwright test -c tests/lvs/playwright.lvs.config.ts
const port = Number(process.env.LVS_PORT ?? 48161);

export default defineConfig({
	testDir: ".",
	testMatch: /.*\.pw\.ts$/,
	outputDir: "../../test-results/lvs-harness-runs",
	reporter: [["list"]],
	use: {
		baseURL: `http://127.0.0.1:${port}`,
		...devices["Desktop Chrome"],
		viewport: { width: 1600, height: 900 },
		deviceScaleFactor: 1,
	},
	webServer: {
		command: `pnpm exec vite --host 127.0.0.1 --port ${port} --strictPort`,
		url: `http://127.0.0.1:${port}/lvs-harness.html`,
		reuseExistingServer: true,
		cwd: "../..",
	},
});
