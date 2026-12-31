import { afterEach, describe, expect, it } from 'vitest';

import { grownLine, refusal } from './grown.ts';
import { setPrefs } from './prefs.ts';

describe('the change history, as the person reads it', () => {
  afterEach(() => setPrefs({ language: 'zh' }));

  it('each kind of change the host keeps, and a take-back of one', () => {
    expect(grownLine('remember (decision): tabs, not spaces')).toBe('新增决定：tabs, not spaces');
    expect(grownLine('changes found after turn 3 of session 20261217T063759Z-5525')).toBe('第 3 轮后技能或笔记有修改');
    expect(grownLine('seed on trial: shorter answers')).toBe('开始验证：shorter answers');
    expect(grownLine('seed trial ended: the old seed is back (2 of 5 turns undone): shorter answers')).toBe('验证结束，已改回（2 of 5 turns undone）：shorter answers');
    expect(grownLine('brought in from scream-code: 4 notes, 2 skills')).toBe('从 scream-code 导入 4 条笔记、2 个技能');
    expect(grownLine('the person took back: remember (fact): uses pnpm')).toBe('已撤销：新增事实：uses pnpm');
    expect(grownLine('notes tidied: 1 moved, 2 merged, 0 retired')).toBe('整理笔记：合并 2 条，移动 1 条');
    expect(grownLine('notes tidied: 0 moved, 0 merged, 1 retired')).toBe('整理笔记：裁剪 1 条');
    expect(grownLine('the person forgot (decision): tabs, not spaces')).toBe('删除笔记：tabs, not spaces');
    expect(grownLine('seed trial ended: the new seed stays (10% before, 5% after): shorter answers')).toBe('验证结束，已保留（10% before, 5% after）：shorter answers');
    expect(grownLine('the person ended the seed trial, the old seed is back: shorter answers')).toBe('手动结束验证，已改回：shorter answers');
    expect(grownLine('changes found before turn 4 of session 20261217T063759Z-5525')).toBe('第 4 轮前的手动修改');
    expect(grownLine('the person installed the skill review (from https://example.com/a/b.git)')).toBe('安装技能 review（来自 https://example.com/a/b.git）');
    expect(grownLine('the person removed the skill review')).toBe('移除技能 review');
    expect(grownLine('the person turned off the skill review')).toBe('裁剪技能 review');
    expect(grownLine('the person turned on the skill review')).toBe('恢复技能 review');
    expect(grownLine('changes found before the person changed a skill')).toBe('修改技能前手动修改的内容');
    expect(grownLine('changes found before the person changed a note')).toBe('修改笔记前手动修改的内容');
    expect(grownLine('changes found before the notes were tidied')).toBe('整理笔记前手动修改的内容');
    expect(grownLine('changes found before installing a skill')).toBe('安装技能前手动修改的内容');
    expect(grownLine('changes made in turn 3 of session 20261217T063759Z-5525')).toBe('第 3 轮中 Agent 修改了技能');
    expect(grownLine('changes found during turn 3 of session 20261217T063759Z-5525')).toBe('第 3 轮期间技能或笔记有修改');
    expect(grownLine('the seed was found changed after turn 3 of session 20261217T063759Z-5525')).toBe('第 3 轮后行为准则有修改');
    expect(grownLine('seed trial ended: the seed was found changed after turn 3 of session s, and stands (shorter answers)')).toBe('验证结束：第 3 轮后内容被修改，使用修改后的内容');
    expect(grownLine('the seed explains itself in the words of this version')).toBe('行为准则开头的说明文字已更新');
    expect(grownLine('changes found before a skill was put back')).toBe('恢复技能前手动修改的内容');
    expect(grownLine('the person put back the skill release notes')).toBe('恢复技能 release notes');
    expect(grownLine('the skill review is back as it was before: its scripts did not work in 3 turns in a row')).toBe('技能 review 已恢复到之前的版本');
    expect(grownLine('something new\nwith more')).toBe('something new');
  });

  it('in English, the same facts as sentences', () => {
    setPrefs({ language: 'en' });
    expect(grownLine('remember (decision): tabs, not spaces')).toBe('Added a decision: tabs, not spaces');
    expect(grownLine('remember (environment): node 24')).toBe('Added an environment detail: node 24');
    expect(grownLine('remember (habit): short commits')).toBe('Added (habit): short commits');
    expect(grownLine('changes found after turn 3 of session 20261217T063759Z-5525')).toBe('Skills or notes changed after turn 3');
    expect(grownLine('changes found before taking one back')).toBe('Edited manually before an undo');
    expect(grownLine('seed on trial: shorter answers')).toBe('Trial begun: shorter answers');
    expect(grownLine('seed trial ended: the person changed the seed')).toBe('Trial ended: the manually edited version is used');
    expect(grownLine('seed trial ended: the old seed is back (2 of 5 turns undone): shorter answers')).toBe('Trial ended; reverted (2 of 5 turns undone): shorter answers');
    expect(grownLine('brought in from scream-code: 4 notes, 2 skills')).toBe('Imported from scream-code: 4 notes, 2 skills');
    expect(grownLine('brought in from scream-code: 1 notes, 1 skills')).toBe('Imported from scream-code: 1 note, 1 skill');
    expect(grownLine('the person took back: remember (fact): uses pnpm')).toBe('Undone: Added a fact: uses pnpm');
    expect(grownLine('something new\nwith more')).toBe('something new');
  });

  it('why a take-back was refused: in Chinese, or in English the host’s own sentence', () => {
    expect(refusal('that change is already undone')).toBe('此修改已撤销');
    expect(refusal('no such change')).toBe('no such change');
    setPrefs({ language: 'en' });
    expect(refusal('that change is already undone')).toBe('This change is already undone');
    expect(refusal('a later change touched the same lines; take that one back first')).toBe('A later change modified the same lines; undo that one first');
    expect(refusal('no such change')).toBe('no such change');
  });
});
