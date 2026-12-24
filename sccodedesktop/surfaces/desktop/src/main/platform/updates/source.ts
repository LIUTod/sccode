/**
 * Where updates come from. Both are filled in once, by the person who releases: until then the app
 * looks for nothing, and says nothing about updates.
 */

/** The repository whose releases hold them, as `owner/name`. */
export const REPOSITORY: string = 'LIUTod/sccode';

/** The public half of the key releases are signed with, as `node scripts/release.mjs --make-key <file>` prints it. */
export const PUBLIC_KEY: string = 'MCowBQYDK2VwAyEAEEM42SkjljRgcDwHcE8JQdmP25uHT8f2N2yp4QXQSDI=';

/** Whether previews are released: until then there is nothing to choose, and everyone is on the stable ones. */
export const PREVIEWS: boolean = false;

/** A stable release is the newest one marked so; previews say theirs in a release of their own, always at `preview`. */
export const manifestAddress = (channel: 'stable' | 'preview', repository = REPOSITORY): string => (channel === 'stable' ? `https://github.com/${repository}/releases/latest/download/latest.json` : `https://github.com/${repository}/releases/download/preview/latest.json`);
export const fileAddress = (version: string, name: string, repository = REPOSITORY): string => `https://github.com/${repository}/releases/download/v${version}/${name}`;
export const pageAddress = (version: string, repository = REPOSITORY): string => `https://github.com/${repository}/releases/tag/v${version}`;
