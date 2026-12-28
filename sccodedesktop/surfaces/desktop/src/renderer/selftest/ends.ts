/**
 * The self-test's part of a turn whose last answer named a next step and took none, however often it was asked on: the
 * line it ends with says so and has the key to go on; the lists, the member's row and branch, and the task say it too.
 */

import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { openSessions } from '../sessionsview.ts';
import { actions, BENCH, getState } from '../store.ts';
import { openTasks } from '../taskview.ts';
import { aligned } from './aligned.ts';
import { keyIn, openCrew, pause, present, running, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).at(-1)?.textContent ?? '';
const ask = async (text: string): Promise<void> => {
  typeIn(text);
  await pause(60);
  keyIn('Enter');
  await until(running, 5000);
  await until(() => !running(), 30_000);
  await pause(300);
};
const GOES = '.foot [data-act="continue-turn"]';
const TASK = '核对登录日志';

export const walk: AreaWalk = {
  titles: {
    'ends-named': '最後的回覆只說了下一步：末尾一行說出來，有「继续」',
    'ends-said': '寫著最後的回覆只說明了下一步，未執行',
    'ends-key': '有「继续」，沒有「重试本轮」',
    'ends-aligned': '左緣和文字對齊',
    'ends-english': '英文，窄窗口，淺色',
    'ends-in': '沒有超出窗口',
    'ends-went-on': '按「继续」：新的一輪從那裡做下去',
    'ends-answered': '有了回答，那個按鍵沒了',
    'ends-member': '成員停在同樣的地方：派給它的那一行寫著',
    'ends-member-row': '寫著未執行下一步',
    'ends-member-card': '展開後也寫著，不是綠點',
    'ends-branch': '兩個成員，其中一個停在那裡：它的分支上寫著',
    'ends-branch-only': '只有它寫著未執行下一步，另一個是已完成',
    'ends-list': '会话列表裡那一行',
    'ends-row': '寫著未執行下一步，在它最後說的話前面',
    'ends-bench': '工作台最近結束的',
    'ends-bench-row': '寫著未執行下一步，不是綠點',
    'ends-task': '定時任務：上一次運行同樣結束',
    'ends-task-row': '在需要處理的一組，寫著未執行下一步',
    'ends-task-day': '今天那一點說的是未做完，不是已完成',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    await actions.choose('mode', 'trust');
    await ask('未完：看一下登录接口的日志');
    await step('ends-named', [
      ['ends-said', () => words('.foot').includes('最后的回复只说明了下一步，未执行')],
      ['ends-key', () => present(GOES) && !present('.foot [data-act="retry-turn"]')],
      ['ends-aligned', () => aligned('.foot')],
    ]);
    await sizeTo(380, 760);
    setPrefs({ language: 'en', theme: 'light' });
    await pause(400);
    await step('ends-english', [['ends-in', () => document.documentElement.scrollWidth <= innerWidth && words('.foot').includes('named a next step')]]);
    setPrefs({ language: 'zh', theme: 'dark' });
    await sizeTo();
    document.querySelector<HTMLElement>(GOES)?.click();
    await until(running, 5000);
    await until(() => !running(), 20_000);
    await pause(300);
    await step('ends-went-on', [['ends-answered', () => words('.msg.agent .md').includes('日志中没有错误') && !present(GOES) && !words('.foot').includes('未执行')]]);
    await ask('成员未完');
    const given = (): HTMLElement | undefined => all('.step-row').findLast((row) => (row.textContent ?? '').includes('派给成员'));
    // The turn's own line stays a moment after it ended; the row of its step comes in its place.
    await until(() => given() !== undefined, 5000);
    given()?.querySelector<HTMLElement>('.stretch-line')?.click();
    await until(() => present('.member-card'), 3000);
    await pause(300);
    await step('ends-member', [
      ['ends-member-row', () => (given()?.textContent ?? '').includes('未执行下一步')],
      ['ends-member-card', () => words('.member-card').includes('未执行下一步') && !present('.member-card .dot.ok')],
    ]);
    await ask('成员未完，两个');
    await openCrew();
    const branches = (): string[] => all('.crew .branch-meta').map((one) => one.textContent ?? '');
    await step('ends-branch', [['ends-branch-only', () => branches().length === 2 && branches()[0]!.includes('未执行下一步') && !branches()[1]!.includes('未执行') && all('.crew .branch-line > .slot .dot.ok').length <= 1]]);

    // Left as it ended, for the lists.
    await actions.newSession(bridge.selftestProject);
    await ask('未完：核对刷新令牌的日志');
    const session = getState().active;
    openSessions();
    await until(() => present(`.panel [data-session="${session}"], .panel .session-row`), 5000);
    await pause(400);
    await step('ends-list', [['ends-row', () => all('.panel').some((one) => /未执行下一步 · 我来看一下登录接口的日志/.test(one.textContent ?? ''))]]);
    closeSmallWindow();
    actions.activate(BENCH);
    const ended = (): HTMLElement | undefined => all(`[data-sec="ended"] li[data-of="${session}"]`)[0];
    await until(() => ended() !== undefined, 5000);
    await pause(600);
    await step('ends-bench', [['ends-bench-row', () => (ended()?.textContent ?? '').includes('未执行下一步') && ended()!.querySelector('.dot.ok') === null]]);

    const saved = await actions.ask({ kind: 'save-schedule', set: { name: TASK, task: '未完：核对登录日志', project: bridge.selftestProject, every: { kind: 'day', at: '03:00' }, budget: 200_000 } });
    if (!('schedule' in saved)) throw new Error(`the task was not saved: ${JSON.stringify(saved)}`);
    await actions.ask({ kind: 'run-schedule', schedule: saved.schedule.id });
    await pause(4000);
    openTasks({ page: 'list' });
    const row = (): HTMLElement | undefined => all('[data-schedule]').find((one) => (one.textContent ?? '').includes(TASK));
    await until(() => (row()?.textContent ?? '').includes('未执行下一步'), 10_000);
    await step('ends-task', [
      ['ends-task-row', () => (row()?.textContent ?? '').includes('未执行下一步') && row()?.dataset['stand'] === 'needs'],
      ['ends-task-day', () => /：1 次未完成$/.test(document.querySelector(`[data-past="${row()?.dataset['schedule'] ?? ''}"] .days`)?.getAttribute('aria-label') ?? '')],
    ]);
    closeSmallWindow();
    await actions.ask({ kind: 'remove-schedule', schedule: saved.schedule.id });
    // A session in front again: a workbench that stays open keeps in their places those that ended meanwhile.
    await actions.newSession(bridge.selftestProject);
  },
};
