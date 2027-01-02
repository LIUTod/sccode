/**
 * Schedules from code (`home/store/schedules.ts`): library entries a script or the model reaches through the
 * `sccode` command. Setting one up, or changing one to do more, needs the person's yes (it will run when no one is
 * watching); taking one away, or letting it do less, does not.
 */

import { addSchedule, badEvery, between, changeSchedule, DEFAULT_RUN_BUDGET, lastRuns, LATE_MS, localZone, next, readSchedules, readSettings, removeSchedule, startOf, type Every, type Home, type RunEnd, type Schedule, type ScheduleRun } from '@sccode/home/store';
import type { Decision, Lock } from '@sccode/hands';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import { MODE_NAMES } from './prompt.ts';

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** When it runs, in words. */
export function describeEvery(every: Every): string {
  switch (every.kind) {
    case 'hour':
      return `every hour at :${String(every.minute).padStart(2, '0')}`;
    case 'day':
      return `every day at ${every.at}`;
    case 'week':
      return `every ${DAYS[every.day] ?? '?'} at ${every.at}`;
    case 'once':
      return `once, at ${every.at.replace('T', ' ')}`;
    case 'rule':
      return `by the rule ${every.rule}`;
  }
}

/** What a face shows of a schedule: itself, when it runs in words, and the next time it will. */
export interface ScheduleView extends Schedule {
  readonly when: string;
  /** None while it is set aside, all of them are, or when its rule has run out. */
  readonly next?: string;
  /** Every time it will within `SOON_MS` from now; none when that is never. */
  readonly soon?: readonly string[];
}
/** Two days: a face that shows the day ahead has all of it for a day without asking again. */
const SOON_MS = 48 * 3_600_000;

export function scheduleView(schedule: Schedule, now: Date, held = false): ScheduleView {
  const when = describeEvery(schedule.every);
  if (schedule.paused !== undefined || held) return { ...schedule, when };
  const [zone, start] = [schedule.timeZone ?? localZone(), schedule.every.kind === 'rule' ? startOf(schedule) : new Date(0)];
  const soon = between(schedule.every, now, new Date(now.getTime() + SOON_MS), zone, start);
  const at = soon[0] ?? next(schedule.every, now, zone, start);
  return { ...schedule, when, ...(at === undefined ? {} : { next: at.toISOString() }), ...(soon.length === 0 ? {} : { soon: soon.map((one) => one.toISOString()) }) };
}

const MISSED = `A time missed because the computer or sccode was off is made up for within ${String(LATE_MS / 3_600_000)} hours, the latest one only.`;
/** When its times do not come about, as sccode tells of itself too (`about.ts`); `stays`: whether the service goes on with the window closed, undefined where that is not known. */
export const unrunSaid = (stays: boolean | undefined): string =>
  `With the window closed, schedules run only with 「关闭窗口后继续运行 / Keep running when the window is closed」${stays === undefined ? '' : `, which is ${stays ? 'on' : 'off'} now`}. ${MISSED}`;
/** What the person can be told of one just set up: where in the window it is, and when its times do not come about; with no window, the last alone. */
export const scheduledSaid = (face: 'window' | undefined, stays: boolean | undefined): string => (face === 'window' ? `In the window, 「任务 / Tasks」 (/tasks) has it and how each run went. ${unrunSaid(stays)}` : MISSED);

export interface ScheduleSetup {
  readonly home: Home;
  readonly project: string;
  readonly lock: Lock;
  readonly now: () => Date;
  /** The person's time zone (IANA): a schedule set now keeps it. This computer's by default. */
  readonly timeZone?: string;
  /** Where the person reads the session (`session.ts`). */
  readonly face?: 'window';
  /** Whether the service goes on with the window closed, as that is now. */
  readonly stays?: () => boolean;
}

const recordGate = async (ctx: HandContext, decision: Decision): Promise<void> =>
  ctx.gate({ allow: decision.allow, by: decision.by, ...(decision.rule === undefined ? {} : { rule: decision.rule }), ...(decision.note === undefined ? {} : { note: decision.note }) });

