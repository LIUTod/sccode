/** The ChatGPT plan: the way in, what is left of it wherever it is said, and the way back when the sign-in ends. What is left comes from the service's own request; the sign-in is as the service would tell it. */

import { bridge } from '../bridge.ts';
import { plan } from '../settings/plan.tsx';
import { changeConnections } from '../settings/models.tsx';
import { goTo, openSettings } from '../settings/nav.ts';
import { actions, BENCH, getState } from '../store.ts';
import { present, sizeTo, until, type AreaWalk } from './kit.ts';

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string): string => $(selector)?.textContent ?? '';
const click = (selector: string): void => $(selector)?.click();
const MODEL = 'GPT-6 Sol';

export const walk: AreaWalk = {
  titles: {
    'plan-way': '添加模型：ChatGPT 接入在三個入口中間', 'plan-way-in': '一顆「使用 ChatGPT 登录」，沒有密鑰框',
    'plan-wait': '等瀏覽器裡登錄', 'plan-wait-acts': '重新打開、複製鏈接、取消',
    'plan-left': '點「模型」：最上面就是剩餘額度', 'plan-left-first': '在那句話和各個服務前面', 'plan-left-said': '5 小時、每週，各剩多少', 'plan-left-whose': '寫著是哪個帳號', 'plan-left-out': '可以退出登錄，沒有更換密鑰',
    'plan-low': '刷新以後只剩 8%', 'plan-low-tone': '換了顏色',
    'plan-menu': '會話裡換模型：第一行是剩餘額度', 'plan-meter': '會話頂上寫著額度',
    'plan-ended': '登錄過期', 'plan-ended-again': '寫明過期，一顆「重新登录」，不再顯示額度',
  },
  async run({ step }) {
    await sizeTo(1280, 860);
    const was = getState().settings?.default ?? '';
    openSettings('connect');
    await until(() => present('.ways .segmented'), 6000);
    all('.ways .segmented *').find((one) => one.children.length === 0 && one.textContent === 'ChatGPT 接入')?.click();
    await until(() => present('[data-act="plan-in"]'), 3000);
    await step('plan-way', [['plan-way-in', () => text('[data-act="plan-in"]') === '使用 ChatGPT 登录' && !present('.connect input[name="key"]')]]);
    plan.set({ view: { state: 'waiting' }, page: 'https://auth.openai.com/' });
    await until(() => present('.plan-wait'), 3000);
    await step('plan-wait', [['plan-wait-acts', () => all('.plan-wait button').map((one) => one.textContent).join() === '重新打开浏览器,复制登录链接,取消']]);
    await changeConnections({ put: MODEL, settings: { protocol: 'openai_responses', model: 'gpt-6-sol', baseUrl: 'https://api.openai.com/v1', service: 'ChatGPT', plan: 'chatgpt', window: 272_000, pictures: true } as never });
    // The page asks how the sign-in stands, and hears there is none here; what is tried is put in after that.
    const stands = async (state: 'in' | 'ended'): Promise<void> => {
      await until(() => plan.get().view?.state === 'out', 4000);
      plan.set({ view: { state, email: 'ada@example.com' }, page: undefined });
    };
    goTo('models');
    await stands('in');
    await until(() => present('.plan-limits'), 6000);
    const block = (): HTMLElement | undefined => all('.is-settings section, .is-settings article').find((one) => one.querySelector('[data-act="plan-out"]') !== null);
    await step('plan-left', [
      ['plan-left-first', () => ($('.plan-quota')?.getBoundingClientRect().bottom ?? 1e9) <= ($('.sentence-says')?.getBoundingClientRect().top ?? 0)],
      ['plan-left-said', () => /5 小时剩余 62%/.test(text('.plan-limits')) && /每周剩余 81%/.test(text('.plan-limits')) && /重置/.test(text('.plan-limits'))],
      ['plan-left-whose', () => /ada@example\.com.*正在使用 ChatGPT Plus 套餐/.test(text('.is-settings'))],
      ['plan-left-out', () => present('[data-act="plan-out"]') && !/未设置密钥/.test(block()?.textContent ?? '')],
    ]);
    click('[data-act="plan-read"]');
    await until(() => text('.plan-limits').includes('剩余 8%'), 4000);
    await step('plan-low', [['plan-low-tone', () => present('.plan-limit.out') && getComputedStyle($('.plan-limit.out b')!).color !== getComputedStyle($('.plan-quota header b')!).color]]);
    actions.closePanel();
    // One of its own, whatever the walks before it left open.
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
    const tab = getState().active;
    await actions.choose('model', MODEL, tab);
    await until(() => present('[data-m="quota"]'), 4000);
    click('.pick.model');
    await until(() => present('.plan-line'), 3000);
    await step('plan-menu', [['plan-menu', () => /5 小时 8%.*每周 81%/.test(text('.plan-line'))], ['plan-meter', () => text('[data-m="quota"]').includes('8%')]]);
    click('.pick.model');
    openSettings('models');
    await stands('ended');
    await until(() => present('[data-act="plan-again"]'), 4000);
    await step('plan-ended', [['plan-ended-again', () => /登录已过期/.test(text('.is-settings')) && text('[data-act="plan-again"]') === '重新登录' && !present('.plan-limits')]]);
    actions.closePanel();
    if (was !== '') await actions.choose('model', was, tab);
    await changeConnections({ remove: MODEL });
    plan.set({ view: { state: 'out' }, read: undefined });
  },
};
