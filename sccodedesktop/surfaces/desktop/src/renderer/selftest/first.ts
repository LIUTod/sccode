/** The first time it is opened, after installing it: from nothing to the first task, on one page (`welcome.tsx`). */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { approveAll, box, pause, present, press, running, setField, sizeTo, until, type AreaWalk } from './kit.ts';

const $ = <E extends HTMLElement = HTMLElement>(selector: string): E | null => document.querySelector<E>(selector);
const all = (selector: string): readonly HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string): string => $(selector)?.textContent ?? '';
const at = (): string | undefined => $('.w-sheet')?.dataset['at'];
const button = (words: string): HTMLButtonElement | undefined => all('.w-sheet button').find((one) => one.textContent === words) as HTMLButtonElement | undefined;
/** Nothing is cut off at the side, and the page itself does not scroll sideways. */
const fits = (): boolean => document.documentElement.scrollWidth <= window.innerWidth && all('.welcome button, .welcome h2, .welcome p, .welcome input').every((one) => one.getBoundingClientRect().right <= window.innerWidth + 1);
/** The page and the input stand on the same lines. */
const lined = (): boolean => {
  const [page, input] = [$('.welcome'), $('.capsule')].map((one) => one?.getBoundingClientRect());
  return page !== undefined && input !== undefined && Math.abs(page.left - input.left) <= 1 && Math.abs(page.right - input.right) <= 1;
};
const drag = (kind: string, file?: File): void => {
  const data = new DataTransfer();
  data.items.add(file ?? new File([''], 'x'));
  $('.w-drop')?.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data }));
};

