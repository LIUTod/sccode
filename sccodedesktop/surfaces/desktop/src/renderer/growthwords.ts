/** What the host says of how it grows, in English and in marks, as the person reads it. */

import type { AgainstView, AsideView, GrowthStep, GrowthView, SkillTrialView, TrialView } from '@sccode/session/protocol';

type SeedRow = GrowthView['seed']['rows'][number];

import { everyWords } from './every.ts';
import { grownLine } from './grown.ts';
import { phrase, t } from './i18n.ts';
import { tokens } from './meters.ts';
import { causeOf } from './problems.ts';
import { dayName } from './when.ts';

/** Why a draft was not used, as the host says it, in the window's words; the model's own reason is kept as it wrote it. */
export function refusedWords(why: string): string {
  let found: RegExpExecArray | null;
  if ((found = /^nothing in the notes belongs in it(?:: (.*))?$/s.exec(why)) !== null) return found[1] === undefined ? t('笔记中没有需要更新的内容') : t('笔记中没有需要更新的内容：{why}', { why: found[1] });
  if (why.startsWith('the model did not answer')) return t('模型没有回复');
  if (why.startsWith('it takes out a line the person wrote')) return t('会删除手动编写的内容');
  if (why.startsWith('it puts back a line taken back before')) return t('与此前已改回的更新相同');
  if (why.startsWith('a new line names')) return t('部分内容在笔记中没有依据');
  if (why.startsWith('it holds what looks like a key')) return t('内容疑似包含密钥或密码');
  if (why === 'it changes nothing') return t('没有改动');
  if (/^it (?:changes|adds) \d+|^the seed would be/.test(why)) return t('改动过大');
  if (why === 'the seed changed while the draft was made') return t('更新期间行为准则被手动修改');
  if (/^stopped before|^sccode closed|^the person paused/.test(why)) return t('更新中断');
  return t('内容无法读取');
}

/** Whether a skill's file was made in this change: all of it is put in, from the marks it begins with. */
export const madeNow = (file: GrowthStep['files'][number]): boolean => file.lines[0]?.text.startsWith('---') === true && file.lines.every((line) => line.kind === 'add');

const DID: Readonly<Record<NonNullable<GrowthStep['did']>, string>> = { installed: phrase('安装技能 {name}'), on: phrase('启用技能 {name}|step'), off: phrase('手动裁剪技能 {name}'), removed: phrase('移除技能 {name}'), back: phrase('恢复技能 {name}') };

/** What became of a skill of the agent's that did harm. */
export const asideTitle = ({ skill, former }: Pick<AsideView, 'skill' | 'former'>): string => (former === undefined ? t('技能 {name} 已自动停用', { name: skill }) : t('技能 {name} 已恢复到之前的版本', { name: skill }));

/** What was held against a skill of the agent's when it was taken out of use. */
export const harmWords = ({ why, used, against }: Pick<AsideView, 'why' | 'used' | 'against'>): string =>
  why === 'broke' ? t('脚本连续 {n} 轮出错', { n: against.length }) : why === 'redone' ? t('重做之前的任务时，使用该技能的结果更差') : t('使用该技能的 {n} 轮中，撤销、停止或纠正 {bad} 次', { n: used.turns, bad: used.bad });

/** Where a skill of the agent's stands; undefined once it was used often enough and nothing is wrong. */
export function trialWords({ used, of, broke }: Pick<SkillTrialView, 'used' | 'of' | 'broke'>): string | undefined {
  if (broke > 0) return t('验证中 · 脚本最近 {n} 轮出错', { n: broke });
  return used.turns < of ? t('验证中 · 已使用 {n} / {of} 轮', { n: used.turns, of }) : undefined;
}

/** A sentence that goes on: without the mark it ended with. */
const open = (text: string): string => text.replace(/[.;,\u3002\uff0e\uff1b\uff0c]+$/, '');

/** With which turn a change of the notes or the seed was found, where whose doing it was is not known. */
export function foundWhen({ kind, by, message }: Pick<GrowthStep, 'kind' | 'by' | 'message'>): string | undefined {
  const found = by === undefined && (kind === 'note' || kind === 'seed') ? /(found after|found during|made in|found changed after) turn (\d+) of session /.exec(message) : null;
  if (found === null) return undefined;
  const n = Number(found[2]);
  return found[1]!.endsWith('after') ? t('在第 {n} 轮后发现', { n }) : t('在第 {n} 轮期间发现', { n });
}