/** A moment in local time, to the minute: `2026-12-17 10:00`. */
const localMinute = (at: Date): string => `${String(at.getFullYear())}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;

/** A moment on the clock of a time zone, with its day of the week: `Thursday 2026-12-17 18:00`. */
const dayAndMinute = (at: Date, timeZone: string): string => {
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(({ type, value }) => [type, value]));
  return `${part['weekday']!} ${part['year']!}-${part['month']!}-${part['day']!} ${part['hour']!}:${part['minute']!}`;
};

/** How a run ended, said to the model. */
const ENDED: Readonly<Record<RunEnd['state'], string>> = { done: 'done', failed: 'failed', stopped: 'stopped', budget: 'its budget ran out', cut: 'cut off', lost: 'cut off' };
/** The last words of a run in the list: enough to see what came of it; `recall` has the whole of its session. */
const SAID = 160;
/** When a schedule last ran, and what came of it as far as that is written down. */
function lastRan({ due, at, session, end }: ScheduleRun): string {
  const how = end === undefined ? '' : `: ${end.capped === true ? 'the daily limit for schedules ended it' : ENDED[end.state]}${end.error === undefined ? '' : `: ${end.error.split('\n')[0]!}`}${end.refused === undefined ? '' : `, ${String(end.refused)} ${end.refused === 1 ? 'thing' : 'things'} refused for want of a yes`}${end.said === undefined || end.error !== undefined ? '' : `; it said: ${end.said.length > SAID ? `${end.said.slice(0, SAID - 1)}…` : end.said}`}`;
  return `last ran ${localMinute(new Date(due ?? at))}${how} (session ${session!})`;
}

/** What it is called, as it ends a part of the sentence the person is asked with; the window reads that sentence back into its parts (`keyed.ts`). */
const called = (name: string | undefined): string => (name === undefined ? '' : `, called ${JSON.stringify(name)}`);
/** The permission its runs have, and what they may spend, in the same sentence. */
const eachRun = (mode: Schedule['mode'], budget: number): string => `each run in ${mode ?? 'auto'} mode, spending at most ${String(budget)} tokens`;
/** A name as it is given, on one line. */
const named = (name: unknown): string | undefined => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : undefined);

/** `every`, as the hands that take one describe it. */
const EVERY = '{"kind":"hour","minute":15} | {"kind":"day","at":"09:00"} | {"kind":"week","day":1,"at":"09:00"} (1 is Monday) | {"kind":"once","at":"2026-12-18T09:00"} | {"kind":"rule","rule":"FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0"}';

export function scheduleHands(setup: ScheduleSetup): Hand[] {
  /** The person paused all of them: a time said beside it would not hold. */
  const pausedAll = (): string => {
    try {
      return readSettings(setup.home).schedules?.paused === undefined ? '' : ' The person has paused all schedules: none runs until they go on.';
    } catch {
      return '';
    }
  };

  /** Why nothing can run by that from now on; undefined when it can. */
  const never = (every: Every, zone: string): string | undefined => {
    const bad = badEvery(every);
    if (bad !== undefined) return `${bad}.`;
    const now = setup.now();
    const minute = new Date(now);
    minute.setSeconds(0, 0);
    if (every.kind === 'once' && next(every, new Date(minute.getTime() - 1), zone) === undefined) return `${every.at.replace('T', ' ')} has passed (it is ${localMinute(now)} here).`;
    return every.kind === 'rule' && next(every, now, zone, now) === undefined ? 'by that rule it never runs from now on.' : undefined;
  };

  const add: Hand = {
    name: 'schedule.add',
    description:
      `Set up a task to run on a schedule in this project, on the clock of the person's time zone (kept with it): every hour, day or week, once, or a calendar rule (RFC 5545: FREQ HOURLY, DAILY, WEEKLY or MONTHLY; INTERVAL, BYDAY, BYMONTHDAY, BYHOUR, BYMINUTE, COUNT, UNTIL). A run more than 12 hours late (sccode was not running) is not made; it is noted as missed. Each run is a new session in 「${MODE_NAMES.ask}」 that no one watches: reading, writing and running commands in the project are done without asking; what needs the person's yes (writing outside it, changing something beyond this computer, what cannot be taken back) is not done, and is recorded. Each run may spend at most budget tokens (${String(DEFAULT_RUN_BUDGET)} by default). Needs the person's yes.`,
    parameters: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'What each run is to do, with everything it needs to know.' },
        every: {
          type: 'object',
          description: EVERY,
        },
        budget: { type: 'number', description: 'Tokens each run may spend.' },
        name: { type: 'string', description: 'What the person sees it called, in a few words; the first sentence of the task when left out.' },
      },
      required: ['task', 'every'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { task?: unknown; every?: unknown; budget?: unknown; name?: unknown };
      if (typeof args.task !== 'string' || args.task.trim() === '') return { ok: false, text: 'Not scheduled: give the task.' };
      if (typeof args.every !== 'object' || args.every === null) return { ok: false, text: 'Not scheduled: say when (every).' };
      const every = args.every as Every;
      const zone = setup.timeZone ?? localZone();
      const bad = never(every, zone);
      if (bad !== undefined) return { ok: false, text: `Not scheduled: ${bad}` };
      const budget = typeof args.budget === 'number' && args.budget > 0 ? Math.floor(args.budget) : DEFAULT_RUN_BUDGET;
      const name = named(args.name) || undefined;
      const when = describeEvery(every);
      const decision = await setup.lock.check({ kind: 'unattended', what: `${when} in ${setup.project}, ${eachRun(undefined, budget)}${called(name)}: ${args.task.trim()}` }, ctx.signal);
      if (ctx.signal.aborted) return { ok: false, text: 'Not scheduled: stopped.' };
      await recordGate(ctx, decision);
      if (!decision.allow) return { ok: false, text: `Not scheduled. ${decision.note ?? 'The lock said no.'}` };
      const schedule = addSchedule(setup.home, { project: setup.project, ...(name === undefined ? {} : { name }), task: args.task.trim(), every, budget, timeZone: zone }, setup.now());
      const first = next(every, setup.now(), zone, new Date(schedule.created));
      return { ok: true, text: `Scheduled ${schedule.id}: ${when} (${zone}), in ${setup.project}, each run spending at most ${String(budget)} tokens.${first === undefined ? '' : ` First run: ${dayAndMinute(first, zone)}.`}${pausedAll()} ${scheduledSaid(setup.face, setup.stays?.())}` };
    },
  };

  const change: Hand = {
    name: 'schedule.change',
    description: 'Change a schedule of this project, by its id: only what is given; the runs it has made stay with it. Needs the person\'s yes, unless it only runs less: paused, a smaller budget.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        task: { type: 'string', description: 'What each run is to do from now on, whole.' },
        every: { type: 'object', description: EVERY },
        budget: { type: 'number', description: 'Tokens each run may spend.' },
        name: { type: 'string', description: 'What the person sees it called.' },
        paused: { type: 'boolean', description: 'true: it does not run until it goes on again.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { id?: unknown; task?: unknown; every?: unknown; budget?: unknown; name?: unknown; paused?: unknown };
      if (typeof args.id !== 'string') return { ok: false, text: 'Give the id.' };
      const had = readSchedules(setup.home).find((entry) => entry.id === args.id);
      if (had === undefined) return { ok: false, text: `There is no schedule ${args.id}.` };
      const not = (why: string): HandResult => ({ ok: false, text: `Not changed: ${why}` });
      // Another project's work is the person's to change, not this session's.
      if (had.project !== setup.project) return not(`${had.id} runs in ${had.project}, not in this project; the person can change it.`);
      const task = typeof args.task === 'string' ? args.task.trim() : undefined;
      const name = named(args.name);
      const every = typeof args.every === 'object' && args.every !== null ? (args.every as Every) : undefined;
      const budget = typeof args.budget === 'number' ? args.budget : undefined;
      const paused = typeof args.paused === 'boolean' ? args.paused : undefined;
      if ([task, name, every, budget, paused].every((one) => one === undefined)) return not('give what is to be different: task, every, budget, name or paused.');
      if (task === '') return not('the task is empty.');
      if (budget !== undefined && !(Number.isInteger(budget) && budget > 0)) return not('the budget is a whole number of tokens above zero.');
      const zone = had.timeZone ?? setup.timeZone ?? localZone();
      const bad = every === undefined ? undefined : never(every, zone);
      if (bad !== undefined) return not(bad);
      const is = { every: every ?? had.every, budget: budget ?? had.budget, task: task ?? had.task };
      const spending = `each run spending at most ${String(is.budget)} tokens`;
      if ((task !== undefined && task !== had.task) || every !== undefined || is.budget > had.budget || (paused === false && had.paused !== undefined)) {
        const decision = await setup.lock.check({ kind: 'unattended', what: `${describeEvery(is.every)} in ${setup.project}, ${eachRun(had.mode, is.budget)}${called((name ?? had.name) || undefined)}: ${is.task} (${had.id}, until now ${had.paused === undefined ? '' : 'paused, '}${describeEvery(had.every)}, at most ${String(had.budget)} tokens${called(had.name)}: ${had.task})` }, ctx.signal);
        if (ctx.signal.aborted) return not('stopped.');
        await recordGate(ctx, decision);
        if (!decision.allow) return { ok: false, text: `Not changed. ${decision.note ?? 'The lock said no.'}` };
      } else await ctx.gate({ allow: true, by: 'rule', rule: 'removes' });
      const now = setup.now();
      const changed = changeSchedule(setup.home, had.id, { ...(task === undefined ? {} : { task }), ...(name === undefined ? {} : { name: name === '' ? null : name }), ...(every === undefined ? {} : { every, timeZone: zone }), ...(budget === undefined ? {} : { budget }), ...(paused === undefined ? {} : { paused }) }, now);
      if (changed === undefined) return { ok: false, text: `There is no schedule ${had.id}.` };
      const { next: at } = scheduleView(changed, now);
      return { ok: true, text: `Changed ${had.id}: ${describeEvery(changed.every)} (${zone}), in ${setup.project}, ${spending}.${changed.paused !== undefined ? ' It is paused: it does not run until it goes on.' : at === undefined ? '' : ` Next run: ${dayAndMinute(new Date(at), zone)}.${pausedAll()}`}` };
    },
  };

  const list: Hand = {
    name: 'schedule.list',
    description: 'The schedules set up in sccode, in every project: when each runs, where, what, and how it last went.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    concurrent: true,
    async run(): Promise<HandResult> {
      const all = readSchedules(setup.home);
      if (all.length === 0) return { ok: true, text: 'No schedules.' };
      // Times that were not run have no session; they are kept with the schedule (`missed`).
      const runs = new Map(lastRuns(setup.home, all.map((entry) => entry.id), true).map((run) => [run.schedule, run]));
      return {
        ok: true,
        text: [
          ...(pausedAll() === '' ? [] : [pausedAll().trim()]),
          ...all.map((entry) => {
            const run = runs.get(entry.id);
            const ran = run !== undefined ? ` · ${lastRan(run)}` : entry.last === undefined || entry.missed?.at === entry.last ? '' : ` · last ran ${localMinute(new Date(entry.last))}`;
            const missed = entry.missed === undefined ? '' : ` · did not run at ${localMinute(new Date(entry.missed.at))}: ${entry.missed.why}`;
            return `${entry.id} · ${describeEvery(entry.every)} · ${entry.project} · ${entry.name === undefined ? '' : `${JSON.stringify(entry.name)}: `}${entry.task}${entry.mode === undefined ? '' : ` · ${entry.mode}`}${entry.paused === undefined ? '' : ' · paused'}${ran}${missed}`;
          }),
        ].join('\n'),
      };
    },
  };

  const remove: Hand = {
    name: 'schedule.remove',
    description: 'Take away a schedule of this project, by its id.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const id = (raw as { id?: unknown }).id;
      if (typeof id !== 'string') return { ok: false, text: 'Give the id.' };
      const found = readSchedules(setup.home).find((entry) => entry.id === id);
      if (found === undefined) return { ok: false, text: `There is no schedule ${id}.` };
      // Another project's work is the person's to take away, not this session's.
      if (found.project !== setup.project) return { ok: false, text: `Not removed: ${id} runs in ${found.project}, not in this project; the person can take it away.` };
      // Less work running unwatched: nothing to ask.
      await ctx.gate({ allow: true, by: 'rule', rule: 'removes' });
      // What it was is said, so it can be set up again: from the conversation, by either of the two.
      return removeSchedule(setup.home, id) ? { ok: true, text: `Removed ${id}: ${describeEvery(found.every)}, each run spending at most ${String(found.budget)} tokens: ${found.task}` } : { ok: false, text: `There is no schedule ${id}.` };
    },
  };

  return [add, change, list, remove];
}