export const walk: AreaWalk = {
  titles: {
    'first-open': '第一次打開：左邊說明、三步和語言，右邊就是第一步', 'first-few': '四家常用的，加上更多服務、本機模型、手動填寫；寫著誰收費', 'first-in-sight': '不用滾動就看到全部七行', 'first-language': '簡體中文和 English 在這一頁上，不用進設置',
    'first-more': '更多服務：全部服務商和搜索', 'first-services': '服務商列表在頁面上，搜索框在：沒有網絡，用的是隨應用帶的目錄', 'first-usual': '常用的幾家在最上面，兩列，一眼看完', 'first-more-focus': '光標在搜索框裡，返回回到那幾家',
    'first-key': '選了一家：密鑰是什麼、去哪裡拿、誰收費', 'first-key-said': '一句話說明，一顆打開服務商頁面的按鈕', 'first-key-narrow': '同一頁，400 寬', 'first-key-model': '只列著默認的那個模型，寫著默認；其餘一按就有',
    'first-list-english': '英文界面的服務商列表', 'first-keys': '方向鍵在兩列之間走', 'first-abroad': '常用的幾家用它們的英文名',
    'first-search': '按中文名找', 'first-search-found': '第一個就是它', 'first-search-none': '目錄裡沒有的：直接給手動填寫', 'first-search-none-said': '寫明沒有，有手動填寫', 'first-step-one': '第一步亮著，後兩步還不能點', 'first-lined': '和輸入框同寬、對齊',
    'first-before': '用過舊版的：一顆按鈕把模型連同密鑰帶過來', 'first-before-said': '寫著幾個模型',
    'first-light': '淺色主題', 'first-narrow': '480 寬', 'first-fits': '沒有東西被切掉', 'first-low': '窗口很矮：三步都看得到', 'first-reachable': '下一步要點的都夠得著',
    'first-bad-key': '密鑰不對：就在這裡說明', 'first-bad-said': '寫著密鑰無效', 'first-one-thing': '只有這一件事：沒有第二顆主按鈕',
    'first-folder': '第二步：選擇項目文件夾', 'first-step-two': '自己到了第二步，第一步打勾，寫著模型的名字', 'first-over': '拖著文件夾經過', 'first-over-said': '寫著鬆開會做什麼', 'first-refused': '拖進來的不是文件夾', 'first-refused-said': '寫明原因',
    'first-session': '選了文件夾就到了會話裡：項目、可以做什麼、示例', 'first-session-typing': '光標在輸入框裡', 'first-session-tasks': '兩三個示例，合這個代碼項目',
    'first-project-menu': '項目在這裡直接選：最近的幾個和打開其他文件夾', 'first-project-listed': '兩個項目都在，一個選中', 'first-empty': '換到空文件夾：示例不同', 'first-empty-tasks': '創建網頁、編寫腳本，沒有「了解项目」', 'first-empty-kept': '輸入的字跟著過來', 'first-empty-still': '選了另一個，項目的順序沒有變', 'first-empty-narrow': '同一頁，英文，淺色，400 寬',
    'first-tasks': '沒說話就回工作台：第三步，示例任務', 'first-step-three': '自己到了第三步', 'first-filled': '點一個示例：填進輸入框，還沒有發出去', 'first-focus': '字在輸入框裡，光標也在', 'first-not-sent': '沒有替人發出',
    'first-back': '回到第一步：可以再接別的模型', 'first-back-there': '第一步打開，後面的沒有丟', 'first-english': '英文',
    'first-answer': '發出第一個任務：回答來了', 'first-answered': '有回答', 'first-bench': '之後工作台就是工作台：項目、最近結束和示例任務', 'first-gone': '歡迎頁不再出現', 'first-apps': '本機有別的平台時，左下疊著它們的圖標', 'first-bench-light': '同一頁，英文，淺色，640 寬', 'first-bench-two': '只有三塊，沒有零，沒有空的分組', 'first-bench-once': '一個會話只在一處',
    'first-new': '再開一個新會話：在哪裡做、有什麼可以開始', 'first-new-where': '選中的是這個會話的項目', 'first-new-changes': '有沒提交的改動：先給這一件，項目那一行也寫著', 'first-new-still': '下面的給出來時，上面沒有動', 'first-new-lined': '三塊同寬，行首的圖標對齊',
    'first-new-filled': '點它：填進輸入框', 'first-new-goal': '最後一行：設定目標', 'first-goal-form': '打開目標的表單', 'first-again': '上一個會話關掉以後', 'first-again-offered': '可以接著上次的', 'first-again-light': '淺色主題，640 寬', 'first-went-on': '點它：打開那個會話', 'first-went': '到了那個會話',
  },
  async run({ step }) {
    await until(() => present('.welcome [data-service]'), 10_000);
    const more = async (): Promise<void> => {
      $('.w-sheet [data-way="services"]')?.click();
      await until(() => present('.usual .service'), 5000);
    };
    // Too tall for a moment, it fits again right after: where a scrollbar takes room, the room it takes does not keep it.
    const filler = document.createElement('div');
    filler.style.height = '600px';
    $('.w-sheet')!.append(filler);
    await pause(100);
    filler.remove();
    await step('first-open', [
      ['first-few', () => all('.w-sheet [data-service]').length === 4 && all('.w-sheet [data-way]').map((one) => one.dataset['way']).join() === 'sponsor,services,here,address' && /费用由服务商收取/.test(text('.w-sheet .set-hint')) && all('.w-sheet .set-hint').length === 1],
      ['first-in-sight', () => all('.w-sheet .service').every((one) => one.getBoundingClientRect().bottom <= $('.w-sheet')!.getBoundingClientRect().bottom)],
      ['first-language', () => all('.w-foot [role="radio"]').map((one) => one.textContent).join() === '简体中文,English'],
      ['first-step-one', () => at() === '1' && all('.w-steps button:disabled').length === 2],
      ['first-before-said', () => /旧版已配置 2 个模型/.test(text('.w-before'))],
      // Without the catalogue of other agents there is only our own, which has no mark.
      ['first-apps', () => [0, 3].includes(all('.w-import .app-marks img').length)],
      ['first-lined', lined],
    ]);
    setPrefs({ theme: 'light' });
    await step('first-light');
    await sizeTo(480, 860);
    await step('first-narrow', [['first-fits', fits]]);
    setPrefs({ theme: 'dark' });
    await sizeTo(1180, 560);
    await step('first-low', [['first-reachable', () => all('.w-steps button').every((one) => one.getBoundingClientRect().bottom <= ($('.dock')?.getBoundingClientRect().top ?? 0))]]);
    await sizeTo();

    // All of them, a press away: from the search field with the keys, under it the servers here, then the usual ones, two to a line.
    await more();
    const searching = document.activeElement?.matches('.services .set-search input') === true;
    await step('first-more', [
      ['first-services', () => all('.welcome .service').length > 200 && present('.services .set-search input')],
      ['first-usual', () => {
        const rows = all('.usual .service').map((one) => one.getBoundingClientRect());
        return rows.length >= 8 && rows[0]!.top === rows[1]!.top && rows.every((one) => one.right <= ($('.w-sheet')?.getBoundingClientRect().right ?? 0));
      }],
      ['first-more-focus', () => searching && present('.connect > header [aria-label="返回"]')],
    ]);
    const key = (name: string): void => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    $('.services input')?.focus();
    // Down over the rows above the usual ones, however many there are, to the first of these.
    const above = all('.services .service').indexOf(all('.usual .service')[0]!);
    for (let n = 0; n < above; n += 1) key('ArrowDown');
    const passed = ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].map((name) => (key(name), all('.usual .service').indexOf(document.activeElement as HTMLElement)));
    all('.w-foot [role="radio"]')[1]?.click();
    await until(() => present('.w-sheet [data-service]') && !/\p{Script=Han}/u.test(text('.w-sheet h4')), 3000);
    await more();
    await step('first-list-english', [['first-keys', () => above > 0 && passed.join() === '0,2,3,1,0'], ['first-abroad', () => all('.usual .service .ell').every((one) => !/\p{Script=Han}/u.test(one.textContent ?? ''))], ['first-fits', fits]]);
    // Another language draws the window again from its root.
    all('.w-foot [role="radio"]')[0]?.click();
    await until(() => text('.w-sheet h4') === '接入第一个模型', 3000);
    await more();

    // Found by what people know it by: read from its row, typed in the search.
    const wanted = all('.usual .service')[1];
    const known = wanted?.querySelector('small')?.textContent?.split(' · ')[0] ?? '';
    setField('.services input', known);
    await until(() => !present('.usual'), 2000);
    await step('first-search', [['first-search-found', () => known.length > 1 && all('.services .service')[0]?.dataset['service'] === wanted?.dataset['service']]]);
    setField('.services input', '没有这一家');
    await until(() => present('.services .set-empty'), 2000);
    await step('first-search-none', [['first-search-none-said', () => text('.services .set-empty').includes('没有这一家') && all('.services .set-empty button').some((one) => one.textContent === '手动填写')]]);
    $('.connect > header [aria-label="返回"]')?.click();
    await until(() => all('.w-sheet [data-service]').length === 4, 2000);
    all('.w-sheet [data-service]')[0]?.click();
    await until(() => present('input[name="key"]'), 3000);
    const oneThing = !present('.w-before');
    await step('first-key', [
      ['first-key-said', () => /密钥/.test(text('.key-about')) && /收取/.test(text('.key-about')) && present('.key-about [data-page^="https://"]')],
      ['first-key-model', () => all('.model-list [role="checkbox"]').length === 1 && text('.model-list .kind') === '默认' && all('.w-sheet .link').some((one) => /显示全部/.test(one.textContent ?? ''))],
    ]);
    await sizeTo(400, 860);
    $('.w-sheet')?.scrollIntoView({ block: 'end' });
    await step('first-key-narrow', [['first-fits', fits]]);
    await sizeTo();
    setField('input[name="key"]', 'sk-bad-0000');
    await pause(100);
    button('测试并接入')?.click();
    await until(() => present('.set-finish .set-problem'), 6000);
    $('.set-finish')?.scrollIntoView({ block: 'end' });
    await step('first-bad-key', [['first-bad-said', () => text('.set-finish .set-problem').includes('密钥无效')], ['first-one-thing', () => oneThing && all('.w-sheet .btn.primary').length === 1]]);
    setField('input[name="key"]', 'sk-selftest-0001');
    await pause(100);
    button('测试并接入')?.click();
    await until(() => at() === '2', 8000);
    await step('first-folder', [['first-step-two', () => at() === '2' && present('.w-steps [data-step="1"].done') && !/选择服务商/.test(text('.w-steps [data-step="1"]'))], ['first-lined', lined]]);
    drag('dragover');
    await step('first-over', [['first-over-said', () => text('.w-drop').includes('松开')]]);
    drag('drop');
    await until(() => present('.w-drop [role="alert"]'), 2000);
    await step('first-refused', [['first-refused-said', () => text('.w-drop [role="alert"]') === '拖入的不是文件夹']]);
    // The system's own window to choose in cannot be walked through: what it gives back is given.
    await actions.addProject(bridge.selftestProject);
    await until(() => present('.new-page .w-tasks button'), 5000);
    await pause(300);
    const tasks = (): string => all('.new-page .w-tasks button .w-name > span').map((one) => one.textContent).join();
    await step('first-session', [
      ['first-session-typing', () => getState().active !== BENCH && document.activeElement === box()],
      ['first-session-tasks', () => /了解项目/.test(tasks()) && all('.new-page .w-tasks button').length <= 4 && text('.w-from h2') === '示例任务'],
    ]);
    // Another folder, chosen here: what is typed comes along, and what is offered fits it.
    const empty = (await bridge.call('changes.test-folder', bridge.selftestProject, 'empty-folder')) as string;
    await actions.addProject(empty);
    setField('.capsule textarea', '写一个计时器');
    const places = (): string => all('.new-page [data-project]').map((one) => one.dataset['project']).join();
    await until(() => all('.new-page [data-project]').length === 2, 3000);
    const stood = places();
    await step('first-project-menu', [['first-project-listed', () => all('.new-page [role="radio"]').length === 2 && all('.new-page [role="radio"][aria-checked="true"]').length === 1 && present('.new-page [data-act="project-open"]')]]);
    $('.new-page [role="radio"][aria-checked="false"]')?.click();
    await until(() => text('.new-page [role="radio"][aria-checked="true"] .w-one') === 'empty-folder' && all('.new-page .w-tasks button').length > 0, 5000);
    await pause(300);
    await step('first-empty', [
      ['first-empty-tasks', () => /创建网页,编写脚本/.test(tasks()) && !/了解项目/.test(tasks())],
      ['first-empty-kept', () => box()?.value === '写一个计时器' && getState().tabs.length === 1],
      ['first-empty-still', () => places() === stood],
    ]);
    setPrefs({ theme: 'light', language: 'en' });
    await sizeTo(400, 860);
    await until(() => all('.new-page .w-tasks button').length > 0, 3000);
    await pause(300);
    await step('first-empty-narrow', [['first-fits', () => document.documentElement.scrollWidth <= window.innerWidth]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await sizeTo();
    setField('.capsule textarea', '');
    // Back in the first folder, nothing said: the workbench has the third step.
    await actions.newSession(bridge.selftestProject);
    actions.activate(BENCH);
    await until(() => at() === '3' && present('.w-tasks button'), 3000);
    await step('first-tasks', [['first-step-three', () => at() === '3' && all('.w-steps .done').length === 2]]);
    all('.w-tasks button')[0]?.click();
    await pause(150);
    await step('first-filled', [
      ['first-focus', () => (box()?.value ?? '').length > 5 && document.activeElement === box()],
      ['first-not-sent', () => getState().active !== BENCH && !running() && getState().summaries.length === 0],
    ]);
    actions.activate(BENCH);
    await until(() => at() === '3', 3000);
    $('.w-steps [data-step="1"]')?.click();
    await pause(300);
    await step('first-back', [['first-back-there', () => at() === '1' && all('.w-steps .done').length === 2 && present('.w-sheet .service')]]);
    setPrefs({ language: 'en' });
    await step('first-english', [['first-fits', fits]]);
    setPrefs({ language: 'zh' });
    $('.w-steps [data-step="3"]')?.click();
    await pause(200);
    // What was filled in is in the session it was filled in for.
    actions.activate(getState().tabs.at(-1)!);
    await until(() => (box()?.value ?? '').length > 5, 3000);
    box()?.focus();
    box()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await until(running, 8000);
    await until(() => (approveAll(), !running()), 60_000);
    await step('first-answer', [['first-answered', () => getState().active !== BENCH && present('.msg.agent .md')]]);
    actions.activate(BENCH);
    await pause(400);
    await until(() => present('[data-sec="begin"] .w-tasks button') && present('.b-proj'), 5000);
    await step('first-bench', [
      ['first-gone', () => !present('.welcome') && present('.overview')],
      ['first-bench-two', () => all('.bench .sec').map((one) => one.dataset['sec']).join() === 'projects,ended,begin' && !/(^|\D)0 /.test(text('.bench'))],
      ['first-bench-once', () => ((names) => names.length > 0 && new Set(names).size === names.length)(all('.bench-row:not(.all)').map((one) => one.title.split('\n')[0]))],
    ]);
    setPrefs({ theme: 'light', language: 'en' });
    await sizeTo(640, 860);
    await until(() => text('[data-sec="begin"] h3') === 'Example tasks' && present('[data-sec="begin"] .w-tasks button'), 3000);
    await step('first-bench-light', [['first-fits', () => document.documentElement.scrollWidth <= window.innerWidth]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await sizeTo();
    await until(() => text('[data-sec="begin"] h3') === '示例任务', 3000);
    press('Escape');

    // The next session in the project: what there is to begin with, and nothing that moves once it is there.
    const done = getState().tabs.at(-1)!;
    const heading = (): number => $('.new-page [role="radio"]')?.getBoundingClientRect().top ?? -1;
    void actions.newSession(getState().sessions[done]?.project);
    await until(() => present('.new-page'), 3000);
    const first = heading();
    await until(() => all('.new-page .w-tasks button').length > 0, 3000);
    await pause(300);
    await step('first-new', [
      ['first-new-where', () => text('.new-page [role="radio"][aria-checked="true"] .w-one') === (getState().sessions[getState().active]?.project.split(/[\\/]/).at(-1) ?? '?')],
      ['first-new-changes', () => all('.new-page .w-tasks button').length >= 2 && /处未提交/.test(text('.new-page .w-tasks button')) && /处未提交/.test(text('.new-page [aria-checked="true"] .w-branch'))],
      ['first-new-still', () => first === heading()],
      ['first-new-lined', () => {
        const [page, ...sheets] = ['.new-page', '.new-page .w-places', '.new-page .copy-choice', '.new-page .w-tasks'].map((one) => $(one)?.getBoundingClientRect());
        const heads = ['.new-page .w-radio', '.new-page .copy-choice label', '.new-page .w-tasks svg'].map((one) => $(one)?.getBoundingClientRect().left ?? -1);
        return sheets.every((one) => Math.abs((one?.left ?? 0) - (page?.left ?? -1)) <= 1 && Math.abs((one?.right ?? 0) - (page?.right ?? -1)) <= 1) && Math.max(...heads) - Math.min(...heads) <= 1;
      }],
    ]);
    all('.new-page .w-tasks button')[0]?.click();
    await pause(150);
    await step('first-new-filled', [['first-focus', () => /未提交/.test(box()?.value ?? '') && document.activeElement === box()]]);
    setField('.capsule textarea', '');
    all('.new-page .w-tasks button').find((one) => /设定目标/.test(one.textContent ?? ''))?.click();
    await step('first-new-goal', [['first-goal-form', () => getState().pop === 'goal' && present('.pop')]]);
    actions.setPop(undefined);
    const nothing = getState().active;
    // The one before it put away: it is what can be gone on with.
    actions.close(done);
    await actions.newSession(getState().sessions[nothing]?.project);
    actions.close(nothing);
    await until(() => all('.new-page .w-tasks button').length > 2, 3000);
    await step('first-again', [['first-again-offered', () => text('.new-page .w-tasks button').includes('继续上次的会话') && getState().summaries.some((one) => one.id === done && text('.new-page .w-tasks button').includes(one.title))]]);
    setPrefs({ theme: 'light' });
    await sizeTo(640, 860);
    await step('first-again-light', [['first-fits', () => document.documentElement.scrollWidth <= window.innerWidth && all('.new-page .w-tasks button').every((one) => one.getBoundingClientRect().right <= window.innerWidth)]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    all('.new-page .w-tasks button')[0]?.click();
    await until(() => getState().active === done, 3000);
    await step('first-went-on', [['first-went', () => getState().active === done && present('.msg.agent')]]);
  },
};