/** What a step says it changed, in one line. */
export function stepTitle(step: GrowthStep): string {
  switch (step.kind) {
    case 'began':
      return t('开始使用|step');
    case 'stopped':
      return t('自动更新已停止');
    case 'note': {
      const [first] = step.notes ?? [];
      if (first === undefined) return t('手动修改笔记');
      const text = step.message.startsWith('the person forgot') ? t('删除笔记：{note}', { note: first.text }) : step.message.startsWith('note.drop (') ? t('裁剪笔记：{note}', { note: first.text }) : step.message.startsWith('the person put a note back') ? t('恢复笔记：{note}', { note: first.text }) : first.text;
      return (step.notes?.length ?? 0) > 1 ? t('{text}，等 {n} 条', { text: open(text), n: step.notes!.length }) : text;
    }
    case 'seed': {
      if (step.trial === undefined) return step.by === 'person' ? t('手动修改行为准则') : foundWhen(step) === undefined ? grownLine(step.message) : t('行为准则有修改');
      const put = step.trial.lines.flatMap((line) => (line.put === undefined ? [] : [plain(line.put)]));
      const all = put.length > 0 ? put : step.trial.lines.map((line) => t('删除：{line}', { line: plain(line.take ?? '') }));
      if (all.length === 0) return step.trial.why;
      return all.length > 1 ? t('{text}，等 {n} 处', { text: open(all[0]!), n: all.length }) : all[0]!;
    }
    case 'skill': {
      if (step.did !== undefined) return t(DID[step.did], { name: step.skill ?? '' });
      return step.files.some((file) => file.path.endsWith('/SKILL.md') && madeNow(file)) ? t('新增技能 {name}', { name: step.skill ?? '' }) : t('修改技能 {name}', { name: step.skill ?? '' });
    }
    case 'aside':
      return step.aside === undefined ? '' : step.aside.former === undefined ? t('技能 {name} 已自动裁剪', { name: step.aside.skill }) : asideTitle(step.aside);
    case 'schedule':
      return step.offer === undefined ? '' : t('{when}：{task}', { when: everyWords(step.offer.every), task: step.offer.task });
    default:
      return grownLine(step.message);
  }
}

/** A line of the notes as its kind and what it says; undefined for any other line. */
export function noteLine(line: string): { readonly kind: string; readonly text: string } | undefined {
  const [, kind, text] = /^- \d{4}-\d{2}-\d{2} · ([^·]+) · (.*?)(?: · (?:said |from |files: |by (?:review|the person)$).*)?$/.exec(line) ?? [];
  return kind === undefined || text === undefined ? undefined : { kind, text };
}

/** A line of the seed without its list mark. */
export const plain = (line: string): string => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').replace(/^#+\s+/, '');

/** The lines of the way of working there are to read: blank ones and notes about the file (in comment marks) are not. */
export function linesOf(rows: readonly SeedRow[]): SeedRow[] {
  let note = false;
  return rows.filter(({ text }) => {
    const was = note;
    if (text.includes('<!--')) note = !text.includes('-->', text.indexOf('<!--'));
    else if (note && text.includes('-->')) note = false;
    return !was && !text.trimStart().startsWith('<!--') && text.trim() !== '';
  });
}
/** How far in a line stands, by the spaces before its mark; a heading's level. */
export const depthOf = (line: string): number => Math.min(3, Math.floor((/^\s*/.exec(line)?.[0].replaceAll('\t', '  ').length ?? 0) / 2));
export const isHeading = (line: string): boolean => /^#+\s/.test(line);
/** What it comes to: the lines the agent is told, how many of them are on trial (none where that only takes lines out), and how much was tried and is not in use. */
export function learnt({ seed, trial }: Pick<GrowthView, 'seed' | 'trial'>, steps: readonly GrowthStep[]): { readonly lines: number; readonly tried: number; readonly back: number } {
  const lines = linesOf(seed.rows).filter((row) => !isHeading(row.text));
  return { lines: lines.length, tried: trial === undefined ? 0 : lines.filter(({ from }) => from?.id === trial.id).length, back: steps.filter((step) => step.trial?.ended?.to === 'back' || (step.kind === 'aside' && step.back === undefined)).length };
}
/** The words written for a line, with the mark the line had; a new one is one of a list. */
export const marked = (words: string, was?: string): string => `${was === undefined ? '- ' : (/^\s*(?:(?:[-*+]|\d+[.)])\s+|#+\s+)?/.exec(was)?.[0] ?? '')}${words.trim()}`;

