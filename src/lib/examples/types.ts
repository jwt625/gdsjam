/**
 * Example GDS file types and interfaces
 */

export type ExampleCategory = "photonics" | "digital" | "mixed" | "demo";
export type ExampleSource = "gdsfactory" | "tinytapeout" | "symbioticeda" | "other";

/**
 * Configuration for an example GDS file
 */
export interface Example {
	/** Unique identifier for the example */
	id: string;
	/** Display name */
	name: string;
	/** Short description */
	description: string;
	/** Category for filtering/grouping */
	category: ExampleCategory;
	/** Source project */
	source: ExampleSource;
	/** Attribution text */
	attribution: string;
	/** Full credit and provenance, shown behind the card's info icon (attribution stays short) */
	details?: string;
	/** URL to the source repository or file */
	sourceUrl: string;
	/** License info */
	license: string;
	/** URL to the GDS file (Hugging Face preferred) */
	url: string;
	/** File size in MB */
	fileSizeMB: number;
	/** Whether the file is gzip compressed */
	isCompressed: boolean;
	/**
	 * Directory path in the example tree, "/"-separated, no leading or trailing slash
	 * (for example "photonics/gdsfactory"). Examples without it are listed at the root.
	 */
	folder?: string;
	/** URL to the layout-vs-schematic manifest (`<name>.lvs.json`) for this layout, if any */
	lvsUrl?: string;
	/**
	 * URL to a KLayout layer properties file (`.lyp`) applied when this example opens:
	 * display names, colors, fill patterns and default-hidden layers.
	 */
	lypUrl?: string;
	/** URL to pre-generated overview preview image */
	previewOverviewUrl?: string;
	/** URL to pre-generated detail preview image */
	previewDetailUrl?: string;
	/** Embedded base64 preview (for small thumbnails) */
	previewBase64?: string;
}

/**
 * Confidence scorecard of a reconstructed layout (photonics-atlas rubric, linked by `rubric_url`): seven aspects
 * scored 1-5 with a one-line note each, overall = mean. Shown in the LVS "i" popover.
 */
export interface ExampleScorecard {
	rubric: number;
	rubric_url: string;
	/** Date of scoring, YYYY-MM-DD */
	date: string;
	/** Number of layout file sets published so far (1 = first publication); shown as `v<N>` */
	version: number;
	/** Date (YYYY-MM-DD) of the latest published layout file set */
	version_date: string;
	/** Last date (YYYY-MM-DD) Wentao Jiang checked the layout by hand against the paper; absent = agent audits only */
	reviewed?: string;
	/** Model that did the reconstruction, e.g. "Claude Opus 5.6" */
	built_by: string;
	overall: number;
	items: { key: string; label: string; score: number; note: string }[];
}

/**
 * State for tracking example loading
 */
export interface ExampleLoadingState {
	isLoading: boolean;
	progress: number;
	message: string;
	exampleId: string | null;
}
