/**
 * The browser's walk: an empty browser, an address opened; its page used with the real mouse and keyboard's events; an
 * address nobody answers at; the agent signs in on a page of its own, is stopped by the person's hands on it and goes on
 * when it has the pages back; a page opened from another, the list, two at once; every width, both looks; all closed.
 * The site is on this computer (`selftest-seed/browser.mjs`).
 */

import { bridge } from '../bridge.ts';
import { reducedMotion } from '../motion.ts';
import { deed, onPicture, pages, pointAt, visit, type BrowserView, type PageView } from '../pages.ts';
import { NO_BACKING, setPrefs } from '../prefs.ts';
import { actions, getState, questionsIn } from '../store.ts';
import { approveAll, comesBack, keyIn, pause, present, press, running, setField, sizeTo, typeIn, until, type AreaWalk, type Walk } from './kit.ts';
import { standstill, type Span } from './standstill.ts';

const mac = bridge.platform === 'darwin';
const key = async (code: string, ...held: string[]): Promise<void> => {
  await bridge.call('terminal.selftest-key', code, held);
  await pause(15);
};
const type = async (text: string): Promise<void> => {
  for (const letter of text) await key(letter);
};
const mouse = (kind: 'mouseMove' | 'mouseDown' | 'mouseUp' | 'wheel', x: number, y: number, more?: number): Promise<unknown> => bridge.call('browser.selftest-mouse', kind, x, y, more);
const click = (selector: string): void => {
  const element = document.querySelector<HTMLElement>(selector);
  element?.focus();
  element?.click();
};
const view = (): BrowserView | undefined => pages.get().views[getState().active];
const front = (): PageView | undefined => view()?.pages.find((page) => page.page === view()?.front);
const titleIs = (what: string): boolean => front()?.title === what;
const titled = (what: string | RegExp, ms = 8000): Promise<boolean> => until(() => (typeof what === 'string' ? front()?.title === what : what.test(front()?.title ?? '')), ms);
/** What the person does comes to the page, however late: how fast it does is what `latency` measures. */
async function reached(what: string, title: string): Promise<boolean> {
  const from = performance.now();
  const there = await titled(title, 20_000);
  const ms = performance.now() - from;
  if (ms > 1000) console.warn(`browser: ${what} ${there ? 'came to' : 'never came to'} the page, ${ms.toFixed(0)} ms`);
  return there;
}
const drawn = (): boolean => present('.bstage canvas.there');
/** A place on the page, on the window's own measure. */
const at = (x: number, y: number): [number, number] => {
  const frame = document.querySelector('.bstage canvas')!.getBoundingClientRect();
  const share = frame.width / (front()?.size.width ?? frame.width);
  return [frame.left + x * share, frame.top + y * share];
};
async function pressAt(x: number, y: number, times = 1): Promise<void> {
  const [left, top] = at(x, y);
  await mouse('mouseMove', left, top);
  for (let count = 1; count <= times; count += 1) {
    await mouse('mouseDown', left, top, count);
    await mouse('mouseUp', left, top, count);
  }
  await pause(150);
}
const words = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const inWindow = (): boolean => {
  const panel = document.querySelector('.panel, .side-dock')?.getBoundingClientRect();
  return panel !== undefined && [...document.querySelectorAll('.browser .ttabs > *, .browser .bbar > *, .browser .bstage, .browser .bstatus > *')].every((element) => {
    const box = element.getBoundingClientRect();
    return box.width === 0 || (box.left >= panel.left - 1 && box.right <= panel.right + 1 && box.bottom <= panel.bottom + 1);
  });
};
/** From a key's event to the picture that shows it, for a run of letters. */
async function latency(letters: string): Promise<number[]> {
  const took: number[] = [];
  for (const letter of letters) {
    let pressed = 0;
    window.addEventListener('keydown', (event) => void (pressed = event.timeStamp), { capture: true, once: true });
    const came = new Promise<number>((done) => {
      const over = onPicture(() => {
        if (pressed === 0) return;
        over();
        done(performance.now());
      });
      setTimeout(() => (over(), done(Infinity)), 600);
    });
    await key(letter);
    took.push((await came) - pressed);
    await pause(60);
  }
  return took.sort((a, b) => a - b);
}

