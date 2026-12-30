/** One area of the self-test: the instruments over the workbench, for none, one, three and sixteen sessions at work. */

import { bench } from '../bench.ts';
import type { Doings } from '../benchrows.ts';
import { bridge } from '../bridge.ts';
import { metersOf, percent, seconds } from '../meters.ts';
import { closeSmallWindow } from '../panels.tsx';
import { NO_BACKING, setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { daylight, hang, painted } from './hang.ts';
import { pause, present, sizeTo, until, whole, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((one) => one.textContent ?? '').join('\n');
const cells = (): HTMLElement[] => all('.gg-box .gg-cell');
const cellOf = (name: string): HTMLElement | undefined => cells().find((one) => one.querySelector('h4')?.textContent === name);
const says = (name: string): string => cellOf(name)?.querySelector('b')?.textContent ?? '';
/** Nothing in it goes over its column's edge, and none of its columns over the box's. */
const inside = (): boolean => {
  const box = document.querySelector('.gg-box')?.getBoundingClientRect();
  if (box === undefined || box.width === 0) return false;
  // What fills a level lies partly beyond it, where it is cut off.
  const out = [
    ...all('.gg-box *:not(i, s)').filter((one) => ((at) => at.left < box.left - 0.5 || at.right > box.right + 0.5)(one.getBoundingClientRect())),
    ...all('.gg-box :is(p, b, h4, small, .gg-sub)').filter((one) => one.scrollWidth > one.clientWidth + 1),
  ];
  if (out.length > 0) console.warn(`gauges: goes over: ${out.map((one) => `${one.className || one.tagName} “${one.textContent ?? ''}” ${String(one.scrollWidth)}/${String(one.clientWidth)}`).join('; ')}`);
  return out.length === 0;
};
/** The same place and size for the two at the right, whatever stands before them. */
/** Its parts have the edges of the boxes under the stage; in all of them the first line, and the foot of what is drawn, are at one height. */
const inPlace = (): boolean => {
  const sides = (selector: string): string => all(selector).filter((one) => one.offsetWidth > 0).map((one) => ((at) => `${at.left.toFixed(0)}–${at.right.toFixed(0)}`)(one.getBoundingClientRect())).join(' ');
  const heights = (of: readonly number[]): string => [...new Set(of.map((one) => one.toFixed(0)))].join(' ');
  const [parts, boxes] = [sides('.gg-part'), sides('.b-below > .b-box')];
  const feet = heights(cells().flatMap((one) => [...one.querySelectorAll(':scope > :is(.gg-level, .gg-dots, .gg-bars)')]).map((one) => one.getBoundingClientRect().bottom));
  // To the edge of its part goes what stands last in it.
  const ends = heights(all('.gg-part').map((one) => one.getBoundingClientRect().right - Math.max(...[...one.querySelectorAll('.gg-cell > *')].map((its) => its.getBoundingClientRect().right))));
  console.warn(`gauges: parts ${parts}; boxes ${boxes}; feet ${feet}; ends ${ends}`);
  return parts === boxes && feet.split(' ').length === 1 && ends === '16';
};
const atRight = (): string => cells().slice(-2).map((one) => ((at) => `${at.left.toFixed(1)} ${at.width.toFixed(1)}`)(one.getBoundingClientRect())).join();
const address = (): string => words('.gg-part:last-child .gg-cell:last-child .gg-one b');

export const walk: AreaWalk = {
  titles: {
    'gauges-rest': '沒有會話在運行：一行，只有電腦和 IP', 'rest-line': '一行高，沒有會話的讀數', 'rest-reads': 'CPU 和內存是讀到的百分比',
    'gauges-one': '一個會話：上下文、速度、首字延遲、緩存命中，右邊電腦和 IP', 'one-cells': '六格', 'one-same': '會話頁寫的讀數，和告訴工作台的一樣', 'one-ip': '本機的地址，或說沒有連接網絡', 'one-own': 'sccode 自己佔的寫在下面',
    'gauges-three': '三個會話：最滿的三個、合計速度、各模型首字延遲', 'three-cells': '五格', 'three-names': '三個會話都有名字和百分比', 'three-count': '合計寫著幾個會話', 'three-right': '電腦和 IP 還在右邊同一格',
    'gauges-full': '一個過了交接線，一個模型明顯慢', 'full-over': '過線的那一條是黃的，其他不是', 'full-late': '慢的那個只是深一些',
    'gauges-sixteen': '十六個會話：版式不變', 'sixteen-cells': '還是五格，三個會話', 'sixteen-high': '和三個會話時一樣高',
    'gauges-1000': '1000 寬', 'gauges-520': '520 寬', 'gauges-light': '淺色、英文', 'gauges-wall': '壁紙', 'gauges-day': '淺色的壁紙', 'inside': '沒有字伸出去', 'in-place': '三段的左右邊和下面三個容器一樣，圖形的底在一條線上', 'in-line': '沒有差一點點沒對上的',
    'gauges-away': '離開工作台', 'away-still': '跟著工作台收起，讀電腦的計時也停',
  },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    const begin = async (text: string): Promise<string> => {
      await actions.newSession(bridge.selftestProject);
      await until(() => getState().active !== BENCH);
      const session = getState().active;
      await actions.choose('mode', 'trust');
      await actions.send(text);
      await until(() => getState().sessions[session]?.running === true, 8000);
      return session;
    };
    const fits = [['inside', inside], ['in-line', () => aligned('.gg-box')]] as const;
    for (const one of getState().summaries.filter((its) => its.running === true)) await actions.stop(one.id);
    await sizeTo(1440, 900);
    actions.activate(BENCH);
    closeSmallWindow();
    await until(() => present('.gg-rest') && /%/.test(words('.gg-rest')), 8000);
    await step('gauges-rest', [
      ['rest-line', () => document.querySelector<HTMLElement>('.gg-rest')!.offsetHeight < 44 && !/tok\/s/.test(words('.gg-box'))],
      ['rest-reads', () => (words('.gg-rest').match(/\d+%/g) ?? []).length === 2],
      ...fits,
    ]);

    const mine = [await begin('stage: steps 核对三处配置说明')];
    actions.activate(BENCH);
    await until(() => present('.gg-single') && /^\d+%$/.test(says('上下文')) && says('速度') !== '—' && all('.gg-single .gg-bars > i:not(.none)').length > 2, 12_000);
    await step('gauges-one', [
      ['one-cells', () => cells().length === 6],
      ['one-ip', () => /^\d+(\.\d+){3}$/.test(address()) || address() === '未连接网络'],
      ['in-place', inPlace],
      ['one-own', () => /sccode 占用 \d+% · \d/.test(words('.gg-sub'))],
      ...fits,
    ]);
    const right = atRight();
    // While it runs: what the workbench was told, and what the session's page works out from the record it has.
    const pageOf = (): ReturnType<typeof metersOf> => ((its) => metersOf(its.lines, its.window))(getState().sessions[mine[0]!]!);
    const same = await until(() => {
      const told = bench.get().doing[mine[0]!]?.meters;
      const its = pageOf();
      return told !== undefined && JSON.stringify([told.context, told.firstMs, told.speed, told.hit]) === JSON.stringify([its.context, its.firstMs, its.speed, its.hit]);
    }, 6000);
    setPrefs({ readings: 'all' });
    await actions.stop(mine[0]!);
    await until(() => getState().sessions[mine[0]!]?.running === false, 8000);
    actions.activate(mine[0]!);
    await until(() => present('.tool.meters .context'), 4000);
    await pause(400);
    const [page, its] = [words('.tool.meters b').split('\n'), pageOf()];
    const written = page.includes(`${String(percent(its.context.used / its.context.window))}%`) && page.includes(seconds(its.firstMs!)) && page.includes(String(Math.round(its.speed!)));
    if (!same || !written) console.warn(`gauges: told as the page has it: ${String(same)}; the page ${page.join(' ')}; its record ${JSON.stringify(its)}`);
    actions.activate(BENCH);
    await actions.send('stage: steps 再核对一次', [], mine[0]!);
    await pause(200);

    mine.push(await begin('stage: steps 核对说明里的链接'), await begin('stage: steps 整理三个包的版本'));
    if (getState().sessions[mine[0]!]?.running !== true) mine[0] = await begin('stage: steps 核对三处配置说明');
    actions.activate(BENCH);
    await until(() => present('.gg-many') && all('.gg-many .gg-cell:first-child:last-child .gg-row').length === 3 && all('.gg-many .gg-cell:first-child:last-child b').every((one) => /%/.test(one.textContent ?? '')), 12_000);
    await pause(1500);
    const high = (): number => document.querySelector<HTMLElement>('.gg-box')?.offsetHeight ?? 0;
    const three = high();
    await step('gauges-three', [
      ['one-same', () => same && written],
      ['in-place', inPlace],
      ['three-cells', () => cells().length === 5],
      ['three-names', () => all('.gg-many .gg-cell:first-child:last-child .gg-row').every((one) => /^.+\d+%$/.test(one.textContent ?? ''))],
      ['three-count', () => /3 个会话/.test(words('.gg-many small'))],
      ['three-right', () => ((now, before) => Math.abs(parseFloat(now) - parseFloat(before)) < 1)(atRight(), right)],
      ...fits,
    ]);

    // One past the line of its handoff is there for a moment only: it is told so here, as the service would.
    const real = bench.get().doing;
    const measured = Object.entries(real).filter(([, one]) => one.meters !== undefined);
    const full = {
      ...real,
      ...Object.fromEntries(measured.map(([session, one], n) => [session, { ...one, meters: { ...one.meters!, context: { used: [184_000, 96_000, 52_000][n] ?? 9000, window: 200_000 }, model: ['deep', 'near', 'side'][n % 3]!, waits: one.meters!.waits.map(([at, ms]) => [at, ms * (n === 2 ? 9 : 1)] as const) } }])),
    } as Doings;
    const keep = window.setInterval(() => bench.set({ doing: full }), 30);
    await until(() => all('.gg-level.over').length === 1 && all('.gg-row.late').length === 1, 6000);
    await pause(900);
    const over = { count: all('.gg-level.over').length, first: all('.gg-row .gg-level')[0]?.classList.contains('over'), late: all('.gg-row.late').length };
    await step('gauges-full', [
      ['full-over', () => over.count === 1 && over.first === true],
      ['full-late', () => over.late === 1],
      ...fits,
    ]);
    window.clearInterval(keep);
    bench.set({ doing: real });

    for (let n = mine.length; n < 16; n += 1) mine.push(await begin(`stage: steps 第 ${String(n + 1)} 处说明`));
    actions.activate(BENCH);
    await until(() => /16 个会话/.test(words('.gg-many small')), 15_000);
    await pause(1200);
    await step('gauges-sixteen', [['sixteen-cells', () => cells().length === 5 && all('.gg-many .gg-cell:first-child:last-child .gg-row').length === 3], ['sixteen-high', () => high() === three], ...fits]);
    await sizeTo(1000, 800);
    await pause(400);
    await step('gauges-1000', [...fits, ['whole', () => whole('.gg-box')]]);
    await sizeTo(520, 800);
    await pause(400);
    await step('gauges-520', [...fits]);
    await sizeTo(1440, 900);
    setPrefs({ theme: 'light', language: 'en' });
    await pause(500);
    await step('gauges-light', [...fits]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await hang(painted('dusk'));
    await step('gauges-wall', [...fits]);
    await hang(await daylight());
    await step('gauges-day', [...fits]);
    setPrefs({ theme: 'dark', back: NO_BACKING });

    for (const one of mine) await actions.stop(one);
    await until(() => !getState().summaries.some((one) => one.running === true), 8000);
    // Another page in front: the box is gone with the workbench, and nothing asks for the computer any more.
    actions.activate(mine[0]!);
    await pause(300);
    // What it takes to be looked at while nothing runs: shares of one processor, beside a session's page at rest.
    const taken = async (): Promise<number> => {
      const own: number[] = [];
      for (let n = 0; n < 5; n += 1) {
        await pause(1300);
        own.push(((await bridge.call('platform.computer', undefined)) as { readonly own: number }).own * navigator.hardwareConcurrency * 100);
      }
      return Math.round((own.slice(1).reduce((sum, one) => sum + one, 0) / (own.length - 1)) * 10) / 10;
    };
    const aside = await taken();
    actions.activate(BENCH);
    await until(() => present('.gg-rest'), 3000);
    const looked = await taken();
    const hide = document.head.appendChild(document.createElement('style'));
    hide.textContent = '.gg-box { display: none !important; }';
    const undrawn = await taken();
    hide.remove();
    // Told that it cannot be seen, the page asks for nothing more.
    const seenAs = (as: string): void => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => as });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    seenAs('hidden');
    const unasked = await taken();
    seenAs('visible');
    const from = performance.now();
    for (let n = 0; n < 10; n += 1) await bridge.call('platform.computer', undefined);
    console.warn(`measured gauges: ${JSON.stringify({ aside, looked, undrawn, unasked, eachMs: Math.round(performance.now() - from) / 10 })}`);
    actions.activate(mine[0]!);
    await pause(300);
    await step('gauges-away', [['away-still', () => !present('.gg-box')]]);
    setPrefs({ readings: 'few' });
    await sizeTo(...was);
  },
};
