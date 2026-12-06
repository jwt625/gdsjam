/**
 * Application configuration and constants
 * Loaded from environment variables (.env files)
 */

/**
 * Debug mode - enables verbose console logging
 * Controlled by VITE_DEBUG environment variable
 * Default: false (must be explicitly enabled via VITE_DEBUG=true)
 */
export const DEBUG = import.meta.env.VITE_DEBUG === "true";

/**
 * FPS counter update interval in milliseconds
 * Controlled by VITE_FPS_UPDATE_INTERVAL environment variable
 * Default: 500ms
 */
export const FPS_UPDATE_INTERVAL = Number(import.meta.env.VITE_FPS_UPDATE_INTERVAL || 500);

/**
 * Zoom Limits Configuration
 * Limits are defined by scale bar width in micrometers
 * - Max zoom (zoomed in): scale bar shows 1 nm
 * - Min zoom (zoomed out): scale bar shows 1 m
 */
export const MIN_ZOOM_SCALE_BAR_MICROMETERS = 1_000_000; // 1 m = 1,000,000 µm (max zoom out)
export const MAX_ZOOM_SCALE_BAR_MICROMETERS = 0.001; // 1 nm = 0.001 µm (max zoom in)
