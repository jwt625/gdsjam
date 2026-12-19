// Deterministic frame capture of the real gdsjam app (DevLog-009-00).
// A script schedules cursor and camera tweens and real pointer actions; `wait` renders frames.
// Layout camera: test API setWorldViewport per frame. App fly: patched to record its target only.

import { spawn } from "node:child_process";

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

	get t() {
		return this.f / this.fps;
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

	glide(to, dur) {
		const from = { ...this.cursor };
		this.cursorTween = { from, to, f0: this.f, n: Math.max(1, Math.round(dur * this.fps)) };
	}

	camTo(target, dur, rho) {
		const path = zoomPath(this.cam, target, rho);
		this.camTween = { path, f0: this.f, n: Math.max(1, Math.round(dur * this.fps)) };
	}

	async glideTo(to, dur, hold = 0) {
		// a short hold before a click is folded into the glide: the cursor is still arriving when it clicks
		if (hold > 0 && hold < 0.3) {
			dur += hold;
			hold = 0;
		}
		this.glide(to, dur);
		await this.wait(dur);
		if (hold > 0) await this.wait(hold);
	}

	async click() {
		await this.page.mouse.click(this.cursor.x, this.cursor.y);
		this.log?.(`t=${this.t.toFixed(2)} click ${this.cursor.x.toFixed(0)},${this.cursor.y.toFixed(0)}`);
	}

	async dblclick() {
		await this.page.mouse.dblclick(this.cursor.x, this.cursor.y);
		this.log?.(`t=${this.t.toFixed(2)} dblclick ${this.cursor.x.toFixed(0)},${this.cursor.y.toFixed(0)}`);
	}

	async key(k) {
		await this.page.keyboard.press(k);
		this.log?.(`t=${this.t.toFixed(2)} key ${k}`);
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
		if (vp) this.camTo(vp, dur, rho);
		else this.log?.(`t=${this.t.toFixed(2)} no fly target`);
		return vp;
	}

	async dblclickFly(dur = 1.0, rho) {
		return this.clickFly(dur, rho, true);
	}

	/**
	 * Render `sec` of frames. The cursor never parks (owner, 2026-12-19): with no glide running, it traces a figure-eight
	 * around its spot and is back on the spot when the wait ends, so the next click lands where it was aimed.
	 */
	async wait(sec) {
		const end = this.f + Math.round(sec * this.fps);
		// a glide that would end a few frames before the wait does is stretched to fill it (no idle tail)
		const tw = this.cursorTween;
		if (tw && tw.f0 === this.f && tw.f0 + tw.n < end && end - (tw.f0 + tw.n) < 6) tw.n = end - tw.f0;
		while (this.f < end) {
			const left = end - this.f;
			if (!this.cursorTween && !this.orbit && left >= 4) {
				this.orbits = (this.orbits ?? 0) + 1;
				const R = Math.min(26, 6 + (10 * left) / this.fps + (left >= 6 ? 4 : 0));
				this.orbit = { at: { ...this.cursor }, f0: this.f, n: left, R, flip: this.orbits % 2 ? 1 : -1 };
			}
			await this.frame();
		}
		if (this.orbit) {
			this.cursor = { ...this.orbit.at };
			this.orbit = null;
		}
	}

	/** Render frames until the clip is exactly `sec` long (loop length); throws if already past it. */
	async padTo(sec) {
		const n = Math.round(sec * this.fps);
		if (this.f > n) throw new Error(`script ran ${this.f} frames, loop is ${n}`);
		this.log?.(`pad ${n - this.f} frames to ${sec} s`);
		while (this.f < n) {
			if (this.cursorTween) await this.frame();
			else await this.wait((n - this.f) / this.fps);
		}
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
		} else if (this.orbit) {
			// figure-eight through the spot (x: one period, y: two), eased so it leaves and returns smoothly
			const { at, f0, n, R, flip } = this.orbit;
			const u = ease.sine((this.f - f0 + 1) / n);
			this.cursor = {
				x: at.x + flip * R * Math.sin(2 * Math.PI * u),
				y: at.y + 0.55 * R * Math.sin(4 * Math.PI * u),
			};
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
		const buf = await this.page.screenshot({ type: "jpeg", quality: 92, clip: this.clip });
		if (!this.ff.stdin.write(buf)) await new Promise((r) => this.ff.stdin.once("drain", r));
		this.timings.push(Date.now() - a);
		this.f++;
	}

	async finish() {
		this.ff.stdin.end();
		await this.done;
		const ms = this.timings.reduce((s, x) => s + x, 0);
		return { frames: this.f, seconds: this.f / this.fps, msPerFrame: ms / Math.max(1, this.f) };
	}
}
