/**
 * The host's part of how it grows: a new seed drafted when the person's words call for
 * one, the breaker, skills judged, habits offered; and what a face asks of it.
 *
 * It works on the host's beat, and only when there may be something to do: a turn ended, a new day, the seed changed on
 * disk. Otherwise a beat costs one look at the seed's date.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';

import { addSchedule, DEFAULT_RUN_BUDGET, growthNow, keepGrowth, localZone, readGrowth, readSchedules, type OfferLine } from '@sccode/home/store';

import { judgeSkills, putBack } from '../aside.ts';
import { dayIn } from '../clock.ts';
import { draftSeed, explainSeed, noticeSeed, SEED_CHANGED, toDraft, type Draft, type Evidence, type GrowSetup } from '../grow.ts';
import { growthSteps, growthView, openOffers, type GrowthStep, type GrowthView } from '../grown.ts';
import { habitsIn, sameTask } from '../habits.ts';
import { holdsKey } from '../notes.ts';
import { APP_SEED } from '../session.ts';
import { beginTrial, changeLine, judgeTrial, seedHash, seedNow, takeBackTrial, trialOf } from '../trial.ts';
import { personTurns, readTurns } from '../turns.ts';
import { noteSpent } from '../usage.ts';
import type { HostArea, HostParts } from './kit.ts';

export type Requests =
  /** Where growing stands: drafting, the trial under way, the seed, the offers, the skills set aside. */
  | { readonly kind: 'growth' }
  /** How it came to be what it is, step by step, newest first. */
  | { readonly kind: 'growth-steps'; readonly limit?: number }
  /** The person pauses drafting, or sets it going (again, after it stopped by itself). */
  | { readonly kind: 'growth-going'; readonly going: boolean }
  /** The person ends the trial under way: the old seed is back at once. */
  | { readonly kind: 'trial-back' }
  /** The person changes a line of the seed (`trial.ts`, `changeLine`): other words, out without `now`, a new one before `at` without `was`. A trial under way ends by it. */
  | { readonly kind: 'seed-line'; readonly at: number; readonly was?: string; readonly now?: string }
  /** The person's answer to an offer: yes makes the schedule. */
  | { readonly kind: 'offer'; readonly offer: string; readonly yes: boolean }
  /** The person puts back a skill that was set aside. */
  | { readonly kind: 'skill-back'; readonly skill: string };

export type Answers = { readonly growth: GrowthView } | { readonly steps: readonly GrowthStep[]; readonly more: boolean; readonly problem?: string };

export type Notices =
  /** Something about it changed: a trial began, moved on or ended, an offer came, drafting stopped. Ask again. */
  | { readonly notice: 'growth' };

const STEPS = 40;

/** What of the host it goes by. */
export type GrowthParts = Pick<HostParts, 'home' | 'history' | 'now' | 'tell' | 'sessions' | 'model'> & { readonly setup: Pick<HostParts['setup'], 'timeZone'>; readonly confinement: Pick<HostParts['confinement'], 'working'> };

