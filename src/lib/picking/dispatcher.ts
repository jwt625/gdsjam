/**
 * Pick dispatcher (DevLog-008-06): the single place that listens to the layout
 * canvas for picking. Consumers (hierarchy selection, LVS cross-probe)
 * subscribe to `PickEvent`s instead of attaching their own canvas listeners.
 *
 * - Click: primary button, pointerup within CLICK_SLOP_PX of pointerdown.
 *   Touch tap: one finger, within TAP_SLOP_PX and TAP_MAX_MS. A second finger
 *   (pinch) cancels. Middle button and Space+drag (pan) are not clicks.
 * - Hover: mouse with no button pressed, one pick per animation frame,
 *   published only when the best chain changes.
 * - Suppressed while a tool owns the pointer (measurement, comment placement,
 *   following as a viewer). Never calls preventDefault or stops propagation.
 */

import type { PickEngine } from "./engine";
import type { PickEvent, PickHit, PickModifiers } from "./types";

export const CLICK_SLOP_PX = 4;
export const TAP_SLOP_PX = 10;
export const TAP_MAX_MS = 500;

export interface PickHost {
	canvas: HTMLCanvasElement;
	/** Current engine (null while no document or renderer is ready). */
	getEngine(): PickEngine | null;
	/** True while another tool owns clicks (measurement, comments, follow lock). */
	isSuppressed(): boolean;
}

export interface SubscribeOptions {
	/** Receive click events (default true). */
	click?: boolean;
	/** Receive hover events (default false). */
	hover?: boolean;
}

type Listener = (event: PickEvent) => void;

interface Down {
	id: number;
	x: number;
	y: number;
	time: number;
	pointerType: string;
}

function chainSignature(hits: readonly PickHit[]): string {
	const leaf = hits[0];
	if (!leaf) return "";
	return `${leaf.rootCellName}|${leaf.path}|${leaf.kind}|${leaf.layerId ?? ""}:${leaf.batchIndex ?? ""}:${leaf.polygonIndex ?? ""}`;
}

function modifiersOf(ev: {
	shiftKey: boolean;
	altKey: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
}): PickModifiers {
	return { shift: ev.shiftKey, alt: ev.altKey, ctrl: ev.ctrlKey, meta: ev.metaKey };
}

function pointerKind(type: string): PickEvent["pointerType"] {
	return type === "touch" ? "touch" : type === "pen" ? "pen" : "mouse";
}

export class PickDispatcher {
	private host: PickHost | null = null;
	private readonly listeners = new Map<Listener, Required<SubscribeOptions>>();
	private down: Down | null = null;
	private readonly activePointers = new Set<number>();
	private spaceHeld = false;
	private hoverPos: { x: number; y: number; ev: PointerEvent } | null = null;
	private hoverRaf = 0;
	private lastHoverSignature = "";
	private lastEvent: PickEvent | null = null;

	/** Attach to a viewer canvas. Returns a detach function. One host at a time. */
	attach(host: PickHost): () => void {
		this.detach();
		this.host = host;
		const canvas = host.canvas;
		canvas.addEventListener("pointerdown", this.onDown);
		canvas.addEventListener("pointerup", this.onUp);
		canvas.addEventListener("pointercancel", this.onCancel);
		canvas.addEventListener("pointermove", this.onMove);
		canvas.addEventListener("pointerleave", this.onLeave);
		window.addEventListener("keydown", this.onKeyDown);
		window.addEventListener("keyup", this.onKeyUp);
		window.addEventListener("blur", this.onBlur);
		return () => {
			if (this.host === host) this.detach();
		};
	}

