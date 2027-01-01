/**
 * The self-test's part of a goal, from how far it may go to each of its ends: written with no limit and with a check;
 * the check run by the program, each time as the session's permission has it, not passed and then passed; at work with no
 * limit; and what the line its last turn ends with says, also of one that nothing was done for, and of one that failed.
 */

import { bridge } from '../bridge.ts';
import { keyOf } from '../keyed.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { actions, BENCH, getState, questionsIn } from '../store.ts';
import { aligned } from './aligned.ts';
import { approveAll, armed, keyIn, pause, present, running, setField, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).at(-1)?.textContent ?? '';
/** Passes once the file has the limit. Not `grep` by itself: a command that only looks (`hands/lock/looks.ts`) runs unasked where the system shuts commands in, as on Linux, and there would be no card to look at. */
const CHECK = 'env grep 5_000 src/limit.ts';
/** Nothing sticks out of the window, and what stands in a line stands in one. */
const fits = (line: string) => (): boolean => document.documentElement.scrollWidth <= innerWidth && aligned(line);
/**
 * Says yes to everything the session asks but what is looked for, until that one's card is there. Told apart by the
 * question itself: its card is drawn a moment after it came, on a slow computer a good while.
 */
async function untilAsked(looked: (text: string) => boolean): Promise<boolean> {
  const waits = (): boolean => questionsIn(getState(), getState().active).some((one) => one.kind === 'key' && looked(one.text));
  return (await until(() => waits() || (approveAll(), false), 20_000)) && until(() => present('.capsule .ask .cmd'), 5000);
}

async function opened(mode: 'careful' | 'trust'): Promise<string> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', mode);
  await pause(200);
  return getState().active;
}
/** A goal given to a new session where nothing waits for approval. */
async function given(text: string, budget: { readonly turns?: number } = {}): Promise<string> {
  const session = await opened('trust');
  await actions.setGoal(text, budget, false, session);
  await until(running, 5000);
  return session;
}
const over = async (): Promise<boolean> => {
  const said = await until(() => !running() && present('.foot .foot-goal'), 40_000);
  await pause(400);
  return said;
};
const openGoal = async (): Promise<void> => {
  if (!present('.pop.goal')) all('.capsule .pick.goal')[0]?.click();
  await until(() => present('.pop.goal'), 3000);
  await pause(300);
};
const closeGoal = async (): Promise<void> => {
  if (present('.pop.goal')) all('.capsule .pick.goal')[0]?.click();
  await until(() => !present('.pop.goal'), 2000);
};

