/** The self-test's part of what goes on in the background: a command and members sent there while a turn waits for them, what its last line says of them, and the turn that begins as they end. */

import { bridge } from '../bridge.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { actions, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { atEnd, pause, present, press, running, sizeTo, until, type AreaWalk } from './kit.ts';

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).at(-1)?.textContent ?? '';

/** The key in the line of the turn, of the one step that runs. */
const OF_LINE = '.turn-line .step-acts[data-on] [data-act="background"]:not([hidden])';
/** The key beside the members the turn waits for. */
const OF_CREW = '.crew [data-act="background"]:not([data-gone])';
const BEHIND = '.foot-behind';

/** Presses what is there, and again at the same place a moment later, whatever is there by then: as a double click does. */
async function pressTwice(selector: string): Promise<void> {
  const box = $(selector)?.getBoundingClientRect();
  if (box === undefined) return;
  const at = (): HTMLElement | null => document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) as HTMLElement | null;
  at()?.click();
  await pause(140);
  at()?.click();
}
/** Nothing of a row ends under the key, and the key is whole in the window. */
function clear(): boolean {
  const key = $(OF_CREW)?.getBoundingClientRect();
  const row = [...($(OF_CREW)?.previousElementSibling?.children ?? [])].map((one) => one.getBoundingClientRect().right);
  return key !== undefined && key.width > 0 && key.right <= window.innerWidth && row.every((right) => right <= key.left);
}

