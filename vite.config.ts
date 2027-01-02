import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vite";
import { EXAMPLES } from "./src/lib/examples/examples";
import { LEGACY_LVS_EXAMPLE_ID, linkPreviewIndex } from "./src/lib/examples/linkPreviews";

function buildMetadataPlugin(): Plugin {
	return {
		name: "gdsjam-build-metadata",
		generateBundle() {
			this.emitFile({
				type: "asset",
				fileName: "version.json",
				source: `${JSON.stringify(
					{
						version: process.env.VITE_APP_VERSION || "dev",
						commit: process.env.VITE_BUILD_SHA || "",
						releaseUrl: process.env.VITE_RELEASE_URL || "",
					},
					null,
					2,
				)}\n`,
			});
		},
	};
}

/** `og/index.json`: link preview data per example, read by the edge worker (edge/link-previews). */
function linkPreviewPlugin(): Plugin {
	return {
		name: "gdsjam-link-previews",
		generateBundle() {
			this.emitFile({
				type: "asset",
				fileName: "og/index.json",
				source: `${JSON.stringify(linkPreviewIndex(EXAMPLES, LEGACY_LVS_EXAMPLE_ID))}\n`,
			});
		},
	};
}

// https://vite.dev/config/
export default defineConfig({
	plugins: [svelte(), buildMetadataPlugin(), linkPreviewPlugin()],
	// Use / for custom domain (gdsjam.com)
	base: "/",
	// Monaco Editor worker configuration
	optimizeDeps: {
		include: ["monaco-editor"],
	},
	// No manualChunks for Monaco: CodeEditor imports it dynamically, so it gets its own chunk that
	// loads only when the code editor opens. A manual "monaco" chunk also received Vite's preload
	// helper, which made the entry import it statically and index.html modulepreload all of it.
});
