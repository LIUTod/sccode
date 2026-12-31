/** What grew here and how it is learnt, in the person's words: the host says kinds, counts and moments. */

import type { FoundView, LearningView, LearntView, LimbDetail, LimbKind, LimbProof, LimbSource, LimbState, LimbView, RedoneTask, RunCount, WatchView } from '@sccode/session/protocol';

import { amountIn, amountOf } from './amounts.ts';
import { projectName } from './foldername.ts';
import { phrase, sentences, t } from './i18n.ts';
import { tokens } from './meters.ts';
import { amid, dayName } from './when.ts';

const KINDS: Readonly<Record<LimbKind, string>> = { note: phrase('Agent 笔记|limb'), rule: phrase('准则|limb'), skill: phrase('技能|limb'), schedule: phrase('定时任务|limb') };
/** Shorter, where several stand beside their numbers. */
const SHORT: Readonly<Record<LimbKind, string>> = { skill: phrase('技能|short'), rule: phrase('准则|short'), note: phrase('笔记|short'), schedule: phrase('定时|short') };
const STATES: Readonly<Record<LimbState, string>> = { on: phrase('在用|limb'), trying: phrase('验证中|limb'), cut: phrase('已裁剪|limb') };

export const kindName = (kind: LimbKind): string => t(KINDS[kind]);
export const stateName = (state: LimbState): string => t(STATES[state]);

/** As it reads at the start of a sentence in English, and after other words. */
const atFirst = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
const after = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);
const usedWords = (kind: LimbKind, count: number): string => (kind === 'schedule' ? (count === 0 ? t('尚未运行|limb') : t('运行 {n} 次|limb', { n: count })) : count === 0 ? t('尚未使用|limb') : t('用过 {n} 次', { n: count }));

/** Under its name: what it is, where it stands where that is not simply in use, and how often it was used, or since when it is there. */
export function lowOf({ kind, state, at, changed, by, uses }: LimbView): string {
  const how = state === 'cut' ? dayName(changed).name : uses !== undefined && (uses.count > 0 || state === 'on') ? usedWords(kind, uses.count) : state === 'trying' ? undefined : by === 'person' ? t('手动添加') : dayName(at).name;
  return [kindName(kind), state === 'on' ? undefined : after(stateName(state)), how === undefined ? undefined : amid(how)].filter((part) => part !== undefined).join(' · ');
}

/** How many there are of each kind. */
export const kindsIn = (limbs: readonly LimbView[]): string =>
  (Object.keys(SHORT) as LimbKind[])
    .map((kind) => [kind, limbs.filter((one) => one.kind === kind).length] as const)
    .filter(([, many]) => many > 0)
    .map(([kind, many]) => `${t(SHORT[kind])} ${String(many)}`)
    .join(' · ');

/** What one is found by. */
export const saidOf = (limb: LimbView): string => [limb.name, kindName(limb.kind), stateName(limb.state), limb.project === undefined ? t('所有项目') : projectName(limb.project)].join('\n');

/** Where something came from: the session, its turn, the day. */
export const placeWords = ({ title, turn, at }: LimbSource): string =>
  [title === undefined || title === '' ? undefined : title, turn === undefined ? undefined : t('第 {n} 轮', { n: turn }), at === undefined ? undefined : dayName(at).name].filter((part) => part !== undefined).join(' · ');

/** How often and when last, as a sentence of its own; undefined for what is not counted. */
export function usesWords({ kind, uses }: LimbView): string | undefined {
  if (uses === undefined) return undefined;
  const often = atFirst(usedWords(kind, uses.count));
  return uses.last === undefined || uses.count === 0 ? often : t('{often}，最近一次：{when}', { often, when: amid(dayName(uses.last).name) });
}