/** Where a line of it comes from: the trial that put it there, and how that went, each a line of its own. */
export function lineWords({ from }: SeedRow): readonly string[] {
  if (from?.ended === undefined) return [];
  const when = dayName(from.ended.at).name;
  if (from.ended.to !== 'kept') return [t('{when} 提前结束验证，没有比较结果', { when })];
  const kept = t('{when} 起保留', { when });
  return from.before === undefined || from.after === undefined ? [kept] : [kept, effectOf(from.before, from.after)];
}

/** Why a line could not be changed, as the host says it, in the window's words. */
export function lineRefusal(error: string): string {
  if (error === 'a line needs words') return t('内容为空');
  if (error === 'that line is not there any more') return t('该行已不在文件中');
  if (error.startsWith('it holds what looks like a key')) return t('内容疑似包含密钥或密码，未保存。行为准则会随每个会话发送给模型');
  const most = /^the seed would be \d+ characters; at most (\d+)$/.exec(error);
  return most === null ? causeOf(error) : t('行为准则最多 {n} 个字符', { n: Number(most[1]) });
}

/** What began a trial, when it was not the words themselves that asked for it. */
export function beganWords({ began }: Pick<TrialView, 'began'>): string {
  return began === 'again' ? t('同一纠正再次出现，自动更新') : began === 'gathered' ? t('根据积累的纠正和决定自动更新') : t('在对话中提出');
}

/** The turns that counted, those of one thing side by side; `with`: it counts together with the one before it here. */
export function together(against: readonly AgainstView[]): (AgainstView & { readonly with: boolean })[] {
  const things = new Map<string, AgainstView[]>();
  for (const one of against) {
    const thing = `${one.session}#${String(one.same ?? one.turn)}`;
    things.set(thing, [...(things.get(thing) ?? []), one]);
  }
  return [...things.values()].flatMap((turns) => turns.map((one, at) => ({ ...one, with: at > 0 })));
}

/** How a trial ended and why: both sides, as the ruler counted them. */
export function endedWords({ ended, before, after, of }: Pick<TrialView, 'ended' | 'before' | 'after' | 'of'>): string | undefined {
  if (ended === undefined || after === undefined) return undefined;
  const n = after.turns;
  if (ended.to === 'changed') return t('验证到第 {n} 轮时内容被修改，来源不明，使用修改后的内容。', { n });
  if (ended.to === 'person') return t('验证到第 {n} 轮时手动修改，使用修改后的内容。', { n });
  if (ended.by === 'person') return n === 0 ? t('尚未使用即手动改回。') : t('验证到第 {n} 轮时手动改回。', { n });
  const was = before === undefined || before.turns === 0 ? t('验证前没有可比较的对话') : t('验证前 {n} 轮 {bad} 次', { n: before.turns, bad: before.bad });
  const words = { n, bad: after.bad, was };
  if (ended.to === 'kept') return t('验证 {n} 轮，撤销、停止或纠正 {bad} 次（{was}），已保留。', words);
  return n < of ? t('验证到第 {n} 轮，撤销、停止或纠正已达 {bad} 次（{was}），次数过多，提前改回。', words) : t('验证 {n} 轮，撤销、停止或纠正 {bad} 次（{was}），次数过多，已改回。', words);
}

/** What came of it: how many turns were undone, stopped or corrected before, and how many since. */
export const effectOf = (before: { readonly bad: number; readonly turns: number }, after: { readonly bad: number; readonly turns: number }): string =>
  before.turns === after.turns
    ? t('撤销、停止、纠正：每 {n} 轮 {before} 次 → {after} 次', { n: after.turns, before: before.bad, after: after.bad })
    : t('撤销、停止、纠正的比例：{before} → {after}', { before: percentOf(before), after: percentOf(after) });
export const percentOf = (count: { readonly bad: number; readonly turns: number }): string => `${String(count.turns === 0 ? 0 : Math.round((count.bad / count.turns) * 100))}%`;
export const costWords = (spent: number): string => t('更新用量 {n} token', { n: tokens(spent) });
