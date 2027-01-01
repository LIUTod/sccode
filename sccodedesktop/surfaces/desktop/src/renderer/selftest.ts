/**
 * The window's self-test (`selftest.mjs`): the window walks through its parts as a person would — open a project, ask
 * for every kind of answer, look at each part, answer a question, send a picture, open small windows, switch the
 * theme — pausing at each step so whoever watches can see it, keeping a picture of the window and checking what should
 * be on screen. The fake model answers (`surfaces/service/fake.ts`); nothing real is touched.
 */

import { bridge } from './bridge.ts';
import { t } from './i18n.ts';
import { setPrefs } from './prefs.ts';
import { AREA_WALKS } from './selftest/index.ts';
import { dealt } from './selftest/parts.ts';
import { pause, present, until, running, show, press, box, typeIn, setField, keyIn, slashPick, chat, atEnd, clearOfInput, approveAll, sizeTo, toolButtons, walking } from './selftest/kit.ts';
import { actions, BENCH, getState } from './store.ts';

export async function run(): Promise<void> {
  // Nothing is walked: a start is measured from outside (`scripts/starts.mjs`).
  if (bridge.selftestAreas[0] === 'none') return;
  // Steps and checks are named by ids; what they mean, in words, is in `selftest.mjs`, which makes the report.
  const titles = Object.assign({}, ...Object.values(AREA_WALKS).map((area) => area.titles)) as Record<string, string>;
  const { walk, steps } = walking(titles);
  const { step, failed, opens } = walk;
  // One area that breaks does not take the others with it.
  const through = async (name: string): Promise<void> => {
    try {
      // What is chosen in a session is its project's from then on: each area begins as if none had been.
      await actions.choose('mode', getState().defaults.mode, BENCH);
      await AREA_WALKS[name]?.run(walk);
    } catch (error) {
      failed(name, error instanceof Error ? (error.stack ?? error.message) : String(error));
    }
  };
  const only = bridge.selftestAreas;
  // One of several parts that are walked at the same time, each on a computer of its own: the first has what is walked
  // here, and fewer of the areas.
  const [, part, parts] = (/^part:(\d+)\/(\d+)$/.exec(only[0] ?? '') ?? []).map(Number);
  const areas = Object.keys(AREA_WALKS).filter((name) => !['memory', 'first', 'theme', 'year', 'pace', 'lines', 'aligned'].includes(name));
  const its = part === undefined || parts === undefined ? undefined : (dealt(areas, parts)[part - 1] ?? []);
  const wanted = its ?? only;

  try {
    // The same window on every computer, also one whose screen is lower.
    await sizeTo();
    const connected = await until(() => getState().connected);
    await step('bench', [
      ['connected', () => connected],
      ['input', () => present('.capsule textarea')],
    ]);
    // Nothing is set up yet: no session to begin from.
    if (only.length === 1 && only[0] === 'first') {
      await through('first');
      return await bridge.selftestDone({ at: new Date().toISOString(), steps, titles });
    }
    if (only.length > 0 && part !== 1) {
      // Only these areas, from a new session.
      await actions.newSession(bridge.selftestProject);
      await until(() => getState().active !== BENCH);
      for (const name of Object.keys(AREA_WALKS)) if (wanted.includes(name)) await through(name);
      return await bridge.selftestDone({ at: new Date().toISOString(), steps, titles });
    }
    await through('memory');
    actions.activate(BENCH);
    await until(() => present('.b-proj') && present('.rail-used'), 5000);
    // The workbench, with the day's use beside it, then the title bar's project.
    await opens('bench-usage', '.rail-used');
    document.querySelector<HTMLElement>('.titlebar [data-tool="projects"]')?.click();
    await until(() => present('.floating.menu [data-item="projects"]'), 3000);
    await step('title-menu', [['title-menu-items', () => ['new', 'branches', 'open-folder', 'projects'].every((item) => present(`.floating.menu [data-item="${item}"]`))], ['title-menu-under', () => ((menu, name) => menu !== undefined && name !== undefined && Math.abs(menu.left - name.left) < 1 && menu.top >= name.bottom)(document.querySelector('.floating.menu')?.getBoundingClientRect(), document.querySelector('.titlebar [data-tool="projects"]')?.getBoundingClientRect())]]);
    await opens('title-projects', '.floating.menu [data-item="projects"]');
    // The rail: each of its small windows, then the workbench again.
    for (const tool of ['sessions', 'tasks', 'memory', 'skills', 'settings']) await opens(`rail-${tool}`, `.rail [data-rail="${tool}"]`);
    await step('rail', [['rail-buttons', () => document.querySelectorAll('.rail .rail-btn').length === 9], ['workbench-on', () => present('.rail .rail-btn.home.on')]]);

    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    await until(() => present('.where .branch'), 5000);
    await step('new-session', [['session-open', () => getState().active !== BENCH], ['git-branch', () => (document.querySelector('.where .branch')?.textContent ?? '').includes('main')], ['git-dirty', () => present('.where .dirty')]]);

    await actions.send('self-test: every kind of answer');
    await until(running, 10_000);
    // The first tier asks before each command: the card comes up in the input, as it would for a person.
    const key = await until(() => getState().questions.some((question) => question.session === getState().active && question.kind === 'key'), 10_000);
    await step('approval', [
      ['approval-shown', () => key && present('.capsule.wait .ask')],
      ['four-answers', () => document.querySelectorAll('.capsule .ask .row .btn').length === 4],
      ['rule-said', () => present('.capsule .ask .rule code')],
      ['card-covers-nothing', clearOfInput],
    ]);
    // 本会话批准: the same command does not ask again in this session. The first of the two that are kept; the other is a rule for every session.
    document.querySelector<HTMLButtonElement>('.capsule .ask .row .btn.keep')?.click();
    // It thinks after its step: the line of the steps moves, counts seconds, shows the last thing thought.
    const thinking = await until(() => (document.querySelector('.turn-line[data-as="thinking"] .object')?.textContent ?? '') !== '', 10_000);
    await step('thinking', [['thinking-shown', () => thinking], ['thinking-last-line', () => thinking]]);
    await until(() => present('.msg.agent .md h2'), 15_000);
    // Between words being drawn and the view following them it is a line short of the end.
    const followed = (await until(atEnd, 300)) && !present('.to-latest');
    await step('streaming', [
      ['laid-out-while-streaming', () => present('.msg.agent .md h2')],
      ['follows-while-streaming', () => followed],
    ]);
    const landed = await until(() => (approveAll(), !running()), 60_000);
    await pause(1500);
    // Of a turn of one step, what was thought is in the line of that step.
    const itsLine = document.querySelector<HTMLButtonElement>('.msg.work .stretch-line');
    itsLine?.click();
    const kept = await until(() => present('.msg.work .stretch.open .thinks'), 3000);
    itsLine?.click();
    await until(() => !present('.msg.work .stretch.open'), 3000);
    show('.msg.agent .md h2');
    await step('answer', [
      ['turn-ended', () => landed],
      ['thought-kept', () => kept],
      ['task-boxes', () => present('.md .task-mark.done') && !present('.md input')],
      ['warning-alert', () => present('.md .alert-warning')],
      ['table-box', () => present('.md .table-box .scroll table')],
    ]);
    show('.md .codeblock.folded');
    await step('code', [
      ['code-folded', () => present('.md .codeblock.folded')],
      ['code-copy', () => present('.md .codeblock .code-head .icon')],
      ['diff-lines', () => present('.md .hljs-addition')],
    ]);
    const formula = await until(() => present('.md .formula-block .katex'), 15_000);
    show('.md .formula-block');
    await step('formula', [['formula-block', () => formula], ['formula-inline', () => present('.md .formula .katex')]]);
    const diagram = await until(() => present('.md .diagram .diagram-art svg'), 20_000);
    show('.md .diagram');
    await step('diagram', [['diagram-drawn', () => diagram]]);
    document.querySelector<HTMLButtonElement>('.md .diagram .code-head button:last-of-type')?.click();
    await until(() => present('.diagram-view'), 3000);
    await step('diagram-view', [['diagram-viewer', () => present('.diagram-view svg')]]);
    press('Escape');
    await until(() => !present('.diagram-view'), 3000);

    chat()?.scrollTo({ top: 0, behavior: 'instant' });
    await until(() => present('.to-latest'), 3000);
    await step('away', [['to-latest-shown', () => present('.to-latest')]]);
    document.querySelector<HTMLButtonElement>('.to-latest')?.click();
    await until(atEnd, 3000);
    await pause(500);
    await step('back-to-latest', [['back-at-end', atEnd], ['to-latest-gone', () => !present('.to-latest')]]);

    // Kept for the session: the same command runs without asking.
    await actions.send('look around again');
    await until(running, 10_000);
    const askedAgain = await until(() => getState().questions.some((question) => question.session === getState().active && question.kind === 'key'), 3000);
    await until(() => (approveAll(), !running()), 60_000);
    await step('approved-for-session', [['not-asked-again', () => !askedAgain]]);

    // The session: every button of its tools row; the input's menus; the context bar; a small window filling the page.
    for (const tool of toolButtons()) await opens(`session-${tool}`, `.tools [data-tool="${tool}"]`);
    document.querySelector<HTMLButtonElement>('.capsule .pick.mode')?.click();
    await until(() => present('.pop.mode'), 3000);
    await step('menu-mode', [['menu-open', () => document.querySelectorAll('.pop.mode .menu-row').length === 3]]);
    press('Escape');
    await until(() => !present('.pop'), 3000);
    document.querySelector<HTMLButtonElement>('.capsule .pick.model')?.click();
    await until(() => present('.pop.model'), 3000);
    await step('menu-model', [['menu-open', () => present('.pop.model .menu-row')], ['thinking-in-model-menu', () => present('.pop.model .depth-field[role="slider"]')]]);
    press('Escape');
    await until(() => !present('.pop'), 3000);
    await opens('context-bar', '.tools .tool.meters');
    // Compact from the context small window: a turn of its own, one line in the conversation, the handoff on asking.
    document.querySelector<HTMLButtonElement>('.tools .tool.meters')?.click();
    await until(() => present('.panel [data-act="compact"]'), 3000);
    document.querySelector<HTMLButtonElement>('.panel [data-act="compact"]')?.click();
    await pause(300);
    press('Escape');
    const compacted = await until(() => !running() && present('.msg.note .link[aria-expanded]'), 15_000);
    document.querySelector<HTMLButtonElement>('.msg.note .link[aria-expanded]')?.click();
    await until(() => present('.handoff-note .md'), 3000);
    show('.handoff-note');
    await step('compacted', [['compact-line', () => compacted], ['handoff-shown', () => present('.handoff-note .md')]]);

    // The function menu: a slash at the start opens it, grouped; typing narrows it; Escape closes it.
    typeIn('/');
    const fnShown = await until(() => present('.fn .fn-item'), 3000);
    await step('fn-menu', [['fn-open', () => fnShown], ['fn-groups', () => document.querySelectorAll('.fn .fn-group').length >= 2]]);
    // The first two characters of the row's name in the window's language: they are marked in it.
    typeIn(`/${t('压缩上下文').slice(0, 2)}`);
    await pause(200);
    await step('fn-narrow', [['fn-one', () => document.querySelectorAll('.fn .fn-item').length === 1], ['fn-mark', () => present('.fn .fn-item mark')]]);
    keyIn('Escape');
    await until(() => !present('.fn'), 2000);
    // A choice for the agent leaves a mark; the mark and the words go as one sentence of the person's.
    await slashPick('remember');
    await until(() => present('.chip-fn'), 2000);
    typeIn('commits in English');
    await step('fn-chip', [['chip-shown', () => present('.chip-fn')], ['fn-closed', () => !present('.fn')]]);
    keyIn('Enter');
    const sentWords = await until(() => [...document.querySelectorAll('.msg.person')].some((one) => (one.textContent ?? '').includes(t('记住：{words}', { words: 'commits in English' }))), 5000);
    await until(() => (approveAll(), !running()), 60_000);
    await step('fn-sent', [['chip-words-sent', () => sentWords]]);
    // A goal, from the menu: written in the input, two turns of budget; it runs turn after turn, then stops with the reason shown.
    await slashPick('goal');
    const goalLine = await until(() => present('.goal-line'), 3000);
    typeIn('self-test goal: look around twice');
    setField('.goal-line .goal-limit input', '2');
    const go = (): HTMLButtonElement | null => document.querySelector('.capsule .round.go');
    await until(() => go()?.disabled === false, 2000);
    await step('goal-form', [['goal-form-open', () => goalLine], ['goal-start-ready', () => go()?.disabled === false]]);
    go()?.click();
    const goalPill = await until(() => present('.capsule .pick.goal'), 5000);
    await until(running, 5000);
    await step('goal-pill', [['goal-pill-shown', () => goalPill]]);
    const goalOut = await until(() => (approveAll(), !running() && present('.capsule .pick.goal.out')), 60_000);
    document.querySelector<HTMLButtonElement>('.capsule .pick.goal')?.click();
    await until(() => present('.pop.goal .goal-part'), 3000);
    await step('goal-pop', [['goal-ran-out', () => goalOut], ['goal-reason', () => present('.pop.goal .goal-why')], ['goal-parts', () => document.querySelectorAll('.pop.goal .goal-part').length === 3 && document.querySelectorAll('.pop.goal .goal-rounds li').length === 2], ['goal-turn-notes', () => [...document.querySelectorAll('.msg.note')].filter((one) => (one.textContent ?? '').includes('2/2')).length === 1]]);
    document.querySelector<HTMLButtonElement>('.pop.goal [data-act="end"]')?.click();
    const goalGone = await until(() => !present('.capsule .pick.goal'), 3000);
    await step('goal-ended', [['goal-pill-gone', () => goalGone]]);

    // +: the short menu.
    document.querySelector<HTMLButtonElement>('.capsule .round.add')?.click();
    await until(() => present('.fn.short .fn-item'), 2000);
    await step('plus-menu', [['plus-open', () => present('.fn.short .fn-item')]]);
    [...document.querySelectorAll<HTMLElement>('.fn.short .fn-item')][1]?.click();
    const naming = await until(() => present('.fn.mention .fn-item'), 5000);
    await step('plus-mention', [['plus-at', () => naming && document.querySelector<HTMLTextAreaElement>('.capsule textarea')?.value === '@']]);
    typeIn('');
    keyIn('Escape');
    await until(() => !present('.fn'), 2000);
    document.querySelector<HTMLButtonElement>('.tools [data-tool="changes"]')?.click();
    await until(() => present('.panel .panel-body'), 3000);
    document.querySelector<HTMLButtonElement>('.panel [data-act="full"]')?.click();
    await pause(400);
    await step('panel-full', [['panel-full', () => present('.stage.full, .panel.full')]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // The list of what the task takes: one line over the input, the whole of it on a click, gone with the next turn.
    await actions.send('work through a list');
    const strip = await until(() => present('.todo .todo-head'), 10_000);
    await until(() => (document.querySelector('.todo .num')?.textContent ?? '').startsWith('1/'), 10_000);
    await step('todo', [['todo-shown', () => strip], ['todo-now', () => (document.querySelector('.todo .now')?.textContent ?? '') !== '']]);
    document.querySelector<HTMLButtonElement>('.todo-head')?.click();
    await pause(300);
    await step('todo-open', [['todo-list', () => document.querySelectorAll('.todo.open li').length === 4], ['todo-doing', () => present('.todo .task-mark.doing.live')], ['card-covers-nothing', clearOfInput]]);
    await until(() => (approveAll(), !running()), 30_000);
    await step('todo-done', [['todo-all-done', () => document.querySelectorAll(".todo li[data-state='done']").length === 4], ['todo-folds', () => !present('.todo.open')]]);
    document.querySelector<HTMLButtonElement>('.todo-head')?.click();

    // Members: two at the same time, their window, one asking (its card says whose), more said to one that ended, its work.
    await actions.send('split the work');
    await until(running, 10_000);
    document.querySelector<HTMLButtonElement>('.tools [data-tool="members"]')?.click();
    const both = await until(() => document.querySelectorAll('.panel li[data-member] .dot.running, .panel li[data-member] .dot.waiting').length === 2, 10_000);
    await until(() => present('.capsule.wait .ask') || !running(), 5000);
    await step('members', [['members-two', () => both], ['member-card', () => (document.querySelector('.capsule .ask .q-head')?.textContent ?? '').includes('api') || (document.querySelector('.capsule .ask .q-head')?.textContent ?? '').includes('docs')]]);
    await until(() => (approveAll(), !running()), 60_000);
    const ended = await until(() => document.querySelectorAll('.panel li[data-member] .dot.ok').length === 2, 5000);
    document.querySelector<HTMLButtonElement>('.panel li[data-member="api"] [data-act="tell"]')?.click();
    await until(() => present('.panel .mb-tell textarea'), 2000);
    setField('.panel .mb-tell textarea', 'check the retries too');
    await step('member-tell', [['members-ended', () => ended], ['tell-open', () => present('.panel .mb-tell textarea')]]);
    document.querySelector<HTMLButtonElement>('.panel .mb-tell .btn.primary')?.click();
    const again = await until(() => present('.panel li[data-member="api"] .dot.running'), 5000);
    await until(() => (approveAll(), document.querySelectorAll('.panel li[data-member] .dot.ok').length === 2), 30_000);
    const lead = getState().active;
    document.querySelector<HTMLButtonElement>('.panel li[data-member="api"] [data-act="view"]')?.click();
    await until(() => getState().active !== lead && present('.msg.note .link'), 5000);
    await step('member-work', [['member-again', () => again], ['member-tab', () => (document.querySelector('.tab.on')?.textContent ?? '').includes('api')], ['member-words', () => [...document.querySelectorAll('.msg.person')].length >= 2], ['member-follows', () => present('.controls .follows') && !present('.controls .pick.mode')]]);
    document.querySelector<HTMLButtonElement>('.msg.note .link')?.click();
    await until(() => getState().active === lead, 3000);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // Docked at the right: beside the conversation; folded to a strip; back to a small window.
    document.querySelector<HTMLButtonElement>('.tools [data-tool="files"]')?.click();
    await until(() => present('.panel [data-act="dock"]:not(:disabled)'), 3000);
    document.querySelector<HTMLButtonElement>('.panel [data-act="dock"]')?.click();
    await until(() => present('.side-dock .panel-body'), 3000);
    await pause(400);
    await step('docked', [['dock-there', () => present('.side-dock .panel-body') && !present('.panel')], ['dock-beside', () => (document.querySelector('.page-main')?.getBoundingClientRect().right ?? 1) <= (document.querySelector('.side-dock')?.getBoundingClientRect().left ?? 0) + 1]]);
    document.querySelector<HTMLButtonElement>('.side-dock [data-act="suspend"]')?.click();
    await until(() => present('.side-strip') && !present('.side-dock'), 3000);
    await pause(400);
    await step('dock-folded', [['dock-strip', () => (document.querySelector<HTMLElement>('.side-strip')?.offsetWidth ?? 0) === 40]]);
    document.querySelector<HTMLButtonElement>('.side-strip button')?.click();
    await until(() => present('.side-dock [data-act="undock"]'), 3000);
    document.querySelector<HTMLButtonElement>('.side-dock [data-act="undock"]')?.click();
    await until(() => present('.panel') && !present('.side-dock'), 3000);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // Escape twice stops a turn at work.
    await actions.send('self-test: every kind of answer');
    await until(running, 10_000);
    approveAll();
    await pause(600);
    press('Escape');
    await pause(150);
    press('Escape');
    const stopped = await until(() => !running(), 5000);
    await step('escape-twice', [['stopped-by-escape', () => stopped]]);

    await actions.send('ask me a question');
    const asked = await until(() => getState().questions.some((question) => question.session === getState().active), 15_000);
    await step('question', [
      ['question-shown', () => asked && present('.capsule.wait .ask')],
      ['options-offered', () => document.querySelectorAll('.capsule .ask .opt').length === 2],
      ['question-colour', () => present('.capsule.wait.answer')],
      ['card-covers-nothing', clearOfInput],
    ]);
    // The first of the offered answers, as a person would click it.
    document.querySelector<HTMLButtonElement>('.capsule .ask .opt')?.click();
    const answered = await until(() => !getState().questions.some((one) => one.session === getState().active && one.kind === 'answer'), 3000);
    await until(() => present('.msg.asked .asked-a:not(.none)'), 3000);
    await step('question-answered', [['answer-chosen', () => answered], ['answer-kept', () => present('.msg.asked .asked-a:not(.none)')]]);
    await until(() => (approveAll(), !running()), 60_000);

    await actions.send('look at this picture', [{ path: `${bridge.selftestProject}/screen.png` }]);
    const pictured = await until(() => present('.msg.person .picture'), 15_000);
    show('.msg.person:last-of-type');
    await step('attachment', [['picture-in-bubble', () => pictured]]);
    document.querySelector<HTMLButtonElement>('.picture-open')?.click();
    await until(() => present('.picture-view'), 3000);
    await step('picture-view', [['picture-viewer', () => present('.picture-view img')]]);
    press('Escape');
    await until(() => (approveAll(), !running()), 60_000);

    // From the menu: export the session, then carry it on in a new session.
    await slashPick('export');
    const exported = await until(() => `${getState().message?.text ?? ''} ${getState().message?.path ?? ''}`.includes('export.md'), 5000);
    await step('fn-export', [['exported', () => exported]]);
    const tabsBefore = getState().tabs.length;
    await slashPick('fork');
    const forked = await until(() => getState().tabs.length === tabsBefore + 1, 5000);
    await pause(400);
    await until(() => present('.msg.person'), 3000);
    await step('fn-fork', [['forked', () => forked], ['fork-carries', () => (getState().sessions[getState().active]?.carried?.length ?? 0) === 1 && present('.msg.person') && !present('.msg.person .acts :is([aria-haspopup], [data-act="fork"])')]]);

    // Each area's own part.
    for (const name of its ?? areas) await through(name);

    // A new tab, from its button.
    document.querySelector<HTMLButtonElement>('.tab-add')?.click();
    await pause(600);
    await step('new-tab', [['new-tab', () => present('.tab.on')]]);

    setPrefs({ theme: 'light' });
    await pause(800);
    await step('light', [['light-theme', () => !matchMedia('(prefers-color-scheme: dark)').matches]]);
    setPrefs({ theme: 'dark' });
  } catch (error) {
    failed('error', error instanceof Error ? (error.stack ?? error.message) : String(error));
  }
  await bridge.selftestDone({ at: new Date().toISOString(), steps, titles });
}
