// Capture one example's showcase clip (DevLog-009-00).
// Usage: node scripts/showcase-video/capture.mjs --base http://127.0.0.1:<port> --example <id> --script <name> --out <mp4>
// Needs a dev server started with VITE_E2E=true (test API).

import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import { Director, preparePage } from "./director.mjs";
import { SCRIPTS } from "./scripts.mjs";

const args = Object.fromEntries(
	process.argv
		.slice(2)
		.join(" ")
		.split("--")
		.filter(Boolean)
		.map((s) => {
			const [k, ...v] = s.trim().split(/[ =]/);
			return [k, v.join(" ").trim() || true];
		}),
);
const base = args.base ?? "http://127.0.0.1:47561";
const example = args.example;
const script = SCRIPTS[args.script];
if (!example || !script || !args.out) throw new Error("need --example, --script, --out");
const dsf = Number(args.dsf ?? 2);

/** The example's LVS manifest URL, read from the examples registry. */
function lvsUrlOf(id) {
	const src = readFileSync(new URL("../../src/lib/examples/examples.ts", import.meta.url), "utf8");
	const baseUrl = src.match(/EXAMPLES_BASE_URL = "([^"]+)"/)?.[1];
	const at = src.indexOf(`id: "${id}"`);
	if (at < 0 || !baseUrl) return null;
	const next = src.indexOf("\n\t{", at);
	const m = src.slice(at, next < 0 ? undefined : next).match(/lvsUrl: `\$\{EXAMPLES_BASE_URL\}\/([^`]+)`/);
	return m ? `${baseUrl}/${m[1]}` : null;
}
const lvsUrl = lvsUrlOf(example);

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const logDir = join(dirname(args.out), "logs");
mkdirSync(logDir, { recursive: true });
const logFile = join(logDir, `capture-${example}-${stamp}.log`);
const log = (m) => {
	appendFileSync(logFile, `${m}\n`);
	console.log(m);
};

const browser = await chromium.launch({
	args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
// The page is FOOTER px taller than the frame: the footer bar (credit, repository link) is cropped off.
const FOOTER = 39;
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 + FOOTER }, deviceScaleFactor: dsf });
await ctx.addInitScript(() => {
	// every load starts from the default UI (the scan pass hides the layer panel, which persists)
	localStorage.clear();
	localStorage.setItem("gdsjam_help_modal_seen", "true");
	localStorage.setItem("gdsjam_header_folded", "true");
});
const page = await ctx.newPage();
page.on("pageerror", (e) => log(`pageerror ${e.message}`));

async function open() {
	const t0 = Date.now();
	await page.goto(`${base}/?example=${example}&lvsmode=component`);
	await page.waitForFunction(() => window.__GDSJAM_TEST__, null, { timeout: 60000 });
	await page.evaluate(() => window.__GDSJAM_TEST__.waitForRenderIdle({ timeoutMs: 180000 }));
	await page.waitForSelector("[data-testid='lvs-schematic'] [data-block], [data-testid='lvs-schematic'] [data-comp]", {
		state: "attached",
		timeout: 60000,
	});
	await page.waitForTimeout(800);
	if (script.setup) await script.setup(page);
	await page.evaluate(() => window.__GDSJAM_TEST__.fitToView());
	await preparePage(page);
	await page.waitForTimeout(300);
	log(`open ${example} ${Date.now() - t0} ms`);
}

/** Scan pass: run the script's scan steps and collect fly boxes, then reload for the take. */
async function scan() {
	if (!script.scan) return {};
	await open();
	log(`lvs ${lvsUrl}`);
	const res = await script.scan(page, { example, lvsUrl });
	log(`scan ${JSON.stringify(res).slice(0, 4000)}`);
	return res;
}

const scanned = await scan();
await open();
const d = new Director(page, { out: args.out, log, dsf, crf: Number(args.crf ?? 14) });
await d.init();
log(`home ${JSON.stringify(d.home)}`);
const t0 = Date.now();
await script.run(d, { ...scanned, example });
const res = await d.finish();
log(`done ${JSON.stringify(res)} wall ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${args.out}`);
await browser.close();
