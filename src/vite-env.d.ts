/// <reference types="vite/client" />

interface ImportMetaEnv {
	readonly VITE_DEBUG: string;
	readonly VITE_MAX_POLYGONS_PER_RENDER: string;
	readonly VITE_FPS_UPDATE_INTERVAL: string;
	readonly VITE_SIGNALING_SERVER_URL: string;
	readonly VITE_SIGNALING_SERVER_TOKEN: string;
	readonly VITE_TURN_PASSWORD: string;
	readonly VITE_APP_VERSION?: string;
	readonly VITE_BUILD_SHA?: string;
	readonly VITE_RELEASE_URL?: string;
	// Module-specific debug flags
	readonly VITE_DEBUG_PARSER?: string;
	readonly VITE_DEBUG_RENDERER?: string;
	readonly VITE_DEBUG_LOD?: string;
	readonly VITE_DEBUG_VIEWPORT?: string;
	readonly VITE_DEBUG_COLLABORATION?: string;
	readonly VITE_DEBUG_EDITOR_LAYOUT?: string;
	readonly VITE_DEBUG_CODE_EDITOR?: string;
	readonly VITE_DEBUG_MEASUREMENT?: string;
	/** Experimental main-thread complete-overview prototype. Disabled unless exactly "true". */
	readonly VITE_ENABLE_COMPLETE_OVERVIEW?: string;
	/** Viewer renderer (DevLog-008-02): "webgl" selects the WebGL2 instanced renderer; anything else, Pixi. */
	readonly VITE_RENDERER?: "webgl" | "pixi" | string;
	/** Parser (DevLog-008-01): "legacy" selects the legacy main-thread parser; default is the geometry worker. */
	readonly VITE_PARSER?: "legacy" | string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
