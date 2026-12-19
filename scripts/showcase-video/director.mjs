// Deterministic frame capture of the real gdsjam app (DevLog-009-00).
// A script schedules cursor and camera tweens and real pointer actions; `wait` renders frames.
// Layout camera: test API setWorldViewport per frame. App fly: patched to record its target only.

import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const EPS = 1e-9;

export const ease = {
	sine: (t) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t))),
};

/** Smooth zoom-and-pan path between two viewports (van Wijk and Nuij, as d3.interpolateZoom). */
export function zoomPath(v0, v1, rho = 1.3) {
	const aspect = (v0.maxX - v0.minX) / (v0.maxY - v0.minY);
	const p0 = [(v0.minX + v0.maxX) / 2, (v0.minY + v0.maxY) / 2, v0.maxX - v0.minX];
	const p1 = [(v1.minX + v1.maxX) / 2, (v1.minY + v1.maxY) / 2, v1.maxX - v1.minX];
	const [ux0, uy0, w0] = p0;
	const [ux1, uy1, w1] = p1;
	const dx = ux1 - ux0;
	const dy = uy1 - uy0;
	const d2 = dx * dx + dy * dy;
	const rho2 = rho * rho;
	const rho4 = rho2 * rho2;
	let at;
	if (d2 < 1e-12 * w0 * w0) {
		const S = Math.log(w1 / w0) / rho;
		at = (t) => [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(rho * t * S)];
	} else {
		const d1 = Math.sqrt(d2);
		const b0 = (w1 * w1 - w0 * w0 + rho4 * d2) / (2 * w0 * rho2 * d1);
		const b1 = (w1 * w1 - w0 * w0 - rho4 * d2) / (2 * w1 * rho2 * d1);
		const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
		const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
		const S = (r1 - r0) / rho;
		at = (t) => {
			const s = t * S;
			const c = Math.cosh(r0);
			const u = (w0 / (rho2 * d1)) * (c * Math.tanh(rho * s + r0) - Math.sinh(r0));
			return [ux0 + u * dx, uy0 + u * dy, (w0 * c) / Math.cosh(rho * s + r0)];
		};
	}
	return (t) => {
		if (t >= 1) return { ...v1 };
		const [cx, cy, w] = at(t);
		const h = w / aspect;
		return { minX: cx - w / 2, maxX: cx + w / 2, minY: cy - h / 2, maxY: cy + h / 2 };
	};
}

/** Viewport the renderer's flyTo would land on for `box` (WebGLRenderer.flyTo, padding 0.15). */
export function flyViewport(box, aspect, padding = 0.15) {
	const w = Math.max(box.maxX - box.minX, EPS);
	const h = Math.max(box.maxY - box.minY, EPS);
	const W = Math.max(w, h * aspect) / (1 - 2 * padding);
	const H = W / aspect;
	const cx = (box.minX + box.maxX) / 2;
	const cy = (box.minY + box.maxY) / 2;
	return { minX: cx - W / 2, maxX: cx + W / 2, minY: cy - H / 2, maxY: cy + H / 2 };
}

const CURSOR_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" width="26" height="38" viewBox="0 0 13 19"><path d="M0.5 0.5 L0.5 15.5 L4.3 11.9 L6.8 17.8 L9.2 16.8 L6.8 11.0 L12 11.0 Z" fill="#fff" stroke="#000" stroke-width="1" stroke-linejoin="round"/></svg>';

/** Page-side setup: fly patch, FPS readout off, cursor element. */
export async function preparePage(page) {
	await page.evaluate(async (svg) => {
		const probe = await import("/src/lib/lvs/rendererProbe.ts");
		probe.C3LayoutProbe.prototype.flyToBox = function (box) {
			window.__videoFly = { ...box };
		};
		const overlay = await import("/src/lib/overlays2d/OverlayLayer.ts");
		const draw = overlay.OverlayLayer.prototype.draw;
		overlay.OverlayLayer.prototype.draw = function () {
			this.showFps = false;
			return draw.call(this);
		};
		const c = document.createElement("div");
		c.id = "__video_cursor";
		c.innerHTML = svg;
		Object.assign(c.style, {
			position: "fixed",
			left: "0px",
			top: "0px",
			zIndex: "2147483647",
			pointerEvents: "none",
			transform: "translate(-2px,-2px)",
		});
		document.body.appendChild(c);
	}, CURSOR_SVG);
}