/** What the agent is to do on a page, as the person is asked first: a page of the project, no network. */
async function asked({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await actions.choose('mode', 'careful');
  void actions.send('在浏览器中核对收货信息');
  const waiting = () => questionsIn(getState(), getState().active).filter((one) => one.kind === 'key');
  /** Says yes to all that comes before the one that is looked for, and stops there with its card up. */
  const upTo = async (what: string): Promise<void> => {
    await until(() => {
      const one = waiting()[0];
      if (one === undefined) return false;
      if (one.text.includes(what)) return present('.capsule .ask .page-act');
      actions.giveAnswer(one.question, true);
      return false;
    }, 30_000);
  };
  const act = (): string => words('.capsule .ask .page-act span');
  const shown = (): string => words('.capsule .ask pre.cmd');
  /** A page of the project's by its path from there: written with the system's own strokes, compared with one kind. */
  const inProject = (selector: string): string => words(selector).replaceAll('\\', '/');
  const where = (): string => inProject('.capsule .ask .page-act code');
  await upTo('type into');
  await step('brow-asked-type', [
    ['brow-asked-thing', () => act() === '在输入框「收货地址」中输入'],
    ['brow-asked-where', () => where() === 'out/收货信息.html'],
    ['brow-asked-text', () => shown() === '上海市示例路 100 号\n3 号楼 1201'],
  ]);
  approveAll();
  await upTo('run a script');
  await step('brow-asked-script', [
    ['brow-asked-script-said', () => act() === '在网页中运行脚本'],
    ['brow-asked-script-whole', () => shown().split('\n').length === 3 && shown().includes('document.title')],
  ]);
  approveAll();
  await upTo('click');
  setPrefs({ theme: 'light' });
  await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
  await step('brow-asked-click', [
    ['brow-asked-click-said', () => act() === '点击按钮「保存地址」'],
    ['brow-asked-nothing-more', () => !present('.capsule .ask pre.cmd')],
  ]);
  setPrefs({ theme: 'system' });
  approveAll();
  await until(() => !running(), 20_000);
  click('.stretch-line');
  await until(() => present('.stretch.open'), 2000);
  await step('brow-asked-steps', [
    ['brow-asked-named', () => [...document.querySelectorAll('.stretch.open .step-what')].some((one) => one.textContent === '在网页中点击保存地址')],
    ['brow-asked-all-done', () => !present('.stretch.open .failed')],
  ]);
  click('.tools [data-tool="browser"]');
  await until(() => present('.addr .url'), 5000);
  await pause(400);
  await step('brow-asked-page', [['brow-file-named', () => inProject('.addr .url') === 'out/收货信息.html']]);
  // An address half typed belongs to that page: the page of the same number in another session has its own.
  const own = getState().active;
  const file = front()?.url ?? '';
  setField('.addr input', 'half-typed');
  await actions.newSession(bridge.selftestProject);
  click('.tools [data-tool="browser"]');
  await until(() => present('.bstart input'), 8000);
  await visit(getState().active, file);
  await until(() => present('.addr'), 8000);
  await pause(300);
  await step('brow-address-own', [['brow-not-theirs', () => front()?.page === 1 && !words('.addr').includes('half') && document.querySelector<HTMLInputElement>('.addr input')?.value === '']]);
  actions.activate(own);
  await until(() => present('.addr'), 3000);
  await pause(300);
  await step('brow-address-kept', [['brow-half-there', () => document.querySelector<HTMLInputElement>('.addr input')?.value === 'half-typed']]);
  press('Escape');
}

/**
 * The agent lays a page out as on a phone, and the window shows it so; the key beside the address puts it back and lays it
 * out again, as often as it is pressed, for one page and no other. What the person presses there is where they aim.
 */
async function phoneSized({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  const session = getState().active;
  void actions.send('查看书架页在手机上的样子');
  await until(running, 5000);
  await until(() => (approveAll(), !running()), 30_000);
  click('.tools [data-tool="browser"]');
  await until(() => drawn() && titleIs('示例书架'), 8000);
  const pressed = (): boolean => document.querySelector('.bbar [data-act="phone"]')?.getAttribute('aria-pressed') === 'true';
  /** The picture stands whole in its box, in the proportions of what is shown. */
  const shaped = (wide: number, high: number): boolean => {
    const [picture, box] = ['.bstage canvas', '.bstage'].map((one) => document.querySelector(one)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    return Math.abs(picture.width / picture.height - wide / high) < 0.01 && picture.left >= box.left - 1 && picture.right <= box.right + 1 && picture.bottom <= box.bottom + 1;
  };
  const phone = (): boolean => pressed() && front()?.phone === true && front()?.size.width === 390 && shaped(390, 844);
  await until(phone, 5000);
  await pause(500);
  await step('brow-phone', [
    ['brow-phone-shown', phone],
    ['brow-phone-step', () => words('.bsteps').includes('调整页面尺寸')],
    ['brow-phone-in', inWindow],
  ]);
  for (let n = 0; n < 3; n += 1) {
    click('.bbar [data-act="phone"]');
    await pause(10);
  }
  const last = pressed();
  await until(() => front()?.phone === undefined && shaped(1280, 720), 5000);
  await pause(500);
  await step('brow-phone-usual', [['brow-phone-last', () => !last && !pressed() && front()?.phone === undefined && shaped(1280, 720)]]);

  // A page of the person's own, in all the room there is; another page keeps its size.
  await visit(session, front()?.url ?? '');
  await until(() => front()?.page === 2 && front()?.own === true && front()?.state === 'ready' && drawn(), 8000);
  click('.bbar [data-act="phone"]');
  await until(phone, 5000);
  setPrefs({ theme: 'light' });
  await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
  await pause(500);
  await pressAt(330, 36);
  const opened = await titled('目录已打开');
  await pause(300);
  await step('brow-phone-own', [
    ['brow-phone-pressed', () => opened && phone()],
    ['brow-phone-other', () => view()?.pages[0]?.phone === undefined],
  ]);
  setPrefs({ theme: 'wall', back: { ...NO_BACKING, kind: 'drawn', id: 'aurora' } });
  await until(() => document.documentElement.hasAttribute('data-wall'), 5000);
  await pause(800);
  await step('brow-phone-wall', [['brow-phone-shown', phone]]);
  setPrefs({ theme: 'light', back: NO_BACKING });
  await until(() => !document.documentElement.hasAttribute('data-wall'), 5000);
  click('.panel [data-act="full"]');
  await pause(600);
  await step('brow-phone-full', [['brow-phone-shown', phone], ['brow-phone-in', inWindow]]);
  click('.panel [data-act="full"]');
  await pause(400);
  await actions.newSession(bridge.selftestProject);
  await pause(300);
  actions.activate(session);
  await sizeTo(400);
  await until(() => drawn() && phone(), 5000);
  await pause(500);
  await step('brow-phone-narrow', [['brow-phone-still', phone], ['brow-phone-in', inWindow]]);
  await sizeTo();
  click('.bbar [data-act="phone"]');
  await until(() => front()?.phone === undefined, 5000);
  await pause(500);
  await step('brow-phone-room', [['brow-phone-in-room', () => Math.abs((front()?.size.width ?? 0) - (document.querySelector('.bstage')?.clientWidth ?? -9)) <= 1 && !pressed()]]);
  setPrefs({ theme: 'system' });
  press('Escape');
  await until(() => !present('.panel.is-browser'), 3000);
}

/**
 * The page the agent made stands in the window while the agent changes its file: the window shows it anew once the turn is
 * over, and as it was after an undo. With words the person put in on it, it stays, and the line under it says so.
 */
async function follows({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  const session = getState().active;
  const ask = async (what: string): Promise<void> => {
    void actions.send(what);
    await until(running, 5000);
    await until(() => (approveAll(), !running()), 30_000);
  };
  await ask('制作商品清单页并展示');
  click('.tools [data-tool="browser"]');
  await until(() => drawn() && titleIs('商品清单'), 8000);
  await ask('给商品清单页加上搜索框');
  const anew = await titled('商品清单（可搜索）');
  await until(() => front()?.state === 'ready' && drawn(), 5000);
  await pause(300);
  await step('brow-follow', [
    ['brow-follow-anew', () => anew && !/文件已/.test(words('.bstatus'))],
    ['brow-follow-told', () => view()?.pages.length === 1],
  ]);
  // The first press takes the pages and is not the page's; the next goes into the field.
  await pressAt(300, 64);
  await until(() => view()?.held !== undefined, 3000);
  await pressAt(300, 64);
  await type('lamp');
  await pause(300);
  click('[data-act="give-back"]');
  await until(() => view()?.held === undefined, 3000);
  await ask('把商品清单页改名为家居清单');
  await until(() => front()?.behind === 'entered', 8000);
  await pause(300);
  const kept: [string, () => boolean][] = [['brow-follow-kept', () => titleIs('商品清单（可搜索）') && words('.bstatus').includes('文件已更改；页面中有未保存的内容，未重新加载')], ['brow-follow-in', inWindow]];
  await step('brow-follow-stays', kept);
  setPrefs({ theme: 'light' });
  await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
  await sizeTo(480);
  await pause(300);
  await step('brow-follow-narrow', kept);
  await sizeTo();
  setPrefs({ theme: 'system' });
  click('.browser [data-act="reload"]');
  const renamed = await titled('家居清单');
  await step('brow-follow-reloaded', [['brow-follow-own-hand', () => renamed && front()?.behind === undefined && !/文件已/.test(words('.bstatus'))]]);
  await actions.ask({ kind: 'undo', session, to: 1 });
  const back = await titled('商品清单');
  await pause(300);
  await step('brow-follow-undone', [['brow-follow-as-before', () => back && drawn()]]);
  press('Escape');
  await until(() => !present('.panel.is-browser'), 3000);
}

/**
 * The agent makes a page and shows it while the browser window is closed: nothing opens by itself, its mark lights, and
 * the conversation offers it, on the file's own row and, shown again later, on one of its own. Closed since, it is opened anew.
 */
async function shows({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  const ask = async (what: string): Promise<void> => {
    void actions.send(what);
    await until(running, 5000);
    await until(() => (approveAll(), !running()), 30_000);
    await pause(400);
  };
  const mark = (): Element | null => document.querySelector('.side-strip [data-tool="browser"][data-n="1"]');
  const open = (): boolean => present('.panel.is-browser');
  const beyond = (selector: string): boolean => {
    const row = document.querySelector(selector)?.getBoundingClientRect();
    const card = document.querySelector(selector)?.closest('.changes-card')?.getBoundingClientRect();
    return row !== undefined && card !== undefined && row.width > 0 && row.right <= card.right + 0.5 && card.right <= window.innerWidth;
  };
  await ask('制作商品清单页并展示');
  await until(() => present('.cc-doc.paged .link'), 8000);
  await step('brow-shown', [
    ['brow-shown-shut', () => !open() && !present('.side-dock .browser')],
    ['brow-shown-lit', () => mark()?.querySelector('.dot.new') != null],
    ['brow-shown-file', () => document.querySelectorAll('.cc-doc').length === 1 && words('.cc-doc.paged .doc-name') === '清单.html' && words('.cc-doc.paged > .link') === '查看网页'],
  ]);
  click('.cc-doc.paged > .link');
  await until(() => open() && drawn() && titleIs('商品清单'), 8000);
  await pause(300);
  await step('brow-shown-seen', [['brow-shown-there', () => open() && titleIs('商品清单')]]);
  press('Escape');
  await until(() => !open(), 3000);
  await ask('再次展示商品清单页');
  await until(() => present('.shown-pages .cc-row'), 5000);
  setPrefs({ theme: 'light' });
  await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
  await step('brow-shown-again', [
    ['brow-shown-row', () => words('.shown-pages .doc-name') === '商品清单' && words('.shown-pages .doc-in').replaceAll('\\', '/') === 'out/清单.html' && words('.shown-pages .link') === '查看网页'],
    ['brow-shown-relit', () => !open() && mark()?.querySelector('.dot.new') != null],
    ['brow-shown-step', () => words('.stretch .beyond') === '查看网页'],
  ]);
  await sizeTo(400);
  document.querySelector('.shown-pages .cc-row')?.scrollIntoView({ block: 'center' });
  await step('brow-shown-narrow', [['brow-shown-fits', () => beyond('.shown-pages .link') && beyond('.shown-pages .cc-row')]]);
  await sizeTo();
  setPrefs({ theme: 'system' });
  // The person keeps another page in front, then asks for this one: it comes to the front at once.
  const { active } = getState();
  await visit(active, front()?.url ?? '');
  await until(() => view()?.pages.length === 2 && front()?.page === 2, 8000);
  await deed(active, { what: 'pin', on: true });
  await ask('再次展示商品清单页');
  await step('brow-shown-asked', [['brow-shown-to-front', () => front()?.page === 1 && view()?.pinned === true && view()?.asked === undefined]]);
  await deed(active, { what: 'pin', on: false });
  await deed(active, { what: 'close', page: 2 });
  // Closed by the person since: the row opens its address anew.
  await deed(active, { what: 'close', page: 1 });
  await until(() => view()?.pages.length === 0, 5000);
  click('.shown-pages .cc-row');
  await until(() => open() && drawn() && titleIs('商品清单'), 10_000);
  await step('brow-shown-anew', [['brow-shown-opened', () => open() && titleIs('商品清单') && view()?.pages.length === 1]]);
  press('Escape');
  await until(() => !open(), 3000);
}

/**
 * A page asks for proof that a person is there: the turn waits, the input says which page, and a press of Enter puts it
 * in the person's hands beside the conversation. Done by their own mouse and given back, the agent reads what came
 * after it. Passed over, the turn goes on without it.
 */
async function proves({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  const { active } = getState();
  const waiting = () => questionsIn(getState(), active).filter((one) => one.kind === 'page');
  const card = (): string => words('.capsule .ask');
  const open = (): boolean => present('.panel.is-browser');
  const asks = async (): Promise<void> => {
    void actions.send('在示例网站查询台灯价格');
    await until(running, 5000);
    await until(() => (approveAll(), waiting().length > 0 && present('.capsule .ask [data-act="take"]')), 30_000);
    await pause(300);
  };
  const answer = (): string => [...document.querySelectorAll('.msg.agent')].at(-1)?.textContent ?? '';
  await asks();
  await step('brow-human', [
    ['brow-human-said', () => card().includes('待人工验证') && card().includes('安全验证 要求人工验证') && words('.capsule .ask [data-act="take"]').startsWith('接手网页')],
    ['brow-human-waits', () => running() && !open()],
    ['brow-human-mark', () => present('.side-strip [data-tool="browser"][data-n="1"] .dot.waiting')],
    ['brow-human-tab', () => present('.tab .dot.waiting')],
  ]);
  document.querySelector<HTMLTextAreaElement>('.capsule textarea')?.focus();
  keyIn('Enter');
  await until(() => open() && drawn() && view()?.held !== undefined, 10_000);
  await pause(400);
  await step('brow-human-taken', [
    ['brow-human-window', () => open() && titleIs('安全验证') && words('.bstatus').includes('完成人工验证后交还') && present('.bstatus [data-act="give-back"]')],
    ['brow-human-card-held', () => present('.capsule .ask [data-act="give-back"]') && running()],
  ]);
  await pressAt(40 + 1 + 28 + 100, 40 + 1 + 170 + 24);
  await titled('示例价格');
  await pause(800);
  await step('brow-human-done', [['brow-human-still-held', () => titleIs('示例价格') && view()?.held !== undefined && waiting().length === 1]]);
  click('.bstatus [data-act="give-back"]');
  await until(() => !running(), 20_000);
  press('Escape');
  await until(() => !open(), 3000);
  await step('brow-human-on', [
    ['brow-human-read', () => answer().includes('售价 ¥129.00')],
    ['brow-human-over', () => waiting().length === 0 && !present('.capsule .ask') && !present('.side-strip .dot.waiting')],
  ]);

  setPrefs({ theme: 'light' });
  await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
  await sizeTo(400);
  await asks();
  const fits = (): boolean => [...document.querySelectorAll('.capsule .ask .btn, .capsule .ask p')].every((one) => ((box) => box.width > 0 && box.left >= 0 && box.right <= window.innerWidth)(one.getBoundingClientRect()));
  await step('brow-human-narrow', [['brow-human-fits', fits]]);
  await sizeTo();
  click('.tools [data-tool="browser"]');
  await until(() => open() && drawn(), 5000);
  await pause(300);
  await step('brow-human-window-light', [['brow-human-window-says', () => words('.bstatus').includes('网页要求人工验证，需接手完成') && present('.bstatus [data-act="take"]') && inWindow()]]);
  press('Escape');
  await until(() => !open(), 3000);
  press('Escape');
  await until(() => !running(), 20_000);
  await step('brow-human-passed', [['brow-human-goes-on', () => waiting().length === 0 && answer().includes('已跳过')]]);
  setPrefs({ theme: 'system' });
}

/** A page the agent made comes up with something missing: it reads why. Then the person points at a button of it, and it goes with their words. */
async function pointing({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  void actions.send('在浏览器中检查商品页面');
  await until(() => running(), 5000);
  await until(() => (approveAll(), !running()), 30_000);
  const told = (): string => JSON.stringify(getState().sessions[getState().active]?.lines ?? []);
  click('.stretch-line');
  await until(() => present('.stretch.open'), 2000);
  await step('brow-errors', [
    ['brow-errors-told', () => told().includes('New on page 1: 1 uncaught exception, 1 console error, 1 failed request; browser.errors has the details.')],
    ['brow-errors-read', () => told().includes('error: 库存读取失败') && told().includes('uncaught: ReferenceError: stock is not defined')],
    ['brow-errors-step', () => [...document.querySelectorAll('.stretch.open .step-what')].some((one) => one.textContent?.includes('错误') === true)],
  ]);

  click('.tools [data-tool="browser"]');
  await until(() => drawn() && titleIs('示例商品'), 8000);
  await pause(400);
  const pick = (): HTMLButtonElement | null => document.querySelector('.bbar [data-act="pick"]');
  const size = (): string => words('.bpick .size');
  const BUTTON = { x: 40 + 1 + 24, y: 40 + 1 + 200, width: 160, height: 44 };
  const over: [number, number] = [BUTTON.x + 80, BUTTON.y + 22];
  /** The outline lies on the button, on the window's own measure. */
  const lies = (): boolean => {
    const spot = document.querySelector('.bpick .spot')?.getBoundingClientRect();
    const [left, top] = at(BUTTON.x, BUTTON.y);
    const [right, bottom] = at(BUTTON.x + BUTTON.width, BUTTON.y + BUTTON.height);
    return spot !== undefined && [spot.left - left, spot.top - top, spot.right - right, spot.bottom - bottom].every((off) => Math.abs(off) < 1.5);
  };
  click('.bbar [data-act="pick"]');
  await until(() => present('.bpick'), 2000);
  await mouse('mouseMove', ...at(...over));
  await until(() => size() === 'button 160 × 44', 3000);
  await step('brow-pick', [
    ['brow-pick-on', () => pick()?.getAttribute('aria-pressed') === 'true'],
    ['brow-pick-size', () => size() === 'button 160 × 44'],
    ['brow-pick-lies', lies],
  ]);
  // The wheel reaches a page once no agent was at work on it for a while.
  let moved = false;
  for (let n = 0; n < 24 && !moved; n += 1) {
    await mouse('wheel', ...at(...over), -120);
    moved = await until(() => size() !== '' && size() !== 'button 160 × 44', 500);
  }
  await mouse('wheel', ...at(...over), 4000);
  const again = await until(() => size() === 'button 160 × 44', 3000);
  await key('Escape');
  await until(() => !present('.bpick'), 2000);
  const left = !present('.bpick') && present('.browser') && pick()?.getAttribute('aria-pressed') === 'false';
  click('.bbar [data-act="pick"]');
  await until(() => present('.bpick'), 2000);
  await mouse('mouseMove', ...at(...over));
  await until(() => size() === 'button 160 × 44', 3000);
  setPrefs({ theme: 'light' });
  await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
  await pause(200);
  await step('brow-pick-light', [
    ['brow-pick-scrolled', () => moved && again],
    ['brow-pick-left', () => left],
    ['brow-pick-again', () => size() === 'button 160 × 44' && lies()],
  ]);
  const [x, y] = at(...over);
  /** What the window heard of the press, and when: one that never became a click looks the same as an element that is read for long. */
  const heard: string[] = [];
  const pressed = performance.now();
  const since = (): string => `${String(Math.round(performance.now() - pressed))} ms`;
  const hear = (event: Event): void => void heard.push(`${event.type} at ${since()}${(event.target as Element).closest('.bpick') === null ? ' beside it' : ''}`);
  for (const type of ['mousedown', 'mouseup', 'click']) window.addEventListener(type, hear, true);
  await mouse('mouseDown', x, y, 1);
  await mouse('mouseUp', x, y, 1);
  const soon = await until(() => present('.with-element'), 5000);
  for (const type of ['mousedown', 'mouseup', 'click']) window.removeEventListener(type, hear, true);
  if (!soon) {
    // Read for so long is not lost: waited for, so that this alone is said to fail.
    const reads = present('.bpick.taking');
    if (reads) await until(() => !present('.bpick.taking'), 20_000);
    console.warn(`brow-picked: ${heard.join(', ') || 'no press was heard'}; after 5 s ${reads ? 'it was still read' : 'nothing was read'}; ${present('.with-element') ? 'there' : 'not there'} at ${since()}`);
    // Where the time goes: the same element again, read alone and with its picture.
    const page = front()?.page;
    for (const take of page === undefined ? [] : [false, true, true]) {
      const from = performance.now();
      const { element, pointed: found } = await pointAt(getState().active, page!, { x: over[0], y: over[1] }, take);
      console.warn(`brow-picked: asked again ${take ? 'with its picture' : 'alone'}: ${String(Math.round(performance.now() - from))} ms, ${(element ?? found) === undefined ? 'nothing' : 'read'}`);
    }
  }
  await pause(300);
  await step('brow-picked', [
    ['brow-picked-heard', () => heard.some((one) => one.startsWith('click') && !one.endsWith('beside it'))],
    ['brow-picked-soon', () => soon],
    ['brow-picked-piece', () => words('.with-element .t span') === '按钮「立即购买」' && words('.with-element small') === '160 × 44 · 商品.html'],
    ['brow-picked-picture', () => (document.querySelector<HTMLImageElement>('.with-element img')?.naturalWidth ?? 0) > 160],
    ['brow-picked-unpressed', () => front()?.title === '示例商品'],
    ['brow-picked-over', () => !present('.bpick') && document.activeElement?.closest('.capsule') != null],
  ]);
  setPrefs({ theme: 'system' });
  typeIn('把这个按钮改宽一些');
  keyIn('Enter');
  await until(() => running(), 3000);
  await until(() => !running(), 10_000);
  press('Escape');
  await until(() => present('.bubble .element-said img'), 5000);
  await pause(300);
  await step('brow-pointed', [
    ['brow-pointed-said', () => words('.bubble .element-said .chip') === '按钮「立即购买」'],
    ['brow-pointed-gone', () => !present('.with-element')],
  ]);
  click('.bubble .element-said .chip');
  await until(() => present('.text-view textarea'), 2000);
  const facts = (): string => document.querySelector<HTMLTextAreaElement>('.text-view textarea')?.value ?? '';
  await step('brow-facts', [
    ['brow-facts-where', () => facts().startsWith('The person points at an element of page 1 in the browser: file:') && facts().includes('It is 160 × 44')],
    ['brow-facts-found', () => facts().includes('Selector: button.buy') && facts().includes('Words: 立即购买')],
  ]);
  press('Escape');
  await until(() => !present('.text-view'), 2000);
}

/**
 * The agent works on a page of the project's: its pointer is seen over the picture, where it is and what it does. On a
 * computer that asks for less movement it does not move, so that is asked otherwise meanwhile. However it ends, nothing
 * of it stays: what is asked of the person after it waits for the person.
 */
async function agentPointer(walk: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  // What it asks to do is allowed as it asks.
  const yes = window.setInterval(approveAll, 30);
  if (reducedMotion()) console.warn('browser: the computer asks for less movement; the pointer is looked at as where it does not');
  try {
    await bridge.call('side.test-still', 'moves');
    await until(() => !reducedMotion(), 3000);
    await pointer(walk);
  } finally {
    window.clearInterval(yes);
    await bridge.call('side.test-still', false);
    setPrefs({ theme: 'system' });
  }
}

async function pointer({ step }: Walk): Promise<void> {
  const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));
  /** Looked at in each frame: what is there for a moment only is seen. */
  const seen = async (holds: () => boolean, ms = 12_000): Promise<boolean> => {
    for (const end = performance.now() + ms; !holds(); await frame()) if (performance.now() > end) return false;
    return true;
  };
  const done = (): Promise<boolean> => until(() => !running(), 30_000);
  const ask = async (words: string): Promise<void> => {
    await done();
    void actions.send(`在预订页面${words}`);
    await until(running, 5000);
  };
  const hand = (): HTMLElement | null => document.querySelector('.bhand');
  const label = (): string => words('.bhand .does');
  /** The pointer's tip, in the page's own measure. */
  const tip = (): { x: number; y: number } => {
    const arrow = document.querySelector('.bhand svg')?.getBoundingClientRect();
    const canvas = document.querySelector('.bstage canvas')?.getBoundingClientRect();
    if (arrow === undefined || canvas === undefined) return { x: -1, y: -1 };
    const share = (front()?.size.width ?? 1) / canvas.width;
    return { x: (arrow.left + 2 - canvas.left) * share, y: (arrow.top + 2 - canvas.top) * share };
  };
  const tipOn = (x: number, y: number): boolean => Math.abs(tip().x - x) < 3 && Math.abs(tip().y - y) < 3;
  const inside = (selector: string): boolean => {
    const its = document.querySelector(selector)?.getBoundingClientRect();
    const canvas = document.querySelector('.bstage canvas')?.getBoundingClientRect();
    return its !== undefined && canvas !== undefined && its.left >= canvas.left - 1 && its.right <= canvas.right + 1 && its.top >= canvas.top - 1 && its.bottom <= canvas.bottom + 1;
  };
  /** The outline lies on a thing, given in the page's own measure. */
  const outlines = (x: number, y: number, width: number, height: number): boolean => {
    const its = document.querySelector('.bhand .on')?.getBoundingClientRect();
    const [left, top] = at(x, y);
    const [right, bottom] = at(x + width, y + height);
    return its !== undefined && [its.left - left, its.top - top, its.right - right, its.bottom - bottom].every((off) => Math.abs(off) < 2);
  };
  const acting = (n: number): Promise<boolean> => seen(() => (view()?.act?.n ?? 0) > n && hand() !== null);
  const counted = (): number => view()?.act?.n ?? 0;
  const rings = (): Animation[] => document.querySelector('.bhand .ring')?.getAnimations() ?? [];
  const glides = (): Animation[] => [...document.querySelectorAll('.bhand .across, .bhand .along')].flatMap((one) => one.getAnimations());
  /** What of it moves, as it is so long after it began. */
  const all = (): Animation[] => hand()?.getAnimations({ subtree: true }) ?? [];
  /** What is there at this moment, held for a picture: it is gone sooner than one is taken. What fades in is all there, unless it is told how long ago that began. */
  const held = (since?: number): HTMLElement | undefined => {
    const its = hand();
    if (its === null) return undefined;
    for (const one of all()) {
      if (since === undefined && one instanceof CSSTransition) continue;
      one.pause();
      one.currentTime = since ?? 300;
    }
    const copy = its.cloneNode(true) as HTMLElement;
    const into = [copy, ...copy.querySelectorAll<HTMLElement>('*')];
    for (const [n, from] of [its, ...its.querySelectorAll<HTMLElement>('*')].entries()) {
      const { transform, opacity } = getComputedStyle(from);
      const { e, f } = new DOMMatrix(transform);
      // A place stays a share of the picture, which may be drawn larger by the time it is taken.
      const layer = from.matches('.across, .along');
      Object.assign(into[n]!.style, { transform: layer ? `translate(${String((e / its.clientWidth) * 100)}%, ${String((f / its.clientHeight) * 100)}%)` : transform, opacity, animation: 'none', transition: 'none' });
    }
    return copy;
  };
  const pictured = async (name: string, copy: HTMLElement | undefined, checks: Parameters<Walk['step']>[1] = []): Promise<void> => {
    // The small window grows again once what it was asked is answered.
    await until(() => !present('.capsule .ask'), 2000);
    await pause(250);
    const stage = document.querySelector<HTMLElement>('.bstage');
    if (copy !== undefined) {
      copy.classList.replace('bhand', 'bhand-held');
      copy.classList.add('bhand');
      const { left, width, height } = document.querySelector<HTMLElement>('.bstage canvas')!.style;
      Object.assign(copy.style, { left, width, height });
      stage?.append(copy);
    }
    const hides = new CSSStyleSheet();
    hides.replaceSync('.bhand:not(.bhand-held) { visibility: hidden; }');
    document.adoptedStyleSheets.push(hides);
    await step(name, checks);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== hides);
    copy?.remove();
  };
  /** What runs or is about to, in the browser's window. */
  const moving = (): number => document.getAnimations().filter((one) => one.playState === 'running' && ((one.effect as KeyframeEffect | null)?.target?.closest('.bstage') ?? null) !== null).length;
  const BUY = { x: 65, y: 341, width: 160, height: 40 };
  /** In the lower right corner: its words have to stand on the other side. */
  const CLEAR = { x: 1085, y: 657, width: 120, height: 40 };
  const [buy, clear] = [BUY, CLEAR].map(({ x, y, width, height }) => [x + width / 2, y + height / 2] as const) as [readonly [number, number], readonly [number, number]];

  // No window open: what the agent does there is seen over the conversation, where the person moves it or opens it from.
  const glance = (): HTMLElement | null => document.querySelector<HTMLElement>('.glance[data-glance="browser"]');
  const caret = document.activeElement;
  void actions.send('在浏览器中打开预订页面');
  await until(() => running(), 5000);
  const came = await until(() => glance()?.querySelector('canvas.there') != null, 20_000);
  glance()?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
  await done();
  await pause(300);
  const room = (): { box: DOMRect; input: DOMRect } | undefined => (glance() === null ? undefined : { box: glance()!.getBoundingClientRect(), input: document.querySelector('.composer')!.getBoundingClientRect() });
  const fits = (): boolean => ((its) => its !== undefined && its.box.width > 300 && its.box.top >= 40 && its.box.right <= window.innerWidth && its.box.bottom <= its.input.top + 1)(room());
  await step('brow-glance', [
    ['brow-glance-came', () => came && !present('.panel')],
    ['brow-glance-fits', fits],
    ['brow-glance-quiet', () => document.activeElement === caret],
  ]);
  typeIn('one\ntwo\nthree\nfour\nfive\nsix');
  await pause(400);
  const tall = room();
  const over = fits() && tall !== undefined && tall.input.height > 150;
  typeIn('');
  await pause(300);
  await step('brow-glance-tall', [['brow-glance-over', () => over || (console.warn(`browser: the small picture ends at ${String(tall?.box.bottom)}, the input begins at ${String(tall?.input.top)}`), false)]]);
  const grip = glance()?.querySelector('header .said')?.getBoundingClientRect();
  if (grip !== undefined) {
    const [x, y] = [grip.left + 20, grip.top + 8];
    await mouse('mouseMove', x, y);
    await mouse('mouseDown', x, y, 1);
    for (let n = 1; n <= 12; n += 1) await mouse('mouseMove', x - (n * x) / 14, y + n * 30);
    await mouse('mouseUp', x - (12 * x) / 14, y + 360, 1);
    await pause(300);
  }
  const moved = room();
  await step('brow-glance-moved', [
    ['brow-glance-there', () => moved !== undefined && grip !== undefined && moved.box.left < grip.left - 200 && moved.box.top > grip.top + 100],
    ['brow-glance-fits', fits],
  ]);
  localStorage.removeItem('sccode.glance');
  await pause(50);
  click('.glance .seen');
  const pressed = await until(() => drawn() && titleIs('示例预订') && glance() === null, 8000);
  if (!pressed) click('.tools [data-tool="browser"]');
  await until(() => drawn() && titleIs('示例预订'), 8000);
  await pause(400);
  await step('brow-hand-none', [['brow-hand-absent', () => hand() === null], ['brow-glance-opens', () => pressed]]);

  // The first act: it comes where it acts.
  let n = counted();
  await ask('点击「确认预订」');
  await acting(n);
  const first = { there: tipOn(...buy), glides: glides().length, ring: await seen(() => rings().length > 0, 2000), box: outlines(BUY.x, BUY.y, BUY.width, BUY.height), label: label() };
  await pictured('brow-hand', held(), [
    ['brow-hand-there', () => first.there && first.glides === 0 && tipOn(...buy)],
    ['brow-hand-ring', () => first.ring],
    ['brow-hand-box', () => first.box],
    ['brow-hand-says', () => first.label === '点击「确认预订」'],
  ]);
  await done();
  const gone = await until(() => hand() === null, 3000);
  await pause(300);
  const idle = moving();

  // From one thing to another at the far side: the glide stopped at a few points of its way, each pictured.
  n = counted();
  await ask('点击「清空」，然后点击「确认预订」');
  await acting(n);
  await until(() => view()?.act?.now === false, 5000);
  const rests = await seen(() => hand()?.classList.contains('rests') === true, 3000);
  n = counted();
  await seen(() => counted() > n && glides().length === 2);
  const long = Number(glides()[0]?.effect?.getTiming().duration ?? 0);
  const way: { x: number; y: number }[] = [];
  const said: boolean[] = [];
  const frames = [0, 0.12, 0.3, 0.6, 1.6].map((share) => {
    const copy = held(long * share);
    way.push(tip());
    const does = document.querySelector('.bhand .does');
    said.push(does !== null && (Number(getComputedStyle(does).opacity) === 0 || inside('.bhand .does')));
    return copy;
  });
  for (const one of all()) one.finish();
  for (const [at, copy] of frames.entries())
    await pictured(`brow-glide-${String(at + 1)}`, copy, [
      [['brow-hand-went', () => gone && idle === 0], ['brow-hand-rests', () => rests], ['brow-glide-from', () => Math.abs(way[0]!.x - clear[0]) < 3]],
      [],
      [],
      [['brow-glide-short', () => long > 100 && long <= 260]],
      [['brow-glide-way', () => way.every((one, n) => n === 0 || one.x <= way[n - 1]!.x) && Math.abs(way[4]!.x - buy[0]) < 3], ['brow-glide-said', () => said.every(Boolean)]],
    ][at] as Parameters<Walk['step']>[1]);

  // The same as it runs: how far the glide and the ring are from the press on the page, which says when that was.
  const took: string[] = [];
  let latest = { ms: 0, says: '' };
  for (const [from, to, on] of [['清空', '确认预订', buy], ['确认预订', '清空', clear]] as const) {
    n = counted();
    await ask(`点击「${from}」，然后点击「${to}」`);
    await acting(n);
    await until(() => view()?.act?.now === false, 5000);
    n = counted();
    await seen(() => counted() > n);
    const told = Date.now();
    let near = 0;
    let rang = 0;
    let drew = 0;
    const over = onPicture(() => void (drew ||= Date.now()));
    // A computer that has no time for the window draws nothing for a while, and that is not the ring's; the page's own long tasks are.
    const [gaps, tasks]: [Span[], Span[]] = [[], []];
    const noted = (entries: PerformanceEntryList): void => {
      for (const { startTime, duration } of entries) tasks.push([startTime, startTime + duration]);
    };
    const tells = new PerformanceObserver((list) => noted(list.getEntries()));
    tells.observe({ entryTypes: ['longtask'] });
    let last = performance.now();
    await seen(() => {
      const now = performance.now();
      if (rang === 0) gaps.push([last, now]);
      last = now;
      if (near === 0 && Math.hypot(tip().x - on[0], tip().y - on[1]) < 12) near = Date.now();
      const its = rings()[0];
      if (rang === 0 && its !== undefined && Number(its.currentTime) >= Number(its.effect?.getTiming().delay ?? 0)) rang = Date.now();
      return near > 0 && rang > 0;
    }, 2000);
    await pause(500);
    over();
    noted(tells.takeRecords());
    tells.disconnect();
    const still = standstill(gaps, tasks);
    const pressed = Number(/按下 (\d+)/.exec(front()?.title ?? '')?.[1] ?? 0);
    const says = `ring ${String(rang - pressed)}, of that nothing drawn: ${still.own.toFixed(0)} the page at work, ${still.others.toFixed(0)} the page at rest`;
    if (rang - pressed - still.others >= latest.ms) latest = { ms: rang - pressed - still.others, says };
    took.push(`place told ${String(told - pressed)}, pointer there ${String(near - pressed)}, ${says}, next picture ${String(drew - pressed)}`);
  }
  console.warn(`browser: ms from the press on the page: ${took.join('; ')}`);

  // Words in a field that hides them, the wheel in a list, a thing dragged.
  n = counted();
  await ask('输入「访问密码」');
  await acting(n);
  const typing = { box: outlines(65, 245, 320, 40), label: label() };
  await until(() => view()?.act?.now === false, 5000);
  await pictured('brow-hand-type', held(), [
    [latest.ms < 400 ? 'brow-hand-ring-when' : `圓圈在頁面真正被按下後 400 毫秒內開始（${latest.says}）`, () => latest.ms < 400],
    ['brow-hand-field', () => typing.box && typing.label === '输入'],
    ['brow-hand-secret', () => !JSON.stringify(view()).includes('not-a-real-one') && !words('.browser').includes('not-a-real-one')],
  ]);
  n = counted();
  await ask('滚动「09:00」');
  await acting(n);
  const wheel = { box: outlines(685, 121, 440, 260), label: label() };
  await pictured('brow-hand-scroll', held(), [['brow-hand-list', () => wheel.box && wheel.label === '滚动']]);
  n = counted();
  await ask('拖动「人数」');
  await acting(n);
  const track: number[] = [];
  const drags = await seen(() => {
    if (hand()?.classList.contains('down') === true) track.push(tip().x);
    return track.length > 3 && track.at(-1)! > 850;
  }, 4000);
  const dragged = held();
  await pictured('brow-hand-drag', dragged, [['brow-hand-held', () => drags && track.every((x, at) => at === 0 || x >= track[at - 1]! - 1)]]);
  await until(() => view()?.act?.down === false, 3000);
  await pause(120);
  const let_ = tipOn(945, 513);

  // Beside the conversation, the light look; then the window drawn narrower while it stands there.
  setPrefs({ theme: 'light' });
  await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
  click('.panel [data-act="dock"]');
  await until(() => present('.side-dock .bstage canvas.there'), 5000);
  await pause(500);
  const pictureBack = await comesBack('.side-dock .bstage canvas.there');
  n = counted();
  await ask('点击「清空」');
  await acting(n);
  await seen(() => rings().length > 0, 2000);
  const docked = { on: tipOn(...clear) && outlines(CLEAR.x, CLEAR.y, CLEAR.width, CLEAR.height), said: inside('.bhand .does') && label() === '点击「清空」' };
  await pictured('brow-hand-dock', held(), [
    ['brow-hand-let', () => let_],
    ['brow-hand-docked', () => docked.on],
    ['brow-hand-back', () => pictureBack],
    ['brow-hand-in', () => docked.said],
  ]);
  const wide = document.querySelector('.bstage canvas')!.getBoundingClientRect().width;
  const [outer, high] = [outerWidth, outerHeight];
  // Not so narrow that it stands over the conversation again: that is another window, which shows the acts from then on.
  window.resizeTo(outer - 60, high);
  await seen(() => document.querySelector('.bstage canvas')!.getBoundingClientRect().width !== wide, 3000);
  await frame();
  const followed = tipOn(...clear) && glides().length === 0;
  await step('brow-hand-resized', [['brow-hand-follows', () => followed]]);
  window.resizeTo(outer, high);
  await pause(400);
  click('.side-dock [data-act="undock"]');
  await until(() => present('.panel .bstage canvas.there'), 5000);
  setPrefs({ theme: 'system' });

  // The whole page's size, and less movement: there at once, the ring fades where it is.
  click('.panel [data-act="full"]');
  await pause(500);
  await bridge.call('side.test-still', true);
  await until(() => document.documentElement.hasAttribute('data-still'), 3000);
  n = counted();
  await ask('点击「清空」，然后点击「确认预订」');
  await acting(n);
  await until(() => view()?.act?.now === false, 5000);
  n = counted();
  await seen(() => counted() > n);
  await seen(() => rings().length > 0, 2000);
  const still = { at: tipOn(...buy), glides: glides().length, ring: rings().map((one) => (one as CSSAnimation).animationName).join() };
  await pictured('brow-hand-still', held(), [
    ['brow-hand-at-once', () => still.at && still.glides === 0],
    ['brow-hand-fades', () => still.ring === 'bhand-ring-still'],
  ]);
  await bridge.call('side.test-still', 'moves');
  click('.panel [data-act="full"]');
  await done();
  await pause(400);

  // Another page comes to the front while it is at work on this one.
  const own = front()!.page;
  await visit(getState().active, front()!.url);
  await until(() => view()?.pages.length === 2 && drawn(), 8000);
  const other = view()!.pages.find((page) => page.page !== own)!.page;
  const go = (page: number): void => click(`.ttab[data-page="${String(page)}"] [role="tab"]`);
  go(own);
  await until(() => front()?.page === own && drawn(), 5000);
  n = counted();
  await ask('点击「清空」');
  await acting(n);
  const shown = hand() !== null;
  go(other);
  await seen(() => document.querySelector('.bstage')?.getAttribute('data-page') === String(other), 5000);
  const left = hand() === null;
  await step('brow-hand-elsewhere', [['brow-hand-not-here', () => shown && left && hand() === null]]);
  void deed(getState().active, { what: 'close', page: other });
  await until(() => front()?.page === own && drawn(), 5000);
  await done();

  // The person puts their hand on the page while it is at work.
  n = counted();
  await ask('点击「清空」，然后点击「确认预订」');
  await acting(n);
  const before = hand() !== null;
  await pressAt(640, 600);
  const taken = await seen(() => view()?.held !== undefined, 4000);
  await frame();
  const off = hand() === null;
  await step('brow-hand-taken', [['brow-hand-off', () => before && taken && off && hand() === null]]);
  click('[data-act="give-back"]');
  await until(() => view()?.held === undefined, 5000);
  await done();
  const past = await until(() => hand() === null, 3000);
  await pause(300);
  await step('brow-hand-over', [['brow-hand-idle', () => past && moving() === 0]]);
  press('Escape');
}

export const walk: AreaWalk = {
  titles: {
    'brow-shown': 'Agent 做了一個網頁並展示，瀏覽器窗口關著',
    'brow-shown-shut': '窗口沒有自己打開',
    'brow-shown-lit': '右側那一格亮了',
    'brow-shown-file': '做好的文件只有一行，行尾是「查看網頁」',
    'brow-shown-seen': '按「查看網頁」', 'brow-shown-there': '瀏覽器打開，正是那一頁',
    'brow-shown-again': '再展示一次，這一輪沒有做文件（淺色）',
    'brow-shown-row': '有一行寫著網頁的名字和地址', 'brow-shown-relit': '看過的網頁又亮了', 'brow-shown-step': '步驟後面也能按',
    'brow-shown-narrow': '窗口 400 寬', 'brow-shown-fits': '那一行沒有超出',
    'brow-shown-asked': '使用者固定了另一頁，再要求展示這一頁', 'brow-shown-to-front': '一次就到最前',
    'brow-shown-anew': '網頁已關閉，再按那一行', 'brow-shown-opened': '按地址重新打開',
    'brow-human': '網頁要求人工驗證，Agent 停下等待',
    'brow-human-said': '輸入框裡寫明是哪個網頁，可接手',
    'brow-human-waits': '這一輪還在進行，窗口沒有自己打開',
    'brow-glance-came': '沒開瀏覽器窗口時，Agent 一打開網頁，懸浮小窗就出現', 'brow-glance-fits': '小窗完整在頁面裡，不壓住輸入框', 'brow-glance-tall': '輸入框裡寫了好幾行', 'brow-glance-over': '小窗跟著讓到輸入框上面', 'brow-glance-quiet': '光標沒有被搶走',
    'brow-glance-there': '拖到哪裡就停在哪裡', 'brow-glance-opens': '按畫面打開瀏覽器窗口，懸浮小窗同時收走',
    'brow-human-mark': '右側那一格亮起等待的點', 'brow-human-tab': '標籤頁上也有等待的點',
    'brow-human-taken': '按回車接手', 'brow-human-window': '瀏覽器打開在那一頁，寫明完成後交還', 'brow-human-card-held': '輸入框裡也能交還',
    'brow-human-done': '使用者自己按下確認', 'brow-human-still-held': '交還之前 Agent 不讀取',
    'brow-human-on': '交還之後', 'brow-human-read': 'Agent 從驗證之後的網頁讀到價格', 'brow-human-over': '沒有留下待處理的項目',
    'brow-human-narrow': '窗口 400 寬（淺色）', 'brow-human-fits': '文字和按鈕都沒有超出',
    'brow-human-window-light': '沒有接手時打開瀏覽器（淺色）', 'brow-human-window-says': '狀態行寫明需要人工驗證',
    'brow-human-passed': '按 Esc 跳過', 'brow-human-goes-on': '這一輪繼續，說明未取得價格',
    'brow-errors': '頁面有問題：Agent 打開後知道，再查看原因',
    'brow-errors-told': '打開的結果裡一行：幾個異常、幾個錯誤、幾個失敗的請求',
    'brow-errors-read': '錯誤的內容讀到了',
    'brow-errors-step': '步驟寫明是查看錯誤',
    'brow-pick': '選取元素：指針下的元素有輪廓和尺寸（Agent 的頁面）',
    'brow-pick-on': '按鈕顯示已開啟',
    'brow-pick-size': '尺寸 160 × 44',
    'brow-pick-lies': '輪廓正好在按鈕上',
    'brow-pick-light': '選取元素（淺色）',
    'brow-pick-scrolled': '滾輪仍滾動頁面，輪廓跟著換',
    'brow-pick-left': 'Esc 退出選取，小窗還在',
    'brow-pick-again': '再次開啟照樣選取',
    'brow-picked': '點擊後成為輸入框裡的一件附件（淺色）',
    'brow-picked-heard': '那一下成了一次點擊',
    'brow-picked-soon': '五秒內讀完，到了輸入框',
    'brow-picked-piece': '寫著是什麼、多大、來自哪頁',
    'brow-picked-picture': '有它的小圖',
    'brow-picked-unpressed': '頁面沒有收到這次點擊',
    'brow-picked-over': '選取結束，光標在輸入框',
    'brow-pointed': '發送後：對話裡是元素的圖和名稱',
    'brow-pointed-said': '寫的是按鈕的名字',
    'brow-pointed-gone': '輸入框裡不再有它',
    'brow-facts': '點開可看隨文字發送的內容',
    'brow-facts-where': '頁號、地址、尺寸',
    'brow-facts-found': '選擇器和文字',
    'brow-hand-none': 'Agent 的指針：還沒有操作時沒有', 'brow-hand-absent': '畫面上沒有指針',
    'brow-hand': 'Agent 第一次點擊：指針直接出現在按鈕上',
    'brow-hand-there': '指針在按鈕正中，不從別處滑來',
    'brow-hand-ring': '按下時有一圈',
    'brow-hand-box': '輪廓正好在按鈕上',
    'brow-hand-says': '旁邊寫著：點擊「確認預訂」',
    'brow-glide-1': '從一處滑到另一處：起點', 'brow-glide-2': '滑動時（二）', 'brow-glide-3': '滑動時（三）', 'brow-glide-4': '滑動時（四）', 'brow-glide-5': '到達',
    'brow-hand-went': '上一輪結束後指針不在了，也沒有動畫在跑',
    'brow-hand-rests': '兩次操作之間指針停在原處，變淡',
    'brow-glide-from': '從上一次的位置出發',
    'brow-glide-short': '滑動不超過 260 毫秒',
    'brow-glide-way': '一路往目標去，停在目標上', 'brow-glide-said': '文字一直在畫面裡，不隨指針飛過去',
    'brow-hand-type': '在隱藏文字的輸入框裡輸入',
    'brow-hand-ring-when': '圓圈在頁面真正被按下後 400 毫秒內開始；頁面閒着而電腦沒給時間的不算',
    'brow-hand-field': '指針和輪廓在輸入框上，寫著：輸入',
    'brow-hand-secret': '密碼不在窗口知道的任何內容裡',
    'brow-hand-scroll': '滾動一個列表', 'brow-hand-list': '輪廓是整個列表，寫著：滾動',
    'brow-hand-drag': '拖動', 'brow-hand-held': '按住時指針跟著走，不回頭',
    'brow-hand-dock': '停靠在側邊（淺色）', 'brow-hand-let': '拖動結束時停在放開的地方', 'brow-hand-docked': '位置和輪廓仍然對', 'brow-hand-back': '繪圖中斷時畫面不顯示，恢復後重新畫上', 'brow-hand-in': '文字沒有超出畫面',
    'brow-hand-resized': '窗口變窄', 'brow-hand-follows': '指針立刻在新的位置，沒有滑動',
    'brow-hand-still': '要求減少動態效果時（鋪滿）', 'brow-hand-at-once': '直接在目標上，不滑動', 'brow-hand-fades': '圓圈只淡出，不變大',
    'brow-hand-elsewhere': '操作時換到另一頁', 'brow-hand-not-here': '另一頁上沒有指針',
    'brow-hand-taken': '人接手', 'brow-hand-off': '指針立刻消失',
    'brow-hand-over': '全部做完', 'brow-hand-idle': '指針不在了，沒有動畫在跑',
    'brow-address-own': '地址輸到一半，另一個會話的同號頁', 'brow-not-theirs': '地址欄是那一頁自己的',
    'brow-address-kept': '回到原來的會話', 'brow-half-there': '輸到一半的地址還在',
    'brow-asked-page': '項目裡的頁面：地址欄', 'brow-file-named': '寫項目裡的路徑，不寫整串地址',
    'brow-asked-type': '批准網頁操作：在哪個輸入框裡輸入什麼',
    'brow-asked-thing': '寫的是頁面上的名字，不是編號',
    'brow-asked-where': '項目裡的頁面寫項目裡的路徑',
    'brow-asked-text': '要輸入的文字原樣列出，兩行',
    'brow-asked-script': '批准在網頁中運行腳本',
    'brow-asked-script-said': '寫明是運行腳本',
    'brow-asked-script-whole': '腳本完整列出，三行',
    'brow-asked-click': '批准點擊（淺色）',
    'brow-asked-click-said': '點擊按鈕「保存地址」',
    'brow-asked-nothing-more': '沒有要列出的內容時不留空框',
    'brow-asked-steps': '做完：步驟寫明點擊的是什麼',
    'brow-asked-named': '寫的是按鈕的名字，不是編號',
    'brow-asked-all-done': '每一步都成功',
    'brow-empty': '瀏覽器：沒有頁面時是一個空的瀏覽器，搜索或輸入網址',
    'brow-field': '光標在輸入框裡',
    'brow-google': '默認用 Google 搜索',
    'brow-open': '輸入網址打開：頁面鋪滿小窗',
    'brow-there': '畫面出來了',
    'brow-room': '頁面按小窗的寬度排版',
    'brow-one': '標籤行有一頁，編號 1，不標 Agent',
    'brow-into': '光標隨頁面進去',
    'brow-address': '地址欄寫著網址',
    'brow-scrolled': '滾輪滾動頁面',
    'brow-form': '人在頁面上輸入（真的按鍵事件）',
    'brow-typed': '文字進了頁面的輸入框',
    'brow-fast': '按鍵到畫面的中位數不到 90 毫秒',
    'brow-erased': '全選後改寫',
    'brow-copied': '雙擊選中並複製到剪貼板',
    'brow-select': '下拉選單由窗口畫出來',
    'brow-options': '三個選項，停用的不能選',
    'brow-chosen': '選了第二項，頁面收到',
    'brow-dialog': '頁面的確認框：一張卡片',
    'brow-dialog-said': '寫明是哪個網站的消息',
    'brow-answered': '點「確定」後頁面收到',
    'brow-download': '下載：底部一行，寫文件名',
    'brow-downloaded': '可在文件夾中顯示',
    'brow-failed': '打不開的地址：寫明原因，可重試',
    'brow-closed-line': '關掉的下載行不再出現',
    'brow-why': '原因是對方拒絕連接',
    'brow-agent': 'Agent 打開自己的頁面並登錄：標籤寫著 Agent，下面是步驟',
    'brow-agent-front': 'Agent 的頁面在前面',
    'brow-steps': '步驟寫著打開、輸入',
    'brow-secret': '密碼不出現在步驟裡',
    'brow-taken': '人一點畫面即接手：橙色邊框，可交還',
    'brow-held': '寫明已暫停 Agent 的操作',
    'brow-swallowed': '接手的那一下不落到頁面上',
    'brow-back': '交還後 Agent 做完',
    'brow-arrived': '登錄後到了訂單詳情',
    'brow-pages': '全部頁面：編號、標題、來源；由別頁打開的縮進',
    'brow-under': '支付頁在訂單詳情下面',
    'brow-gone': '打不開的頁面劃掉並寫原因',
    'brow-split': '兩頁同時看',
    'brow-follow': 'Agent 改了開著的網頁的文件：一輪結束後畫面換成新的',
    'brow-follow-anew': '標題和內容是改後的，狀態行沒有別的話',
    'brow-follow-told': '還是原來那一頁，沒有多開',
    'brow-follow-stays': '人在頁上填了字以後文件又變了：不重新載入',
    'brow-follow-kept': '頁面是原來的，狀態行寫明文件已更改、未重新載入',
    'brow-follow-in': '沒有伸出窗口',
    'brow-follow-narrow': '同上，淺色，窄窗口',
    'brow-follow-reloaded': '人按了重新載入',
    'brow-follow-own-hand': '是改後的頁，狀態行那句話沒有了',
    'brow-follow-undone': '退回到第一輪',
    'brow-follow-as-before': '畫面是第一輪的頁',
    'brow-phone': 'Agent 按手機尺寸排版一頁：窗口裡也是手機尺寸',
    'brow-phone-shown': '手機鍵按下，頁面 390 × 844，畫面按比例完整在框裡',
    'brow-phone-step': '步驟裡寫明調整了頁面尺寸',
    'brow-phone-in': '沒有伸出窗口',
    'brow-phone-usual': '手機鍵連按三下',
    'brow-phone-last': '最後一下為準：回到默認尺寸',
    'brow-phone-own': '人自己的頁按手機尺寸，按頁上的按鈕（淺色）',
    'brow-phone-pressed': '按到的就是那顆按鈕',
    'brow-phone-other': '另一頁還是默認尺寸',
    'brow-phone-wall': '同上，開著壁紙',
    'brow-phone-full': '手機尺寸，鋪滿整頁',
    'brow-phone-narrow': '切到別的會話再回來，窄窗口',
    'brow-phone-still': '還是手機尺寸',
    'brow-phone-room': '恢復默認尺寸',
    'brow-phone-in-room': '自己的頁重新按窗口大小排版',
    'brow-two': '兩張畫面',
    'brow-elsewhere': '人看著 1 號，Agent 在別的頁：一行提示',
    'brow-elsewhere-said': '寫明在幾號頁、在做什麼',
    'brow-stays': '前面的頁沒有被換走',
    'brow-full': '鋪滿整頁：畫面在左，步驟在右',
    'brow-over': '步驟蓋在畫面上，在底下那一行上面；標籤和地址都在窗口裡',
    'brow-dock': '停靠在右側',
    'brow-docked': '停靠的窗口裡有瀏覽器',
    'brow-light': '淺色主題',
    'brow-narrow': '窄窗口',
    'brow-narrow-room': '頁面按窄窗口重新排版',
    'brow-fits': '沒有伸出窗口',
    'brow-sites': '網站數據：每個網站存了多少，可以單獨清除',
    'brow-listed': '列著示例網站，有 Cookie 和大小',
    'brow-one-asked': '清除一個網站：先問，寫明會關閉它的頁面',
    'brow-one-cleared': '那個網站不在列表裡，它的頁面關閉；另一個網站的頁面還在',
    'brow-clear': '全部清除：先問',
    'brow-cleared': '清除後沒有頁面，回到空的瀏覽器',
    'brow-recent': '最近打開的頁面可直接點開',
    'brow-sites-none': '空的瀏覽器裡也能看網站數據（淺色）：都沒有了',
    'brow-none': '寫明沒有網站保存了數據',
  },
  async run(walk) {
    const { step, failed } = walk;
    await asked(walk);
    await shows(walk);
    await follows(walk);
    await phoneSized(walk);
    await proves(walk);
    await pointing(walk);
    await agentPointer(walk);
    // A session of its own: what it counts is only what it did.
    await actions.newSession(bridge.selftestProject);
    const [port, dead] = String(await bridge.call('browser.selftest-site')).split(' ');
    const site = `http://127.0.0.1:${port ?? ''}`;
    const session = getState().active;
    click('.tools [data-tool="browser"]');
    const empty = await until(() => present('.bstart input'), 8000);
    await step('brow-empty', [
      ['brow-field', () => document.activeElement?.closest('.bsearch') != null],
      ['brow-google', () => words('.bstart .segmented [aria-checked="true"]') === 'Google'],
    ]);
    if (!empty) return failed('brow-empty', 'brow-field');

    // The person's own page: opened by its address, scrolled.
    await type(`127.0.0.1:${port ?? ''}`);
    await key('Enter');
    const opened = (await titled('订单', 15_000)) && (await until(drawn, 8000));
    const stage = document.querySelector('.bstage')?.getBoundingClientRect();
    await step('brow-open', [
      ['brow-there', () => opened],
      ['brow-room', () => Math.abs((front()?.size.width ?? 0) - (stage?.width ?? -9)) <= 1 && present('.bstage.own') && !present('.bstatus')],
      ['brow-one', () => document.querySelectorAll('.ttab').length === 1 && words('.ttab .name') === '1 · 订单' && !present('.ttab .kind')],
      ['brow-into', () => document.activeElement?.closest('.bstage') != null],
      ['brow-address', () => words('.addr .url') === `http://127.0.0.1:${port ?? ''}`],
    ]);
    if (!opened) return failed('brow-open', 'brow-there');
    await mouse('mouseMove', ...at(200, 150));
    for (let n = 0; n < 3; n += 1) await mouse('wheel', ...at(200, 150), -120);
    const scrolled = await reached('the wheel', '订单（已滚动）');

    // Its address typed over: the same page goes on to another.
    await key('L', mac ? 'meta' : 'control');
    await until(() => document.activeElement?.closest('.addr') != null, 2000);
    await pause(60);
    await type(`127.0.0.1:${port ?? ''}/fields`);
    await key('Enter');
    await titled('表单');
    await until(drawn);
    await pause(300);
    await pressAt(120, 100);
    await type('hello');
    const typed = await reached('five keys', '文字：hello');
    const took = await latency('abcdefghij');
    const median = took[Math.floor(took.length / 2)] ?? Infinity;
    console.warn(`browser: ${String(took.length)} keys; picture after median ${median.toFixed(1)}, slowest ${(took.at(-1) ?? 0).toFixed(1)} ms`);
    await key('A', mac ? 'meta' : 'control');
    await type('sample');
    const erased = await reached('words over others', '文字：sample');
    await pressAt(294, 210, 2);
    await key('C', mac ? 'meta' : 'control');
    let copied = '';
    for (let n = 0; n < 20 && copied === ''; n += 1) {
      await pause(100);
      copied = String(await bridge.call('browser.selftest-copied'));
    }
    await step('brow-form', [
      ['brow-scrolled', () => scrolled],
      ['brow-typed', () => typed],
      ['brow-fast', () => median < 90],
      ['brow-erased', () => erased],
      ['brow-copied', () => copied.trim() !== '' && '双击选中 sample 文字'.includes(copied.trim())],
    ]);

    await pressAt(120, 160);
    await until(() => present('.bchoices'), 3000);
    const options = [...document.querySelectorAll<HTMLButtonElement>('.bchoices button')];
    await step('brow-select', [['brow-options', () => options.length === 3 && options[2]?.disabled === true]]);
    document.querySelectorAll<HTMLButtonElement>('.bchoices button')[1]?.click();
    const chosen = await titled('种类：加急', 3000);
    await pressAt(80, 220);
    await until(() => present('.bstage .tconfirm'), 3000);
    await step('brow-dialog', [
      ['brow-chosen', () => chosen],
      ['brow-dialog-said', () => words('.bstage .tconfirm').includes('127.0.0.1') && words('.bstage .tconfirm').includes('删除这份草稿？')],
    ]);
    click('.bstage .tconfirm .primary');
    const answered = await titled('已删除', 3000);
    await pressAt(240, 160);
    await until(() => words('.bdown').includes('report.csv') && present('.bdown .link'), 8000);
    await step('brow-download', [
      ['brow-answered', () => answered],
      ['brow-downloaded', () => words('.bdown').includes('report.csv') && present('.bdown .link')],
    ]);
    click('.bdown .icon');

    // A second page, at an address nobody answers at.
    await key('T', mac ? 'meta' : 'control');
    await until(() => present('.bstart input'), 2000);
    await type(`127.0.0.1:${dead ?? ''}`);
    await key('Enter');
    await until(() => front()?.state === 'failed', 15_000);
    await step('brow-failed', [
      ['brow-closed-line', () => !present('.bdown')],
      ['brow-why', () => words('.bstage .tconfirm').includes('该网站拒绝了连接')]]);
    void deed(session, { what: 'close', page: front()!.page });
    await until(() => view()?.pages.length === 1);

    // The agent signs in on a page of its own; half way the person puts their hand on it.
    await pause(8500);
    void actions.send(`在浏览器中登录 ${site}`);
    const typing = await until(() => (approveAll(), view()?.steps.some((one) => one.what === 'type' && one.state === 'done') === true), 40_000);
    const theirs = front();
    await step('brow-agent', [
      ['brow-agent-front', () => typing && theirs?.by === 'agent' && words('.ttab.on .kind') === 'Agent'],
      ['brow-steps', () => /打开/.test(words('.bsteps')) && /输入/.test(words('.bsteps')) && present('.follow')],
    ]);
    const was = front()?.url;
    await pressAt(640, 700);
    await until(() => view()?.held !== undefined, 3000);
    await until(() => view()?.held?.waiting === true, 8000);
    await step('brow-taken', [
      ['brow-held', () => present('.bstage.held') && words('.bstatus').includes('已暂停 Agent 的操作')],
      ['brow-swallowed', () => front()?.url === was],
    ]);
    click('[data-act="give-back"]');
    const arrived = await until(() => (approveAll(), !running() && front()?.title === '订单详情'), 60_000);
    await step('brow-back', [
      ['brow-arrived', () => arrived && view()?.held === undefined],
      ['brow-secret', () => !words('.bsteps').includes('not-a-real-one')],
    ]);

    // A page opened from that one; the list of them all; two at once.
    void actions.send('在浏览器中前往支付');
    await until(running, 10_000);
    await until(() => (approveAll(), !running()), 40_000);
    await visit(session, `127.0.0.1:${dead ?? ''}`);
    await pause(500);
    click('.browser [data-act="more"]');
    await until(() => present('.pages-pop'), 2000);
    const lines = [...document.querySelectorAll<HTMLElement>('.pages-pop .pg')].map((line) => line.textContent ?? '');
    await step('brow-pages', [
      ['brow-under', () => lines.findIndex((line) => line.includes('支付确认')) === lines.findIndex((line) => line.includes('订单详情')) + 1 && /由 \d+ 号页打开/.test(lines.find((line) => line.includes('支付确认')) ?? '')],
    ]);
    await key('Escape');
    void deed(session, { what: 'close', page: front()!.page });
    await until(() => view()?.pages.length === 3);
    const detail = view()!.pages.find((page) => page.title === '订单详情')!;
    click(`.ttab[data-page="${String(detail.page)}"] [role="tab"]`);
    await until(() => front()?.page === detail.page, 3000);
    click('.browser [data-act="more"]');
    await until(() => present('.pages-pop'), 2000);
    [...document.querySelectorAll<HTMLElement>('.pg-line')].find((line) => line.textContent?.includes('支付确认') === true)?.querySelector<HTMLElement>('[data-act="beside"]')?.click();
    await until(() => document.querySelectorAll('.bstage canvas.there').length === 2, 8000);
    await step('brow-split', [['brow-two', () => document.querySelectorAll('.bstage canvas.there').length === 2 && words('.split-bar').includes('支付确认')]]);
    document.querySelectorAll<HTMLElement>('.split-bar .lk')[1]?.click();

    // The person looks at the first; the agent works on its own: said in a line.
    click('.ttab[data-page="1"] [role="tab"]');
    await until(() => front()?.page === 1, 3000);
    void actions.send(`在浏览器中查看库存 ${site}`);
    const strip = await until(() => (approveAll(), present('.telsewhere')), 20_000);
    const said = words('.telsewhere');
    const stayed = front()?.page === 1;
    await step('brow-elsewhere', [
      ['brow-elsewhere-said', () => strip && /Agent 正在 \d+ 号页：打开/.test(said)],
      ['brow-stays', () => stayed],
    ]);
    await until(() => (approveAll(), !running()), 30_000);

    click(`.ttab[data-page="${String(detail.page)}"] [role="tab"]`);
    await until(() => front()?.page === detail.page, 3000);
    click('.panel [data-act="full"]');
    await pause(400);
    click('.line-foot [data-act="steps"]');
    await until(() => present('.bsteps.deck'), 2000);
    await pause(300);
    await step('brow-full', [['brow-over', () => (document.querySelector('.bsteps.deck')?.getBoundingClientRect().bottom ?? Infinity) <= (document.querySelector('.line-foot')?.getBoundingClientRect().top ?? 0) && inWindow()]]);
    click('.panel [data-act="full"]');
    await pause(400);
    click('.panel [data-act="dock"]');
    await until(() => present('.side-dock .browser'), 5000);
    await until(drawn, 5000);
    await step('brow-dock', [['brow-docked', () => drawn() && present('.side-dock .browser') && inWindow()]]);
    click('.side-dock [data-act="undock"]');
    click('.ttab[data-page="1"] [role="tab"]');
    setPrefs({ theme: 'light' });
    await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
    await until(drawn, 3000);
    await step('brow-light', [['light-theme', () => matchMedia('(prefers-color-scheme: light)').matches]]);
    await bridge.call('terminal.selftest-size', 480, 640);
    await until(drawn, 3000);
    await pause(500);
    await step('brow-narrow', [
      ['brow-fits', inWindow],
      ['brow-narrow-room', () => Math.abs((document.querySelector('.bstage canvas')?.getBoundingClientRect().width ?? 0) - (document.querySelector('.bstage')?.getBoundingClientRect().width ?? -9)) <= 1],
    ]);
    setPrefs({ theme: 'dark' });
    await bridge.call('terminal.selftest-size', 1000, 860);
    await until(() => matchMedia('(prefers-color-scheme: dark)').matches, 3000);

    // Everything the browser keeps, removed.
    await visit(session, `localhost:${port ?? ''}/verify`);
    await until(() => view()?.pages.some((page) => page.url.includes('localhost') && page.state === 'ready') === true, 8000);
    click('.browser [data-act="more"]');
    await until(() => present('.pages-pop .pf .btn'), 2000);
    click('.pages-pop [data-act="sites"]');
    await until(() => present('.site[data-site="127.0.0.1"]'), 10_000);
    await step('brow-sites', [['brow-listed', () => /Cookie/.test(words('.site[data-site="127.0.0.1"]')) && present('.site[data-site="localhost"]')]]);
    click('.site[data-site="127.0.0.1"] .btn');
    await until(() => present('.floating.confirm'), 2000);
    await step('brow-one-asked', [['brow-one-asked', () => words('.floating.confirm').includes('将关闭 127.0.0.1 的页面')]]);
    click('.floating.confirm [data-act="yes"]');
    await until(() => present('.sites') && !present('.site[data-site="127.0.0.1"]'), 10_000);
    await step('brow-one-cleared', [['brow-one-cleared', () => !present('.site[data-site="127.0.0.1"]') && present('.site[data-site="localhost"]') && view()?.pages.every((page) => page.url.includes('localhost')) === true && (view()?.pages.length ?? 0) > 0]]);
    click('.pages-pop [data-act="clear-all"]');
    await until(() => present('.floating.confirm'), 2000);
    await step('brow-clear', [['brow-clear', () => words('.floating.confirm').includes('将关闭全部页面')]]);
    click('.floating.confirm [data-act="yes"]');
    await until(() => view()?.pages.length === 0 && present('.bstart input'), 10_000);
    await step('brow-cleared', [
      ['brow-cleared', () => view()?.pages.length === 0 && present('.bstart input')],
      ['brow-recent', () => document.querySelectorAll('.brecent button').length > 0],
    ]);
    setPrefs({ theme: 'light' });
    await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
    click('.bstart [data-act="sites"]');
    await until(() => words('.sites .none') !== '' && !present('.sites .spin'), 10_000);
    await step('brow-sites-none', [['brow-none', () => words('.sites .none') === '暂无网站数据']]);
    await actions.closePanel();
    setPrefs({ theme: 'system' });
  },
};
