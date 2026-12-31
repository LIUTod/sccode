/** The areas of the main process, each in its own file. */

import type { MainKit } from './kit.ts';

import { memory } from './memory.ts';
import { growth } from './growth.ts';
import { extend } from './extend.ts';
import { terminal } from './terminal.ts';
import { browser } from './browser.ts';
import { settings } from './settings.ts';
import { changes } from './changes.ts';
import { sessions } from './sessions.ts';
import { servers } from './servers.ts';
import { side } from './side.ts';
import { work } from './work.ts';
import { platform } from './platform.ts';

export function areas(kit: MainKit): void {
  for (const area of [memory, growth, extend, terminal, browser, settings, changes, sessions, servers, side, work, platform]) area(kit);
}
