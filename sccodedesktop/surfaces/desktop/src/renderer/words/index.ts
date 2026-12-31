/** The English of each area's own phrases (`i18n.ts` has the rest). One file an area, so areas do not cross. */

import { words as benchbar } from './benchbar.ts';
import { words as calls } from './calls.ts';
import { words as memory } from './memory.ts';
import { words as gauges } from './gauges.ts';
import { words as growth } from './growth.ts';
import { words as evolve } from './evolve.ts';
import { words as extend } from './extend.ts';
import { words as terminal } from './terminal.ts';
import { words as browser } from './browser.ts';
import { words as settings } from './settings.ts';
import { words as sentence } from './sentence.ts';
import { words as models } from './models.ts';
import { words as looks } from './looks.ts';
import { words as tasks } from './tasks.ts';
import { words as changes } from './changes.ts';
import { words as edit } from './edit.ts';
import { words as copies } from './copies.ts';
import { words as folders } from './folders.ts';
import { words as frame } from './frame.ts';
import { words as servers } from './servers.ts';
import { words as sessions } from './sessions.ts';
import { words as side } from './side.ts';
import { words as spine } from './spine.ts';
import { words as goal } from './goal.ts';
import { words as talk } from './talk.ts';
import { words as work } from './work.ts';
import { words as notices } from './notices.ts';
import { words as importing } from './import.ts';
import { words as plan } from './plan.ts';
import { words as platform } from './platform.ts';
import { words as usage } from './usage.ts';
import { words as welcome } from './welcome.ts';
import { words as tools } from './tools.ts';

export const AREA_WORDS: Readonly<Record<string, string>> = { ...benchbar, ...calls, ...memory, ...gauges, ...growth, ...evolve, ...extend, ...terminal, ...browser, ...settings, ...sentence, ...models, ...tasks, ...looks, ...changes, ...edit, ...copies, ...folders, ...servers, ...sessions, ...side, ...spine, ...goal, ...talk, ...work, ...notices, ...plan, ...platform, ...usage, ...welcome, ...importing, ...tools, ...frame };
