/** What the page of a skill says: how its instructions read, which version is which, and what is told to the agent when it does not work. */

import type { SkillVersionView, SkillView } from '@sccode/session/protocol';

import { skillProblem } from './extendwords.ts';
import { harmWords } from './growthwords.ts';
import { t } from './i18n.ts';

/** `head`: what stands before the text besides its name and description; all of it when neither is there to be read. */
export interface Instructions {
  readonly head: string;
  readonly text: string;
  /** Only the beginning of it is here. */
  readonly cut: boolean;
}
export function instructionsOf(start: string, readable: boolean): Instructions {
  const front = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(start);
  const cut = start.endsWith('…');
  if (front === null) return { head: '', text: start.trim(), cut };
  const text = start.slice(front[0].length).trim();
  if (!readable) return { head: front[1]!.trim(), text, cut };
  let told = false;
  // A name that is at the margin begins a field; what is further in goes on with it.
  const rest = front[1]!.split('\n').filter((line) => {
    if (/^\S/.test(line)) told = /^(?:name|description)\s*:/.test(line);
    return !told;
  });
  return { head: rest.join('\n').trim(), text, cut };
}

/** A host from before the versions were numbered lists no more than so many; from there on a place in the list says nothing of how many there were. */
const LISTED = 20;
/** Which one it is, counted from the first, as the agent counts them; undefined when that is not known. */
export function numberOf(versions: readonly SkillVersionView[], id: string | undefined): number | undefined {
  const at = versions.findIndex((one) => one.id === id);
  return at < 0 ? undefined : (versions[at]!.number ?? (versions.length >= LISTED ? undefined : versions.length - at));
}

/** What it did, and what became of it. */
export function harmTitle({ harm }: SkillView, versions: readonly SkillVersionView[]): string {
  if (harm === undefined) return t('已自动停用');
  const why = harmWords(harm);
  if (harm.former === undefined) return t('{why}，已自动停用', { why });
  const n = numberOf(versions, harm.former);
  return n === undefined ? t('{why}，已恢复到之前的版本', { why }) : t('{why}，已恢复到第 {n} 版', { why, n });
}

/** What the agent is told of one that does not work: which, and what is known. It looks up the rest itself. */
export function mendWords(skill: SkillView, versions: readonly SkillVersionView[]): string {
  const { name, problem } = skill;
  if (problem !== undefined) return t('技能 {name} 无法使用：{why}。查明原因并修复。', { name, why: skillProblem(problem).replace(/\p{P}$/u, '') });
  const bad = numberOf(versions, skill.harm?.version);
  return t('技能 {name}：{what}。{bad}查明原因并修复。', { name, what: harmTitle(skill, versions), bad: bad === undefined || skill.harm?.former === undefined ? '' : t('出错的是第 {n} 版。', { n: bad }) });
}
