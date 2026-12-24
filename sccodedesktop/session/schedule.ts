/**
 * Schedules from code (`home/store/schedules.ts`): library entries a script or the model reaches through the
 * `sccode` command. Setting one up needs the person's yes (it will run when no one is watching); taking one away
 * does not.
 */

import { addSchedule, badEvery, DEFAULT_RUN_BUDGET, localZone, next, readSchedules, readSettings, removeSchedule, startOf, type Every, type Home, type Schedule } from '@sccode/home/store';
import type { Decision, Lock } from '@sccode/hands';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';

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
}

const NAME = 60;
/** What a schedule is called: the person's name for it, or its task's first line, cut short. */
export function nameOf(schedule: Pick<Schedule, 'name' | 'task'>): string {
  const name = schedule.name ?? schedule.task.trim().split('\n')[0]!.trim();
  return name.length > NAME ? `${name.slice(0, NAME - 1)}…` : name;
}

export function scheduleView(schedule: Schedule, now: Date, held = false): ScheduleView {
  const at = schedule.paused === undefined && !held ? next(schedule.every, now, schedule.timeZone ?? localZone(), schedule.every.kind === 'rule' ? startOf(schedule) : new Date(0)) : undefined;
  return { ...schedule, when: describeEvery(schedule.every), ...(at === undefined ? {} : { next: at.toISOString() }) };
}

export interface ScheduleSetup {
  readonly home: Home;
  readonly project: string;
  readonly lock: Lock;
  readonly now: () => Date;
  /** The person's time zone (IANA): a schedule set now keeps it. This computer's by default. */
  readonly timeZone?: string;
}

const recordGate = (ctx: HandContext, decision: Decision): void =>
  ctx.gate({ allow: decision.allow, by: decision.by, ...(decision.rule === undefined ? {} : { rule: decision.rule }), ...(decision.note === undefined ? {} : { note: decision.note }) });

/** A moment in local time, to the minute: `2026-12-17 10:00`. */
const localMinute = (at: Date): string => `${String(at.getFullYear())}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;

/** A moment on the clock of a time zone, with its day of the week: `Thursday 2026-12-17 18:00`. */
const dayAndMinute = (at: Date, timeZone: string): string => {
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(({ type, value }) => [type, value]));
  return `${part['weekday']!} ${part['year']!}-${part['month']!}-${part['day']!} ${part['hour']!}:${part['minute']!}`;
};

export function scheduleHands(setup: ScheduleSetup): Hand[] {
  /** The person paused all of them: a time said beside it would not hold. */
  const paused = (): string => {
    try {
      return readSettings(setup.home).schedules?.paused === undefined ? '' : ' The person has paused all schedules: none runs until they go on.';
    } catch {
      return '';
    }
  };

  const add: Hand = {
    name: 'schedule.add',
    description:
      `Set up a task to run on a schedule in this project, on the clock of the person's time zone (kept with it): every hour, day or week, once, or a calendar rule (RFC 5545: FREQ HOURLY, DAILY, WEEKLY or MONTHLY; INTERVAL, BYDAY, BYMONTHDAY, BYHOUR, BYMINUTE, COUNT, UNTIL). A run more than 12 hours late (sccode was not running) is not made; it is noted as missed. Each run is a new session that no one watches: what needs a yes is refused and recorded. Each run may spend at most budget tokens (${String(DEFAULT_RUN_BUDGET)} by default). Needs the person's yes.`,
    parameters: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'What each run is to do, with everything it needs to know.' },
        every: {
          type: 'object',
          description: '{"kind":"hour","minute":15} | {"kind":"day","at":"09:00"} | {"kind":"week","day":1,"at":"09:00"} (1 is Monday) | {"kind":"once","at":"2026-12-18T09:00"} | {"kind":"rule","rule":"FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0"}',
        },
        budget: { type: 'number', description: 'Tokens each run may spend.' },
      },
      required: ['task', 'every'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { task?: unknown; every?: unknown; budget?: unknown };
      if (typeof args.task !== 'string' || args.task.trim() === '') return { ok: false, text: 'Not scheduled: give the task.' };
      if (typeof args.every !== 'object' || args.every === null) return { ok: false, text: 'Not scheduled: say when (every).' };
      const every = args.every as Every;
      const bad = badEvery(every);
      if (bad !== undefined) return { ok: false, text: `Not scheduled: ${bad}.` };
      const zone = setup.timeZone ?? localZone();
      const now = setup.now();
      const minute = new Date(now);
      minute.setSeconds(0, 0);
      if (every.kind === 'once' && next(every, new Date(minute.getTime() - 1), zone) === undefined) return { ok: false, text: `Not scheduled: ${every.at.replace('T', ' ')} has passed (it is ${localMinute(now)} here).` };
      if (every.kind === 'rule' && next(every, now, zone, now) === undefined) return { ok: false, text: 'Not scheduled: by that rule it never runs from now on.' };
      const budget = typeof args.budget === 'number' && args.budget > 0 ? Math.floor(args.budget) : DEFAULT_RUN_BUDGET;
      const when = describeEvery(every);
      const decision = await setup.lock.check({ kind: 'unattended', what: `${when} in ${setup.project}, each run spending at most ${String(budget)} tokens: ${args.task.trim()}` }, ctx.signal);
      if (ctx.signal.aborted) return { ok: false, text: 'Not scheduled: stopped.' };
      recordGate(ctx, decision);
      if (!decision.allow) return { ok: false, text: `Not scheduled. ${decision.note ?? 'The lock said no.'}` };
      const schedule = addSchedule(setup.home, { project: setup.project, task: args.task.trim(), every, budget, timeZone: zone }, setup.now());
      const first = next(every, setup.now(), zone, new Date(schedule.created));
      return { ok: true, text: `Scheduled ${schedule.id}: ${when} (${zone}), in ${setup.project}, each run spending at most ${String(budget)} tokens.${first === undefined ? '' : ` First run: ${dayAndMinute(first, zone)}.`}${paused()}` };
    },
  };

  const list: Hand = {
    name: 'schedule.list',
    description: 'The schedules set up in sccode, in every project: when each runs, where, what, and when it last ran.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    concurrent: true,
    async run(): Promise<HandResult> {
      const all = readSchedules(setup.home);
      if (all.length === 0) return { ok: true, text: 'No schedules.' };
      return {
        ok: true,
        text: [
          ...(paused() === '' ? [] : [paused().trim()]),
          ...all.map((entry) => {
            const ran = entry.last === undefined || entry.missed?.at === entry.last ? '' : ` · last ran ${localMinute(new Date(entry.last))}`;
            const missed = entry.missed === undefined ? '' : ` · did not run at ${localMinute(new Date(entry.missed.at))}: ${entry.missed.why}`;
            return `${entry.id} · ${describeEvery(entry.every)} · ${entry.project} · ${entry.task}${ran}${missed}`;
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
      ctx.gate({ allow: true, by: 'rule', rule: 'removes' });
      // What it was is said, so it can be set up again: from the conversation, by either of the two.
      return removeSchedule(setup.home, id) ? { ok: true, text: `Removed ${id}: ${describeEvery(found.every)}, each run spending at most ${String(found.budget)} tokens: ${found.task}` } : { ok: false, text: `There is no schedule ${id}.` };
    },
  };

  return [add, list, remove];
}
