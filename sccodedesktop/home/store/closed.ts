/**
 * What of the home may not be touched, written once: the lock on the agent's hands (`hands/lock/places.ts`), the window's
 * files (`surfaces/desktop/src/main/project.ts`), a copy of the home (`session/housekeeping.ts`) and making the home
 * (`home.ts`) all take it from here. Nothing but names, so that every surface can.
 */

/** The files with keys in them, each with what is in it before there is any: they are there from the beginning (`secret.ts`). */
export const KEY_FILES: Readonly<Record<string, object>> = { 'keys.json': {}, 'mcp.json': { servers: {} }, 'signins.json': { services: {} } };

/**
 * Never read by anything the agent runs: the keys, the outside services' settings, which hold theirs, those of the
 * services signed in to, and the browser's folder, whose cookies are the person signed in.
 */
export const UNREADABLE: readonly string[] = [...Object.keys(KEY_FILES), 'browser'];

/** The one place the agent writes, and the window shows as any folder: its own skills. The rest of the home is a wall. */
export const OWN = 'skills';
