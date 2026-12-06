import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [svelte()],
	// Browser builds (jsdom environment): Svelte's `mount` exists only in its browser entry, used
	// by the component tests (tests/lvs/treeVirtualScroll.test.ts).
	resolve: { conditions: ["browser"] },
	test: {
		globals: true,
		environment: "jsdom",
		setupFiles: ["./tests/setup.ts"],
		exclude: ["e2e/**", "node_modules/**"],
		coverage: {
			provider: "v8",
			reporter: ["text", "json", "html"],
			exclude: [
				"node_modules/",
				"tests/",
				"dist/",
				"**/*.config.ts",
				"**/*.d.ts",
				"src/main.ts",
				"src/vite-env.d.ts",
			],
		},
	},
});
