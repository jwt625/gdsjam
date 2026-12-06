/** Load repository TypeScript modules in Node through Vite's SSR transform (handles import.meta.env). */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export async function withModules(paths, callback) {
	const server = await createServer({
		root: repositoryRoot,
		configFile: false,
		logLevel: "error",
		appType: "custom",
		server: { middlewareMode: true, hmr: false, watch: null },
		optimizeDeps: { noDiscovery: true, include: [] },
	});
	try {
		const modules = [];
		for (const path of paths) modules.push(await server.ssrLoadModule(path));
		return await callback(...modules);
	} finally {
		await server.close();
	}
}

export function argument(name, fallback) {
	const index = process.argv.indexOf(name);
	return index >= 0 ? process.argv[index + 1] : fallback;
}

export function runId(label) {
	const now = new Date();
	const pad = (value) => String(value).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${label}`;
}
