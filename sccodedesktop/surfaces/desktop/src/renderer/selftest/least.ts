/**
 * The self-test's part of the window at its least size (`LEAST`, 380 × 520): every page, card, menu and small window is
 * opened in it, and all that can be pressed or written in is whole and within reach (`kit.ts`, `whole`).
 */

import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { changeConnections } from '../settings/models.tsx';
import { openSettings } from '../settings/nav.ts';
import { actions, BENCH, getState, modelIn } from '../store.ts';
import { approveAll, keyIn, pause, present, running, sizeTo, toolButtons, typeIn, until, whole, type AreaWalk } from './kit.ts';

const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();

/** As long as a model is called in the lists of those that serve them; the made-up one's name is short. */
const LONG = 'reasoner-v4.1-flash-1214-preview';
const SECTIONS = ['general', 'look', 'models', 'permissions', 'memory', 'data', 'about', 'keys', 'computer', 'connect'] as const;
const WHAT = '每個按鈕和輸入處都完整，點得到';
const steps = {
  'least-bench': '工作台', 'least-session': '新會話', 'least-running': '進行中，寫著補充：停止和發送都在，模型的名字很長', 'least-queued': '目標、待辦和排隊',
  'least-mode': '權限菜單', 'least-model': '模型菜單', 'least-add': '添加菜單', 'least-draft-mention': '草稿很長時，引用文件的菜單', 'least-draft-model': '草稿很長時，模型菜單', 'least-draft-mode': '草稿很長時，權限菜單', 'least-low': '400 × 644，草稿很長', 'least-beside': '1280 × 800，旁邊開著小窗，打一個 /', 'least-menu': '全局菜單', 'least-ask': '批准卡', 'least-question': '提問卡', 'least-english': '批准卡，英文',
  ...Object.fromEntries(['changes', 'turns', 'members', 'browser', 'terminal', 'files'].map((tool) => [`least-window-${tool}`, `小窗：${tool}`])),
  ...Object.fromEntries(SECTIONS.map((section) => [`least-settings-${section}`, `設置：${section}`])),
};

