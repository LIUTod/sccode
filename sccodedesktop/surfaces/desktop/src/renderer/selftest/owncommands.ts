/** The self-test's part of commands the person runs from the input (`!npm test`): run, failing, stopped, beside a turn, told to the model. */

import { bridge } from '../bridge.ts';
import { runFunction } from '../finding.ts';
import { setPrefs } from '../prefs.ts';
import { commandsOf } from '../slash.ts';
import { actions, BENCH, getState, type Line } from '../store.ts';
import { box, keyIn, pause, present, press, running, show, sizeTo, slashPick, typeIn, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const last = (): HTMLElement | undefined => all('.own-run').at(-1);
const words = (within: string): string => last()?.querySelector(within)?.textContent ?? '';
const lines = (): readonly Line[] => getState().sessions[getState().active]?.lines ?? [];
const ended = (count: number): Promise<boolean> => until(() => lines().filter((line) => line.kind === 'command-end').length >= count, 20_000);
const twice = async (key: string): Promise<void> => {
  press(key);
  await pause(120);
  press(key);
};

const LONG = 'node -e "for (let i = 1; i <= 400; i++) console.log(\'case \' + i + \' ok\')"';
const SLOW = 'node -e "let i = 0; setInterval(() => console.log(\'request \' + ++i), 150)"';

export const walk: AreaWalk = {
  titles: {
    'own-typed': '輸入框裡 `!` 開頭：上方寫明是直接運行，字是等寬的',
    'own-said': '寫明不經過模型，發送鍵是「運行」',
    'own-not-text': '「!重要」「! 」「句中!」仍是普通的話',
    'own-ran': '命令在對話裡一塊：命令、輸出',
    'own-shown': '輸出是命令寫的，輸入框空了',
    'own-no-turn': '沒有開始一輪，沒有問模型',
    'own-failed': '沒做成的：退出碼、在終端中運行',
    'own-code': '退出碼 3，有「在終端中運行」',
    'own-long': '很長的輸出收著，能看全部',
    'own-folded': '收成幾行，全文在文件裡',
    'own-long-all': '打開看全部，淺色',
    'own-whole': '四百行都在',
    'own-running': '不會自己停的：正在運行，輸出跟著來，有停止鍵',
    'own-live': '實時的輸出和「停止」',
    'own-stopped': '連按兩次 Esc：停了，寫明已停止',
    'own-stop-said': '寫的是已停止，不是退出碼',
    'own-beside': '一輪正在做時運行：馬上運行，不等它，也不打斷它',
    'own-both': '命令做完了，那一輪還在做',
    'own-narrow': '窄窗口，淺色',
    'own-in': '沒有超出窗口',
    'own-told': '下一次問模型時：記錄裡有告訴它的一條，每條命令只說一次',
    'own-once': '每條命令都說了，做完的沒有說兩次',
    'own-menu': '功能菜單裡的「運行命令」',
    'own-menu-key': '那一行寫著 !',
    'own-again': '↑ 取回剛才的命令',
    'own-recalled': '帶著 ! 取回來',
    'own-bench': '在工作台上選「运行命令」：開一個新會話',
    'own-new': '新會話裡第一件事就是這條命令，標題是它',
    'own-reopened': '關掉再打開：都還在',
    'own-kept': '命令和輸出還在原來的位置',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    await actions.choose('mode', 'trust');
    for (const text of ['!重要：先别发布', '! npm test', '先看 !npm']) {
      typeIn(text);
      await pause(60);
      if (present('.own-typed')) throw new Error(`taken for a command: ${text}`);
    }
    typeIn('!node -v');
    await step('own-typed', [
      ['own-said', () => present('.own-typed') && document.querySelector('.capsule .round[aria-label="运行"]') !== null],
      ['own-not-text', () => box()?.classList.contains('own-command') === true],
    ]);
    keyIn('Enter');
    await ended(1);
    await step('own-ran', [
      ['own-shown', () => /v\d+\./.test(words('.output code')) && box()?.value === ''],
      ['own-no-turn', () => !lines().some((line) => line.kind === 'turn-start')],
    ]);
    typeIn('!echo 正在检查配置; echo "config.json: missing field name" >&2; exit 3');
    keyIn('Enter');
    await ended(2);
    await step('own-failed', [['own-code', () => words('.step-word.bad').includes('3') && last()?.querySelector('[data-act="own-terminal"]') !== null]]);
    typeIn(`!${LONG}`);
    keyIn('Enter');
    await ended(3);
    await step('own-long', [['own-folded', () => last()?.querySelector('.output.folded') !== null]]);
    setPrefs({ theme: 'light' });
    last()?.querySelector<HTMLElement>('.output-foot .link')?.click();
    await until(() => words('.output.all code').includes('case 400 ok'), 5000);
    await step('own-long-all', [['own-whole', () => words('.output.all code').includes('case 1 ok') && words('.output.all code').includes('case 400 ok')]]);
    setPrefs({ theme: 'dark' });
    last()?.querySelector<HTMLElement>('.output-foot .link')?.click();
    typeIn(`!${SLOW}`);
    keyIn('Enter');
    await until(() => /request \d/.test(words('.output code')), 10_000);
    await step('own-running', [['own-live', () => last()?.querySelector('[data-act="stop-own"]') !== null && /request \d/.test(words('.output code'))]]);
    await twice('Escape');
    await ended(4);
    await step('own-stopped', [['own-stop-said', () => words('.step-word') === '已停止' && last()?.querySelector('.step-word.bad') === null]]);

    // Beside a turn at work: at once, and the turn goes on.
    await actions.send('等待：很慢');
    await until(running, 5000);
    typeIn('!echo beside');
    keyIn('Enter');
    await ended(5);
    const beside = running();
    await step('own-beside', [['own-both', () => beside && words('.output code').includes('beside')]]);
    setPrefs({ theme: 'light' });
    await sizeTo(480);
    show('.own-run');
    await step('own-narrow', [['own-in', () => all('.own-run').every((one) => one.getBoundingClientRect().right <= window.innerWidth && one.scrollWidth <= one.clientWidth + 1)]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    await until(() => !running(), 20_000);
    await actions.send('等待：很慢');
    await until(running, 5000);
    await until(() => !running(), 20_000);
    const told = (): readonly string[] => lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' ? [...(line.commands ?? [])] : []));
    // The last may be told of twice: a question asked while it still ran, and once more when it had ended.
    await step('own-told', [['own-once', () => ['p1', 'p2', 'p3', 'p4', 'p5'].every((id) => ((times) => times === 1 || (id === 'p5' && times === 2))(told().filter((one) => one === id).length))]]);

    typeIn('/运行');
    await until(() => present('.fn .fn-item'), 3000);
    await step('own-menu', [['own-menu-key', () => all('.fn .fn-item').some((row) => row.textContent?.includes('运行命令') === true && row.querySelector('kbd')?.textContent === '!')]]);
    typeIn('');
    await slashPick('bash');
    await pause(150);
    const begun = box()?.value === '!';
    typeIn('');
    keyIn('ArrowUp');
    await pause(200);
    await step('own-again', [['own-recalled', () => begun && box()?.value === '!echo beside']]);
    typeIn('');

    // Reopened: read from the record alone.
    const here = getState().active;
    const count = all('.own-run').length;
    actions.close(here);
    await actions.open(here);
    await until(() => all('.own-run').length === count, 5000);
    await step('own-reopened', [['own-kept', () => count >= 3 && all('.own-run').length === count]]);

    actions.activate(BENCH);
    await pause(300);
    const known = getState().tabs.length;
    // The workbench has no input: the function, chosen in the search over everything, begins a session.
    runFunction(commandsOf([], { session: false, turns: false }).find((one) => one.id === 'run')!);
    await until(() => getState().tabs.length > known && getState().active !== BENCH && box()?.value === '!', 8000);
    typeIn('!echo from the bench');
    keyIn('Enter');
    await ended(1);
    await step('own-bench', [['own-new', () => words('.output code').includes('from the bench') && document.querySelector('.tab.on')?.textContent?.includes('!echo') === true]]);
    actions.activate(here);
  },
};
