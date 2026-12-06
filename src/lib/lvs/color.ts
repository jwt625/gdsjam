/** Color helpers shared by the LVS components. */

export const SCHEMATIC_NEUTRAL = "#c3c8cf";
/** Fraction of the category color in the muted (unselected) schematic color. */
export const SCHEMATIC_TINT = 0.3;

function rgb(hex: string): [number, number, number] {
	const h =
		hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex.slice(0, 7);
	const n = Number.parseInt(h.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Blend of `tint` of the color with the neutral schematic color. */
export function mutedColor(
	hex: string,
	tint = SCHEMATIC_TINT,
	neutral = SCHEMATIC_NEUTRAL,
): string {
	const a = rgb(hex);
	const b = rgb(neutral);
	return `#${a
		.map((v, i) =>
			Math.round(v * tint + (b[i] as number) * (1 - tint))
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}

export function withAlpha(hex: string, alpha: number): string {
	const [r, g, b] = rgb(hex);
	return `rgba(${r},${g},${b},${alpha})`;
}