export const walk: AreaWalk = {
  titles: { ...Object.fromEntries(Object.entries(steps).map(([name, what]) => [name, `最小的窗口（380 × 520）：${what}`])), 'least-whole': WHAT, 'least-foot': '輸入框和它下面的鍵都在窗口裡', 'least-middle': '輸入框站在中間', 'least-named': '模型的名字縮短，結尾完整', 'least-across': '沒有一頁要橫著滾', 'least-names': '每一項的名字沒有被擠成一列', 'least-under': '整個在標籤欄下面，第一行看得到' },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    const seen = (name: keyof typeof steps | string, more: readonly (readonly [string, () => boolean])[] = []): Promise<void> => step(name, [['least-whole', () => whole()], ...more]);
    await sizeTo(380, 520);
    actions.activate(BENCH);
    await until(() => present('.bench'), 5000);
    await seen('least-bench');
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
    const usual = modelIn(getState(), getState().active).name;
    await changeConnections({ put: LONG, settings: { protocol: 'openai', model: LONG, baseUrl: 'https://gateway.example.com/v1', window: 128_000 }, key: 'sk-made-up', add: true });
    await actions.choose('model', LONG);
    await pause(200);
    await seen('least-session');
    for (const [name, pick, shown] of [['least-mode', '.pick.mode', '.pop.mode'], ['least-model', '.pick.model', '.pop.model'], ['least-add', '.round.add', '.fn']] as const) {
      click(pick);
      await until(() => present(shown), 3000);
      await pause(250);
      await seen(name, [['least-under', () => document.querySelector(shown)!.getBoundingClientRect().top >= document.querySelector('.tabs')!.getBoundingClientRect().bottom]]);
      if (name === 'least-add') keyIn('Escape');
      else click(pick);
      await until(() => !present(shown), 3000);
    }

    // With a draft of many lines the input is as high as it gets, and what opens over it has the least room.
    const under = (shown: string) => (): boolean => document.querySelector(shown)!.getBoundingClientRect().top >= document.querySelector('.tabs')!.getBoundingClientRect().bottom;
    typeIn(`${'第一行\n'.repeat(12)}@`);
    await until(() => present('.fn.mention'), 3000);
    await pause(250);
    await seen('least-draft-mention', [['least-under', under('.fn.mention')]]);
    keyIn('Escape');
    await until(() => !present('.fn'), 3000);
    for (const [name, pick, shown] of [['least-draft-model', '.pick.model', '.pop.model'], ['least-draft-mode', '.pick.mode', '.pop.mode']] as const) {
      click(pick);
      await until(() => present(shown), 3000);
      await pause(250);
      await step(name, [['least-under', under(shown)]]);
      click(pick);
      await until(() => !present(shown), 3000);
    }
    // A little higher the input stands in the middle; with such a draft what is under it is in the window still.
    await sizeTo(400, 644);
    await pause(250);
    await step('least-low', [['least-foot', () => document.querySelector('.n-foot')!.getBoundingClientRect().bottom <= window.innerHeight - 8 && document.querySelector('.capsule')!.getBoundingClientRect().top >= document.querySelector('.tabs')!.getBoundingClientRect().bottom]]);
    // Beside a small window it stands in the middle too: what opens over it has no more room than there.
    typeIn('');
    await sizeTo(1280, 800);
    await actions.showTool(getState().active, 'files');
    await until(() => present('.stage[data-beside] > .panel'), 3000);
    typeIn('/');
    await until(() => present('.fn'), 3000);
    await pause(300);
    await step('least-beside', [['least-under', under('.fn')], ['least-middle', () => document.querySelector('.capsule')!.getBoundingClientRect().bottom < window.innerHeight * 0.75]]);
    keyIn('Escape');
    typeIn('');
    closeSmallWindow();
    await sizeTo(380, 520);
    await pause(250);

    await actions.choose('mode', 'ask');
    await actions.send('side: check');
    await until(() => present('.capsule .ask .cmd'), 10_000);
    await seen('least-ask');
    setPrefs({ language: 'en' });
    await pause(300);
    await seen('least-english');
    setPrefs({ language: 'zh' });
    await until(() => (approveAll(), !running()), 30_000);
    await actions.send('提问：两个');
    await until(() => present('.capsule.answer .ask'), 10_000);
    await seen('least-question');
    for (let left = 4; left > 0 && running(); left -= 1) {
      for (const one of getState().questions) actions.giveAnswer(one.question, null);
      await until(() => !running(), 4000);
    }

    await actions.choose('mode', 'trust');
    await actions.send('side: long work');
    await until(running, 5000);
    typeIn('先看测试');
    await pause(200);
    await seen('least-running', [['least-named', () => {
      const [name, end] = ['.name', '.name > .tail'].map((one) => document.querySelector<HTMLElement>(`.pick.model ${one}`)!);
      return name!.getBoundingClientRect().width >= 56 && end!.textContent === '-preview' && end!.scrollWidth <= end!.clientWidth;
    }]]);
    keyIn('Enter');
    await pause(400);
    await seen('least-queued');
    actions.stop();
    await until(() => !running(), 10_000);

    for (const tool of toolButtons()) {
      if (!(`least-window-${tool}` in steps)) continue;
      click(`.tools [data-tool="${tool}"]`);
      await until(() => present('.panel'), 3000);
      await pause(700);
      await seen(`least-window-${tool}`);
      closeSmallWindow();
      await until(() => !present('.panel:not([inert])'), 3000);
    }
    for (const section of SECTIONS) {
      openSettings(section);
      await until(() => present('.is-settings .set-body'), 3000);
      await pause(400);
      await seen(`least-settings-${section}`, [['least-across', () => [...document.querySelectorAll<HTMLElement>('.sectioned-page')].every((one) => one.scrollWidth <= one.clientWidth)], ['least-names', () => [...document.querySelectorAll('.set-name')].every((one) => one.getBoundingClientRect().width === 0 || one.getBoundingClientRect().width >= 90)]]);
    }
    closeSmallWindow();
    await until(() => !present('.panel:not([inert])'), 3000);
    await actions.choose('model', usual);
    await changeConnections({ remove: LONG });
    await sizeTo(...was);
  },
};
