import { describe, expect, it } from 'vitest';

import { goalNews, type Goal } from '@sccode/session/goal';
import { HANDOFF } from '@sccode/session/handoff';

import { appWords, goalBegun } from './appwords.ts';
import { setPrefs } from './prefs.ts';

describe('the program’s words to the model, in the conversation', () => {
  setPrefs({ language: 'zh' });

  it('what the person would want to know: one line in the window’s words', () => {
    expect(appWords('The goal the person set: Ship it.\nTurn 3 of it. Left: 2 turns after this one.')).toBe('目标继续 · 第 3/5 轮');
    expect(appWords('The goal the person set: Ship it.\nTurn 1 of it. Left: 90,000 tokens, 4 turns after this one.')).toBe('目标 · 第 1/5 轮');
    expect(appWords('The goal the person set: Ship it.\nTurn 2 of it. Left: 90,000 tokens.')).toBe('目标继续 · 第 2 轮');
    expect(appWords('A scheduled task (every day at 09:00, set up 2026-12-20). No one is watching this run. Check the dependencies.')).toBe('定时任务：Check the dependencies.');
    expect(appWords('The daily limit for scheduled tasks (300000 tokens, set by the person) is spent; this run ends here.')).toBe('已达到定时任务的每日上限（30 万 token），本次运行到此结束');
    expect(appWords('sccode stopped at 2026-12-23T01:00:00Z and started again at 2026-12-23T01:05:00Z; turn 4 did not finish. No one is watching this run.')).toBe('程序重启后继续第 4 轮');
    expect(appWords('Turn 4 was cut off at 2026-12-23T01:00:00.000Z: sccode stopped.\nThe person chose to go on with it; it is now 2026-12-23T01:05:00.000Z.\nThese calls had begun and no result was recorded; they may have run, in part or whole:\n- c4.2 shell: npm run migrate')).toBe('继续第 4 轮');
    expect(appWords('Turn 4 was cut off at 2026-12-23T01:00:00.000Z: the model service gave no answer (a limit on how often it is asked): 429.\nThe person had set it to go on at 2026-12-23T04:00:00.000Z, when the service said it could be asked again; it is now 2026-12-23T04:00:00.000Z.')).toBe('按设定时间继续第 4 轮');
    expect(appWords('The model service cut that answer off at 16,384 tokens, while you were thinking: nothing was said or done. The turn goes on.')).toBe('回复达到模型的输出上限，已自动继续');
    expect(appWords('That answer held a tool call written as words: it reached no tool, and nothing of it was run. The turn goes on.')).toBe('回复未完成，已自动继续');
    expect(appWords('That answer came back empty: no words and no tool call. The turn goes on.')).toBe('回复未完成，已自动继续');
    expect(appWords('That answer was words on the way, as the model service marks them (commentary), with no tool call in it: nothing was done after them. The turn goes on.')).toBe('回复未完成，已自动继续');
    expect(appWords('That answer ended by naming a next step, with no tool call in it: nothing of that step was done. The turn goes on.')).toBe('回复未完成，已自动继续');
    expect(appWords('A conversation brought in from old SC ("Fix login"), had there on 2026-12-01: material to carry on from, not words of the person.')).toBeUndefined();
    expect(appWords('Background job j3 was stopped (by the person) after 9.1 s: npm run dev\nIt printed nothing.')).toBe('后台命令已停止：npm run dev');
    expect(appWords('Background job j3 (left running by a command that had exited) was stopped (by the person) after 9 s: npm run dev &\nWhat it printed was not collected.')).toBe('后台命令已停止：npm run dev &');
    expect(appWords('Background job j3 (left running by a command that had exited) ended after 9 s: npm run dev &\nWhat it printed was not collected.')).toBe('后台命令已结束：npm run dev &');
    expect(appWords('Background job j4 ended when sccode stopped: npm run dev\nIt printed nothing.')).toBe('sccode 后台停止，命令随之结束：npm run dev');
    expect(appWords('Background job j5 was running when sccode stopped; whether it still runs is not known: npm run dev')).toBe('sccode 后台停止时命令仍在运行，结果不明：npm run dev');
    expect(appWords('Background job j2 ended with exit code 0 after 42 s: npm run build\nIts output (120 bytes) is in /tmp/j2.log.')).toBe('后台命令已结束：npm run build');
    expect(appWords('Background job j3 ended with exit code 1 after 3 s: npm test\nIts output (9 bytes) is in /tmp/j3.log.')).toBe('后台命令失败（退出码 1）：npm test');
    expect(appWords('Member api docs: done, 7 steps. It edited a.md.\n\nAll checked.')).toBe('成员 api docs 已结束 · 7 步');
    expect(appWords('Member web: failed (rate limited), 1 step.')).toBe('成员 web 未完成 · 1 步');
  });

  it('what only the model needs (its memory, the budget, a setting changed, a handoff asked for): not shown', () => {
    expect(appWords('Working memory: about 52% of 128,000 tokens in use; at 80% you are asked for a handoff.')).toBeUndefined();
    expect(appWords('Budget: 40,000 of 200,000 tokens left.')).toBeUndefined();
    expect(appWords('The person has stepped away: questions to them are not answered until they are back.')).toBeUndefined();
    expect(appWords('Since this part of the conversation began, some of what you were told at its start has changed. As it is now:\n\n…')).toBeUndefined();
    expect(appWords(HANDOFF)).toBeUndefined();
  });

  it('a goal’s own words where they begin it, whole; not again at its later turns', () => {
    const goal = { text: 'Make the tests pass.\nTurn off nothing.', budget: { turns: 5 }, state: 'active' } as Goal;
    expect(goalBegun(goalNews(goal, { turns: 0, minutes: 0, tokens: 0 }))).toBe('Make the tests pass.\nTurn off nothing.');
    expect(goalBegun(goalNews(goal, { turns: 1, minutes: 3, tokens: 900 }))).toBeUndefined();
    expect(goalBegun('Turn 1 of it.')).toBeUndefined();
  });
});
