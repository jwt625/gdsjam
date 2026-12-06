import { defineConfig, devices } from "@playwright/test";

// WebGL2 renderer harness (DevLog-008-02). Dev-only page gl-harness.html.
// Run: pnpm exec playwright test -c e2e/gl/playwright.config.ts
const port = Number(process.env.E2E_PORT ?? 48121);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
	throw new Error(`E2E_PORT must be a TCP port number, got ${process.env.E2E_PORT}`);
}
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
	testDir: ".",
	testMatch: /.*\.spec\.ts$/,
	fullyParallel: false,
	workers: 1,
	forbidOnly: Boolean(process.env.CI),
	reporter: [["list"]],
	outputDir: "../../test-results/gl",
	timeout: 180_000,
	use: {
		baseURL,
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [
		{
			name: "chromium-gl",
			use: {
				...devices["Desktop Chrome"],
				viewport: { width: 1440, height: 900 },
				deviceScaleFactor: 2,
				// New headless Chromium: GPU-backed WebGL2 and timer queries where available.
				channel: "chromium",
			},
		},
	],
	webServer: {
		command: `pnpm dev --host 127.0.0.1 --port ${port} --strictPort`,
		url: `${baseURL}/gl-harness.html`,
		reuseExistingServer: !process.env.CI,
		stdout: "pipe",
		stderr: "pipe",
	},
});
