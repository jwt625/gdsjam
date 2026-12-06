/**
 * Module-specific debug flags
 * Each module can be enabled/disabled independently via environment variables
 *
 * ALL FLAGS DEFAULT TO FALSE - must be explicitly enabled in .env.local
 *
 * Usage in code:
 *   import { DEBUG_PARSER } from '@/lib/debug';
 *   if (DEBUG_PARSER) console.log('[GDSParser] ...');
 *
 * Enable in .env.local (NOT in .env or committed files):
 *   VITE_DEBUG_PARSER=true
 */

export const DEBUG_PARSER = import.meta.env.VITE_DEBUG_PARSER === "true" || false;
export const DEBUG_COLLABORATION = import.meta.env.VITE_DEBUG_COLLABORATION === "true" || false;
export const DEBUG_MEASUREMENT = import.meta.env.VITE_DEBUG_MEASUREMENT === "true" || false;