	detach(): void {
		const host = this.host;
		if (!host) return;
		const canvas = host.canvas;
		canvas.removeEventListener("pointerdown", this.onDown);
		canvas.removeEventListener("pointerup", this.onUp);
		canvas.removeEventListener("pointercancel", this.onCancel);
		canvas.removeEventListener("pointermove", this.onMove);
		canvas.removeEventListener("pointerleave", this.onLeave);
		window.removeEventListener("keydown", this.onKeyDown);
		window.removeEventListener("keyup", this.onKeyUp);
		window.removeEventListener("blur", this.onBlur);
		if (this.hoverRaf) cancelAnimationFrame(this.hoverRaf);
		this.hoverRaf = 0;
		this.host = null;
		this.down = null;
		this.activePointers.clear();
		this.resetHover();
	}

	isAttached(): boolean {
		return this.host !== null;
	}

	/** True while the dispatcher serves this canvas (consumers with their own fallback listeners stand down). */
	isAttachedTo(canvas: HTMLCanvasElement): boolean {
		return this.host?.canvas === canvas;
	}

	/** Subscribe to pick events. Returns an unsubscribe function. */
	subscribe(listener: Listener, options: SubscribeOptions = {}): () => void {
		this.listeners.set(listener, { click: options.click ?? true, hover: options.hover ?? false });
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** Most recent published event (click or hover). */
	getLastEvent(): PickEvent | null {
		return this.lastEvent;
	}

	capability(): PickEvent["capability"] {
		return this.host?.getEngine()?.capability ?? "none";
	}

	/** Programmatic pick at canvas-local CSS px; publishes nothing. */
	pickAt(x: number, y: number): { hits: PickHit[]; candidates: PickHit[][] } {
		const engine = this.host?.getEngine();
		if (!engine) return { hits: [], candidates: [] };
		const candidates = engine.pickAll(x, y);
		return { hits: candidates[0] ?? [], candidates };
	}

	/** Programmatic pick at client coordinates (null outside the canvas). */
	pickClient(
		clientX: number,
		clientY: number,
	): { hits: PickHit[]; candidates: PickHit[][] } | null {
		const canvas = this.host?.canvas;
		if (!canvas) return null;
		const r = canvas.getBoundingClientRect();
		const x = clientX - r.left;
		const y = clientY - r.top;
		if (x < 0 || y < 0 || x > r.width || y > r.height) return null;
		return this.pickAt(x, y);
	}

	/** Forget the last hover; the next hover pick publishes even if unchanged. */
	resetHover(): void {
		const had = this.lastHoverSignature !== "";
		this.lastHoverSignature = "";
		this.hoverPos = null;
		if (had) this.publishHover([], { x: 0, y: 0 }, { x: 0, y: 0 }, "mouse", null);
	}

	// ------------------------------------------------------------ pointer handling

	private local(ev: { clientX: number; clientY: number }): { x: number; y: number } {
		const r = (this.host as PickHost).canvas.getBoundingClientRect();
		return { x: ev.clientX - r.left, y: ev.clientY - r.top };
	}

	private readonly onDown = (ev: PointerEvent): void => {
		this.activePointers.add(ev.pointerId);
		if (this.activePointers.size > 1 || !ev.isPrimary) {
			this.down = null; // second finger: pinch, not a tap
			return;
		}
		if (ev.pointerType === "mouse" && ev.button !== 0) {
			this.down = null;
			return;
		}
		if (this.spaceHeld) {
			this.down = null; // Space+drag pans
			return;
		}
		this.down = {
			id: ev.pointerId,
			x: ev.clientX,
			y: ev.clientY,
			time: performance.now(),
			pointerType: ev.pointerType,
		};
	};

	private readonly onUp = (ev: PointerEvent): void => {
		this.activePointers.delete(ev.pointerId);
		const d = this.down;
		this.down = null;
		if (!d || d.id !== ev.pointerId || !this.host) return;
		const touch = d.pointerType === "touch";
		const slop = touch ? TAP_SLOP_PX : CLICK_SLOP_PX;
		if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > slop) return;
		if (touch && performance.now() - d.time > TAP_MAX_MS) return;
		if (this.host.isSuppressed()) return;
		const engine = this.host.getEngine();
		if (!engine || engine.capability === "none") return;
		const screen = this.local(ev);
		const candidates = engine.pickAll(screen.x, screen.y);
		const event: PickEvent = {
			type: "click",
			pointerType: pointerKind(ev.pointerType),
			hits: candidates[0] ?? [],
			candidates,
			screen,
			world: engine.screenToWorld(screen.x, screen.y),
			modifiers: modifiersOf(ev),
			capability: engine.capability,
		};
		this.publish(event);
	};

