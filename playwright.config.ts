import { defineConfig, devices } from "@playwright/test";

// Parallel worktrees choose distinct ports through E2E_PORT.
const port = Number(process.env.E2E_PORT ?? 4173);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
	throw new Error(`E2E_PORT must be a TCP port number, got ${process.env.E2E_PORT}`);
}
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
	testDir: "./e2e",
	// Per-test default. Small fixtures take 0.5-2 s on WebGL2; Infinera tests set their own 60-90 s.
	timeout: 30_000,
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 1 : undefined,
	reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
	outputDir: "test-results",
	use: {
		baseURL,
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
		video: "retain-on-failure",
	},
	projects: [
		{
			name: "chromium-desktop",
			use: { ...devices["Desktop Chrome"] },
		},
		{
			name: "chromium-ipad",
			use: { ...devices["iPad Pro 11"], browserName: "chromium" },
		},
	],
	webServer: {
		command: `VITE_E2E=true pnpm dev --host 127.0.0.1 --port ${port} --strictPort`,
		url: baseURL,
		reuseExistingServer: !process.env.CI,
		stdout: "pipe",
		stderr: "pipe",
	},
});
