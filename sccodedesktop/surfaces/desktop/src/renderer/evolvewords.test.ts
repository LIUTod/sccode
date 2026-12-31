import { afterEach, describe, expect, it } from 'vitest';

import type { LearningView, LearntView, LimbProof, LimbView, RunCount, WatchView } from '@sccode/session/protocol';

import { beforeAfter, capRefused, cutWords, kindsIn, learntWords, lineWords, lowOf, placeWords, proofRows, proofWords, usesWords, waitsWords, watchWords } from './evolvewords.ts';
import { setPrefs } from './prefs.ts';

afterEach(() => setPrefs({ language: 'zh' }));

const limb = (more: Partial<LimbView> = {}): LimbView => ({ id: 'a', kind: 'skill', name: '运行测试', state: 'on', at: '2020-12-20T04:00:00Z', changed: '2020-12-21T04:00:00Z', by: 'agent', ...more });
const run = (steps: number, tests: RunCount['tests'] = 'passed'): RunCount => ({ steps, failed: 0, tokens: 1000, ms: 1000, tests });
const redone = (came: 'better' | 'same' | 'worse', withIt: readonly RunCount[] = [run(4), run(5), run(30)]): LimbProof => ({
  how: 'redone',
  at: '2020-12-20T04:00:00Z',
  came,
  tasks: [
    { words: '给优惠券加上有效期', session: 's', turn: 1, without: [run(8), run(9), run(8)], with: withIt, came },
    { words: '调整首页标题', session: 's', turn: 2, other: true, without: [run(3)], with: [run(3)], came: 'same' },
  ],
});

describe('under a branch’s name', () => {
  it('says how often it was used, or since when it is there, or whose it is', () => {
    expect([
      lowOf(limb({ uses: { count: 6 } })),
      lowOf(limb({ uses: { count: 0 } })),
      lowOf(limb({ kind: 'schedule', uses: { count: 2 } })),
      lowOf(limb({ kind: 'rule', by: 'person' })),
      lowOf(limb({ kind: 'note' })),
    ]).toEqual(['技能 · 用过 6 次', '技能 · 尚未使用', '定时任务 · 运行 2 次', '准则 · 手动添加', 'Agent 笔记 · 2020-12-20']);
  });

  it('says where it stands when that is not simply in use, and when it was cut', () => {
    expect([lowOf(limb({ state: 'trying', uses: { count: 0 } })), lowOf(limb({ state: 'trying', uses: { count: 2 } })), lowOf(limb({ state: 'cut', uses: { count: 2 } }))]).toEqual(['技能 · 验证中', '技能 · 验证中 · 用过 2 次', '技能 · 已裁剪 · 2020-12-21']);
  });

  it('counts the kinds of a bough, none of what it has not', () => {
    expect(kindsIn([limb(), limb(), limb({ kind: 'note' }), limb({ kind: 'schedule' })])).toBe('技能 2 · 笔记 1 · 定时 1');
  });
});

