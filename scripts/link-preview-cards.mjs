/**
 * Link preview cards, 1200 x 630 jpg: `public/og/default.jpg` (logo and a demo layout) and one per example
 * (its preview image, logo and name). Needs the Playwright browser, no server.
 *
 *   node --experimental-strip-types scripts/link-preview-cards.mjs [--only <id>] [--force]
 *
 * Existing cards are kept unless --force.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { EXAMPLES } from "../src/lib/examples/examples.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/og");
const DEMO = "docs/images/infinera-pic-layers.png";
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
const force = process.argv.includes("--force");

const data = (file, type) => `data:${type};base64,${readFileSync(path.join(ROOT, file)).toString("base64")}`;
const esc = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const logo = data("public/icon.svg", "image/svg+xml");

const css = `*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;background:#111;color:#fff;
font-family:Inter,"Helvetica Neue",Arial,sans-serif;overflow:hidden}`;

const exampleCard = (e) => `<style>${css}
.pic{height:520px;padding:14px;display:flex}.pic img{width:100%;height:100%;object-fit:contain}
.bar{height:110px;background:#1e1e1e;display:flex;align-items:center;gap:18px;padding:0 30px}
.bar img{width:68px;height:68px}.app{font-size:38px;font-weight:700}
.name{font-size:27px;line-height:1.25;color:#ccc;text-wrap:balance;margin-left:14px;flex:1;text-align:right}</style>
<div class="pic"><img src="${data(`public${e.previewOverviewUrl}`, "image/png")}"></div>
<div class="bar"><img src="${logo}"><div class="app">GDSJam</div><div class="name">${esc(e.name)}</div></div>`;

// the demo layout is the canvas area of the app screenshot
const defaultCard = () => `<style>${css}
body{display:flex}.l{width:560px;display:flex;flex-direction:column;justify-content:center;padding-left:56px}
.l img{width:150px;height:150px;margin-left:-16px}.app{font-size:84px;font-weight:700;margin-top:14px}
.sub{font-size:33px;color:#bbb;margin-top:10px}
.r{width:640px;height:630px;background:url(${data(DEMO, "image/png")}) no-repeat;background-size:1408px 792px;
background-position:-389px -125px;box-shadow:inset 29px 0 #111}</style>
<div class="l"><img src="${logo}"><div class="app">GDSJam</div><div class="sub">Collaborative GDSII Viewer</div></div>
<div class="r"></div>`;

const jobs = [["default", defaultCard], ...EXAMPLES.map((e) => [e.id, () => exampleCard(e)])].filter(
	([id]) => (!only || id === only) && (force || !existsSync(path.join(OUT, `${id}.jpg`))),
);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [id, html] of jobs) {
	await page.setContent(html(), { waitUntil: "load" });
	await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
	await page.screenshot({ path: path.join(OUT, `${id}.jpg`), type: "jpeg", quality: 82 });
}
await browser.close();
console.log(`${jobs.length} cards written to public/og`);