	private readonly onCancel = (ev: PointerEvent): void => {
		this.activePointers.delete(ev.pointerId);
		this.down = null;
	};

	private readonly onMove = (ev: PointerEvent): void => {
		if (this.down && this.down.id === ev.pointerId) {
			const slop = this.down.pointerType === "touch" ? TAP_SLOP_PX : CLICK_SLOP_PX;
			if (Math.hypot(ev.clientX - this.down.x, ev.clientY - this.down.y) > slop) this.down = null;
		}
		if (ev.pointerType !== "mouse" || ev.buttons !== 0) return;
		if (!this.hasHoverListeners()) return;
		this.hoverPos = { ...this.local(ev), ev };
		if (!this.hoverRaf) this.hoverRaf = requestAnimationFrame(this.runHover);
	};

	private readonly onLeave = (ev: PointerEvent): void => {
		if (ev.pointerType !== "mouse") this.activePointers.delete(ev.pointerId);
		this.hoverPos = null;
		if (this.lastHoverSignature !== "" && !this.hoverRaf)
			this.hoverRaf = requestAnimationFrame(this.runHover);
	};

	private readonly runHover = (): void => {
		this.hoverRaf = 0;
		const host = this.host;
		if (!host) return;
		const pos = this.hoverPos;
		const engine = host.getEngine();
		const active = pos && engine && engine.capability !== "none" && !host.isSuppressed();
		const hits = active ? (engine as PickEngine).pick(pos.x, pos.y) : [];
		const signature = chainSignature(hits);
		if (signature === this.lastHoverSignature) return;
		this.lastHoverSignature = signature;
		const screen = pos ? { x: pos.x, y: pos.y } : { x: 0, y: 0 };
		const world = engine && pos ? engine.screenToWorld(pos.x, pos.y) : { x: 0, y: 0 };
		this.publishHover(hits, screen, world, "mouse", pos?.ev ?? null);
	};

	private readonly onKeyDown = (ev: KeyboardEvent): void => {
		if (ev.code !== "Space") return;
		const t = ev.target as HTMLElement | null;
		if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
		this.spaceHeld = true;
	};

	private readonly onKeyUp = (ev: KeyboardEvent): void => {
		if (ev.code === "Space") this.spaceHeld = false;
	};

	private readonly onBlur = (): void => {
		this.spaceHeld = false;
		this.down = null;
		this.activePointers.clear();
	};

	private hasHoverListeners(): boolean {
		for (const options of this.listeners.values()) if (options.hover) return true;
		return false;
	}

	private publishHover(
		hits: PickHit[],
		screen: { x: number; y: number },
		world: { x: number; y: number },
		pointerType: PickEvent["pointerType"],
		ev: PointerEvent | null,
	): void {
		this.publish({
			type: "hover",
			pointerType,
			hits,
			candidates: [],
			screen,
			world,
			modifiers: ev ? modifiersOf(ev) : { shift: false, alt: false, ctrl: false, meta: false },
			capability: this.capability(),
		});
	}

	private publish(event: PickEvent): void {
		this.lastEvent = event;
		for (const [listener, options] of [...this.listeners]) {
			if (event.type === "click" ? !options.click : !options.hover) continue;
			try {
				listener(event);
			} catch (error) {
				console.error("[picking] listener failed:", error);
			}
		}
	}
}

/** Shared dispatcher for the viewer canvas (one viewer per page). */
export const pickDispatcher = new PickDispatcher();