describe('what stands behind it', () => {
  it('where it came from: the session, the turn, the day, as far as they are known', () => {
    expect(placeWords({ words: 'w', title: '修复购物车', turn: 3, at: '2020-12-20T04:00:00Z' })).toBe('修复购物车 · 第 3 轮 · 2020-12-20');
    expect(placeWords({ words: 'w' })).toBe('');
  });

  it('how it was proved: what came of it, and the tests where there were any', () => {
    expect(proofWords(redone('better'), 'on')).toBe('在项目副本中重做了 2 个以前的任务，有改善。测试全部通过。');
    expect(proofWords(redone('worse', [run(4, 'failed')]), 'cut')).toBe('在项目副本中重做了 2 个以前的任务，结果变差。');
    // Too few runs a side to say anything of it: the ruler leaves it open, and no comparison is claimed.
    const once = (without: number, its: number): LimbProof => ({ how: 'redone', came: 'same', at: '2020-12-24T04:00:00Z', tasks: [{ session: 's', turn: 1, words: 'a', came: 'same', without: Array.from({ length: without }, () => run(8)), with: Array.from({ length: its }, () => run(5)) }] });
    expect([proofWords(once(1, 1), 'trying'), proofWords(once(2, 1), 'trying')]).toEqual(Array(2).fill('在项目副本中重做了 1 个以前的任务，次数不足，尚无结论。'));
    expect(proofWords(once(2, 2), 'trying')).toBe('在项目副本中重做了 1 个以前的任务，没有明显差别。测试全部通过。');
    expect(proofWords({ how: 'work', turns: 12, bad: 1 }, 'on')).toBe('无法重做，按实际使用的情况判断：12 轮中，撤销、停止或纠正 1 次。');
    expect(proofWords({ how: 'work', turns: 0, bad: 0 }, 'trying')).toBe('无法重做，按实际使用的情况判断；尚未使用。');
    expect([proofWords(undefined, 'trying'), proofWords(undefined, 'on')]).toEqual(['尚无验证结果。', undefined]);
  });

  it('each task by the run in the middle: one that went astray does not stand for the others', () => {
    expect(proofRows(redone('better'))).toEqual([
      { task: '给优惠券加上有效期', other: false, before: '8 步', after: '5 步' },
      { task: '调整首页标题', other: true, before: '3 步', after: '3 步' },
    ]);
    expect(proofRows(redone('worse', [run(4, 'failed'), run(4, 'failed'), run(5)]))[0]!.after).toBe('4 步，测试未通过');
    expect(proofRows({ how: 'work', turns: 1, bad: 0 })).toEqual([]);
    expect(proofRows(redone('same', []))[0]!.after).toBe('—');
  });

  it('how often it was used and when last; nothing for what is not counted', () => {
    expect([usesWords(limb({ uses: { count: 6, last: '2020-12-24T04:00:00Z' } })), usesWords(limb({ uses: { count: 0 } })), usesWords(limb({ kind: 'note' }))]).toEqual(['用过 6 次，最近一次：2020-12-24', '尚未使用', undefined]);
  });

  it('by whom it was cut, and when', () => {
    expect((['person', 'ruler', 'agent'] as const).map((by) => cutWords({ by, at: '2020-12-24T04:00:00Z' }))).toEqual(['手动裁剪 · 2020-12-24', '验证未通过，自动裁剪 · 2020-12-24', '由 Agent 裁剪 · 2020-12-24']);
    const said = (more: Partial<Parameters<typeof cutWords>[0]>): string => cutWords({ by: 'ruler', at: '2020-12-24T04:00:00Z', ...more });
    expect([said({ code: 'redone' }), said({ code: 'worse', turns: 5, bad: 3 }), said({ code: 'broke', turns: 3 }), said({ code: 'trial', turns: 20, bad: 6 }), said({ code: 'unreadable' }), said({ code: 'replaced' }), said({ by: 'agent', code: 'removed' }), said({ by: 'person', code: 'removed' }), said({ by: 'agent', code: 'said' })]).toEqual([
      '重做以前的任务，结果变差，自动裁剪 · 2020-12-24',
      '5 轮中，撤销、停止或纠正 3 次，自动裁剪 · 2020-12-24',
      '脚本连续 3 轮未能运行，自动裁剪 · 2020-12-24',
      '行为准则修改后的 20 轮中，撤销、停止或纠正 6 次，已恢复原内容 · 2020-12-24',
      '技能文件无法使用 · 2020-12-24',
      '已由其他条目取代 · 2020-12-24',
      '由 Agent 删除 · 2020-12-24',
      '手动删除 · 2020-12-24',
      '由 Agent 裁剪 · 2020-12-24',
    ]);
  });
});

it('a way found: how earlier tasks went before, and how with it; nothing where none was done again', () => {
  expect(beforeAfter({ proof: redone('better') })).toEqual({ before: '2 个以前的任务，共 11 步', after: '2 个以前的任务，共 8 步' });
  expect([beforeAfter({}), beforeAfter({ proof: { how: 'work', turns: 0, bad: 0 } })]).toEqual([undefined, undefined]);
});

