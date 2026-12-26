import { bridge } from '../bridge.ts';
import { actions, getState, modelIn } from '../store.ts';
import { modelName } from '../switches.ts';
import { toggleSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { approveAll, atEnd, chat, keyIn, pause, present, press, running, setField, show, typeIn, until, type AreaWalk, type Walk } from './kit.ts';
import { counters, drawn, keepNumbers, slowed, spentBetween, watchFrames } from './smooth.ts';

/** The session of 400 turns the seed put there (`selftest-seed/work.mjs`). */
const LONG = '20261101T080000Z-0400';
/** One whose last turn was cut off by the program's end, put there as well. */
const CUT = '20261102T080000Z-0401';
/** One that searched the web, put there as well. */
const WEB = '20261031T080000Z-0402';

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const click = (selector: string): void => $(selector)?.click();
const words = (selector: string): string => [...document.querySelectorAll(selector)].at(-1)?.textContent ?? '';
/** All the lines the conversation shows between the words. */
const noted = (): string => [...document.querySelectorAll('.msg.note')].map((one) => one.textContent ?? '').join('\n');
const ended = (ms = 30_000): Promise<boolean> => until(() => !running(), ms);
/** From the input, as a person sends it: the view goes to the end, wherever the step before left it. */
const ask = async (text: string): Promise<void> => {
  typeIn(text);
  await pause(50);
  keyIn('Enter');
  await until(running, 5000);
};

/** Steps, one step under the person's hand, background commands, waiting and failing, messages. */
async function everyday({ step }: Walk): Promise<void> {
  await actions.choose('mode', 'trust');
  // Its steps make this file, whatever the walks before left of it.
  await bridge.call('changes.test-remove', bridge.selftestProject, 'src/timeout.ts');
  // Steps of every kind: one line, which says that one failed and opens nothing by itself.
  await ask('步骤：逐项');
  await ended();
  await pause(300);
  await step('steps', [
    ['steps-line', () => /运行|修改|读取/.test(words('.stretch-did'))],
    ['steps-failed', () => words('.stretch .step-word.bad').includes('1')],
    ['steps-none-open', () => !present('.stretch .step') && !present('.stretch .output')],
  ]);
  click('.stretch-line');
  await pause(400);
  await step('steps-open', [
    ['steps-rows', () => document.querySelectorAll('.stretch .step').length === 7],
    ['steps-counts', () => present('.step-counts .add') && present('.step-counts .del')],
  ]);
  for (const at of [0, 2, 3, 4, 5, 6]) document.querySelectorAll<HTMLElement>('.stretch .step > .step-row > .step-line')[at]?.click();
  await until(() => present('.step .diff .del') && present('.step .picture'), 5000);
  await pause(400);
  show('.step:nth-child(1)');
  await step('steps-details', [
    ['steps-given', () => present('.step .given')],
    ['steps-colours', () => present('.step.failed .hue-red')],
    ['steps-diff', () => present('.step .difference .dr.add') && present('.step .difference .dr.del')],
    // A quarter turn: right, for one that is closed, is none.
    ['steps-arrows', () => { const arrows = [...document.querySelectorAll('.stretch .step.open > .step-row > .step-line > .slot > .chev')].map((one) => getComputedStyle(one).transform); return arrows.length > 0 && arrows.every((one) => one === 'matrix(0, 1, -1, 0, 0, 0)'); }],
  ]);
  show('.step:nth-child(6)');
  await step('steps-output', [['steps-folded', () => present('.step .output.folded')], ['steps-picture', () => present('.step .picture')]]);
  click('.step .output.folded .output-foot .link');
  await until(() => words('.step .output.all code').includes('line 1 of'), 5000);
  await step('steps-all', [['steps-whole', () => words('.step .output.all code').includes('line 1 of') && words('.step .output.all code').includes('line 400 of')]]);
  click('.stretch-line');

  // A step fails and the work goes on: the line tells of it, and nothing opens for it.
  await ask('步骤：之后做成');
  const failed = (): boolean => words('.turn-line .step-word.bad').includes('1');
  const told = await until(() => failed() && running(), 10_000);
  await pause(300);
  // Looked at as it is seen: by the time its picture is taken the turn may be over.
  const quiet = !present('.turn-line .step, .turn-line .output, .turn-line .tail-box');
  await step('steps-failed-now', [['steps-failed', () => told], ['steps-none-open', () => quiet]]);
  await ended();

  // Steps about more than files: a note with its kind, a record searched, a member with a way to its session, a schedule, a goal.
  await ask('步骤：其他。重试放在请求级，不要放在连接级，GET 和 HEAD 才重试。');
  await until(() => (approveAll(), !running() && present('.capsule .pick.goal.out')), 40_000);
  // The line of the goal's last round stands a moment longer: the steps are those of the turn before it.
  await until(() => !present('.chat .turn-line'), 5000);
  await pause(300);
  const others = [...document.querySelectorAll<HTMLElement>('.stretch-line')].at(-1);
  others?.click();
  await pause(400);
  show('.stretch.open');
  await step('steps-other', [
    ['other-note', () => present('.stretch.open .step-kind') && words('.stretch.open .step .beyond') !== ''],
    ['other-inside', () => document.querySelectorAll('.stretch.open .steps-in > .step').length === 2],
    ['other-member', () => [...document.querySelectorAll('.stretch.open .beyond')].some((one) => /查看过程|Open/.test(one.textContent ?? ''))],
    ['goal-turns', () => [...document.querySelectorAll('.msg.note')].filter((one) => /[12]\/2/.test(one.textContent ?? '')).length === 2],
    ['goal-its-own', () => [...document.querySelectorAll('.msg.person .bubble')].every((one) => !(one.textContent ?? '').includes('让测试在三个平台通过'))],
  ]);
  // The note kept a moment ago is what the search after it finds.
  [...document.querySelectorAll<HTMLElement>('.stretch.open .step > .step-row > .step-line')].find((one) => /条结果|results?\b/.test(one.textContent ?? ''))?.click();
  await until(() => present('.stretch.open .hits'), 3000);
  await pause(300);
  await step('steps-found', [['other-found', () => words('.stretch.open .hits li:first-child small').startsWith('笔记 · 决定 · ') && words('.stretch.open .hits li:first-child span').includes('超时重试在请求级')]]);
  others?.click();
  $('.capsule .pick.goal')?.click();
  await until(() => present('.pop.goal [data-act="end"]'), 3000);
  await pause(300);
  await step('goal-window', [
    ['goal-end-left', () => ($('.pop.goal [data-act="end"]')?.getBoundingClientRect().left ?? 999) < ($('.pop.goal .goal-text')?.getBoundingClientRect().left ?? 0) + 4],
    ['goal-two-parts', () => document.querySelectorAll('.pop.goal .goal-part .goal-squares i').length === 2 && document.querySelectorAll('.pop.goal .goal-rounds li').length === 2],
  ]);
  click('.pop.goal [data-act="end"]');
  await until(() => !present('.capsule .pick.goal'), 3000);

  // Its budget ran out: the way to more stands beside it.
  await actions.ask({ kind: 'budget', session: getState().active, tokens: 1 });
  await ask('步骤：预算');
  await ended();
  await step('budget-out', [['budget-change', () => present('.foot [data-act="budget"]')]]);
  click('.foot [data-act="budget"]');
  await step('budget-window', [['budget-open', () => present('.panel .budget') && present('#budget-more') && present('[data-act="no-limit"]')]]);
  // Each kind opens to what the model is sent, word for word.
  await until(() => present('.ctx-kinds [data-part="system"]'), 5000);
  const given = async (part: string): Promise<string> => {
    click(`.ctx-kinds [data-part="${part}"]`);
    await until(() => words(`#ctx-${part} pre`) !== '', 5000);
    return words(`#ctx-${part} pre`);
  };
  const system = await given('system');
  await step('budget-system', [['system-words', () => system.includes('The person decides.') && system.includes('# Now')], ['system-one', () => document.querySelectorAll('.ctx-given').length === 1]]);
  const tools = await given('tools');
  await step('budget-tools', [['tools-words', () => tools.startsWith('shell\n') && tools.includes('"properties"')]]);
  const notes = await given('talk');
  await step('budget-words', [['words-app', () => notes.includes('The goal the person set: ')]]);
  click('.ctx-kinds [data-part="talk"]');
  press('Escape');
  await until(() => !present('.panel'), 3000);
  await actions.ask({ kind: 'budget', session: getState().active, tokens: null });

  // Another session's window of the same kind is its own: what was typed in this one is not in it.
  const own = getState().active;
  // The keyboard goes back to the input a moment after a tab is chosen, and an empty field closes when it is left.
  const standsIn = async (session: string): Promise<boolean> => {
    if (!(await until(() => getState().active === session && getState().panels[session]?.tool === 'budget' && present('.panel .budget'), 5000))) return false;
    await pause(400);
    if (!present('#budget-more')) click('[data-act="budget-edit"]');
    return until(() => present('#budget-more'), 3000);
  };
  await actions.newSession(bridge.selftestProject);
  const other = getState().active;
  toggleSmallWindow('budget');
  const there = await standsIn(other);
  actions.activate(own);
  await pause(400);
  toggleSmallWindow('budget');
  const here = await standsIn(own);
  setField('#budget-more', '4321');
  await pause(100);
  const typed = document.querySelector<HTMLInputElement>('#budget-more')?.value;
  actions.activate(other);
  const back = await standsIn(other);
  await step('budget-other', [
    ['budget-both', () => there && here && back && typed === '4321'],
    ['budget-own', () => document.querySelector<HTMLInputElement>('#budget-more')?.value === ''],
  ]);
  toggleSmallWindow('budget');
  await until(() => getState().panels[other] === undefined, 3000);
  actions.activate(own);
  await pause(400);
  toggleSmallWindow('budget');
  await until(() => !present('.panel'), 3000);

  // A long command: its last line and how long, with the two buttons; opened by hand, all it printed so far. Stopped by itself.
  await ask('步骤：长命令');
  /** What is said once more for the light alone is not in the page. */
  const PRINTS = '.turn-line .prints:not([data-said])';
  await until(() => words(PRINTS).includes('case 3'), 15_000);
  const high = (): number => $('.turn-line')?.offsetHeight ?? 0;
  const low = high();
  const acts = (): HTMLElement => $('.turn-line .step-acts')!;
  const shown = (): boolean => getComputedStyle(acts()).opacity === '1';
  const hidden = !shown();
  // By the keys, which show where they are only in a window that has the focus; and by the pointer, a real one.
  await bridge.call('work.focused', true);
  $('.turn-line .stretch-line')?.focus();
  await bridge.call('terminal.selftest-key', 'Tab', []);
  const byKeys = (await until(shown, 2000)) && acts().contains(document.activeElement);
  (document.activeElement as HTMLElement | null)?.blur();
  await bridge.call('work.focused', false);
  await until(() => !shown(), 2000);
  const box = acts().getBoundingClientRect();
  await bridge.call('browser.selftest-mouse', 'mouseMove', box.left - 200, box.top + box.height / 2);
  const byPointer = await until(shown, 2000);
  await step('step-running', [
    ['step-buttons-shown', () => (hidden && byKeys && byPointer) || (console.warn(`steps: hidden ${String(hidden)}, by the keys ${String(byKeys)}, by the pointer ${String(byPointer)}`), false)],
    ['step-seconds', () => /\d+ (秒|s)/.test(words('.turn-line .turn-clock'))],
    ['step-last-line', () => words(PRINTS).includes('case') && !present('.turn-line .tail-box')],
    ['step-buttons', () => document.querySelectorAll('.turn-line .step-acts[data-on] button:not([hidden])').length === 2],
  ]);
  await bridge.call('browser.selftest-mouse', 'mouseMove', 2, 2);
  click('.turn-line .stretch-line');
  await pause(300);
  const [tall, from] = [high(), words('.turn-line .tail-box')];
  await until(() => words('.turn-line .tail-box') !== from, 5000);
  await step('step-running-open', [
    ['step-all-lines', () => /case 1\n[\s\S]*case 3/.test(words('.turn-line .tail-box'))],
    ['step-as-tall', () => tall > low && high() === tall],
  ]);
  click('.turn-line .stretch-line');
  await pause(300);
  click('.turn-line .step-acts[data-on] [data-act="stop"]');
  const wentOn = await until(() => words('.msg.agent .md').includes('已按要求停止'), 15_000);
  await ended();
  await step('step-stopped', [
    ['step-turn-goes-on', () => wentOn],
    ['step-says-stopped', () => /已停止|Stopped/.test(words('.stretch-line .step-word'))],
    ['foot-copies', () => document.querySelectorAll('.foot .more [data-act="copy"]').length > 0],
  ]);

  // Thinks, writes a long file, thinks again, runs a command: one line in one place, which says each as it comes.
  await ask('步骤：边想边写');
  const bubble = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.msg.person')].findLast((one) => one.textContent?.includes('边想边写') === true);
  const line = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.thought-head, .stretch-line')].filter((one) => bubble() !== undefined && (bubble()!.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).at(0);
  /** Its row is not just moving in. */
  const atRest = (one: HTMLElement): boolean => (one.closest('.msg')?.getAnimations().length ?? 0) === 0;
  /** Every place the line stood under the words, the most rows there were at once, and all it said, watched each frame. */
  const stood = new Set<number>();
  const said: string[] = [];
  let most = 0;
  /** The last words are there, and the model is said to be waited for: the turn's last snapshot is being taken, no more. */
  let late = false;
  let watching = true;
  const watch = (): void => {
    const at = line();
    // Until something is said: words of the answer come over it.
    const wordless = ![...document.querySelectorAll('.msg.agent')].some((one) => (bubble()?.compareDocumentPosition(one) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (at !== undefined && wordless && atRest(at) && atRest(bubble()!)) stood.add(Math.round(at.getBoundingClientRect().top - bubble()!.getBoundingClientRect().bottom));
    const verb = at?.querySelector('.step-verb, .word, .stretch-did')?.textContent ?? '';
    if (verb !== '' && verb !== said.at(-1)) said.push(verb);
    if (present('.turn-line:not([data-as="answering"])')) most = Math.max(most, [...document.querySelectorAll('.stretch, .thought')].filter((one) => (bubble()!.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).length);
    late ||= present('.turn-line[data-as="waiting"]') && ([...document.querySelectorAll('.msg.agent .md')].at(-1)?.textContent ?? '').startsWith('已写入 160');
    if (watching) requestAnimationFrame(watch);
  };
  watch();
  await until(() => /1\d\d 行/.test(words('.turn-line[data-as="writing"] .turn-words')), 10_000);
  await step('step-writing', [
    ['writing-said', () => words('.turn-line[data-as="writing"] .turn-words').includes('正在编写') && words('.turn-said:not([aria-hidden]) > .object') === 'src/long.ts'],
    ['writing-one-row', () => !present('.thought')],
  ]);
  await until(() => present('.turn-line[data-as="thinking"]'), 10_000);
  // Looked at as it is seen: on a slow computer the thinking is over by the time its picture is taken.
  const between = present('.turn-line[data-as="thinking"] .object') && !present('.thought');
  await step('step-between', [['between-in-line', () => between]]);
  await ended();
  watching = false;
  await step('step-one-line', [
    ['one-line-still', () => stood.size === 1 || (console.warn(`steps: the line stood at ${[...stood].join(', ')}`), false)],
    ['one-line-alone', () => most === 1],
    // One word after another, none that flashes by between them, and never back to a step that was done. The file is
    // written in a moment, which can lie between two frames.
    ['one-line-says', () => /^(正在等待模型 )?思考中 正在编写 (写入 )?思考中 运行( 正在回答)?$/.test(said.join(' ')) || (console.warn(`steps: the line said ${said.join(' ')}`), false)],
    ['one-line-over', () => !late],
    ['one-line-did', () => /已写入 1 个文件并运行 1 条命令/.test(words('.msg.work:last-of-type .stretch-did') || [...document.querySelectorAll('.stretch-did')].at(-1)?.textContent || '')],
  ]);
  const both = [...document.querySelectorAll<HTMLElement>('.stretch-line')].at(-1);
  both?.click();
  await pause(260);
  await step('step-thoughts', [
    ['thoughts-in-place', () => [...document.querySelectorAll('.stretch.open .step-fold ol > .step')].map((one) => (one.matches('.thinks') ? 't' : 's')).join('') === 'tsts'],
    ['thoughts-timed', () => /\d 秒/.test($('.stretch.open .thinks .step-time')?.textContent ?? '')],
  ]);
  both?.click();
  await pause(220);

  // Two at a time: a square each, and a row each once it is opened.
  await ask('步骤：两个命令');
  await until(() => document.querySelectorAll('.turn-line .course-cell.now').length === 2, 10_000);
  await pause(2500);
  await step('step-two', [
    ['step-two-said', () => words('.turn-line .turn-words').includes('同时运行 2 步') && document.querySelectorAll('.turn-line .course-cell.now').length === 2],
    ['step-two-no-buttons', () => !present('.turn-line > .step-row > .step-acts[data-on]')],
  ]);
  click('.turn-line .stretch-line');
  await pause(300);
  await step('step-two-open', [['step-two-rows', () => document.querySelectorAll('.turn-line .step').length === 2 && document.querySelectorAll('.turn-line .step .step-acts[data-on]').length === 2]]);
  click('.turn-line .stretch-line');
  await ended();

  // Moved to the background; its window: the last lines, how long, its output, stopping it.
  await ask('步骤：转后台');
  const TO_BACK = '.turn-line .step-acts[data-on] [data-act="background"]:not([hidden])';
  await until(() => present(TO_BACK), 10_000);
  // A press just as the step begins was meant for the one before it.
  await pause(400);
  click(TO_BACK);
  await ended();
  await until(() => present('.tools [data-tool="jobs"]'), 3000);
  click('.tools [data-tool="jobs"]');
  await until(() => present('.job .tail-box'), 5000);
  await step('jobs', [
    ['jobs-running', () => present('.job .dot.running')],
    ['jobs-tail', () => words('.job .tail-box').includes('request')],
  ]);
  click('.job [data-act="job-output"]');
  await pause(1500);
  await step('jobs-output', [['jobs-whole', () => words('.job .output code').includes('request')]]);
  click('.job [data-act="stop-job"]');
  const gone = await until(() => present('.job') && !present('.job .dot.running'), 10_000);
  await step('jobs-stopped', [['jobs-ended', () => gone]]);
  press('Escape');
  await until(() => !present('.panel'), 3000);
  await ended();

  // The model service is slow; is asked again, now; begins again without its first words.
  await ask('等待：很慢');
  const slow = (): boolean => words('.turn-line[data-as="waiting"] .turn-words').includes('模型服务响应较慢');
  await until(slow, 12_000);
  await step('waiting-slow', [['waiting-said', slow]]);
  await ended();
  await ask('等待：重试');
  const retrying = (): boolean => present('.turn-line[data-as="retrying"]');
  await until(retrying, 5000);
  await step('retrying', [
    ['retry-counts', () => /\d/.test(words('.turn-line .turn-clock'))],
    ['retry-buttons', () => present('.turn-line [data-act="retry-now"]') && present('.turn-line [data-act="give-up"]')],
  ]);
  click('.turn-line [data-act="retry-now"]');
  const began = await until(() => words('.msg.agent .md').includes('半句话'), 3000);
  await until(retrying, 5000);
  await step('retry-broken', [['retry-now', () => began]]);
  await until(() => words('.msg.agent .md').includes('完整回答'), 8000);
  await step('retry-again', [['retry-not-doubled', () => !words('.msg.agent .md').includes('半句话')]]);
  await ended();

  // Failures: what happened, the one thing that helps, and asking again.
  await ask('失败：overloaded');
  await ended();
  await until(() => present('.failure'), 3000);
  await step('failed-overloaded', [
    ['failure-card', () => present('.failure [data-act="retry-turn"]')],
    ['failure-raw', () => words('.failure .failure-raw').includes('Overloaded')],
    ['failure-other-model', () => present('.failure [data-act="model"]')],
  ]);
  click('.failure [data-act="retry-turn"]');
  await until(running, 5000);
  await ended();
  await step('failed-again', [
    ['failure-gone', () => !present('.failure')],
    ['failure-goes-on', () => words('.msg.agent .md').includes('检查已经做过')],
    ['failure-words-once', () => [...document.querySelectorAll('.msg.person .said-words')].filter((one) => one.textContent === '失败：overloaded').length === 1],
  ]);
  // A limit that says when it ends: gone on with by itself then, once chosen; another cut off, now.
  await ask('失败：rate');
  await ended();
  await until(() => present('.failure'), 3000);
  await step('failed-rate', [
    ['rate-when', () => /服务给出的可用时间：\d\d:\d\d/.test($('.failure p')?.textContent ?? '')],
    ['rate-choices', () => ['continue-turn', 'continue-later', 'retry-turn'].every((act) => present(`.failure [data-act="${act}"]`))],
    ['rate-nothing-yet', () => !running()],
  ]);
  click('.failure [data-act="continue-later"]');
  await until(() => present('.failure [data-act="continue-not"]'), 5000);
  await step('rate-set', [
    ['rate-said', () => /将于 \d\d:\d\d 自动继续/.test($('.failure p')?.textContent ?? '')],
    ['rate-back', () => present('.failure [data-act="continue-not"]') && !present('.failure [data-act="continue-later"]')],
  ]);
  await until(running, 25_000);
  await ended();
  await step('rate-went-on', [
    ['rate-by-itself', () => noted().includes('按设定时间继续第')],
    ['failure-gone', () => !present('.failure')],
  ]);
  await ask('失败：overloaded，另一次');
  await ended();
  await until(() => present('.failure [data-act="continue-turn"]'), 3000);
  click('.failure [data-act="continue-turn"]');
  await until(running, 5000);
  await ended();
  await step('failed-continued', [
    ['continued-line', () => /^继续第 \d+ 轮/m.test(noted())],
    ['failure-gone', () => !present('.failure')],
  ]);
  for (const kind of ['key', 'too-large', 'certificate', 'unreachable']) {
    await ask(`失败：${kind}`);
    await ended();
    await until(() => present('.failure'), 3000);
    await step(`failed-${kind}`, [['failure-card', () => present('.failure .btn')], ['failure-raw', () => present('.failure-raw')], ...(kind === 'key' ? [['failure-names-model', () => words('.failure p code') === modelName(getState().sessions[getState().active]?.model)] as const] : []), ...(kind === 'unreachable' ? [['failure-since', () => /自 .*\d\d:\d\d 起未能连接/.test(words('.failure header + p'))] as const] : [])]);
  }

  // Messages: a long one folded; the turn's end and its answer copied.
  await ask(`${Array.from({ length: 30 }, (_, n) => `第 ${String(n + 1)} 条：登录接口的超时按接口分别设置。`).join('\n')}\n步骤：两个命令 之外的事`);
  await ended();
  show('.msg.person:last-of-type');
  await step('message-long', [['message-folded', () => present('.said-words.folded')], ['message-unfold', () => present('.unfold-words')]]);
}

/** A session whose last turn was cut off as the program ended: gone on with in one press. */
async function cutShort({ step }: Walk): Promise<void> {
  await actions.open(CUT);
  await until(() => present('.foot [data-act="continue-turn"]'), 10_000);
  await step('cut-off', [
    ['cut-said', () => words('.foot').includes('已中断')],
    ['cut-took', () => !words('.foot').includes('小时')],
    ['cut-choices', () => present('.foot [data-act="continue-turn"]') && present('.foot [data-act="retry-turn"]')],
  ]);
  click('.foot [data-act="continue-turn"]');
  await until(running, 5000);
  await ended();
  await step('cut-continued', [
    ['cut-line', () => noted().includes('继续第 1 轮')],
    ['cut-job', () => noted().includes('pnpm db:serve')],
    ['cut-answer', () => words('.msg.agent .md').includes('已核对')],
    ['cut-gone', () => !present('.foot [data-act="continue-turn"]')],
  ]);
}

/** The same rows on a light page, and in a narrow window. */
async function looks({ step }: Walk): Promise<void> {
  chat()?.scrollTo({ top: 0 });
  await pause(300);
  await bridge.call('work.size', 480, 760);
  await pause(500);
  await step('narrow', []);
  chat()?.scrollTo({ top: chat()?.scrollHeight ?? 0 });
  await step('narrow-end', []);
  await bridge.call('work.size');
  setPrefs({ theme: 'light' });
  await pause(400);
  await step('light-end', []);
  chat()?.scrollTo({ top: 0 });
  await step('light', []);
  setPrefs({ theme: 'dark' });
}

/** Frames, opening and the heap, measured (`smooth.ts`). */
async function smooth({ step }: Walk): Promise<void> {
  // Opened cold: the host reads the record, the window draws its end.
  const opened = performance.now();
  await actions.open(LONG);
  const answered = performance.now() - opened;
  await until(() => present('.chat [data-entry]'), 10_000);
  await drawn();
  const cold = performance.now() - opened;
  const lines = getState().sessions[LONG]?.lines.length ?? 0;
  // Its tab again, already read.
  const other = getState().tabs.find((id) => id !== LONG);
  if (other !== undefined) actions.activate(other);
  await drawn();
  const again = performance.now();
  actions.activate(LONG);
  await drawn();
  const warm = performance.now() - again;
  await keepNumbers('open', { lines, answeredMs: Math.round(answered), coldMs: Math.round(cold), warmMs: Math.round(warm) });
  await step('smooth-open', [['smooth-lines', () => lines >= 5000], ['model-changed', () => [...document.querySelectorAll('.msg.note')].filter((one) => one.querySelectorAll('code').length === 2).length === 2]]);
  // The walk of the settings took the model this session names away, and connected others.
  if (modelIn(getState(), LONG).gone) await actions.choose('model', getState().settings?.default ?? '');

  /**
   * How often the view was not at its end when it had to be: asked at the next frame and each time the words grow, once
   * the view has had its chance to follow, since this observer comes after the view's. A timer may look in between.
   */
  const watchEnd = (): (() => { readonly looks: number; readonly lost: number }) => {
    let lost = 0;
    let looks = 0;
    const looking = new ResizeObserver(() => {
      looks += 1;
      if (!atEnd()) lost += 1;
    });
    looking.observe(chat()!.firstElementChild!);
    return () => (looking.disconnect(), { looks, lost });
  };
  /** The long answer, streamed into the session in front, at this computer's speed over `rate`. */
  const streamed = async (name: string, rate: number): Promise<boolean> => {
    await slowed(rate);
    const before = await counters(true);
    await actions.send('流畅度：长回答');
    if (!(await until(running, 5000))) return false;
    const stop = watchFrames();
    const looked = watchEnd();
    while (running()) {
      await pause(250);
    }
    const { looks, lost } = looked();
    const frames = stop();
    const after = await counters();
    await slowed(1);
    await keepNumbers(name, { ...frames, ...spentBetween(before, after), looks, lost });
    return lost === 0;
  };
  const followed = await streamed('stream', 1);
  await step('smooth-stream', [['smooth-followed', () => followed]]);
  await bridge.call('work.profile');
  const slowly = await streamed('stream-slow', 4);
  await bridge.call('work.profile', 'stream-slow');
  await step('smooth-stream-slow', [['smooth-followed', () => slowly]]);

  // The same answer while the person does something else: goes to another tab and comes back, then reads further up.
  await actions.send('流畅度：长回答');
  /** The last row of the answer that comes, and how much of it is on screen. */
  const reached = (): { readonly row: string; readonly words: number } => {
    const row = [...document.querySelectorAll<HTMLElement>('.chat .msg.agent')].at(-1);
    return { row: row?.dataset['entry'] ?? '', words: row?.textContent.length ?? 0 };
  };
  await until(() => running() && (getState().sessions[LONG]?.live ?? '').length > 2000, 10_000);
  let begunAgain = 0;
  let endLost = 0;
  for (let n = 0; n < 6 && other !== undefined; n += 1) {
    const was = reached();
    actions.activate(other);
    await pause(200);
    actions.activate(LONG);
    await drawn();
    const now = reached();
    // Written out again it has a line or two of what was there; a chart drawn from its source has fewer words as well.
    if (now.row === was.row && now.words < was.words / 2) begunAgain += 1;
    await pause(300);
    const looked = watchEnd();
    await pause(200);
    const { looks, lost } = looked();
    if (looks === 0 || lost > 0 || present('.to-latest')) endLost += 1;
  }
  const still = running();
  await keepNumbers('switch', { begunAgain, endLost });
  await step('smooth-switch', [['smooth-still-comes', () => still], ['smooth-goes-on', () => begunAgain === 0], ['smooth-followed', () => endLost === 0]]);
  chat()?.scrollBy({ top: -1500 });
  await until(() => present('.to-latest'), 3000);
  const top = (row: HTMLElement): number => row.getBoundingClientRect().top;
  const read = [...document.querySelectorAll<HTMLElement>('.chat [data-entry]')].find((row) => row.getBoundingClientRect().bottom > chat()!.getBoundingClientRect().top + 200);
  const stood = read === undefined ? 0 : top(read);
  let moved = 0;
  while (running()) {
    await new Promise((done) => requestAnimationFrame(done));
    if (read !== undefined) moved = Math.max(moved, read.isConnected ? Math.abs(top(read) - stood) : Infinity);
  }
  await drawn();
  await keepNumbers('read', { moved });
  await step('smooth-read', [['smooth-stood', () => read !== undefined && moved < 1]]);
  click('.to-latest');
  await until(() => atEnd() && !present('.to-latest'), 5000);
  await step('smooth-pieces', [['smooth-in-pieces', () => document.querySelectorAll('.chat .msg.agent.goes-on').length > 0], ['smooth-one-copy', () => [...document.querySelectorAll('.chat .msg.agent.goes-on')].filter((row) => row.querySelector('.acts') !== null).length <= 1]]);

  const heapBefore = (await counters(true))['JSHeapUsedSize'] ?? 0;
  const nodesBefore = (await counters())['Nodes'] ?? 0;
  for (let n = 0; n < 30; n += 1) {
    await actions.send('流畅度：一小时');
    await until(running, 5000);
    await until(() => !running(), 30_000);
  }
  const end = await counters(true);
  await keepNumbers('hour', { heapBeforeMb: Math.round(heapBefore / 1e5) / 10, heapAfterMb: Math.round((end['JSHeapUsedSize'] ?? 0) / 1e5) / 10, nodesBefore, nodesAfter: end['Nodes'] ?? 0 });
  await step('smooth-hour', []);
}

/** What a search of the web found: a list of links in its step. */
async function searched({ step }: Walk): Promise<void> {
  await actions.open(WEB);
  await until(() => present('.stretch-line'), 5000);
  click('.stretch-line');
  await until(() => document.querySelectorAll('.stretch.open .step').length === 2, 3000);
  click('.stretch.open .step > .step-row > .step-line');
  await until(() => present('.stretch.open .hits'), 3000);
  await pause(300);
  await step('steps-web', [
    ['web-counted', () => /搜索 2 次网页/.test(words('.stretch-did'))],
    ['web-words', () => [...document.querySelectorAll('.stretch.open .step-line')].map((one) => one.textContent ?? '').join('|').includes('3 条结果') && words('.stretch.open .step-line').includes('没有结果')],
    ['web-listed', () => [...document.querySelectorAll('.stretch.open .hits small')].map((one) => one.textContent).join() === 'docs.example,blog.example,spec.example'],
  ]);
}

export const walk: AreaWalk = {
  titles: {
    'goal-window': '目標小窗：目標、用量、結束在左', 'goal-end-left': '「結束」在最左', 'goal-two-parts': '兩輪兩格，下面一輪一行',
    steps: '步驟：一行說做了什麼；失敗的那一步留在下面，打開著',
    'steps-failed-now': '剛失敗的一步：那一行寫著，什麼也沒有自己打開',
    'steps-line': '一行說做了什麼', 'steps-failed': '寫著一步失敗', 'steps-none-open': '沒有步驟、沒有輸出自己打開', 'steps-colours': '輸出保留命令自己的顏色',
    'steps-open': '步驟：展開後每一步一行', 'steps-rows': '七步七行', 'steps-counts': '改文件的行寫著加減行數',
    'steps-details': '步驟：再點開是命令、輸出、改動', 'steps-given': '命令原樣', 'steps-diff': '改動有加有減', 'steps-arrows': '打開的每一行，箭頭朝下',
    'steps-output': '步驟：長輸出只顯示末尾，圖片直接顯示', 'steps-folded': '長輸出摺著', 'steps-picture': '圖片在',
    'steps-all': '步驟：顯示全部', 'steps-whole': '第一行到最後一行都在',
    'steps-other': '步驟：筆記、記錄、腳本裡的步驟、成員、定時、目標，各寫各的', 'other-note': '筆記有類別和「查看」', 'other-inside': '腳本裡的兩步掛在下面', 'other-member': '成員有「查看过程」', 'goal-turns': '目標的兩輪各一行，寫第幾輪、共幾輪', 'goal-its-own': '模型自己設的目標，不當成人說的話',
    'steps-web': '搜索網頁：每條結果是一個鏈接', 'web-counted': '寫著搜索了兩次', 'web-words': '有結果的寫幾條，沒有的寫沒有結果', 'web-listed': '三條結果，各寫著網站',
    'steps-found': '查找之前的記錄：剛記下的筆記也在結果裡', 'other-found': '結果第一條是那條筆記，寫著類別和日期',
    'budget-other': '兩個會話都開著上下文和預算小窗', 'budget-both': '兩個都開著，這一個裡填了數字', 'budget-own': '在這個會話裡填的數字不出現在另一個會話裡',
    'budget-out': '預算用盡', 'budget-change': '有「调整预算」', 'model-changed': '寫著從哪個換到哪個', 'budget-window': '「调整预算」打開上下文和預算小窗', 'budget-open': '小窗打開，上限用完了，改上限的框已經開著', 'budget-system': '點「系统说明」：模型收到的原文', 'system-words': '從底線到當天，逐字都在', 'system-one': '一次只打開一項', 'budget-tools': '點「工具」：每個工具的原文', 'tools-words': '名字、說明、參數都在', 'budget-words': '點「对话」：程序另外寫給模型的提示', 'words-app': '目標的那幾句在裡面',
    'step-running': '長命令：秒數、輸出的最後一行、兩個按鈕', 'step-seconds': '秒數在走', 'step-last-line': '輸出的最後一行在那一行裡，下面沒有多出東西', 'step-buttons': '轉到後台、停止', 'step-buttons-shown': '平時不顯，指到那一行或用鍵盤走到才顯', 'step-running-open': '按那一行：步驟和到現在的輸出', 'step-all-lines': '從第一行起都在', 'step-as-tall': '又印了幾行，高度不變',
    'step-stopped': '只停這一步', 'step-turn-goes-on': '這一輪接著做', 'step-says-stopped': '那一行寫著已停止', 'foot-copies': '這一輪末尾可複製回答',
    'step-two': '兩步同時運行：還是一行，兩格', 'step-two-said': '寫著兩步，兩格都亮', 'step-two-no-buttons': '沒有不知道對哪一步的按鈕', 'step-two-open': '打開：各一行', 'step-two-rows': '兩行，各有自己的按鈕',
    jobs: '後台命令：小窗', 'jobs-running': '在運行', 'jobs-tail': '最後幾行', 'jobs-output': '後台命令：全部輸出', 'jobs-whole': '輸出在', 'jobs-stopped': '後台命令：停止', 'jobs-ended': '停下了',
    'waiting-slow': '模型服務慢：同一行說明', 'waiting-said': '寫著響應較慢',
    retrying: '重試：第幾次、幾秒後、立即重試、停止', 'retry-counts': '有次數和秒數', 'retry-buttons': '兩個按鈕',
    'retry-broken': '回答中途斷開：已出來的字先留著', 'retry-now': '立即重試有效', 'retry-again': '重新開始的回答', 'retry-not-doubled': '斷開前的字不重複',
    'failed-overloaded': '失敗：服務繁忙', 'failure-card': '主按鈕在', 'failure-other-model': '「更换模型」在旁邊', 'failure-names-model': '寫著模型的名字', 'failed-again': '重試本輪：從中斷處繼續', 'failure-gone': '失敗卡沒了', 'failure-goes-on': '接著做', 'failure-words-once': '人的話沒有重複',
    'failed-rate': '失敗：頻率上限，服務給出了結束時間', 'rate-when': '寫著可用時間', 'rate-choices': '繼續、到時自動繼續、重試都在', 'rate-nothing-yet': '沒有自己開始',
    'rate-set': '選了到時自動繼續', 'rate-said': '寫著幾點自動繼續', 'rate-back': '可以取消', 'rate-went-on': '到了時間自己繼續', 'rate-by-itself': '對話裡一行：按設定時間繼續',
    'failed-continued': '失敗後點「继续」', 'continued-line': '對話裡一行：繼續第幾輪',
    'cut-off': '程序中斷的一輪：末尾有「继续」和「重试本轮」', 'cut-said': '寫著已中斷', 'cut-took': '用時算到最後在做事的時候，不算到重新打開', 'cut-choices': '兩個按鈕都在', 'cut-continued': '點「继续」後：新的一輪', 'cut-line': '一行：繼續第 1 輪', 'cut-job': '寫明後台命令已停止', 'cut-answer': '接著回答', 'cut-gone': '按鈕沒了',
    'failed-key': '失敗：密鑰無效', 'failed-too-large': '失敗：請求過大', 'failed-certificate': '失敗：證書不受信任', 'failed-unreachable': '失敗：等了很久仍連不上', 'failure-since': '寫著從幾點起', 'failure-raw': '服務的原話點開看得見',
    'message-long': '長消息摺起來', 'message-folded': '摺著', 'message-unfold': '有展開',
    narrow: '480 寬', 'narrow-end': '480 寬：末尾', light: '淺色', 'light-end': '淺色：末尾',
    'smooth-stream-slow': '流暢度：四分之一速度再流一次', 'smooth-followed': '一直貼在底部', 'smooth-lines': '記錄有五千行以上',
    'smooth-open': '流暢度：打開 5,000 行記錄的會話',
    'smooth-stream': '流暢度：四百輪的會話裡流一個兩萬字的回答',
    'smooth-hour': '流暢度：一小時的流式輸出（加快跑）',
    'smooth-switch': '流暢度：回答正在出來時，切到別的分頁再回來，六次', 'smooth-still-comes': '回來時還在輸出', 'smooth-goes-on': '已經出來的字都在，沒有從頭再出一遍',
    'smooth-read': '流暢度：回答正在出來時，往上讀前面的內容', 'smooth-stood': '在讀的那一行沒有移動',
    'smooth-pieces': '流暢度：很長的回答記下來之後', 'smooth-in-pieces': '分成幾段畫', 'smooth-one-copy': '操作按鈕只在最後一段',
  },
  async run(walk) {
    // A session of its own: what it counts is only what it did.
    await actions.newSession(bridge.selftestProject);
    await everyday(walk);
    await looks(walk);
    await cutShort(walk);
    await searched(walk);
    await smooth(walk);
  },
};
