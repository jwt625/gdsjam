/**
 * Highlight compositor (DevLog-008-06).
 *
 * The renderer's `setHighlight` replaces every highlight set, so two features
 * calling it directly (picking selection, hover, the LVS view) would erase each
 * other. Each feature owns named sets here; the compositor merges them in
 * owner order and pushes one `setHighlight` and one `setSpotlight` call.
 * Box mode (no renderer highlight) draws the merged sets on the picking overlay.
 */

export interface HighlightRequest {
	/** C1 occurrence paths. */
	paths: string[];
	/** Root cell the paths are relative to (default: the first render-scope root). */
	rootCellName?: string;
	/** CSS hex color. */
	color: string;
	fillAlpha?: number;
	outlineWidthPx?: number;
}

export interface HighlightOwnerOptions {
	/** Ask for spotlight (dim everything outside the highlighted occurrences). */
	spotlight?: boolean;
	/** Draw order: higher draws later (on top). Defaults: hover 10, lvs 20, selection 30, other 50. */
	order?: number;
}

export interface HighlightTarget {
	setHighlight?(
		sets: {
			paths: string[];
			style: { color: string; fillAlpha?: number; outlineWidthPx?: number };
			rootCellName?: string;
		}[],
	): unknown;
	setSpotlight?(enabled: boolean): void;
}

interface Owner {
	sets: HighlightRequest[];
	spotlight: boolean;
	order: number;
}

const DEFAULT_ORDER: Record<string, number> = { hover: 10, lvs: 20, selection: 30 };

export class HighlightCompositor {
	private readonly owners = new Map<string, Owner>();
	private target: HighlightTarget | null = null;
	private readonly listeners = new Set<() => void>();

	/** Renderer that receives the merged sets (null in box mode or without a viewer). */
	attach(target: HighlightTarget | null): void {
		if (this.target && this.target !== target) {
			this.target.setHighlight?.([]);
			this.target.setSpotlight?.(false);
		}
		this.target = target;
		this.push();
	}

	/** True when merged sets go to this renderer (callers with a direct fallback skip it). */
	isAttachedTo(target: unknown): boolean {
		return this.target !== null && this.target === target;
	}

	/** Replace an owner's sets; null or [] removes them. */
	set(owner: string, sets: HighlightRequest[] | null, options: HighlightOwnerOptions = {}): void {
		if (!sets || sets.length === 0) {
			if (!this.owners.delete(owner)) return;
		} else {
			this.owners.set(owner, {
				sets,
				spotlight: options.spotlight ?? false,
				order: options.order ?? DEFAULT_ORDER[owner] ?? 50,
			});
		}
		this.push();
	}

	/** Merged sets, draw order (lowest order first). */
	merged(): HighlightRequest[] {
		return [...this.owners.values()]
			.sort((a, b) => a.order - b.order)
			.flatMap((owner) => owner.sets.filter((s) => s.paths.length > 0));
	}

	spotlight(): boolean {
		for (const owner of this.owners.values()) if (owner.spotlight) return true;
		return false;
	}

	/** Called after every change (the overlay redraws box highlights). */
	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	clearAll(): void {
		this.owners.clear();
		this.push();
	}

	private push(): void {
		const merged = this.merged();
		if (this.target?.setHighlight) {
			this.target.setHighlight(
				merged.map((s) => {
					const set: {
						paths: string[];
						style: { color: string; fillAlpha?: number; outlineWidthPx?: number };
						rootCellName?: string;
					} = {
						paths: s.paths,
						style: { color: s.color, fillAlpha: s.fillAlpha, outlineWidthPx: s.outlineWidthPx },
					};
					if (s.rootCellName !== undefined) set.rootCellName = s.rootCellName;
					return set;
				}),
			);
			this.target.setSpotlight?.(this.spotlight() && merged.length > 0);
		}
		for (const listener of [...this.listeners]) listener();
	}
}

/** Shared instance for the viewer (picking selection, hover, LVS). */
export const highlightCompositor = new HighlightCompositor();