describe('learning', () => {
  it('what is looked at: its project, how often, in how many sessions', () => {
    const watch = (more: Partial<WatchView> = {}): WatchView => ({ id: 'w', words: 'npm test', why: 'failed', times: 3, sessions: ['a', 'b'], ...more });
    expect([watchWords(watch({ project: '/w/shop' })), ...(['corrected', 'undone', 'stopped', 'repeated'] as const).map((why) => watchWords(watch({ why, sessions: ['a'] })))]).toEqual(['shop · 失败 3 次 · 2 个会话', '纠正 3 次', '撤销 3 次', '停止 3 次', '提出 3 次']);
  });

  it('what came of it: what was made, what was let go, what it used; how it ended when that was not of itself', () => {
    const learnt = (more: Partial<LearntView> = {}): LearntView => ({ at: '2020-12-24T04:00:00Z', session: 's', tokens: 140_000, made: [], dropped: 0, ended: 'finished', ...more });
    expect([learntWords(learnt()), learntWords(learnt({ made: [{ name: '运行测试' }], dropped: 1 })), learntWords(learnt({ made: [{ name: '运行测试' }, { name: '发布前检查' }], ended: 'budget' }))]).toEqual([
      '没有新增条目 · 14 万 token',
      '新增或修改「运行测试」 · 1 项没有改善，未保留 · 14 万 token',
      '已达到每日上限 · 新增或修改「运行测试」等 2 项 · 14 万 token',
    ]);
  });

  it('why it waits, in a sentence that says what is so; nothing while it does not', () => {
    const said = (waits: LearningView['waits']): string | undefined => waitsWords(waits, 60_000);
    expect([said('battery'), said(undefined)]).toEqual(['正在使用电池，接通电源后开始。', undefined]);
    expect((['busy', 'recent', 'nothing', 'spent', 'failed', 'model'] as const).map(said)).toEqual([
      '有会话正在运行或等待处理，结束后再开始。',
      '距上次使用不足 20 分钟，满 20 分钟后开始。',
      '暂无新增内容，有新增时开始。',
      '今天剩余的用量不足一次学习所需的 6 万 token，明天继续。',
      '今天的学习未完成，明天自动重试。',
      '没有可用的模型。',
    ]);
    setPrefs({ language: 'en' });
    expect(said('spent')).toBe('What is left of today’s limit is less than the 60K tokens one run needs; continues tomorrow.');
  });

  it('a limit with which it would never begin is not taken, and the least there can be is said', () => {
    expect([capRefused('5 万', 60_000), capRefused('0', 60_000), capRefused('60,000', 60_000), capRefused('100 万', 60_000)]).toEqual(['每日上限至少为 6 万 token，即一次学习所需的用量', '填写 token 数，例如 1,000,000', undefined, undefined]);
  });
});

describe('under an answer', () => {
  it('what was used, all in one line; what was added, a line for each kind', () => {
    expect(lineWords([limb({ uses: { count: 2 } })], [])).toEqual([{ limb: 'a', words: '使用了技能「运行测试」', low: '用过 2 次' }]);
    expect(lineWords([limb({ uses: { count: 2 } }), limb({ id: 'b', name: '发布前检查' })], [])).toEqual([{ limb: 'a', words: '使用了技能「运行测试」「发布前检查」' }]);
    expect(lineWords([], [limb(), limb({ id: 'r', kind: 'rule', name: '先说结论' }), limb({ id: 't', kind: 'schedule', name: '周报' })]).map(({ words }) => words)).toEqual(['新增技能「运行测试」', '新增准则「先说结论」', '新增定时任务「周报」']);
  });

  it('a note says so where it is kept, and nothing is said of nothing', () => {
    expect([lineWords([], [limb({ kind: 'note' })]), lineWords([], [])]).toEqual([[], []]);
  });
});

it('one is one in English', () => {
  setPrefs({ language: 'en' });
  expect([lowOf(limb({ uses: { count: 1 } })), lowOf(limb({ state: 'trying', kind: 'schedule', uses: { count: 2 } })), usesWords(limb({ uses: { count: 0 } })), lineWords([limb()], [])[0]!.words, proofWords({ how: 'work', turns: 1, bad: 1 }, 'on')]).toEqual(['Skill · used 1 time', 'Task · on trial · run 2 times', 'Not used yet', 'Used the skill “运行测试”', 'Cannot be done again, so it is judged by actual use: undone, stopped or corrected 1 time in 1 turn.']);
});