const CUT: Readonly<Record<NonNullable<LimbDetail['cut']>['by'], string>> = { person: phrase('手动裁剪'), ruler: phrase('验证未通过，自动裁剪'), agent: phrase('由 Agent 裁剪') };
/** By whom it was cut or what came of it, and when. */
export function cutWords({ by, at, code, turns = 0, bad = 0 }: NonNullable<LimbDetail['cut']>): string {
  const how =
    code === 'redone' ? t('重做以前的任务，结果变差，自动裁剪')
    : code === 'worse' ? t('{n} 轮中，撤销、停止或纠正 {bad} 次，自动裁剪', { n: turns, bad })
    : code === 'broke' ? t('脚本连续 {n} 轮未能运行，自动裁剪', { n: turns })
    : code === 'trial' ? t('行为准则修改后的 {n} 轮中，撤销、停止或纠正 {bad} 次，已恢复原内容', { n: turns, bad })
    : code === 'unreadable' ? t('技能文件无法使用')
    : code === 'replaced' ? t('已由其他条目取代')
    : code === 'removed' ? (by === 'agent' ? t('由 Agent 删除') : t('手动删除'))
    : t(CUT[by]);
  return `${how} · ${amid(dayName(at).name)}`;
}

/** The run in the middle: one that went astray does not stand for the others. */
const middle = (runs: readonly RunCount[]): RunCount | undefined => [...runs].sort((one, other) => one.steps - other.steps)[Math.floor((runs.length - 1) / 2)];
const failedIn = (runs: readonly RunCount[]): number => runs.filter((one) => one.tests === 'failed').length;

export interface ProofRow {
  readonly task: string;
  readonly other: boolean;
  readonly before: string;
  readonly after: string;
}
const cell = (runs: readonly RunCount[]): string => {
  const one = middle(runs);
  if (one === undefined) return '—';
  const steps = t('{n} 步', { n: one.steps });
  return failedIn(runs) * 2 > runs.length ? t('{steps}，测试未通过', { steps }) : steps;
};
/** The tasks that were done again, how each went without it and with it. */
export const proofRows = (proof: LimbProof | undefined): readonly ProofRow[] => (proof?.how !== 'redone' ? [] : proof.tasks.map((one: RedoneTask) => ({ task: one.words, other: one.other === true, before: cell(one.without), after: cell(one.with) })));

/** Too few runs of it, or not as many on both sides: the ruler says nothing of such a task (`judgeRedo`). */
const open = ({ without, with: its }: RedoneTask): boolean => its.length < 2 || without.length !== its.length;
/** How it was proved and what came of it; for one that cannot be done again, how the work with it went. */
export function proofWords(proof: LimbProof | undefined, state: LimbState): string | undefined {
  if (proof === undefined) return state === 'trying' ? t('尚无验证结果。') : undefined;
  if (proof.how === 'work') return proof.turns === 0 ? t('无法重做，按实际使用的情况判断；尚未使用。') : t('无法重做，按实际使用的情况判断：{n} 轮中，撤销、停止或纠正 {bad} 次。', { n: proof.turns, bad: proof.bad });
  const n = proof.tasks.length;
  if (proof.came === 'same' && n > 0 && proof.tasks.every(open)) return t('在项目副本中重做了 {n} 个以前的任务，次数不足，尚无结论。', { n });
  const came = proof.came === 'better' ? t('在项目副本中重做了 {n} 个以前的任务，有改善。', { n }) : proof.came === 'same' ? t('在项目副本中重做了 {n} 个以前的任务，没有明显差别。', { n }) : t('在项目副本中重做了 {n} 个以前的任务，结果变差。', { n });
  const runs = proof.tasks.flatMap((one) => one.with);
  return runs.some((one) => one.tests === 'passed') && failedIn(runs) === 0 ? sentences(came, t('测试全部通过。')) : came;
}

/** A way found outside, tried on earlier tasks: how those went before, and how with it. */
export function beforeAfter({ proof }: Pick<FoundView, 'proof'>): { readonly before: string; readonly after: string } | undefined {
  if (proof?.how !== 'redone' || proof.tasks.length === 0) return undefined;
  const sum = (side: 'without' | 'with'): string => t('{n} 个以前的任务，共 {steps} 步', { n: proof.tasks.length, steps: proof.tasks.reduce((all, one) => all + (middle(one[side])?.steps ?? 0), 0) });
  return { before: sum('without'), after: sum('with') };
}