export class Director {
	constructor(page, { fps = 30, out, log, dsf = 2, width = 1920, height = 1080, crf = 14 }) {
		this.page = page;
		this.fps = fps;
		this.log = log;
		this.f = 0;
		this.cursor = { x: width * 0.78, y: height * 0.55 };
		this.cursorTween = null;
		this.camTween = null;
		this.owed = 0; // idle frames not yet rendered (see wait)
		this.out = out;
		this.trace = []; // drawn cursor position per frame, written next to the clip (motion checks)
		this.lastV = { x: 0.6, y: 0.8 }; // last cursor motion direction (settle direction)
		this.cam = null;
		this.lastCam = "";
		this.lastPtr = "";
		this.timings = [];
		this.ff = spawn(
			"ffmpeg",
			[
				"-hide_banner",
				"-loglevel",
				"error",
				"-y",
				"-f",
				"image2pipe",
				"-framerate",
				String(fps),
				"-c:v",
				"mjpeg",
				"-i",
				"-",
				"-vf",
				`scale=${width}:${height}:flags=area:in_range=pc:out_range=tv,format=yuv420p`,
				"-pix_fmt",
				"yuv420p",
				"-color_range",
				"tv",
				"-c:v",
				"libx264",
				"-preset",
				"slow",
				"-crf",
				String(crf),
				"-r",
				String(fps),
				"-movflags",
				"+faststart",
				out,
			],
			{ stdio: ["pipe", "inherit", "inherit"] },
		);
		this.done = new Promise((res, rej) => {
			this.ff.on("exit", (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exit ${code}`))));
		});
		this.dsf = dsf;
		this.clip = { x: 0, y: 0, width, height };
	}

	/** Script time (s), including frames owed but not yet rendered (see wait). */
	get t() {
		return (this.f + this.owed) / this.fps;
	}

	async viewport() {
		return this.page.evaluate(() => window.__GDSJAM_TEST__.getWorldViewport());
	}

	async init() {
		await this.resync();
		this.home = { ...this.cam };
	}

	/** Re-read the camera after the layout canvas changed size (layer panel hidden). */
	async resync() {
		await this.flush();
		await this.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
		this.cam = await this.viewport();
		this.aspect = (this.cam.maxX - this.cam.minX) / (this.cam.maxY - this.cam.minY);
		this.lastCam = JSON.stringify(this.cam);
	}

	/** Centre of the first element matching `selector` (CSS px). */
	async el(selector, fx = 0.5, fy = 0.5) {
		const box = await this.page.locator(selector).first().boundingBox();
		if (!box) throw new Error(`no element ${selector}`);
		return { x: box.x + box.width * fx, y: box.y + box.height * fy };
	}

	/** Screen point of a world point in the current camera (layout canvas). */
	async world(wx, wy) {
		const r = await this.page.locator("canvas.viewer-canvas").boundingBox();
		const v = this.cam;
		return {
			x: r.x + ((wx - v.minX) / (v.maxX - v.minX)) * r.width,
			y: r.y + ((v.maxY - wy) / (v.maxY - v.minY)) * r.height,
		};
	}

	/**
	 * Cursor glide. Idle frames owed since the last action are folded in: the glide starts right after that action and
	 * takes the idle time too, so the cursor drifts on to its next target instead of parking (owner, 2026-12-19).
	 */
	glide(to, dur) {
		const from = { ...this.cursor };
		this.cursorTween = { from, to, f0: this.f, n: Math.max(1, this.owed + Math.round(dur * this.fps)) };
	}

	/** Camera move; owed frames are rendered first, so the move starts at the current script time. */
	async camTo(target, dur, rho) {
		await this.flush();
		const path = zoomPath(this.cam, target, rho);
		this.camTween = { path, f0: this.f, n: Math.max(1, Math.round(dur * this.fps)) };
	}

	/** Glide and wait; a hold before the next action is folded into the glide (the cursor arrives as it clicks). */
	async glideTo(to, dur, hold = 0) {
		this.glide(to, dur + hold);
		await this.wait(dur + hold);
	}

	/** After a real input event, let the app settle (view changes, transitions) before the script reads the DOM. */
	async settle() {
		await this.page.waitForTimeout(250);
	}

	async click() {
		await this.flush();
		await this.page.mouse.click(this.cursor.x, this.cursor.y);
		this.log?.(`t=${this.t.toFixed(2)} click ${this.cursor.x.toFixed(0)},${this.cursor.y.toFixed(0)}`);
		await this.settle();
	}

	async dblclick() {
		await this.flush();
		await this.page.mouse.dblclick(this.cursor.x, this.cursor.y);
		this.log?.(`t=${this.t.toFixed(2)} dblclick ${this.cursor.x.toFixed(0)},${this.cursor.y.toFixed(0)}`);
		await this.settle();
	}

	async key(k) {
		await this.flush();
		await this.page.keyboard.press(k);
		this.log?.(`t=${this.t.toFixed(2)} key ${k}`);
		await this.settle();
	}

	/** The fly target the app asked for since the last call (viewport), or null. */
	async takeFly() {
		const box = await this.page.evaluate(() => {
			const b = window.__videoFly ?? null;
			window.__videoFly = null;
			return b;
		});
		return box ? flyViewport(box, this.aspect) : null;
	}

	/** Click (or double-click) and fly the camera to whatever the app asked for. */
	async clickFly(dur = 1.0, rho, dbl = false) {
		await this.page.evaluate(() => {
			window.__videoFly = null;
		});
		if (dbl) await this.dblclick();
		else await this.click();
		await this.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
		const vp = await this.takeFly();
		if (vp) await this.camTo(vp, dur, rho);
		else this.log?.(`t=${this.t.toFixed(2)} no fly target`);
		return vp;
	}

	async dblclickFly(dur = 1.0, rho) {
		return this.clickFly(dur, rho, true);
	}

	/**
	 * Advance `sec`. Frames render while a cursor glide runs; frames with an idle cursor are owed, not rendered yet: the
	 * next glide takes them over (it starts now and ends where it was going to end), and any other action renders them
	 * first with a slow lean (flush). The cursor never parks and never jitters (owner, 2026-12-19).
	 */
	async wait(sec) {
		this.owed += Math.round(sec * this.fps);
		while (this.owed > 0 && this.cursorTween) {
			this.owed--;
			await this.frame();
		}
	}

	/**
	 * Render the owed frames. With no glide to take them, an idle of 8 frames or more gets one slow settle: the cursor
	 * carries on a little in the direction it last moved and comes back (sin^2 bump, at most 6 px), like a hand
	 * settling; shorter idles rest. No oscillation (owner, 2026-12-19: no shaking).
	 */
	async flush() {
		const m = this.owed;
		if (!m) return;
		this.owed = 0;
		if (!this.cursorTween && m >= 8) {
			const n = Math.hypot(this.lastV.x, this.lastV.y) || 1;
			const dir = { x: this.lastV.x / n, y: this.lastV.y / n };
			this.lean = { at: { ...this.cursor }, f0: this.f, n: m, A: Math.min(6, 1.5 + (3 * m) / this.fps), dir };
		}
		for (let i = 0; i < m; i++) await this.frame();
		if (this.lean) {
			this.cursor = { ...this.lean.at };
			this.lean = null;
		}
	}

	/** Render frames until the clip is exactly `sec` long (loop length); throws if already past it. */
	async padTo(sec) {
		const n = Math.round(sec * this.fps);
		const at = this.f + this.owed;
		if (at > n) throw new Error(`script ran ${at} frames, loop is ${n}`);
		this.log?.(`pad ${n - at} frames to ${sec} s`);
		await this.wait((n - at) / this.fps);
		await this.flush();
	}

	async frame() {
		const a = Date.now();
		if (this.camTween) {
			const k = (this.f - this.camTween.f0 + 1) / this.camTween.n;
			this.cam = this.camTween.path(ease.sine(k));
			if (k >= 1) this.camTween = null;
		}
		const key = JSON.stringify(this.cam);
		let camMoved = false;
		if (key !== this.lastCam) {
			await this.page.evaluate((b) => window.__GDSJAM_TEST__.setWorldViewport(b), this.cam);
			this.lastCam = key;
			camMoved = true;
		}
		if (this.cursorTween) {
			const { from, to, f0, n } = this.cursorTween;
			const k = ease.sine((this.f - f0 + 1) / n);
			this.cursor = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
			if (this.f - f0 + 1 >= n) this.cursorTween = null;
		} else if (this.lean) {
			const { at, f0, n, A, dir } = this.lean;
			const b = A * Math.sin((Math.PI * (this.f - f0 + 1)) / (n + 1)) ** 2;
			this.cursor = { x: at.x + dir.x * b, y: at.y + dir.y * b };
		}
		const ptr = `${this.cursor.x.toFixed(2)},${this.cursor.y.toFixed(2)}`;
		if (ptr !== this.lastPtr || camMoved) {
			// layout hover picks only on pointer moves: re-send the pointer while the camera moves
			// (a 0.01 px nudge, so the browser sees a move)
			this.nudge = camMoved && ptr === this.lastPtr ? !this.nudge : false;
			await this.page.mouse.move(this.cursor.x + (this.nudge ? 0.01 : 0), this.cursor.y);
			this.lastPtr = ptr;
		}
		await this.page.evaluate(
			({ x, y }) =>
				new Promise((r) => {
					const c = document.getElementById("__video_cursor");
					if (c) {
						c.style.left = `${x}px`;
						c.style.top = `${y}px`;
					}
					requestAnimationFrame(() => requestAnimationFrame(() => r()));
				}),
			this.cursor,
		);
		const prev = this.trace.at(-1);
		if (prev && !this.lean) {
			const v = { x: this.cursor.x - prev[0], y: this.cursor.y - prev[1] };
			if (Math.hypot(v.x, v.y) > 0.3) this.lastV = v;
		}
		this.trace.push([+this.cursor.x.toFixed(2), +this.cursor.y.toFixed(2)]);
		const buf = await this.page.screenshot({ type: "jpeg", quality: 92, clip: this.clip });
		if (!this.ff.stdin.write(buf)) await new Promise((r) => this.ff.stdin.once("drain", r));
		this.timings.push(Date.now() - a);
		this.f++;
	}

	async finish() {
		await this.flush();
		writeFileSync(this.out.replace(/\.mp4$/, ".cursor.json"), JSON.stringify(this.trace));
		this.ff.stdin.end();
		await this.done;
		const ms = this.timings.reduce((s, x) => s + x, 0);
		return { frames: this.f, seconds: this.f / this.fps, msPerFrame: ms / Math.max(1, this.f) };
	}
}
