/**
 * Where the relay and the service are, and how the service is started: from their sources while developing, from the
 * bundles beside the app's archive once packed (`scripts/host.mjs`). The service is this app's own program run as Node
 * (`ELECTRON_RUN_AS_NODE=1`), so nothing else has to be installed.
 */

import { join } from 'node:path';

/**
 * What the system knows the app by: its bundle on macOS, its taskbar buttons and notifications on Windows. It is the id
 * of the app before this one (SC CODE), whose updates only take an app with the same.
 */
export const APP_ID = 'com.scream.desktop';

export interface Started {
  readonly packed: boolean;
  /** The folder of the packed app's files (`process.resourcesPath`). */
  readonly resources: string;
  /** The folder the main process was built into. */
  readonly here: string;
  readonly exe: string;
  /** The AppImage it was opened from (`APPIMAGE`), on Linux. */
  readonly appImage?: string | undefined;
}

export interface Programs {
  readonly relay: string;
  /** The program and its arguments; `--stay` may be added at the end. */
  readonly service: readonly string[];
}

export function programs({ packed, resources, here, exe, appImage }: Started): Programs {
  if (!packed) return { relay: join(here, '..', 'src', 'host', 'index.ts'), service: [exe, join(here, '..', '..', 'service', 'main.ts')] };
  const relay = join(resources, 'service', 'relay.mjs');
  // An AppImage's files are mounted while it runs and gone after; the service outlives the window. So it is an AppImage
  // of its own, whose files stay for as long as it does. Where they are is known only then (`APPDIR`).
  if (appImage !== undefined) return { relay, service: [appImage, '-e', "import(require('node:url').pathToFileURL(process.env.APPDIR + '/resources/service/service.mjs').href)", '--', '--no-sandbox'] };
  return { relay, service: [exe, join(resources, 'service', 'service.mjs')] };
}