export function watchWords({ why, times, sessions, project }: WatchView): string {
  const often = why === 'failed' ? t('失败 {n} 次', { n: times }) : why === 'corrected' ? t('纠正 {n} 次', { n: times }) : why === 'undone' ? t('撤销 {n} 次', { n: times }) : why === 'stopped' ? t('停止 {n} 次', { n: times }) : t('提出 {n} 次', { n: times });
  return [project === undefined ? undefined : projectName(project), often, sessions.length > 1 ? t('{n} 个会话', { n: sessions.length }) : undefined].filter((part) => part !== undefined).join(' · ');
}

const ENDED: Readonly<Record<Exclude<LearntView['ended'], 'finished'>, string>> = { stopped: phrase('已停止|learnt'), budget: phrase('已达到每日上限|learnt'), failed: phrase('未完成|learnt') };
/** What came of learning once: what it made, what it tried and let go, what it used. */
export function learntWords({ made, dropped, tokens: spent, ended }: LearntView): string {
  const [first] = made;
  return [
    ended === 'finished' ? undefined : t(ENDED[ended]),
    first === undefined ? t('没有新增条目') : made.length === 1 ? t('新增或修改「{name}」', { name: first.name }) : t('新增或修改「{name}」等 {n} 项', { name: first.name, n: made.length }),
    dropped === 0 ? undefined : t('{n} 项没有改善，未保留', { n: dropped }),
    t('{n} token', { n: tokens(spent) }),
  ]
    .filter((part) => part !== undefined)
    .join(' · ');
}

const WAITS: Readonly<Record<NonNullable<LearningView['waits']>, string>> = {
  battery: phrase('正在使用电池，接通电源后开始。'),
  power: phrase('无法确定是否接通电源，不会自动开始。'),
  busy: phrase('有会话正在运行或等待处理，结束后再开始。'),
  recent: phrase('距上次使用不足 20 分钟，满 20 分钟后开始。'),
  nothing: phrase('暂无新增内容，有新增时开始。'),
  spent: phrase('今天剩余的用量不足一次学习所需的 {n} token，明天继续。'),
  failed: phrase('今天的学习未完成，明天自动重试。'),
  model: phrase('没有可用的模型。'),
};
/** Why it does not begin by itself now. */
export const waitsWords = (waits: LearningView['waits'], least: number): string | undefined => (waits === undefined ? undefined : t(WAITS[waits], { n: amountIn(least) }));
/** Why what is typed cannot be what it may use in a day: it is no number, or too few for it ever to begin. */
export function capRefused(typed: string, least: number): string | undefined {
  const cap = amountOf(typed);
  return cap === undefined ? t('填写 token 数，例如 1,000,000') : cap < least ? t('每日上限至少为 {n} token，即一次学习所需的用量', { n: amountIn(least) }) : undefined;
}

const listed = (names: readonly string[]): string => names.map((name) => t('「{said}」', { said: name })).join('');
/** Under an answer: what it used of what was learnt, and what it added; a note says so where it is kept. */
export function lineWords(used: readonly LimbView[], made: readonly LimbView[]): readonly { readonly limb: string; readonly words: string; readonly low?: string }[] {
  const of = (kind: LimbKind): readonly LimbView[] => made.filter((one) => one.kind === kind);
  const line = (its: readonly LimbView[], say: (names: string) => string, low?: string): readonly { limb: string; words: string; low?: string }[] => (its.length === 0 ? [] : [{ limb: its[0]!.id, words: say(listed(its.map((one) => one.name))), ...(low === undefined ? {} : { low }) }]);
  const [one, ...more] = used;
  return [
    ...line(used, (names) => t('使用了技能{names}', { names }), one?.uses === undefined || more.length > 0 ? undefined : usedWords(one.kind, one.uses.count)),
    ...line(of('skill'), (names) => t('新增技能{names}', { names })),
    ...line(of('rule'), (names) => t('新增准则{names}', { names })),
    ...line(of('schedule'), (names) => t('新增定时任务{names}', { names })),
  ];
}
