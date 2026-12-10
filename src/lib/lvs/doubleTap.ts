/**
 * Double-tap detection from pointer events (DevLog-008-24). Touch and pen double taps open a
 * schematic block's view: with `touch-action: none` and pointer capture, mobile browsers may never
 * fire `dblclick`. Mouse double-clicks keep using `dblclick`.
 */

export interface Tap {
	/** What was tapped (for example the view and item index); taps on different targets never pair. */
	key: string;
	/** Time in ms (`performance.now()` or event time stamp). */
	t: number;
	x: number;
	y: number;
}

export const DOUBLE_TAP_MS = 350;
export const DOUBLE_TAP_PX = 10;

/** True when `next` completes a double tap that started with `prev`. */
export function isDoubleTap(prev: Tap | null, next: Tap): boolean {
	if (!prev || prev.key !== next.key) return false;
	const dt = next.t - prev.t;
	return (
		dt >= 0 && dt <= DOUBLE_TAP_MS && Math.hypot(next.x - prev.x, next.y - prev.y) <= DOUBLE_TAP_PX
	);
}