export function growth(parts: GrowthParts): HostArea<Requests, Answers> {
  const { home, history, now } = parts;
  const setup: GrowSetup = { home, history, now, zone: parts.setup.timeZone ?? localZone() };
  /** Something may have to be done: a turn ended, the person changed something, or nothing was looked at yet. */
  let look = true;
  let day = '';
  let seedAt = -1;
  let told = 0;
  /** The day, and how much was asked for by then, when habits were last looked for. */
  let asked = '';
  /** One beat at a time: a draft takes longer than the time between two. */
  let working = false;
  let drafting: AbortController | undefined;
  /** A draft made, waiting for the turn that began meanwhile to end. */
  let ready: { readonly draft: Draft; readonly evidence: Evidence } | undefined;
  let closed = false;
  /** The last face that asked saw skills on trial. */
  let counting = false;
  const view = async (): Promise<GrowthView> => {
    const shown = await growthView(setup, drafting !== undefined);
    counting = shown.skills.length > 0;
    return shown;
  };

  const tellIfChanged = (always = false): void => {
    const lines = readGrowth(home).length;
    if (!always && lines === told) return;
    told = lines;
    parts.tell({ notice: 'growth' });
  };
  const busy = (): boolean => parts.sessions().some((session) => session.running || session.members().some((member) => member.working));
  const refuse = (evidence: Evidence, why: string, tokens: number, answered?: false): void =>
    keepGrowth(home, { kind: 'refused', at: now().toISOString(), why, given: evidence.notes.map((one) => one.line), tokens, ...(answered === undefined ? {} : { answered }) });

  /** Puts a draft on trial, the seed being what it was drafted from; otherwise it is let go, and why is kept. */
  const begin = async ({ draft, evidence }: NonNullable<typeof ready>): Promise<void> => {
    const not = seedHash(seedNow(home)) !== draft.was ? SEED_CHANGED : await beginTrial(setup, draft.text, { by: 'program', began: evidence.began, why: draft.why, given: evidence.notes.map((one) => one.line), lines: draft.lines, tokens: draft.tokens });
    if (not !== undefined) refuse(evidence, not, draft.tokens, false);
  };

  const offer = (): void => {
    const lines = readGrowth(home);
    const today = dayIn(now(), setup.zone);
    const offers = lines.filter((line): line is OfferLine => line.kind === 'offer');
    if (offers.some((one) => dayIn(one.at, setup.zone) === today)) return;
    const asks = personTurns(home).filter((turn) => turn.opening && turn.plain && !turn.undone).map(({ session, turn, at, project, words, tokens }) => ({ session, turn, at, project, words, tokens }));
    // Only one more thing asked for, or one more day, makes a habit of what was none.
    const mark = `${today} ${String(asks.length)}`;
    if (mark === asked) return;
    asked = mark;
    // Never twice: one offered before was answered (or still waits); one set up already needs no offer.
    const known = [...offers, ...readSchedules(home)];
    // Nothing to set up in a folder that is gone; words with a key in them are not kept a second time.
    const habit = habitsIn(asks, now(), setup.zone).find((one) => existsSync(one.project) && !holdsKey(one.task) && !known.some((other) => other.project === one.project && sameTask(other.task, one.task)));
    if (habit === undefined) return;
    // What those turns spent says what a run needs; the usual purse is the least.
    const most = Math.max(...habit.seen.map((ask) => ask.tokens));
    const budget = Math.max(DEFAULT_RUN_BUDGET, Math.ceil((most * 1.5) / 50_000) * 50_000);
    keepGrowth(home, { kind: 'offer', at: now().toISOString(), id: `h-${randomBytes(4).toString('hex')}`, project: habit.project, task: habit.task, every: habit.every, timeZone: setup.zone, budget, seen: habit.seen.slice(-10).map(({ session, turn, at }) => ({ session, turn, at })) });
  };

  const draft = async (): Promise<void> => {
    const due = toDraft(setup);
    if ('waits' in due) return;
    const model = parts.model();
    if (model === undefined) return;
    drafting = new AbortController();
    tellIfChanged(true);
    try {
      const made = await draftSeed(setup, due, model.model, drafting.signal);
      noteSpent(home, { day: dayIn(now(), setup.zone), what: 'growth', model: model.name, cost: made.cost });
      if ('refused' in made) refuse(due, made.refused, made.tokens, made.answered);
      else if (closed) refuse(due, 'sccode closed before it could go on trial', made.tokens, false);
      else if (busy()) ready = { draft: made, evidence: due };
      else await begin({ draft: made, evidence: due });
    } finally {
      drafting = undefined;
    }
  };

  return {
    kinds: ['growth', 'growth-steps', 'growth-going', 'trial-back', 'seed-line', 'offer', 'skill-back'],

    async handle(request) {
      switch (request.kind) {
        case 'growth':
          return { growth: await view() };
        case 'growth-steps':
          return growthSteps(home, history, request.limit ?? STEPS, parts.confinement.working);
        case 'growth-going': {
          const going = growthNow(home).drafting === 'going';
          if (going !== request.going) keepGrowth(home, { kind: request.going ? 'going' : 'paused', at: now().toISOString() });
          // A draft being made when the person pauses is not wanted any more.
          if (!request.going) drafting?.abort();
          look = true;
          break;
        }
        case 'trial-back':
          if (!(await takeBackTrial(home, history, now))) throw new Error('nothing is on trial');
          break;
        case 'seed-line': {
          const not = await changeLine(setup, request);
          if (not !== undefined) throw new Error(not);
          look = true;
          break;
        }
        case 'skill-back':
          if (!(await putBack(home, history, request.skill, now))) throw new Error(`${request.skill} is not set aside`);
          break;
        case 'offer': {
          const found = openOffers(home).find((one) => one.id === request.offer);
          if (found === undefined) throw new Error('that offer is answered already');
          // The person set it up, by their yes here: no key is asked for, as one is when the agent sets one up.
          const schedule = request.yes ? addSchedule(home, { project: found.project, task: found.task, every: found.every, budget: found.budget, timeZone: found.timeZone }, now()) : undefined;
          keepGrowth(home, { kind: 'answer', at: now().toISOString(), offer: found.id, yes: request.yes, ...(schedule === undefined ? {} : { schedule: schedule.id }) });
          if (schedule !== undefined) parts.tell({ notice: 'schedules-changed' });
          break;
        }
      }
      tellIfChanged(true);
      return { growth: await view() };
    },

    async beat(at) {
      if (working || closed) return;
      working = true;
      try {
        const changed = existsSync(home.seed) ? statSync(home.seed).mtimeMs : 0;
        // While a turn runs whose commands nothing shuts in, whose doing it was is for that turn's end to say.
        if (changed !== seedAt && (parts.confinement.working || !busy())) {
          await noticeSeed(setup, APP_SEED);
          await explainSeed(setup, APP_SEED);
          seedAt = existsSync(home.seed) ? statSync(home.seed).mtimeMs : 0;
          look = true;
        }
        const today = dayIn(at, setup.zone);
        if (!look && today === day && ready === undefined) return;
        // While anything runs, nothing about how it works is changed under it: the next beat after looks again.
        if (busy()) return;
        look = false;
        day = today;
        if (ready !== undefined) {
          const made = ready;
          ready = undefined;
          if (growthNow(home).drafting === 'going') await begin(made);
          else refuse(made.evidence, 'the person paused drafting before it went on trial', made.draft.tokens, false);
        }
        await readTurns(home);
        await judgeSkills(home, history, now);
        await judgeTrial(home, history, now);
        offer();
        await draft();
      } finally {
        working = false;
        tellIfChanged();
      }
    },

    heard(_session, event) {
      // An undo says of the turns before it what no turn after it will.
      if (event.kind === 'fact' && event.line.kind === 'undo') look = true;
      if (event.kind !== 'turn' || event.running) return;
      look = true;
      // A trial moved on by a turn, or was just judged (`session.ts`).
      tellIfChanged(counting || trialOf(home) !== undefined);
    },

    close() {
      closed = true;
      drafting?.abort();
      if (ready !== undefined) refuse(ready.evidence, 'sccode closed before it could go on trial', ready.draft.tokens, false);
      ready = undefined;
    },
  };
}
