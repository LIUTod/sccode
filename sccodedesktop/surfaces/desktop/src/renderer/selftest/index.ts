/** Each area's part of the self-test, by its name. */

import { walk as first } from './first.ts';
import { walk as frame } from './frame.ts';
import { walk as talk } from './talk.ts';
import { walk as answer } from './answer.ts';
import { walk as asking } from './asking.ts';
import { walk as memory } from './memory.ts';
import { walk as growth } from './growth.ts';
import { walk as extend } from './extend.ts';
import { walk as terminal } from './terminal.ts';
import { walk as browser } from './browser.ts';
import { walk as settings } from './settings.ts';
import { walk as changes } from './changes.ts';
import { walk as members } from './members.ts';
import { walk as turns } from './turns.ts';
import { walk as edit } from './edit.ts';
import { walk as folders } from './folders.ts';
import { walk as finished } from './finished.ts';
import { walk as sessions } from './sessions.ts';
import { walk as choosing } from './choosing.ts';
import { walk as tabs } from './tabs.ts';
import { walk as side } from './side.ts';
import { walk as work } from './work.ts';
import { walk as owncommands } from './owncommands.ts';
import { walk as allowed } from './allowed.ts';
import { walk as schedules } from './schedules.ts';
import { walk as crew } from './crew.ts';
import { walk as importing } from './import.ts';
import { walk as platform } from './platform.ts';
import { walk as panels } from './panels.ts';
import { walk as still } from './still.ts';
import { walk as calls } from './calls.ts';
import { walk as looks } from './looks.ts';
import { walk as pressed } from './pressed.ts';
import { walk as switching } from './switching.ts';
import { walk as least } from './least.ts';
import { walk as heard } from './heard.ts';
import { walk as line } from './line.ts';
import { walk as theme } from './theme.ts';
import { walk as year } from './year.ts';
import { walk as budget } from './budget.ts';
import { walk as pace } from './pace.ts';
import { walk as aligned } from './aligned.ts';
import { walk as spine } from './spine.ts';
import type { AreaWalk } from './kit.ts';

/** `first` and `theme` are walked in a start of their own (`selftest.mjs`), `year`, `pace` and `aligned` only when they are asked for by name. `memory` is walked before everything else: what it shows (a night's tidying, a session gone quiet) goes on by the clock. */
export const AREA_WALKS: Readonly<Record<string, AreaWalk>> = { memory, frame, talk, answer, asking, growth, extend, terminal, browser, settings, import: importing, changes, turns, members, edit, finished, sessions, schedules, choosing, tabs, side, work, owncommands, allowed, crew, platform, panels, still, calls, looks, pressed, switching, folders, spine, least, heard, budget, line, first, theme, year, pace, aligned };
