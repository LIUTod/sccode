/**
 * What grew here and how it is learnt, as the window knows it (`session/requests/learning.ts`): the tree, what stands
 * behind the branches looked at, and the learning sccode does by itself. Asked for when a view of it is shown, and
 * again when the host says something changed. A service that does not know these requests answers with an error: then
 * there is nothing of it to show, and what else the pages hold stays.
 */

import { useEffect } from 'react';

import type { FoundView, LearningView, LimbDetail, LimbView, Response } from '@sccode/session/protocol';

import { failure, type Asking } from './client.ts';
import type { Held, Sift } from './evolvetree.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions, onNotice } from './store.ts';

export interface TreeView {
  readonly limbs: readonly LimbView[];
  readonly found: readonly FoundView[];
  readonly began?: string;
}

export type Part = 'tree' | 'learning';

interface Evolving {
  /** Undefined until it was asked for; null when the host could not say. */
  readonly tree: TreeView | null | undefined;
  /** What stands behind a branch, by its id; null when the host could not say. */
  readonly details: Readonly<Record<string, LimbDetail | null>>;
  readonly learning: LearningView | null | undefined;
  /** What the last turn of a session used and made, by the session. */
  readonly last: Readonly<Record<string, { readonly turn: number; readonly used: readonly LimbView[]; readonly made: readonly LimbView[] }>>;
  /** Why the host could not say, as it came. */
  readonly unread: Readonly<Partial<Record<Part, string | undefined>>>;
  /** What is being done now, by what it is done to; its buttons wait. */
  readonly busy?: string | undefined;
}
export const evolve = live<Evolving>({ tree: undefined, details: {}, learning: undefined, last: {}, unread: {} });

/** Where the person was in the tree, while the app runs: it is there again when the page is. */
export const grove = live<{
  readonly sift: Sift;
  readonly query: string;
  /** The boughs that are open, and those of them shown to their last row. */
  readonly open: readonly string[];
  readonly whole: readonly string[];
  /** The branch that is opened, and on which bough: it can stand on two. */
  readonly at?: Held | undefined;
  readonly on?: string | undefined;
  /** Asked for from elsewhere: it is opened and comes into sight once the tree is there. */
  readonly wanted?: string | undefined;
}>({ sift: 'all', query: '', open: [], whole: [] });

/** Views of each on screen: only what is looked at is asked for again. */
const looking: Record<Part, number> = { tree: 0, learning: 0 };
/** Asked for in this order: an answer that a later one overtook is not taken. */
const asked: Record<Part, number> = { tree: 0, learning: 0 };

/** Takes what an answer holds of it; whether it held anything. */
function take(answer: Response): boolean {
  if ('tree' in answer) evolve.set({ tree: answer.tree });
  if ('learning' in answer) evolve.set({ learning: answer.learning });
  if ('limb' in answer) evolve.set(({ details }) => ({ details: { ...details, [answer.limb.id]: answer.limb } }));
  return 'tree' in answer || 'learning' in answer || 'limb' in answer;
}
export async function fetchPart(part: Part): Promise<void> {
  const mine = (asked[part] += 1);
  const answer = await actions.ask({ kind: part });
  if (mine !== asked[part]) return;
  // What is there stays while the service cannot be reached.
  const none = !take(answer) && evolve.get()[part] === undefined;
  evolve.set(({ unread }) => ({ unread: { ...unread, [part]: failure(answer) }, ...(none ? { [part]: null } : {}) }));
}

export async function fetchLimb(limb: string): Promise<void> {
  const answer = await actions.ask({ kind: 'limb', limb });
  if (!take(answer)) evolve.set(({ details }) => (details[limb] === undefined ? { details: { ...details, [limb]: null } } : {}));
}

/** All that is looked at, anew; what was read of a branch that is closed is let go. */
async function fetchAll(): Promise<void> {
  const at = grove.get().at?.id;
  evolve.set(({ details }) => ({ details: at === undefined || details[at] === undefined ? {} : { [at]: details[at] } }));
  await Promise.all([...(['tree', 'learning'] as const).map((part) => (looking[part] > 0 ? fetchPart(part) : undefined)), looking.tree > 0 && at !== undefined ? fetchLimb(at) : undefined]);
}
let soon: number | undefined;
onNotice(({ notice }) => {
  if ((notice !== 'learning' && notice !== 'growth' && notice !== 'notes') || looking.tree + looking.learning === 0) return;
  // Several come together when a turn ends: asked for once.
  window.clearTimeout(soon);
  soon = window.setTimeout(() => void fetchAll(), 120);
});

/** Keeps `part` up to date while the view that uses it is on screen. */
export function useEvolving(part: Part, connected: boolean): void {
  useEffect(() => {
    if (!connected) return;
    looking[part] += 1;
    void fetchPart(part);
    return () => void (looking[part] -= 1);
  }, [part, connected]);
}

/** Asks the host to do something, its button waiting: what it answered, once it is done. `undone`: what is said at the top when it could not. */
async function asking(what: string, request: Asking, undone: string): Promise<Response | undefined> {
  if (evolve.get().busy !== undefined) return undefined;
  evolve.set({ busy: what });
  const answer = await actions.ask(request);
  const problem = failure(answer);
  actions.fail(undone, problem);
  take(answer);
  await fetchAll();
  evolve.set({ busy: undefined });
  return problem === undefined ? answer : undefined;
}
/** Whether it was done. */
const doing = async (what: string, request: Asking, undone: string): Promise<boolean> => (await asking(what, request, undone)) !== undefined;

export const cutLimb = (limb: string): Promise<boolean> => doing(limb, { kind: 'limb-cut', limb }, t('未能裁剪'));
export const backLimb = (limb: string): Promise<boolean> => doing(limb, { kind: 'limb-back', limb }, t('未能恢复'));
export const setLearning = (change: { readonly on?: boolean; readonly web?: boolean }): Promise<boolean> => doing('set', { kind: 'learning-set', ...change }, t('更改未生效'));
export const learnNow = (): Promise<boolean> => doing('learn', { kind: 'learn-now' }, t('未能开始学习'));
export const stopLearning = (): Promise<boolean> => doing('learn', { kind: 'learn-stop' }, t('未能停止学习'));
export const dropWatch = (watch: string): Promise<boolean> => doing(watch, { kind: 'watch-drop', watch }, t('未能移除'));
/** Undefined: it could not be. `became`: the branch a way taken is now. */
export async function answerFound(found: string, yes: boolean): Promise<{ readonly became?: string | undefined } | undefined> {
  const answer = await asking(found, { kind: 'found-answer', found, yes }, yes ? t('未能采用') : t('未能忽略'));
  return answer === undefined ? undefined : 'became' in answer ? { became: answer.became } : {};
}

/** The tokens it may use in a day; answers why it could not be changed. */
export async function setDayCap(cap: number): Promise<string | undefined> {
  const answer = await actions.ask({ kind: 'learning-set', cap });
  take(answer);
  return failure(answer);
}

/** What the last turn of a session used and made, once it is over. A service that cannot say leaves nothing there. */
export async function fetchLast(session: string): Promise<void> {
  const answer = await actions.ask({ kind: 'limbs-of', session });
  if ('limbs' in answer) evolve.set(({ last }) => ({ last: { ...last, [session]: answer.limbs } }));
}

/** Opens a branch where it stands, and asks what stands behind it. */
export function openLimb({ id, state }: LimbView, on?: string): void {
  grove.set({ at: { id, state }, on });
  void fetchLimb(id);
}

export const toggled = (all: readonly string[], one: string): readonly string[] => (all.includes(one) ? all.filter((other) => other !== one) : [...all, one]);