export const walk: AreaWalk = {
  titles: {
    'behind-command': '命令轉到後台，這一輪結束：最後一行寫著後台還有什麼', 'behind-command-says': '寫著 1 條命令，結束後自動繼續', 'behind-end': '仍在最底部',
    'behind-command-over': '命令結束：自動接著說', 'behind-went-on': '說了接下來的話，最後一行不再寫後台', 'behind-once': '只有最後一輪寫過',
    'behind-member': '一個成員：那一行的右端有「转到后台」', 'behind-member-key': '分支上和正在做的那一行都有鍵', 'behind-member-clear': '不壓著別的字，不出框',
    'behind-member-there': '連按兩下：成員在後台，這一輪結束', 'behind-member-word': '分支寫著「在后台运行」', 'behind-member-stays': '仍在這個會話裡，沒有打開成員那一頁', 'behind-member-says': '寫著 1 個成員，結束後自動繼續',
    'behind-member-over': '成員結束：自動接著說', 'behind-member-done': '分支寫著結果，不再寫在後台',
    'behind-several': '兩個成員和一條命令：成員共用一個鍵', 'behind-several-light': '淺色', 'behind-several-480': '480 寬', 'behind-several-480-en': '480 寬，英文', 'behind-several-en': '1000 寬，英文', 'behind-clear': '鍵不壓著別的字，不出框', 'behind-aligned': '沒有差一點點沒對上的',
    'behind-both': '兩樣都在後台', 'behind-both-light': '淺色', 'behind-both-480': '480 寬', 'behind-both-480-en': '480 寬，英文', 'behind-both-says': '寫著 2 個成員、1 條命令', 'behind-both-in': '不出框，圓點在第一行',
    'behind-stopped': '一輪已經結束，按停止', 'behind-stopped-gone': '最後一行不再說會自動繼續', 'behind-stopped-members': '成員停了',
    'behind-ended': '在後台命令的窗口裡停止那條命令', 'behind-ended-stopped': '它停了', 'behind-quiet': '沒有開始新的一輪',
  },
  async run({ step }) {
    const { language, theme } = getPrefs();
    const ask = async (text: string): Promise<void> => {
      await actions.newSession(bridge.selftestProject);
      await sizeTo(1000, 860);
      await actions.choose('mode', 'trust');
      await actions.send(text);
    };

    await ask('后台：一条命令');
    await until(() => present(OF_LINE), 10_000);
    // A press just as the step begins was meant for the one before it.
    await pause(400);
    $(OF_LINE)?.click();
    await until(() => !running() && present(BEHIND), 10_000);
    await step('behind-command', [['behind-command-says', () => words(BEHIND) === '后台还有 1 条命令，结束后自动继续'], ['behind-end', atEnd]]);
    await until(() => words('.msg.agent').includes('8 项全部通过') && !running(), 20_000);
    await step('behind-command-over', [['behind-went-on', () => words('.msg.agent').includes('8 项全部通过') && all('.foot').length === 2 && !present(BEHIND)]]);

    await ask('后台：一个成员');
    await until(() => present(OF_CREW), 10_000);
    await until(() => present(OF_LINE), 3000);
    await step('behind-member', [['behind-member-key', () => all(OF_CREW).length === 1 && present(OF_LINE)], ['behind-member-clear', clear]]);
    const at = getState().active;
    await pressTwice(OF_CREW);
    await until(() => !running() && present(BEHIND), 10_000);
    await step('behind-member-there', [
      ['behind-member-word', () => words('.crew-one .limb[data-state="running"] .branch-meta').includes('在后台运行')],
      ['behind-member-stays', () => getState().active === at && !present(OF_CREW)],
      ['behind-member-says', () => words(BEHIND) === '后台还有 1 个成员，结束后自动继续'],
    ]);
    await until(() => words('.msg.agent').includes('接口已核对完') && !running(), 20_000);
    await step('behind-member-over', [['behind-went-on', () => words('.msg.agent').includes('接口已核对完') && !present(BEHIND)], ['behind-member-done', () => !document.body.textContent.includes('在后台运行')]]);

    const looks = [['', 1000, 'zh', 'dark'], ['-light', 1000, 'zh', 'light'], ['-480', 480, 'zh', 'dark'], ['-480-en', 480, 'en', 'dark'], ['-en', 1000, 'en', 'dark']] as const;
    const seen = async (name: string, checks: Parameters<typeof step>[1]): Promise<void> => {
      for (const [how, width, tongue, colours] of looks) {
        setPrefs({ language: tongue, theme: colours });
        await sizeTo(width, 860);
        await step(`${name}${how}`, checks);
      }
      setPrefs({ language: 'zh', theme: 'dark' });
      await sizeTo(1000, 860);
    };
    await ask('后台：两个成员和一条命令');
    await until(() => present(OF_CREW), 10_000);
    await seen('behind-several', [['behind-clear', clear], ['behind-aligned', () => aligned('.crew')]]);
    await pressTwice(OF_CREW);
    await until(() => present(OF_LINE), 5000);
    await pause(400);
    $(OF_LINE)?.click();
    await until(() => !running() && present(BEHIND), 10_000);
    const inside = (): boolean => {
      const [line, dot, page] = [$(BEHIND)?.getBoundingClientRect(), $(`${BEHIND} > .dot`)?.getBoundingClientRect(), $('.foot')?.getBoundingClientRect()];
      return line !== undefined && dot !== undefined && page !== undefined && line.right <= page.right + 1 && dot.bottom <= line.top + 20;
    };
    await seen('behind-both', [['behind-both-says', () => /2 .*(?:成员|members).*1 .*(?:命令|command)/.test(words(BEHIND))], ['behind-both-in', inside], ['behind-aligned', () => aligned('.foot')]]);
    await actions.stop(getState().active);
    await until(() => !present(BEHIND), 5000);
    await step('behind-stopped', [['behind-stopped-gone', () => !present(BEHIND) && present('.foot')], ['behind-stopped-members', () => all('.crew .limb[data-state="running"]').length === 0]]);
    const turns = all('.foot').length;
    $('.tools [data-tool="jobs"]')?.click();
    await until(() => present('.job [data-act="stop-job"]'), 5000);
    $('.job [data-act="stop-job"]')?.click();
    const gone = await until(() => present('.job') && !present('.job .dot.running'), 10_000);
    await step('behind-ended', [['behind-ended-stopped', () => gone], ['behind-quiet', () => !running() && all('.foot').length === turns]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    setPrefs({ language, theme });
  },
};
