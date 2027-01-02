/** The context and the budget: a level that moves only while something flows in, the five kinds, turn by turn, a limit set and taken away. */

import { setPrefs } from '../prefs.ts';
import { bridge } from '../bridge.ts';
import { levelsFor } from '../levels.ts';
import { changeConnections } from '../settings/models.tsx';
import { actions, getState } from '../store.ts';
import { toggleSmallWindow } from '../panels.tsx';
import { reducedMotion } from '../motion.ts';
import { aligned } from './aligned.ts';
import { pause, present, press, running, setField, sizeTo, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((element) => element.textContent ?? '').join('\n');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
/** What moves by itself in a part of the page, now. */
const moving = (selector: string): string[] => all(selector).flatMap((root) => root.getAnimations({ subtree: true }).filter((one) => one.playState === 'running' && one.timeline instanceof DocumentTimeline).map((one) => (one instanceof CSSAnimation ? one.animationName : 'other')));
const stands = (): boolean => {
  const found = moving('.tools, .panel');
  if (found.length > 0) console.warn(`still moving: ${found.join()}`);
  return found.length === 0;
};
/** One place for the left (or right) edge of the words of a column. */
const oneEdge = (selector: string, side: 'left' | 'right'): boolean => {
  const edges = all(selector).map((one) => {
    const range = document.createRange();
    range.selectNodeContents(one);
    return range.getBoundingClientRect()[side];
  });
  return edges.length > 1 && Math.max(...edges) - Math.min(...edges) < 0.6;
};
/** What the mark says is there from its first letter. */
const wholeMark = (): boolean => all('.panel .level-said').every((one) => one.scrollWidth <= one.clientWidth);
const inside = (): boolean => wholeMark() && all('.panel .panel-body, .panel .budget-main, .panel .budget-side').every((one) => getComputedStyle(one).overflowX === 'visible' || one.scrollWidth <= one.clientWidth);
/** All of it without scrolling. */
const whole = (selector: string): boolean => {
  const one = document.querySelector(selector);
  const past = one === null ? NaN : one.scrollHeight - one.clientHeight;
  if (past > 1) console.warn(`${selector}: ${String(past)} px past its end`);
  return past <= 1;
};
/** What the mark says ends at the mark: where it begins is nobody's column. */
const MEANT = ['Compacts automatically', '达到 80%', '已过 80%'];
/** What the conversation takes of it, as its row says. */
const talked = (): number => ((said) => Number.parseFloat(/[\d.]+/.exec(said)?.[0] ?? '-1') * (said.includes('万') ? 10_000 : 1))(words('.ctx-kinds [data-part="talk"] .num'));
const full = (): number => Number.parseFloat(/(\d+)%/.exec(words('.ctx-now b'))?.[1] ?? '-1');
/** The five rows and the lines under them stand in columns, and nothing in the window nearly lines up. */
const columnsStand = (): boolean => aligned('.panel', MEANT) && oneEdge('.ctx-kind > .nm', 'left') && oneEdge('.ctx-kind > small', 'left') && oneEdge('.ctx-kind > .num', 'right') && oneEdge('.budget-line h4', 'left') && oneEdge('.ctx-kind > small, .of-speed .budget-said > :first-child, .of-purse .budget-said > :first-child', 'left');
async function turn(text: string): Promise<void> {
  await actions.send(text);
  await until(running, 8000);
  await until(() => !running(), 60_000);
}

export const walk: AreaWalk = {
  titles: {
    'budget-flows': '一輪正在進行：窗裡的液面在動，工具行的小液面靜止', 'level-moves': '大的前沿兩道波在走，小的沒有動畫', 'level-less': '電腦要求減少動態：沒有動畫', 'level-one-place': '小液面在百分比前面，尺寸沒有變',
    'budget-rests': '這一輪結束：都停住', 'level-stands': '工具行和窗裡沒有任何動畫在跑', 'budget-whole': '小窗裡不用滾動就是全部', 'budget-columns': '五類的名字、說明、數字各在一條線上，下面三行也是；整個小窗沒有差一點點的', 'budget-sums': '五類加起來是全部',
    'budget-points': '指著一類：別的退後，那一行亮起', 'points-back': '另外四類退後',
    'budget-kinds': '五類都只有名字、說明和數字', 'kinds-kept': '給模型的說明不在窗裡，也沒有能按開它的地方',
    'budget-limit': '「设上限」：在原處打開，字已在框裡', 'limit-focus': '光標在框裡', 'limit-wrong': '填的不是數：寫明要填什麼',
    'budget-limited': '設好以後：寫已用多少、上限多少', 'limited-said': '寫明上限 20 萬', 'limited-tools': '工具行多出預算',
    'budget-unlimited': '取消上限', 'unlimited-said': '寫著未設上限',
    'budget-turns': '鋪滿：左邊同小窗，右邊一輪一根', 'turns-each': '每一輪一根，末尾一根是現在', 'turns-tall': '圖和左邊差不多高，那條線在它寫的那個百分比上', 'course-held': '放不下的在自己的框裡橫着滾，標題和 80% 還在右端', 'turns-keys': '左鍵走到前一輪，寫出那一輪之後的佔用',
    'budget-turn-gone': '按下一根：回到對話裡的那一輪', 'gone-there': '對話裡是那一輪',
    'budget-handed': '壓縮以後：液面落下，寫明是估的', 'handed-falls': '對話那一行比壓縮前少', 'handed-near': '寫「约」和「下一步后更新」',
    'budget-handed-turns': '鋪滿時標出交接的地方', 'handed-mark': '那一輪前面一道虛線，寫「交接」',
    'budget-near': '過了 80%：線和百分比變色，寫明下一次請求前壓縮', 'near-warn': '窗裡和工具行都變色', 'near-said': '寫明「下一步前压缩」',
    'budget-missed': '過了 80%、模型沒有寫出摘要：對話裡一行說明，工作照常完成', 'missed-line': '對話裡寫明模型未寫出、稍後自動重試', 'missed-said': '窗裡寫明上次未能壓縮', 'missed-goes-on': '這一輪照常有回答',
    'budget-missed-en': '同一處，英文、淺色',
    'budget-english': '英文、淺色', 'budget-english-wide': '英文、鋪滿', 'english-fits': '沒有一處超出或疊在一起',
    'budget-narrow': '400 寬的窗口', 'narrow-fits': '沒有超出窗口',
    'budget-rest': '沒有從緩存讀的部分去了哪裡：每個原因一項，合起來就是未命中的全部', 'rest-told': '新內容、換過模型、改過強度、其他，各是該有的數', 'rest-why': '每一項懸停都寫著為什麼',
    'budget-rest-en': '同一處，英文、淺色', 'budget-rest-narrow': '小窗旁邊最窄的一欄', 'acts-whole': '消息下面那排按鍵整排看得見：沒有伸出頁面，有地方時文字不縮短',
    'again-model': '模型選單：換模型之前寫明已有的內容要重新讀取多少', 'again-lower': '窗口較矮', 'again-low': '窗口再矮：列表和那幾行說明之外，這一句讓出位置', 'again-other': '換到一個會思考、改強度會丟緩存的模型', 'again-en': '同一處，英文、淺色', 'again-whole': '那一句整句看得見，不多於兩行', 'again-keeps': '這個模型改強度不影響緩存，寫明', 'again-may': '換到另一個模型：寫明改強度後可能也會', 'again-room': '窗口矮的時候，選單整個在窗口裡，最後一行看得見',
  },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    await sizeTo(1180, 860);
    await actions.newSession(bridge.selftestProject);
    await turn('load: turn 1');
    const size = (): string => ((one) => `${String(one?.width)}×${String(one?.height)}`)(document.querySelector('.tools .level-dot')?.getBoundingClientRect());
    const still = size();
    toggleSmallWindow('budget');
    await until(() => present('.ctx-kinds li:nth-child(5)'), 6000);
    void actions.send('load: answer 5 900');
    await until(running, 8000);
    await pause(700);
    await step('budget-flows', [
      // A system that asks for less movement gets none.
      reducedMotion() ? ['level-less', () => moving('.tools .level-dot, .panel .level-box').length === 0] : ['level-moves', () => moving('.tools .level-dot').length === 0 && moving('.panel .level-box').filter((name) => name === 'level-rolls').length === 2],
      ['level-one-place', () => size() === still && /^\d+%$/.test(words('.tools .meters .context'))],
    ]);
    await until(() => !running(), 30_000);
    await pause(1200);
    await step('budget-rests', [
      ['level-stands', stands],
      ['budget-whole', () => whole('.panel .panel-body') && inside()],
      ['budget-columns', columnsStand],
      ['budget-sums', () => Math.abs(all('.ctx-kind').reduce((sum, one) => sum + Number.parseFloat(one.dataset['share'] ?? 'NaN'), 0) - 100) <= 3],
    ]);
    document.querySelector('.ctx-kind[data-part="talk"]')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    await pause(200);
    await step('budget-points', [['points-back', () => all('.level-box > i.back').length === 4 && present('.ctx-kinds li.pointed [data-part="talk"]')]]);
    document.querySelector('.ctx-kind[data-part="talk"]')?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' }));
    const kept = (): boolean => all('.panel pre, .ctx-kinds button.ctx-kind').length === 0 && !words('.panel').includes('The person decides');
    all('.ctx-kind').forEach((one) => one.click());
    await pause(200);
    await step('budget-kinds', [['kinds-kept', kept]]);

    click('[data-act="budget-edit"]');
    await until(() => present('#budget-more'), 3000);
    const focused = document.activeElement?.id === 'budget-more';
    setField('#budget-more', '很多');
    await pause(100);
    await step('budget-limit', [['limit-focus', () => focused], ['limit-wrong', () => present('.purse-set [role="alert"]') && document.querySelector<HTMLButtonElement>('[data-act="set-budget"]')?.disabled === true]]);
    setField('#budget-more', '200,000');
    await pause(100);
    click('[data-act="set-budget"]');
    await until(() => !present('#budget-more') && present('.of-purse .meter'), 5000);
    await step('budget-limited', [['limited-said', () => /已用 \d+%/.test(words('.of-purse')) && words('.of-purse').includes('20 万')], ['limited-tools', () => words('.tools .meters').includes('用量')], ['budget-columns', columnsStand]]);
    click('[data-act="budget-edit"]');
    await until(() => present('[data-act="no-limit"]'), 3000);
    click('[data-act="no-limit"]');
    await until(() => words('.of-purse').includes('未设上限'), 5000);
    await step('budget-unlimited', [['unlimited-said', () => words('.of-purse').includes('未设上限') && !present('#budget-more') && !words('.tools .meters').includes('用量')]]);

    for (const n of [2, 3, 4]) await turn(`load: turn ${String(n)}`);
    click('.panel [data-act="full"]');
    await until(() => present('.budget.wide .ctx-course button'), 5000);
    const bars = (): HTMLElement[] => all('.ctx-course button');
    bars().at(-1)?.focus();
    press('ArrowLeft');
    await pause(100);
    const [walked, before] = [document.activeElement === bars().at(-2), words('.ctx-course .part-head .num')];
    /** Turns wider than their place, as after a hundred of them. */
    const held = (): boolean => {
      const list = document.querySelector<HTMLElement>('.ctx-course ol')!;
      list.style.gridAutoColumns = '300px';
      const over = list.scrollWidth > list.clientWidth;
      const ends = ['.ctx-course .num', '.ctx-plot > small', '.ctx-plot'].map((one) => Math.round(document.querySelector(one)!.getBoundingClientRect().right));
      list.style.gridAutoColumns = '';
      return over && new Set(ends).size === 1;
    };
    await step('budget-turns', [
      ['turns-each', () => bars().length === 5 && bars().at(-1)?.getAttribute('aria-current') === 'true' && bars().every((one) => (one.querySelector('i')?.getBoundingClientRect().height ?? 0) > 1)],
      ['kinds-kept', kept],
      ['turns-tall', () => {
        const [plot, bar, mark] = ['.ctx-plot', '.ctx-course button > span', '.ctx-plot > small'].map((one) => document.querySelector(one)!.getBoundingClientRect());
        // Where the conversation is set aside goes by the model's window; it is written there.
        return plot!.height > 300 && plot!.bottom <= window.innerHeight && Math.abs(bar!.bottom - (bar!.height * Number.parseFloat(document.querySelector('.ctx-plot > small')!.textContent!)) / 100 - mark!.bottom) < 4;
      }],
      ['turns-keys', () => walked && /^第 4 轮之后 \d+%$/.test(before)],
      ['course-held', held],
      ['budget-columns', columnsStand],
    ]);
    bars()[1]?.click();
    await until(() => !present('.panel') || !present('.budget.wide'), 5000);
    await pause(400);
    await step('budget-turn-gone', [['gone-there', () => ((one) => one !== undefined && one.getBoundingClientRect().top > 0 && one.getBoundingClientRect().top < window.innerHeight)(all('.msg.person').find((one) => (one.textContent ?? '').includes('load: answer')))]]);
    if (!present('.panel.is-budget')) toggleSmallWindow('budget');
    await until(() => present('.budget .ctx-kinds'), 5000);

    const stood = talked();
    click('.panel [data-act="compact"]');
    await until(() => words('.ctx-now').includes('下一步后更新') && !running(), 30_000);
    await pause(600);
    await step('budget-handed', [['handed-falls', () => talked() > 0 && talked() < stood], ['handed-near', () => words('.ctx-now b').startsWith('约')], ['level-stands', stands]]);
    await turn('load: turn 5');
    click('.panel [data-act="full"]');
    await until(() => present('.ctx-course .handed'), 5000);
    await step('budget-handed-turns', [['handed-mark', () => words('.ctx-course .handed > span') === '摘要']]);
    setPrefs({ language: 'en', theme: 'light' });
    await until(() => words('.ctx-course').includes('Handoff'), 5000);
    const apart = (): boolean => inside() && columnsStand() && all('.budget-line').every((line) => [...line.children].every((one, at, of) => at === 0 || one.getBoundingClientRect().left >= of[at - 1]!.getBoundingClientRect().right));
    await step('budget-english-wide', [['english-fits', apart]]);
    click('.panel [data-act="full"]');
    await until(() => present('.budget:not(.wide)'), 5000);
    await step('budget-english', [['english-fits', apart], ['budget-whole', () => whole('.panel .panel-body')]]);
    setPrefs({ language: 'zh', theme: 'dark' });
    await until(() => words('.budget').includes('用量上限'), 5000);
    await sizeTo(400, 820);
    await until(() => present('.budget'), 3000);
    await step('budget-narrow', [['narrow-fits', () => inside() && (document.querySelector('.panel')?.getBoundingClientRect().right ?? 999) <= window.innerWidth]]);
    await sizeTo(1000, 860);
    toggleSmallWindow('budget');
    await until(() => !present('.panel'), 3000);

    // A model with little room, nearly full after one answer.
    await changeConnections({ put: 'small', settings: { protocol: 'openai', model: 'small-2026', baseUrl: 'http://model.test/v1', window: 6000 }, key: 'sk-made-up', add: true });
    await actions.newSession(bridge.selftestProject);
    await actions.choose('model', 'small', getState().active);
    await turn('load: answer 1 2000');
    toggleSmallWindow('budget');
    await until(() => present('.ctx-kinds li:nth-child(5)'), 6000);
    await pause(900);
    await step('budget-near', [
      ['near-warn', () => full() >= 80 && present('.level-whole.warn') && present('.tools .level-dot.warn') && present('.tools .context.warn')],
      ['near-said', () => words('.level-said').includes('下一步前压缩')],
      ['level-stands', stands],
    ]);
    await turn('压缩：没有写出摘要');
    await pause(900);
    await step('budget-missed', [
      ['missed-line', () => all('.msg, .note, .row').some((one) => (one.textContent ?? '').includes('未能压缩上下文，稍后自动重试'))],
      ['missed-said', () => words('.level-said').includes('上次未能压缩') && wholeMark()],
      ['missed-goes-on', () => (document.querySelector('main')?.textContent ?? '').includes('接口的超时设置已核对')],
    ]);
    setPrefs({ language: 'en', theme: 'light' });
    await until(() => words('.level-said').includes('last attempt failed'), 5000);
    await step('budget-missed-en', [['missed-said', () => words('.level-said').includes('last attempt failed')], ['narrow-fits', inside]]);
    setPrefs({ language: 'zh', theme: 'dark' });
    toggleSmallWindow('budget');
    await changeConnections({ remove: 'small' });

    // Where the rest went that did not come from the cache, and what a change comes to before it is made.
    await changeConnections({ put: 'six', settings: { protocol: 'openai_responses', model: 'gpt-6-sol' }, key: 'sk-made-up', add: true });
    await actions.newSession(bridge.selftestProject);
    await actions.choose('thinking', 'low');
    await turn('load: read 12000 0');
    await turn('load: read 20000 11264');
    await actions.choose('thinking', 'high');
    await turn('load: read 24000 0');
    await actions.choose('model', 'six', getState().active);
    await turn('load: read 26000 0');
    await turn('load: read 31000 0');
    const rest = (): string => all('.of-missed [data-why]').map((one) => `${one.dataset['why'] ?? ''} ${one.querySelector('b')?.textContent ?? ''}`).join(', ');
    toggleSmallWindow('budget');
    await until(() => present('.of-missed'), 6000);
    await pause(900);
    await step('budget-rest', [
      ['rest-told', () => (console.warn(`rest: ${rest()}`), rest() === 'new 3.1 万, model 2.4 万, level 2 万, other 2.7 万')],
      ['rest-why', () => all('.of-missed [data-why]').every((one) => one.title !== '')],
      ['budget-columns', columnsStand],
      ['budget-whole', () => whole('.panel .panel-body') && inside()],
    ]);
    setPrefs({ language: 'en', theme: 'light' });
    await until(() => words('.of-missed').includes('Not cached'), 5000);
    // The keys under what was said, in the longest words and the narrowest column there is beside a panel.
    const keysWhole = (): boolean => {
      const edge = document.querySelector('.page-main')!.getBoundingClientRect().left;
      return all('.msg.person .acts').length > 0 && all('.msg.person .acts').every((one) => {
        const { left } = one.getBoundingClientRect();
        const cut = [...one.querySelectorAll<HTMLElement>('.least > span')].some((words) => words.scrollWidth > words.clientWidth + 1);
        return left >= edge - 0.5 && (!cut || left <= edge + 4);
      });
    };
    await step('budget-rest-en', [['english-fits', apart], ['budget-whole', () => whole('.panel .panel-body')], ['acts-whole', keysWhole]]);
    await sizeTo(960, 860);
    await step('budget-rest-narrow', [['acts-whole', keysWhole]]);
    await sizeTo(1000, 860);
    setPrefs({ language: 'zh', theme: 'dark' });
    toggleSmallWindow('budget');
    await until(() => !present('.panel'), 3000);
    const again = (): string => words('.pop.model [data-note="again"]');
    const inRoom = (): boolean => {
      const [pop, last] = ['.pop.model', '.pop.model > .menu-row:last-child'].map((one) => document.querySelector(one)!.getBoundingClientRect());
      return pop!.top >= 0 && pop!.bottom <= window.innerHeight && last!.bottom <= pop!.bottom + 0.5;
    };
    const openModels = async (): Promise<void> => {
      if (!present('.pop.model')) click('.pick.model');
      await until(() => present('.pop.model'), 3000);
      await pause(300);
    };
    /** All of the words are there, in the room they are given: one line or two, as wide as the system's letters are. */
    const saidWhole = (): boolean => ((one) => one !== null && one.clientHeight > 12 && one.scrollHeight <= one.clientHeight + 1)(document.querySelector('.pop.model [data-note="again"]'));
    await openModels();
    await step('again-model', [['again-keeps', () => again().includes('已有的 3.1 万 token') && again().includes('改思考强度不会')], ['again-whole', saidWhole], ['again-room', inRoom]]);
    await sizeTo(1000, 560);
    await openModels();
    await step('again-lower', [['again-whole', saidWhole], ['again-room', inRoom]]);
    await sizeTo(1000, 520);
    await openModels();
    await step('again-low', [['again-room', inRoom]]);
    await sizeTo(1000, 860);
    // Of those there are, whatever the one new sessions use: it thinks, and takes its cache for as long as it thinks the same.
    const { models } = getState().settings!;
    await actions.choose('model', Object.keys(models).find((name) => models[name]!.keeps !== true && levelsFor(models[name], undefined).fixed === undefined)!, getState().active);
    await openModels();
    await step('again-other', [['again-may', () => again().includes('改思考强度也可能会')], ['again-whole', saidWhole], ['again-room', inRoom]]);
    setPrefs({ language: 'en', theme: 'light' });
    await until(() => again().includes('may too'), 5000);
    await step('again-en', [['again-whole', saidWhole], ['again-room', inRoom]]);
    setPrefs({ language: 'zh', theme: 'dark' });
    click('.pick.model');
    await until(() => !present('.pop'), 3000);
    await changeConnections({ remove: 'six' });
    await sizeTo(...was);
  },
};
