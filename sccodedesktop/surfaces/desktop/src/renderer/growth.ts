/**
 * How it grows, as the window knows it: where drafting stands and what is on trial (`growth`), and the steps it came by
 * (`growth-steps`). Fetched when a view of it is shown, and again when the host says something changed.
 */

import { useEffect } from 'react';

import type { GrowthStep, GrowthView } from '@sccode/session/protocol';

import { failure } from './client.ts';
import { refusal } from './grown.ts';
import { lineRefusal } from './growthwords.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions, onNotice } from './store.ts';

interface GrowthState {
  /** Undefined until it was asked for; null when the host could not say. */
  readonly view: GrowthView | null | undefined;
  readonly steps: readonly GrowthStep[] | undefined;
  readonly more: boolean;
  /** Why the history could not be read, when it could not. */
  readonly problem?: string | undefined;
  /** What is being done now, by what it is done to; its buttons wait. */
  readonly busy?: string | undefined;
}

export const growth = live<GrowthState>({ view: undefined, steps: undefined, more: false });

const PAGE = 40;
/** How many of the latest changes are asked for. */
let shown = PAGE;
/** Views of each kind on screen: only what is looked at is fetched again. */
const looking = { view: 0, steps: 0 };

/** An older service still at work does not say it by the line, nor what drafting has heard: as one that could not say. */
const said = (view: GrowthView): GrowthView | null => ((view.seed.rows as unknown) === undefined || (view.drafting.said as unknown) === undefined ? null : view);
async function fetchView(): Promise<void> {
  const answer = await actions.ask({ kind: 'growth' });
  growth.set({ view: 'growth' in answer ? said(answer.growth) : null });
}
/**
 * Not every change is a step (one that takes another back is not), and an answer can come after one that was asked for
 * later: where fewer steps come than stand there, it is asked further back, so that the list never becomes shorter.
 */
async function fetchSteps(): Promise<void> {
  for (;;) {
    const limit = shown;
    const answer = await actions.ask({ kind: 'growth-steps', limit });
    // Closed meanwhile: it begins with the latest again.
    if (limit > shown) return;
    if (!('steps' in answer)) return growth.set({ steps: [], more: false, problem: failure(answer) });
    const short = (growth.get().steps?.length ?? 0) - answer.steps.length;
    if (!answer.more || short <= 0) return growth.set({ steps: answer.steps, more: answer.more, problem: answer.problem });
    shown = Math.max(shown, limit + short);
  }
}
/** Nobody looks at the steps any more: opened anew, the list begins with the latest. One drawn elsewhere in the window at once stays. */
function onlyLatest(): void {
  const { steps } = growth.get();
  if (looking.steps > 0) return;
  shown = PAGE;
  if (steps !== undefined && steps.length > PAGE) growth.set({ steps: steps.slice(0, PAGE), more: true });
}
const fetchAll = (): Promise<unknown> => Promise.all([looking.view > 0 ? fetchView() : undefined, looking.steps > 0 ? fetchSteps() : undefined]);

let soon: number | undefined;
onNotice((notice) => {
  if (notice.notice !== 'growth' || looking.view + looking.steps === 0) return;
  // Several come together when a turn ends: asked for once.
  window.clearTimeout(soon);
  soon = window.setTimeout(() => void fetchAll(), 120);
});

/** Keeps `what` up to date while the view that uses it is on screen. */
export function useGrowth(what: 'view' | 'steps', connected: boolean): void {
  useEffect(() => {
    if (!connected) return;
    looking[what] += 1;
    void (what === 'view' ? fetchView() : fetchSteps());
    return () => {
      looking[what] -= 1;
      if (what === 'steps') queueMicrotask(onlyLatest);
    };
  }, [what, connected]);
}

export async function moreSteps(): Promise<void> {
  shown += PAGE;
  await fetchSteps();
}

/** Asks the host to do something, its button waiting; what it could not do is said at the top. */
async function doing(what: string, request: Parameters<typeof actions.ask>[0]): Promise<boolean> {
  if (growth.get().busy !== undefined) return false;
  growth.set({ busy: what });
  const answer = await actions.ask(request);
  const problem = failure(answer);
  actions.fail(t('更改未生效'), problem === undefined ? undefined : refusal(problem));
  if ('growth' in answer) growth.set({ view: said(answer.growth) });
  if (looking.steps > 0) await fetchSteps();
  growth.set({ busy: undefined });
  return problem === undefined;
}

export const setGoing = (going: boolean): Promise<boolean> => doing('going', { kind: 'growth-going', going });
export const endTrial = (): Promise<boolean> => doing('trial', { kind: 'trial-back' });
export const putBackSkill = (skill: string): Promise<boolean> => doing(`skill ${skill}`, { kind: 'skill-back', skill });
export const answerOffer = (offer: string, yes: boolean): Promise<boolean> => doing(offer, { kind: 'offer', offer, yes });
/** Takes a change back, or (given the change that took it back) restores it. */
export const revert = (step: string, change: string): Promise<boolean> => doing(step, { kind: 'revert', change });
export const cancelSchedule = (step: string, schedule: string): Promise<boolean> => doing(step, { kind: 'remove-schedule', schedule });

/** The person changes a line of the way of working: other words, out (`now` left out), a new one before it (`was` left out). Why not, when it was not. */
export async function changeLine(change: { readonly at: number; readonly was?: string; readonly now?: string }): Promise<string | undefined> {
  const answer = await actions.ask({ kind: 'seed-line', ...change });
  if ('growth' in answer) growth.set({ view: said(answer.growth) });
  const problem = failure(answer);
  return problem === undefined ? undefined : lineRefusal(problem);
}

/** Opens the turn the person said something in, the words marked. */
export function openWords(session: string | undefined, turn: number | undefined, words?: string): void {
  if (session === undefined) return;
  if (turn === undefined) void actions.open(session);
  else void actions.openAt(session, turn, words === undefined ? undefined : [words.replace(/…$/, '')]);
}
