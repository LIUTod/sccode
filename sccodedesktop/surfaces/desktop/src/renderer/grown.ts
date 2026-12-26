/** The history of what grows, in the person's words: the host keeps its records in English. */

import { phrase, t } from './i18n.ts';
import { tidyCounts } from './notesrows.ts';

/** The kinds of note, translated where they are shown. */
export const NOTE_NAMES: Readonly<Record<string, string>> = { fact: phrase('事实'), decision: phrase('决定'), correction: phrase('更正'), environment: phrase('环境') };

/** A note written down, by its kind: one sentence each, so each language can say it its own way. */
const NOTED: Readonly<Record<string, string>> = {
  fact: phrase('新增事实：{note}'),
  decision: phrase('新增决定：{note}'),
  correction: phrase('新增更正：{note}'),
  environment: phrase('新增环境信息：{note}'),
};

/** A change in the history as the person reads it: the host keeps its records in English, the window says them. */
export function grownLine(message: string): string {
  const first = message.split('\n')[0] ?? '';
  const match = (pattern: RegExp): RegExpExecArray | null => pattern.exec(first);
  let found: RegExpExecArray | null;
  if ((found = match(/^the person took back: (.*)$/)) !== null) return t('已撤销：{change}', { change: grownLine(found[1]!) });
  if ((found = match(/^remember \((\w+)\): (.*)$/)) !== null) {
    const sentence = NOTED[found[1]!];
    return sentence === undefined ? t('新增{kind}：{note}', { kind: found[1]!, note: found[2]! }) : t(sentence, { note: found[2]! });
  }
  if ((found = match(/^changes found after turn (\d+) of session \S+$/)) !== null) return t('第 {n} 轮后技能或笔记有变更', { n: found[1]! });
  if ((found = match(/^changes made in turn (\d+) of session \S+$/)) !== null) return t('第 {n} 轮中 Agent 修改了技能', { n: found[1]! });
  if ((found = match(/^changes found during turn (\d+) of session \S+$/)) !== null) return t('第 {n} 轮期间技能或笔记有变更', { n: found[1]! });
  if ((found = match(/^changes found before turn (\d+) of session \S+$/)) !== null) return t('第 {n} 轮前的手动修改', { n: found[1]! });
  if (first === 'changes found before installing a skill') return t('安装技能前的手动修改');
  if (first === 'changes found before the person changed a skill') return t('更改技能前的手动修改');
  if (first === 'changes found before a skill was put back') return t('恢复技能前的手动修改');
  if ((found = match(/^the person put back the skill (.*)$/)) !== null) return t('恢复技能 {name}', { name: found[1]! });
  if ((found = match(/^the skill (.+?) is back as it was before: /)) !== null) return t('技能 {name} 已恢复到之前的版本', { name: found[1]! });
  if ((found = match(/^the person installed the skill (.*?) \(from (.*)\)$/)) !== null) return t('安装技能 {name}（来自 {where}）', { name: found[1]!, where: found[2]! });
  if ((found = match(/^the person removed the skill (.*)$/)) !== null) return t('移除技能 {name}', { name: found[1]! });
  if ((found = match(/^the person turned (on|off) the skill (.*)$/)) !== null) return found[1] === 'on' ? t('启用技能 {name}', { name: found[2]! }) : t('停用技能 {name}', { name: found[2]! });
  if (first === 'changes found before taking one back') return t('撤销前的手动修改');
  if (first === 'changes found before a seed trial') return t('试用前的手动修改');
  if (first === 'changes found before a seed trial ended') return t('结束试用前的手动修改');
  if (first === 'changes found before the notes were tidied') return t('整理笔记前的手动修改');
  if (first === 'changes found before the person changed a note' || first === 'changes found before a note was taken out' || first === 'changes found before a note was let go') return t('更改笔记前的手动修改');
  if (first === 'changes found before notes and skills were brought in') return t('导入前的手动修改');
  if (first === 'changes found at the first look') return t('启动时已有的修改');
  if ((found = match(/^notes went along with their project: (.*) to (.*)$/)) !== null) return found[1] === found[2] ? t('项目 {name} 的文件夹已移动，笔记随之移动', { name: found[2]! }) : t('项目 {from} 重命名为 {to}，笔记随之移动', { from: found[1]!, to: found[2]! });
  if (first === 'the home as it began') return t('开始使用|step');
  if (first === 'the person changed the seed') return t('手动修改工作方式');
  if ((found = match(/^the person forgot \(\w+\): (.*)$/)) !== null) return t('删除笔记：{note}', { note: found[1]! });
  if ((found = match(/^note\.drop \(\w+\): (.*) \(.*\)$/)) !== null) return t('停用笔记：{note}', { note: found[1]! });
  if ((found = match(/^notes tidied: (\d+) moved, (\d+) merged, (\d+) retired$/)) !== null) {
    const [moved, merged, retired] = [Number(found[1]), Number(found[2]), Number(found[3])] as const;
    return t('整理笔记：{done}', { done: tidyCounts({ merged, moved, retired }) });
  }
  if ((found = match(/^seed on trial: (.*)$/)) !== null) return t('试用新的工作方式：{change}', { change: found[1]! });
  if ((found = match(/^the seed was found changed after turn (\d+) of session \S+$/)) !== null) return t('第 {n} 轮后工作方式有变更', { n: found[1]! });
  if ((found = match(/^seed trial ended: the seed was found changed after turn (\d+) /)) !== null) return t('工作方式试用结束：第 {n} 轮后发现变更，已采用变更后的版本', { n: found[1]! });
  if (first.startsWith('seed trial ended: the person changed the seed')) return t('工作方式试用结束：已采用手动修改的版本');
  if ((found = match(/^seed trial ended: the new seed stays \((.*?)\): (.*)$/)) !== null) return t('工作方式试用结束，已保留（{why}）：{change}', { why: found[1]!, change: found[2]! });
  if ((found = match(/^the person ended the seed trial, the old seed is back: (.*)$/)) !== null) return t('工作方式试用已手动结束，已恢复原版本：{change}', { change: found[1]! });
  if ((found = match(/^seed trial ended: the old seed is back \((.*?)\): (.*)$/)) !== null) return t('工作方式试用结束，已恢复原版本（{why}）：{change}', { why: found[1]!, change: found[2]! });
  if ((found = match(/^brought in from scream-code: (\d+) notes, (\d+) skills$/)) !== null) return t('从 scream-code 导入 {notes} 条笔记、{skills} 个技能', { notes: Number(found[1]!), skills: Number(found[2]!) });
  return first;
}

/** What the host says when a change cannot be taken back, as the person reads it (in English: the host's own sentence). */
const REVERT_REFUSED: Readonly<Record<string, string>> = {
  'a later change touched the same lines; take that one back first': phrase('之后的变更修改了相同内容，需先撤销该变更'),
  'that change is already undone': phrase('此变更已撤销'),
};

/** Why a take-back was refused, in the person's language; anything else the host says, as it says it. */
export const refusal = (error: string): string => {
  const known = REVERT_REFUSED[error];
  return known === undefined ? error : t(known);
};
