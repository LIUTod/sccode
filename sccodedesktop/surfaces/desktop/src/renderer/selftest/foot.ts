/** One area of the self-test: the foot of the workbench, where words are written for sessions without going to them. */

import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { changeConnections, settingsOf } from '../settings/models.tsx';
import { actions, BENCH, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { pause, press, present, sizeTo, until, whole, type AreaWalk } from './kit.ts';
import { drag, drawnFile } from './talk.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((one) => one.textContent ?? '').join('\n');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const card = (session: string): string => `.st-in[data-all] .st-card[data-node="${session}"]`;
const field = (): HTMLTextAreaElement | null => document.querySelector<HTMLTextAreaElement>('.bar .words textarea');
const write = (text: string, its = field()): void => {
  if (its === null) return;
  its.focus();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(its, text);
  its.setSelectionRange(text.length, text.length);
  its.dispatchEvent(new Event('input', { bubbles: true }));
};
const chosen = (): string[] => all('.bar .bar-one').map((one) => one.dataset['of'] ?? '');
const said = (session: string, text: string): boolean => getState().sessions[session]?.lines.some((line) => line.kind === 'said' && line.who === 'person' && (line.text ?? JSON.stringify(line.parts)).includes(text)) === true;
const rows = (): string[] => all('.bar .fn-item').map((one) => one.querySelector('b, .t > span')?.textContent ?? '');

export const walk: AreaWalk = {
  titles: {
    'foot-rest': '工作台底部：一句提示', 'rest-there': '在正中，寫着 @ 和 /', 'rest-clear': '不壓着最後一行內容', 'rest-keys': '用鍵盤走到的那一行不停在它後面',
    'foot-typed': '在工作台上直接按 @：長成輸入，列出會話', 'typed-first': '按下的那個字沒有丟', 'typed-rows': '台上的會話在前，寫着狀態', 'typed-keys': '光標在輸入裡',
    'foot-chosen': '選了一個', 'chosen-one': '它在輸入前面，@ 不留在字裡', 'chosen-card': '它的卡片有邊', 'chosen-says': '空着的輸入寫着會怎樣加入',
    'foot-sent': '發出去：不用打開會話', 'sent-there': '那個會話收到了', 'sent-here': '還在工作台，輸入清空，選好的還在', 'sent-tabs': '沒有多開標籤',
    'foot-two': '按另一張卡片：同時發給兩個', 'two-chosen': '兩個都選上了，沒有打開它', 'two-got': '兩個都收到，各一次',
    'foot-nobody': '沒選會話就發', 'nobody-kept': '沒有發出去，字還在', 'nobody-says': '「选择会话」標出來，單子打開',
    'foot-slash': '/：能不進會話就做的十項和技能', 'slash-ten': '十項都在，其餘不列', 'slash-alone': '選了兩個時，一次只能一個的按不了，寫着原因', 'slash-whom': '寫着用於哪些會話',
    'foot-values': '權限：選一個值，兩個會話都換', 'values-both': '兩個都換了', 'foot-first': '先選功能再選會話', 'first-chip': '功能先放着，會話的單子打開', 'first-done': '選了會話再按 Enter 才做',
    'foot-plus': '加號', 'plus-rows': '圖片或文件、引用文件、目標、全部功能',
    'foot-goal': '目標：預算在下面一行', 'goal-line': '預算那行在，左右都在框裡',
    'foot-draft': '寫到一半去看別的，再回來', 'draft-kept': '字和選好的會話都在', 'draft-line': '按 Esc 收起：那一行寫着草稿的開頭', 'draft-back': '再按開還是那些字',
    'foot-again': '選一個已經結束、不在台上的會話', 'again-stage': '發了以後它回到台上',
    'foot-gone': '卡片上發給模型已移除的會話', 'gone-says': '寫明是哪個會話、為什麼，沒有看不見的單子打開', 'gone-kept': '字還在卡片上',
    'foot-held': '圖片拖到底部的輸入上', 'held-says': '這個輸入有邊，不說新建會話', 'foot-dropped': '鬆開，收起後再往那一行放一張', 'dropped-first': '放進這個輸入', 'dropped-line': '那一行打開，兩張都在', 'dropped-here': '還在工作台，沒有多出會話',
    'foot-light': '淺色、英文', 'foot-520': '520 寬', 'foot-inside': '沒有字伸出輸入', 'bar-whole': '整個在窗口裡', 'bar-one-line': '空着時不需要滾動', 'all-in-line': '該在一條線上的都在一條線上',
  },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    const begin = async (text: string, mode: 'trust' | 'ask'): Promise<string> => {
      await actions.newSession(bridge.selftestProject);
      const session = getState().active;
      await actions.choose('mode', mode);
      await actions.send(text);
      await until(() => getState().sessions[session]?.running === true || getState().questions.some((one) => one.session === session), 8000);
      return session;
    };
    const over = await begin('stage: short 核对三处说明', 'trust');
    await until(() => getState().sessions[over]?.running === false, 10_000);
    const steps = await begin('stage: steps 核对三处配置说明', 'trust');
    const more = await begin('stage: steps 整理发布说明', 'trust');
    await sizeTo(1440, 900);
    actions.activate(BENCH);
    closeSmallWindow();
    await until(() => present(card(steps)) && present(card(more)) && present('.bar-call'), 10_000);
    await pause(600);
    const tabs = getState().tabs.length;
    const inside = (): boolean => {
      const its = document.querySelector('.capsule.bar')?.getBoundingClientRect();
      return its !== undefined && all('.bar > *, .bar-to > *, .bar-keys > *').every((one) => {
        const at = one.getBoundingClientRect();
        return at.width === 0 || one.matches('.fn') || (at.left >= its.left - 0.5 && at.right <= its.right + 0.5 && at.bottom <= its.bottom + 0.5);
      });
    };

    const call = document.querySelector('.bar-call')!.getBoundingClientRect();
    const page = document.querySelector('.stage')!.getBoundingClientRect();
    const scroller = document.querySelector<HTMLElement>('.overview')!;
    scroller.scrollTop = scroller.scrollHeight;
    await pause(100);
    const clear = Math.max(...all('.b-below > .b-box').map((one) => one.getBoundingClientRect().bottom)) <= call.top;
    // As the Tab key goes on to it: brought into sight no further than it must be.
    scroller.scrollTop = 0;
    const under = all('.b-below button').find((one) => one.getBoundingClientRect().bottom > call.top + 8);
    under?.focus();
    await pause(300);
    const seen = under !== undefined && scroller.scrollTop > 0 && under.getBoundingClientRect().bottom <= call.top;
    under?.blur();
    scroller.scrollTop = 0;
    await step('foot-rest', [['rest-there', () => Math.abs((call.left + call.right) / 2 - (page.left + page.right) / 2) < 1 && /@/.test(words('.bar-call')) && /\//.test(words('.bar-call'))], ['rest-clear', () => clear], ['rest-keys', () => seen], ['all-in-line', () => aligned('.bench-bar')]]);

    (document.activeElement as HTMLElement | null)?.blur();
    // The key as the system gives it, so that its letter goes where the keys are by then.
    press('@');
    const opened = await until(() => field() !== null, 2000);
    const focused = document.activeElement === field();
    write('@');
    await until(() => rows().length > 0, 3000);
    await step('foot-typed', [
      ['typed-first', () => opened && field()?.value === '@'],
      ['typed-rows', () => rows().length >= 3 && all('.bar .fn-item .dot.running').length >= 2 && /发送给/.test(words('.bar .fn-group'))],
      ['typed-keys', () => focused],
      ['all-in-line', () => aligned('.capsule.bar')],
    ]);
    // The first of the list is the first on the stage.
    write('@配置');
    await until(() => rows().length === 1, 3000);
    press('Enter');
    await until(() => chosen().length === 1, 2000);
    await step('foot-chosen', [
      ['chosen-one', () => chosen().join() === steps && field()?.value === ''],
      ['chosen-card', () => present(`${card(steps)}[data-to]`) && !present(`${card(more)}[data-to]`)],
      ['chosen-says', () => /下一步前发出/.test(field()?.placeholder ?? '')],
      ['foot-inside', inside],
    ]);
    write('stage: steps 说明里补上端口');
    press('Enter');
    press('Enter');
    const got = await until(() => said(steps, '说明里补上端口'), 6000);
    await step('foot-sent', [
      ['sent-there', () => got],
      ['sent-here', () => getState().active === BENCH && field()?.value === '' && chosen().join() === steps && document.activeElement === field()],
      ['sent-tabs', () => getState().tabs.length === tabs],
    ]);
    click(`${card(more)} .st-steps`);
    await until(() => chosen().length === 2, 2000);
    const two = chosen().join() === [steps, more].join() && getState().active === BENCH && present('.st-in[data-all]');
    write('stage: steps 完成后写一句结论');
    await step('foot-two', [['two-chosen', () => two && all('.st-card[data-to]').length === 2]]);
    press('Enter');
    const times = (session: string): number => getState().sessions[session]?.lines.filter((line) => line.kind === 'said' && line.who === 'person' && JSON.stringify(line).includes('完成后写一句结论')).length ?? 0;
    const both = await until(() => times(steps) > 0 && times(more) > 0, 6000);
    await pause(300);
    write('/');
    await until(() => rows().length > 3, 3000);
    await step('foot-slash', [
      ['two-got', () => both && times(steps) === 1 && times(more) === 1],
      ['slash-ten', () => ['停止', '目标', '压缩上下文', '运行命令', '记住…', '定时…', '写项目说明', '模型', '思考强度', '权限'].every((one) => rows().includes(one)) && !rows().includes('设置') && !rows().includes('查找本会话')],
      ['slash-alone', () => all('.bar .fn-item[aria-disabled]').some((one) => /目标/.test(one.textContent ?? '') && /一次只能/.test(one.textContent ?? ''))],
      ['slash-whom', () => /2 个会话/.test(words('.fn-whom'))],
    ]);
    write('/permissions 自动');
    await until(() => rows().length === 1, 3000);
    await step('foot-values');
    press('Enter');
    const changed = await until(() => [steps, more].every((one) => getState().sessions[one]?.mode === 'ask'), 5000);
    // Nobody is chosen: what is written stays, and it is said what is missing.
    press('Backspace');
    press('Backspace');
    await until(() => chosen().length === 0, 2000);
    write('stage: steps 同步文档');
    press('Enter');
    await until(() => present('.bar-at[data-lacks]'), 2000);
    await step('foot-nobody', [
      ['values-both', () => changed],
      ['nobody-kept', () => field()?.value === 'stage: steps 同步文档' && ![steps, more].some((one) => said(one, '同步文档'))],
      ['nobody-says', () => present('.bar-at[data-lacks]') && rows().length >= 3],
    ]);
    press('Escape');
    write('/stop');
    await until(() => rows().length > 0, 2000);
    press('Enter');
    await until(() => present('.bar-to > .chip-fn') && rows().length > 0, 2000);
    const waits = getState().sessions[more]?.running === true;
    await step('foot-first', [['first-chip', () => present('.bar-to > .chip-fn') && waits && rows().length >= 3]]);
    click(`${card(more)} .st-steps`);
    await until(() => chosen().join() === more, 2000);
    const still = getState().sessions[more]?.running === true;
    press('Enter');
    const stopped = await until(() => getState().sessions[more]?.running === false, 6000);
    click('.bar .round.add');
    await until(() => rows().length > 0, 2000);
    await step('foot-plus', [['first-done', () => still && stopped && getState().sessions[steps]?.running === true && !present('.bar-to > .chip-fn')], ['plus-rows', () => ['图片或文件…', '引用文件', '目标', '全部功能'].every((one) => rows().includes(one)) && !rows().includes('单独问')]]);
    press('Escape');
    write('/goal ');
    press('Enter');
    await until(() => present('.bar .goal-line'), 2000);
    write('把构建告警清零');
    await step('foot-goal', [['goal-line', () => present('.bar .goal-line') && inside()], ['foot-inside', inside], ['all-in-line', () => aligned('.capsule.bar')]]);
    write('');
    press('Backspace');
    await until(() => !present('.bar .goal-line'), 2000);

    // Two more connections, so that one is not chosen by itself when the session's own is taken away.
    const { settings } = getState();
    const [own, gone, other] = [settings!.default!, 'foot-gone', 'foot-other'];
    for (const put of [gone, other]) await changeConnections({ put, settings: settingsOf(settings!.models[own]!), add: true });
    await changeConnections({ default: own });
    await until(() => getState().settings?.models[other] !== undefined && getState().settings?.default === own, 4000);
    await actions.choose('model', gone, more);
    await changeConnections({ remove: gone });
    await until(() => getState().settings?.models[gone] === undefined, 4000);
    actions.closeProblem();
    click(`${card(more)} [data-act="write"]`);
    const onCard = (): HTMLTextAreaElement | null => document.querySelector<HTMLTextAreaElement>('.st-say .words textarea');
    await until(() => onCard() !== null, 3000);
    write('stage: steps 继续整理', onCard());
    press('Enter');
    await until(() => getState().problem !== undefined, 3000);
    const { problem, pop } = getState();
    await step('foot-gone', [['gone-says', () => /^.+：消息未发送$/.test(problem?.what ?? '') && problem?.why === `模型「${gone}」已移除` && pop === undefined], ['gone-kept', () => onCard()?.value === 'stage: steps 继续整理' && getState().active === BENCH]]);
    write('', onCard());
    press('Escape');
    await until(() => onCard() === null, 2000);
    actions.closeProblem();
    await changeConnections({ remove: other });

    write('写到一半的话');
    actions.activate(steps);
    await until(() => !present('.bench-bar'), 3000);
    actions.activate(BENCH);
    await until(() => field() !== null, 3000);
    const kept = field()?.value === '写到一半的话' && chosen().join() === more;
    press('Escape');
    await until(() => present('.bar-call'), 2000);
    await step('foot-draft', [['draft-kept', () => kept], ['draft-line', () => /写到一半的话/.test(words('.bar-call')) && getState().sessions[steps]?.running === true]]);
    click('.bar-call');
    await until(() => field() !== null, 2000);
    const back = field()?.value === '写到一半的话' && chosen().join() === more;
    write('');
    press('Backspace');
    write('@核对三处说明');
    await until(() => rows().length >= 1, 3000);
    const recent = /最近结束/.test(words('.bar .fn-group')) && !present(card(over));
    await step('foot-again', [['draft-back', () => back], ['typed-rows', () => recent]]);
    press('Enter');
    await until(() => chosen().join() === over, 2000);
    write('stage: steps 再核对一次');
    press('Enter');
    const again = await until(() => present(card(over)), 8000);

    const [shot, next] = [await drawnFile('配置页.png', 900, 600, '#3d6fd6', '#101a30'), await drawnFile('说明页.png', 600, 900, '#d6803d', '#301a10')];
    const [had, pictures] = [getState().tabs.length, (): number => all('.bar .with-rail [role="listitem"]').length];
    if (field() === null) click('.bar-call');
    await until(() => field() !== null, 2000);
    drag('dragover', [shot], field()!);
    await pause(150);
    const held = present('.bench-bar[data-to]') && !present('.drop-veil');
    drag('dragover', [shot], field()!);
    await step('foot-held', [['held-says', () => held]]);
    drag('drop', [shot], field()!);
    const first = await until(() => pictures() === 1, 4000);
    field()?.focus();
    press('Escape');
    await until(() => present('.bar-call'), 2000);
    drag('dragover', [next], document.querySelector('.bar-call')!);
    drag('drop', [next], document.querySelector('.bar-call')!);
    const second = await until(() => pictures() === 2, 4000);
    await step('foot-dropped', [['dropped-first', () => first], ['dropped-line', () => second && field() !== null], ['dropped-here', () => getState().active === BENCH && getState().tabs.length === had], ['foot-inside', inside]]);
    field()?.focus();
    for (let n = 0; n < 2; n += 1) {
      press('Backspace');
      await pause(60);
    }

    setPrefs({ theme: 'light', language: 'en' });
    await pause(500);
    // Drawn anew in the other language, with nothing written: it is a line.
    click('.bar-call');
    await until(() => field() !== null, 2000);
    write('/');
    await until(() => rows().length > 3, 3000);
    await step('foot-light', [['again-stage', () => again], ['foot-inside', inside], ['all-in-line', () => aligned('.capsule.bar')]]);
    write('');
    press('Escape');
    await until(() => present('.bar-call'), 2000);
    click('.bar-call');
    await sizeTo(520, 860);
    await until(() => field() !== null, 2000);
    click(card(steps));
    await pause(300);
    await step('foot-520', [['chosen-one', () => chosen().join() === steps && getState().active === BENCH], ['foot-inside', inside], ['bar-whole', () => whole('.bench-bar')], ['bar-one-line', () => field()!.scrollHeight <= field()!.clientHeight]]);
    write('');
    while (chosen().length > 0) {
      press('Backspace');
      await pause(60);
    }
    press('Escape');
    setPrefs({ theme: 'dark', language: 'zh' });
    await sizeTo(...was);
    for (const session of [steps, more, over]) await actions.stop(session);
    actions.activate(steps);
  },
};
