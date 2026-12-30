/** Every area's script, asked in turn before the fake model's own. */

import type { Script } from './kit.ts';

import { script as memory } from './memory.ts';
import { script as growth } from './growth.ts';
import { script as extend } from './extend.ts';
import { script as terminal } from './terminal.ts';
import { script as browser } from './browser.ts';
import { script as settings } from './settings.ts';
import { script as changes } from './changes.ts';
import { script as edit } from './edit.ts';
import { script as folders } from './folders.ts';
import { script as sessions } from './sessions.ts';
import { script as side } from './side.ts';
import { script as talk } from './talk.ts';
import { script as work } from './work.ts';
import { script as crew } from './crew.ts';
import { script as behind } from './behind.ts';
import { script as platform } from './platform.ts';
import { script as load } from './load.ts';
import { script as stage } from './stage.ts';
import { script as goal } from './goal.ts';
import { script as servers } from './servers.ts';
import { script as there } from './there.ts';

export const SCRIPTS: readonly Script[] = [memory, growth, extend, terminal, browser, settings, changes, edit, folders, sessions, side, talk, crew, behind, work, platform, load, stage, goal, servers, there];