export const walk: AreaWalk = {
  titles: {
    'goal-free': '目標：三項都是 0，填了完成檢查',
    'goal-free-said': '三項都寫著不限，可以開始',
    'goal-free-check': '檢查是一條命令，在上限下面一行',
    'goal-in': '沒有超出窗口，一行裡的都對齊',
    'goal-free-narrow': '同樣的，英文，淺色，380 寬',
    'goal-check-asks': '「默认」下：檢查命令和別的命令一樣等批准',
    'goal-check-own': '卡片上就是那條檢查命令',
    'goal-not-passed': '第一次沒有通過，Agent 接著改',
    'goal-says-not': '小窗寫著未通過，目標還在進行',
    'goal-passed': '改好以後第二次通過，這一輪結束',
    'goal-end-passed': '末尾一行：目標已完成，檢查已通過',
    'goal-says-passed': '小窗寫著第 2 次運行通過，不限的各項沒有進度條',
    'goal-passed-light': '同樣的，淺色，380 寬',
    'goal-steps': '這一輪的步驟',
    'goal-steps-check': '第一次寫著沒有通過，第二次寫著已通過，裡面是那條命令',
    'goal-runs': '不限的目標在進行',
    'goal-runs-count': '膠囊寫已做的輪數，小窗寫不限，沒有算錯的數',
    'goal-bench': '工作台上不限的目標',
    'goal-bench-count': '寫著已做的輪數',
    'goal-word': '沒有設檢查的完成了',
    'goal-end-word': '末尾一行：Agent 的判斷，未設檢查；小窗也寫著',
    'goal-needs': '需要人的，淺色，380 寬',
    'goal-end-needs': '末尾一行：目標需要你處理',
    'goal-out': '到了設的上限',
    'goal-end-out': '末尾一行：到上限，尚未完成，是哪一項',
    'goal-out-english': '同樣的，英文，380 寬',
    'goal-idle': '連續三輪沒有一個步驟：暫停',
    'goal-end-idle': '末尾一行和小窗都寫著原因，能繼續',
    'goal-idle-bench': '工作台：在等人處理的裡面',
    'goal-idle-row': '寫著原因',
    'goal-stopped': '繼續以後按停止',
    'goal-end-stopped': '寫著已停止，目標已暫停，尚未完成',
    'goal-after': '人說了別的',
    'goal-after-none': '末尾一行不再說目標',
    'goal-failed': '這一輪失敗了',
    'goal-failed-said': '卡片裡寫著目標已暫停，尚未完成',
    'goal-waits': '連不上模型服務',
    'goal-waits-said': '卡片裡寫著目標什麼時候重試',
    'goal-asked': '模型設的目標：問人的卡片',
    'goal-asked-check': '目標、上限、檢查、項目各一行，用窗口的語言',
    'task-asked': '模型設的定時任務：問人的卡片', 'task-asked-said': '名稱在最前面，權限、時間、上限、項目各一行', 'task-asked-theme': '另一種明暗',
  },
  async run({ step }) {
    // Written: no limit at all, and a check. The session asks for approval each time, as a new one does.
    await opened('careful');
    typeIn('/goal 给刷新请求加上 5 秒超时');
    await pause(200);
    keyIn('Enter');
    await until(() => present('.goal-line'), 3000);
    setField('.goal-line .goal-limit input', '0');
    setField('.goal-check input', CHECK);
    await pause(200);
    await step('goal-free', [
      ['goal-free-said', () => all('.goal-line .goal-free').map((one) => one.textContent).join() === '不限,不限,不限' && document.querySelector<HTMLButtonElement>('.capsule .round.go')?.disabled === false],
      ['goal-free-check', () => document.querySelector<HTMLInputElement>('.goal-check input')?.value === CHECK && document.querySelector('.goal-check')!.getBoundingClientRect().top >= document.querySelector('.goal-line')!.getBoundingClientRect().bottom],
      ['goal-in', fits('.capsule')],
    ]);
    await sizeTo(380, 760);
    setPrefs({ theme: 'light', language: 'en' });
    await pause(400);
    await step('goal-free-narrow', [['goal-in', fits('.capsule')]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await sizeTo();

    // Its check goes past the same lock as any other command.
    all('.goal-check input')[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const card = (): string => words('.capsule .ask .cmd');
    const own = await untilAsked((text) => text.includes(CHECK) && !text.includes('sccode call'));
    await armed();
    await step('goal-check-asks', [['goal-check-own', () => own && card().includes(CHECK) && !card().includes('sccode call')], ['goal-in', fits('.capsule')]]);
    approveAll();
    // The record is told of it only as the turn ends: that it has run is seen by the answer to the call that asked for it.
    const lines = () => getState().sessions[getState().active]?.lines ?? [];
    await until(() => lines().some((call) => call.kind === 'call' && call.tool === 'goal.done' && lines().some((one) => one.kind === 'result' && one.call === call.id)), 10_000);
    await openGoal();
    await step('goal-not-passed', [['goal-says-not', () => words('.pop.goal .goal-checked').includes('未通过') && words('.pop.goal .goal-state').includes('进行中')], ['goal-in', fits('.pop.goal')]]);
    await closeGoal();
    await until(() => (approveAll(), !running() && present('.foot .foot-goal')), 40_000);
    await pause(400);
    await openGoal();
    await step('goal-passed', [
      ['goal-end-passed', () => words('.foot .foot-goal') === '目标已完成，检查已通过'],
      ['goal-says-passed', () => words('.pop.goal .goal-checked').includes('第 2 次运行通过') && all('.pop.goal .goal-part b').every((one) => (one.textContent ?? '').endsWith('/ 不限')) && !present('.pop.goal .meter')],
      ['goal-in', fits('.pop.goal')],
    ]);
    await sizeTo(380, 760);
    setPrefs({ theme: 'light' });
    await pause(400);
    await step('goal-passed-light', [['goal-in', fits('.pop.goal')]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    await closeGoal();
    all('.course-button[aria-expanded="false"]').at(-1)?.click();
    await pause(500);
    for (const line of all('.chat .step-line[aria-expanded="false"]')) line.click();
    await pause(500);
    const steps = (): string => all('.chat .course').at(-1)?.textContent ?? '';
    await step('goal-steps', [['goal-steps-check', () => steps().includes('检查未通过') && steps().includes('检查已通过') && steps().includes(CHECK)]]);

    // At work with no limit: how many turns it has had, and nothing it would be a part of.
    const free = await given('逐个核对接口的超时设置');
    await until(() => /[2-9] 轮/.test(words('.capsule .pick.goal')), 20_000);
    await openGoal();
    const odd = (): boolean => /NaN|undefined|Infinity/.test(document.body.textContent ?? '');
    await step('goal-runs', [['goal-runs-count', () => /^目标 · \d+ 轮$/.test(words('.capsule .pick.goal').trim()) && all('.pop.goal .goal-part b').every((one) => (one.textContent ?? '').endsWith('/ 不限')) && !present('.pop.goal .meter') && !odd()], ['goal-in', fits('.pop.goal')]]);
    await closeGoal();
    actions.activate(BENCH);
    const onStage = (): string => all(`.st-card[data-node="${free}"]`)[0]?.textContent ?? '';
    await until(() => /\d+ 轮/.test(onStage()), 8000);
    await pause(400);
    await step('goal-bench', [['goal-bench-count', () => /目标 · \d+ 轮/.test(onStage()) && !odd()]]);
    await actions.goalState('ended', free);
    actions.activate(free);
    await until(() => !running(), 20_000);

    await given('整理超时的说明');
    await over();
    await openGoal();
    await step('goal-word', [['goal-end-word', () => words('.foot .foot-goal') === '目标已完成（Agent 的判断，未设检查）' && words('.pop.goal .goal-checked').includes('由 Agent 判断为完成')], ['goal-in', fits('.pop.goal')]]);
    await closeGoal();

    await given('发布预览版', { turns: 10 });
    await over();
    await sizeTo(380, 760);
    setPrefs({ theme: 'light' });
    await pause(400);
    await step('goal-needs', [['goal-end-needs', () => words('.foot .foot-goal') === '目标需要处理'], ['goal-in', fits('.foot')]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();

    await given('逐个核对接口的超时设置', { turns: 2 });
    await over();
    await step('goal-out', [['goal-end-out', () => words('.foot .foot-goal') === '目标已达到上限，尚未完成' && words('.foot').includes('2 轮已用完')], ['goal-in', fits('.foot')]]);
    await sizeTo(380, 760);
    setPrefs({ language: 'en' });
    await pause(400);
    await step('goal-out-english', [['goal-in', fits('.foot')]]);
    setPrefs({ language: 'zh' });
    await sizeTo();

    const idle = await given('改写整个客户端');
    await over();
    await openGoal();
    const NONE = '连续 3 轮没有执行任何步骤，等待处理';
    await step('goal-idle', [
      ['goal-end-idle', () => words('.foot').includes(`目标已暂停，尚未完成${NONE}`) && words('.pop.goal .goal-why') === NONE && all('.pop.goal .btn').some((one) => one.textContent === '继续') && all('.pop.goal .goal-rounds li').length === 3],
      ['goal-in', fits('.pop.goal')],
    ]);
    await closeGoal();
    actions.activate(BENCH);
    const waits = (): string => all('[data-sec]').find((one) => (one.textContent ?? '').includes(NONE))?.dataset['sec'] ?? '';
    await until(() => waits() !== '', 5000);
    await pause(400);
    await step('goal-idle-bench', [['goal-idle-row', () => waits() !== '']]);
    actions.activate(idle);
    await pause(300);
    await actions.goalState('active');
    await until(running, 5000);
    await actions.stop(idle);
    await until(() => !running() && words('.foot .foot-goal') !== '', 8000);
    await pause(300);
    await step('goal-stopped', [['goal-end-stopped', () => words('.foot').includes('已停止') && words('.foot .foot-goal') === '目标已暂停，尚未完成'], ['goal-in', fits('.foot')]]);
    await actions.send('回答：链接');
    await until(running, 5000);
    await until(() => !running(), 20_000);
    await pause(400);
    await step('goal-after', [['goal-after-none', () => !present('.foot .foot-goal')]]);

    // A turn that fails has a card of its own.
    await given('核对服务的密钥');
    await until(() => !running() && present('.failure'), 20_000);
    await pause(300);
    await step('goal-failed', [['goal-failed-said', () => words('.failure').includes('目标已暂停，尚未完成。')]]);
    await given('核对服务的地址');
    await until(() => !running() && present('.failure'), 20_000);
    await pause(300);
    await step('goal-waits', [['goal-waits-said', () => /目标等待模型服务，\d+:\d+ 重试。/.test(words('.failure'))]]);
    await actions.goalState('ended');

    // Set by the model: nothing of it is begun without the person's yes, and the check is part of what is asked.
    await opened('careful');
    await actions.send('设一个目标：三个平台的测试都通过');
    await untilAsked((text) => keyOf(text).what === 'unattended');
    await armed();
    await step('goal-asked', [['goal-asked-check', () => /^目标：[^\n]+\n用量上限：不限\n完成检查：pnpm test --run\n项目：[^\n]+$/.test(document.querySelector('.capsule .ask .cmd')?.textContent ?? '')], ['goal-in', fits('.capsule')]]);
    const refuse = async (): Promise<void> => {
      for (const question of getState().questions.filter((one) => one.session === getState().active)) actions.giveAnswer(question.question, false);
      await until(() => !running(), 20_000);
    };
    await refuse();

    // A scheduled task the same way: its name first, and the permission its runs have.
    await opened('careful');
    await actions.send('安排每天的汇总');
    await untilAsked((text) => keyOf(text).what === 'unattended');
    await armed();
    const said = (): boolean => /^名称：昨天的账\n任务：把昨天的账[^\n]+\n时间：每天 09:00\n权限：自动\n每次的用量上限：20 万 token\n项目：[^\n]+$/.test(document.querySelector('.capsule .ask .cmd')?.textContent ?? '');
    await step('task-asked', [['task-asked-said', said], ['goal-in', fits('.capsule')]]);
    const { theme } = getPrefs();
    setPrefs({ theme: theme === 'light' ? 'dark' : 'light' });
    await step('task-asked-theme', [['task-asked-said', said]]);
    setPrefs({ theme });
    await refuse();
    await actions.newSession(bridge.selftestProject);
  },
};
