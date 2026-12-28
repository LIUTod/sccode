/** The self-test's walk through the members' window: four at work, one that waits for the person, then all of them done; small, and side by side. */

import { bridge } from '../bridge.ts';
import { NO_BACKING, setPrefs } from '../prefs.ts';
import { wallState } from '../settings/wall.ts';
import { actions, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { approveAll, pause, present, running, setField, sizeTo, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((element) => element.textContent ?? '').join('\n');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const row = (name: string): string => `.panel .mb[data-member="${name}"]`;
const column = (name: string): string => `.panel .mc[data-member="${name}"]`;
/** Every row is whole within the list, without scrolling. */
const inSight = (): boolean => ((list) => list !== null && list.scrollHeight <= list.clientHeight + 1)(document.querySelector('.mbs'));
const fits = (): boolean => all('.panel .members, .panel .mb, .panel .mbs-shared, .panel .mc > header, .panel .mc-record, .panel .mc-over ul').every((one) => one.scrollWidth <= one.clientWidth + 1);
const onLine = ['level-lines', (): boolean => aligned('.panel')] as const;
/** What a step was about is cut where it does not fit, as in the conversation: nothing hangs out of its row. */
const oneLine = (): boolean => all('.mc-record .step .object').every((one) => one.getBoundingClientRect().height <= 20);
/** Between a word and the number after it. */
const gaps = (): number[] =>
  all('.panel .mbs-shared b').map((one) => {
    const before = document.createRange();
    before.selectNodeContents(one.previousSibling!);
    before.setEnd(one.previousSibling!, one.previousSibling!.textContent!.trimEnd().length);
    return one.getBoundingClientRect().left - before.getBoundingClientRect().right;
  });
/** Names, steps and answers of the rows begin at one place. */
const lefts = (): number => new Set(all('.mb-name, .mb .lately .verb, .mb-said > span').map((one) => Math.round(one.getBoundingClientRect().left * 2) / 2)).size;

export const walk: AreaWalk = {
  titles: {
    'members-work': '四個成員同時：一人一行，下面是最近幾步，一眼都在', 'work-steps': '在跑的寫着最近幾步，最後一步亮着', 'work-asks': '等批准的那一步後面就是「待批准」', 'work-sight': '不用滾動', 'work-left': '名字、步驟、結果都從一條線開始', 'work-shared': '底下一行：權限和預算，字和後面的數隔得一樣',
    'level-lines': '名字、數字、鍵都在線上', 'line-fits': '沒有一處超出',
    'members-card': '按「待批准」：到輸入框上面那張卡', 'card-there': '那張卡展開了',
    'members-wall': '背景上', 'members-wide': '鋪滿：每人一欄，各有自己的記錄', 'wide-each': '在做的各一欄，都有記錄；做完的在右邊的列表裡', 'wide-least': '每欄至少 280', 'wide-row': '每一步一行高，長的截短', 'wide-end': '各在自己記錄的末尾',
    'members-wide-1000': '1000 寬的鋪滿：放不下的橫着滾', 'members-tell': '在一欄裡對他說話', 'tell-sent': '說的話進了他的記錄', 'tell-gone': '框裡收走了',
    'members-kept': '寫到一半按 Escape', 'kept-words': '離開輸入框，字還在，窗口沒有關', 'kept-away': '按「取消」才清掉',
    'members-done': '都做完：各一行結果、改了幾個文件、用時', 'done-rows': '四行都是做完的', 'done-failed': '做不成的寫着原因', 'done-files': '改了文件的寫着幾個',
    'members-en': '英文、淺色', 'members-narrow': '400 寬', 'members-done-wide': '都做完了：看着的那幾欄還在，右邊是全部', 'over-two': '看着的幾欄，加上四個的列表',
    'members-pick': '在列表裡再按一個：它也有一欄；再按就收起', 'pick-more': '多了一欄', 'pick-less': '收起的不再佔一欄', 'members-open': '按名字：打開它的整個過程', 'open-its': '那個成員的會話在前面', 'open-back': '回來時窗口還在',
  },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    await actions.newSession(bridge.selftestProject);
    await sizeTo(1440, 900);
    await actions.choose('mode', 'ask');
    await actions.send('并行：四件事');
    const lead = getState().active;
    await until(() => getState().members[lead]?.members.length === 4, 15_000);
    click('.tools [data-tool="members"]');
    await until(() => present(`${row('文档')} .mb-ask`) && all(`${row('接口')} .lately li[data-state]`).length === 3, 15_000);
    await pause(200);
    // A member may be at two steps at once, for a moment.
    await until(() => all('.mb .lately').every((one) => one.querySelectorAll('li.now').length <= 1), 5000);
    await step('members-work', [
      ['work-steps', () => all('.mb:not([data-over]) .lately li').length >= 6 && all('.mb .lately').every((one) => one.querySelectorAll('li.now').length <= 1)],
      ['work-asks', () => present(`${row('文档')} .dot.waiting`) && document.querySelector(`${row('文档')} li.now .mb-ask`)?.textContent === '待批准'],
      ['work-sight', () => all('.mb').length === 4 && inSight()],
      ['work-left', () => lefts() === 1],
      ['work-shared', () => words('.mbs-shared').includes('权限') && words('.mbs-shared').includes('预算') && gaps().length === 2 && gaps().every((one) => one > 2 && Math.abs(one - gaps()[0]!) < 0.6)],
      onLine,
    ]);
    setPrefs({ backDark: { ...NO_BACKING, kind: 'drawn', id: 'dusk' } });
    await until(() => wallState.get().shown, 5000);
    await pause(200);
    await step('members-wall', [onLine]);
    setPrefs({ backDark: NO_BACKING });
    click('.capsule .q-fold');
    await until(() => present('.capsule .ask-fold'), 2000);
    click(`${row('文档')} .mb-ask`);
    const there = await until(() => present('.capsule .ask'), 2000);
    await step('members-card', [['card-there', () => there]]);

    click('.panel [data-act="full"]');
    await until(() => all('.mc:not(.mc-over) .mc-record .step').length > 3, 8000);
    await pause(400);
    // On a slow computer some have ended by now: one that was looked at keeps its column and is in the list too.
    await step('members-wide', [
      ['wide-each', () => all('.mc:not(.mc-over)').length > 0 && new Set(all('.mc[data-member], .mc-over [data-member]').map((one) => one.dataset['member'])).size === 4 && all('.mc[data-member]:is([data-state="running"], [data-state="waiting"])').length + all('.mc-over li').length === 4 && all('.mc:not(.mc-over)').every((one) => one.querySelector('.mc-record .step, .mc-record .mc-note') !== null)],
      ['wide-least', () => all('.mc').every((one) => one.getBoundingClientRect().width >= 279.5)],
      ['wide-row', oneLine],
      ['wide-end', () => all('.mc-record').every((one) => one.scrollHeight - one.scrollTop - one.clientHeight < 2)],
      ['line-fits', fits],
      onLine,
    ]);
    await sizeTo(1000, 860);
    await pause(300);
    await step('members-wide-1000', [['wide-least', () => all('.mc').every((one) => one.getBoundingClientRect().width >= 279.5)], onLine]);
    await sizeTo(1440, 900);
    setField(`${column('文档')} textarea`, '再补上限流的说明');
    document.querySelector(`${column('文档')} textarea`)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await pause(300);
    approveAll();
    const told = await until(() => words(`${column('文档')} .mc-told`).includes('限流'), 15_000);
    await step('members-tell', [['tell-sent', () => told], ['tell-gone', () => document.querySelector<HTMLTextAreaElement>(`${column('文档')} textarea`)?.value === ''], ['line-fits', fits]]);

    // Half written, Escape leaves the field and nothing else; its own key puts the words away.
    const half = (): HTMLTextAreaElement | null => document.querySelector(`${column('文档')} textarea`);
    half()?.focus();
    setField(`${column('文档')} textarea`, '写到一半');
    await until(() => present(`${column('文档')} .mb-tell .btn.quiet`), 1000);
    half()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await pause(100);
    const kept = half()?.value === '写到一半' && document.activeElement !== half();
    click(`${column('文档')} .mb-tell .btn.quiet`);
    await until(() => half()?.value === '', 1000);
    await step('members-kept', [['kept-words', () => kept && present('.panel .mcs')], ['kept-away', () => half()?.value === '']]);

    // Those looked at now: on a quick computer some were over before there was a column to look at.
    const watched = all('.mc[data-member]').map((one) => one.dataset['member'] ?? '');
    click('.panel [data-act="full"]');
    await until(() => (approveAll(), !running()), 60_000);
    await until(() => all('.mb[data-over]').length === 4, 8000);
    await pause(300);
    await step('members-done', [
      ['done-rows', () => all('.mb[data-over]').length === 4 && !present('.mb .lately')],
      ['done-failed', () => words(`${row('依赖')}`).includes('未完成') && words(`${row('依赖')} .mb-said`).includes('密钥无效')],
      ['done-files', () => words(`${row('接口')} .mb-said small`) === '修改 2 个文件'],
      ['work-left', () => lefts() === 1],
      ['work-sight', inSight],
      onLine,
    ]);
    setPrefs({ language: 'en', theme: 'light' });
    await until(() => words('.panel-title') === 'Members', 5000);
    await pause(200);
    await step('members-en', [['line-fits', fits], onLine]);
    await sizeTo(400, 820);
    await pause(400);
    await step('members-narrow', [['line-fits', fits], onLine]);
    setPrefs({ language: 'zh' });
    await sizeTo(1440, 900);
    await until(() => words('.panel-title') === '成员', 5000);
    click('.panel [data-act="full"]');
    await until(() => all('.mc:not(.mc-over)').length > 0, 5000);
    await pause(500);
    await step('members-done-wide', [['over-two', () => watched.length > 0 && watched.every((name) => present(column(name))) && all('.mc:not(.mc-over)').length === watched.length && all('.mc-over li').length === 4], ['line-fits', fits], onLine]);
    setPrefs({ theme: 'dark' });
    for (const name of ['测试', '依赖']) if (present(column(name))) click(`${column(name)} [data-act="away"]`);
    await pause(200);
    const less = all('.mc:not(.mc-over)').length;
    click('.mc-over [data-member="依赖"]');
    await until(() => present(`${column('依赖')} .mc-record .step`), 5000);
    await pause(300);
    await step('members-pick', [['wide-row', oneLine], ['pick-less', () => less < 4], ['pick-more', () => all('.mc:not(.mc-over)').length === less + 1], onLine]);
    click(`${column('依赖')} [data-act="view"]`);
    await until(() => getState().active !== lead && present('.chat .msg'), 8000);
    const its = getState().sessions[getState().active]?.member?.name;
    await step('members-open', [['open-its', () => its === '依赖']]);
    actions.close(getState().active);
    actions.activate(lead);
    await until(() => getState().active === lead, 5000);
    click('.panel [data-act="close"]');
    // What they wrote goes back: the walk through the conversation's members has them write it anew.
    await actions.ask({ kind: 'undo', session: lead, to: 0 });
    await sizeTo(...was);
  },
};
