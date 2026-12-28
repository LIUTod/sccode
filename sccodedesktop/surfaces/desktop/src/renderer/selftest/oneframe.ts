/** The windows about the whole app, one after another: the main thing to do, what looks through a list, and the column at the left are in the same place and of the same size in each. */

import { closeSmallWindow, toggleSmallWindow } from '../panels.tsx';
import { place } from '../notes.ts';
import { setPrefs } from '../prefs.ts';
import { showPart } from '../extending.ts';
import { getState } from '../store.ts';
import { openTasks } from '../taskview.ts';
import { pause, present, sizeTo, until, type Walk } from './kit.ts';

export const FRAME_TITLES = {
  'frame-sessions': '會話窗口的架子',
  'frame-tasks': '任務窗口的架子',
  'frame-memory': '記憶窗口的架子',
  'frame-skills': '技能窗口的架子',
  'frame-settings': '設置窗口的架子：搜索在分區頂上',
  'frame-narrow': '700 寬：主按鈕只留圖標',
  'frame-main': '新建或添加只有一個，在標題欄右邊，四個窗口同一個位置、同一個樣子',
  'frame-find': '各處的搜索同高，放大鏡在同一處',
  'frame-sections': '會話、記憶、設置的左欄：同寬，行同高，字從同一處開始；五個窗口左欄旁都有一條線',
  'frame-lists': '任務、技能的左欄：同寬，行同高',
  'frame-named': '窄的時候按鈕是圖標，名字還讀得到',
  'frame-none': '變更記錄、記錄和整理沒有可添加的，標題欄上沒有這個按鈕',
} as const;

const WINDOWS = ['sessions', 'tasks', 'memory', 'skills', 'settings'] as const;
type One = (typeof WINDOWS)[number];
const seen = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`.panel ${selector}`)].filter((one) => one.checkVisibility());
/** Of each: the column at the left, and one of its rows that has nothing else in it. */
const SIDE: Readonly<Record<One, readonly [string, string]>> = {
  sessions: ['.places', '.place[data-place="all"]'],
  tasks: ['.ext-side', '.ext-row[data-schedule]'],
  memory: ['.sections', '[role="tab"][data-section="self"]'],
  skills: ['.ext-side', '.ext-row[data-skill]'],
  settings: ['.sections-side', '[role="tab"][data-section="look"]'],
};

interface Frame {
  readonly main: string;
  readonly mains: number;
  readonly find: string;
  readonly side: string;
  readonly line: string;
}
function measured(of: One): Frame {
  const panel = document.querySelector('.panel')!.getBoundingClientRect();
  const [main, field] = [seen('.panel-head .head-acts .btn.primary')[0], seen('.find-field')[0]];
  const [column, row] = SIDE[of].map((one) => seen(one)[0]);
  const at = (one: DOMRect | undefined, from: DOMRect): string => (one === undefined ? 'none' : [one.top - from.top, from.right - one.right, one.height].map((n) => n.toFixed(1)).join(' '));
  const icon = field?.querySelector('svg')?.getBoundingClientRect();
  const box = field?.getBoundingClientRect();
  const [side, line] = [column?.getBoundingClientRect(), row?.getBoundingClientRect()];
  return {
    main: at(main?.getBoundingClientRect(), panel),
    mains: seen(':is(.panel-head, .ext-side, .sections, .page-name) :is([data-act="new"], [data-act="add"])').length,
    find: box === undefined || icon === undefined ? 'none' : [box.height, icon.left - box.left, icon.width].map((n) => n.toFixed(1)).join(' '),
    side: side === undefined || line === undefined ? 'none' : [side.left - panel.left, side.width, line.left - panel.left, line.width, line.height, parseFloat(getComputedStyle(row!).paddingLeft)].map((n) => n.toFixed(1)).join(' '),
    line: lined(of),
  };
}
/** The line beside the column: of the sessions' it is drawn by what holds both, as the column fades at its end. */
const lined = (of: One): string => {
  const drawn = of === 'sessions' ? getComputedStyle(seen('.ses')[0]!, '::before') : getComputedStyle(seen(SIDE[of][0])[0]!);
  return drawn.maskImage === 'none' ? drawn.boxShadow : 'cut';
};
/** What looks through the list in front is as high as in every other window, its magnifier in the same place. */
export const FIELD_TITLE = '搜索框和別的窗口的同高，放大鏡在同一處';
export function evenField(): boolean {
  const field = seen('.find-field')[0];
  const icon = field?.querySelector('svg');
  if (field === undefined || icon === null || icon === undefined) return false;
  const [box, at] = [field.getBoundingClientRect(), icon.getBoundingClientRect()];
  const even = Math.abs(box.height - 32) < 0.6 && Math.abs(at.left - box.left - 12) < 0.6 && Math.abs(at.top + at.height / 2 - box.top - box.height / 2) < 1;
  if (!even) console.warn(`the field is ${String(box.width)} by ${String(box.height)}, its magnifier at ${String(at.left - box.left)}, ${String(at.top - box.top)}`);
  return even;
}
const alike = (...these: readonly string[]): boolean => new Set(these).size === 1 && !these.includes('none');

export async function sameFrame(step: Walk['step']): Promise<void> {
  const got = {} as Record<One, Frame>;
  const open = async (of: One): Promise<void> => {
    if (of === 'tasks') openTasks({ page: 'list' });
    else if (getState().panels[getState().active]?.tool !== of) toggleSmallWindow(of);
    if (of === 'skills') showPart('skills');
    if (of === 'memory') place.set({ part: 'notes', section: 'self', query: '', kind: 'all' });
    await until(() => seen(SIDE[of][1]).length > 0, 8000);
    await pause(500);
  };
  for (const of of WINDOWS) {
    await open(of);
    got[of] = measured(of);
    if (of !== 'settings') await step(`frame-${of}`, [['frame-main', () => got[of].mains === 1 && got[of].main === got.sessions.main]]);
  }
  const fields = Object.values(got).map((one) => one.find).filter((one) => one !== 'none');
  const same = [alike(got.sessions.side, got.memory.side, got.settings.side) && alike(...Object.values(got).map((one) => one.line)), alike(got.tasks.side, got.skills.side)] as const;
  if (!same[0] || !same[1] || !alike(...fields)) console.warn(`one frame: ${JSON.stringify(got)}`);
  await step('frame-settings', [
    ['frame-find', () => fields.length >= 2 && alike(...fields) && seen('.sections-side > .find-field').length === 1],
    ['frame-sections', () => same[0]],
    ['frame-lists', () => same[1]],
  ]);
  await open('memory');
  place.set({ part: 'grown' });
  await pause(200);
  const none = seen('.head-acts').length;
  place.set({ part: 'keep' });
  await pause(200);
  const nor = seen('.head-acts').length;
  setPrefs({ theme: 'light' });
  await sizeTo(700);
  await open('memory');
  const main = seen('.panel-head .head-acts .btn.primary')[0];
  await step('frame-narrow', [
    ['frame-named', () => main !== undefined && main.offsetWidth <= 32 && main.textContent === '添加笔记'],
    ['frame-none', () => none === 0 && nor === 0],
  ]);
  setPrefs({ theme: 'dark' });
  await sizeTo();
  closeSmallWindow();
  await until(() => !present('.panel'), 3000);
}
