/**
 * The input: one card over the page. On top the words (from 52 px tall); below, one row of 44: on the
 * left adding a file and the permission; on the right how full the context is, the model with how hard it thinks, and
 * one button — send; stop while it works and nothing is typed (Escape twice does the same); send again once something
 * is, beside a quiet stop. The choices are plain words, not pills; opened, a choice shows its control (the models and
 * the level together; a segmented choice for the permission) and its word is only lit, never inverted.
 *
 * Over it: the list of the task, the side question's card (3.9), words waiting for after the turn. In it: what waits for
 * the person (3.3, 3.4, 3.8), and the words with all that goes with them (`input.tsx`).
 */

import { GOING, Leaving } from './leaving.ts';
import { PlanLine } from './settings/plan.tsx';
import type { SettingsView } from '@sccode/session/protocol';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { AlongsideLine } from './alongsideline.tsx';
import { CopyLine } from './copies.tsx';
import { AnswerCard } from './answercard.tsx';
import { cameUp, cardsOf, type Card } from './answering.ts';
import { isPicked, KeyCard, useFolded, useLookedAt } from './approve.tsx';
import { countOf, type Row, placed } from './approving.ts';
import { AsideCard } from './aside.tsx';
import { DropVeil, givenOf, letGo, pendingOf } from './attach.tsx';
import { byPressing } from './benchrows.ts';
import { forSession } from './commands.ts';
import { Depth, Roll } from './depth.tsx';
import { onFunction } from './finding.ts';
import { fresh } from './fresh.ts';
import { GIVES_MS, goes } from './giving.ts';
import { GOAL_WIDE, GoalPill, GoalPop } from './goalpop.tsx';
import { handed } from './handed.ts';
import { phrase, sentences, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { AddKey, InputWords, useInput, usePlace, useSendKeys } from './input.tsx';
import { partsOf, useInputRoom } from './inputroom.ts';
import { enterMeans, giveBack } from './inputs.ts';
import { metersOf, tokens } from './meters.ts';
import { MODES, TIERS } from './modes.ts';
import { DEPTHS, FIXED, LEVEL_NAMES, LEVEL_NOTES, levelsFor } from './levels.ts';
import { OUT, reducedMotion } from './motion.ts';
import { NewFoot, NewHead } from './newpage.tsx';
import { PageCard } from './pagecard.tsx';
import { Queue } from './queue.tsx';
import { ServerCard } from './servercard.tsx';
import { ServerPill } from './serversbox.tsx';
import { lacksKey } from './settings/models.tsx';
import { aboutModel, isLocal, modelTitle, titleIn, whereOf } from './settings/whose.ts';
import { openConnect, openSettings } from './settings/nav.ts';
import { useSwaps } from './settling.ts';
import { TodoStrip } from './todo.tsx';
import { modeShort, useShutIn } from './shutin.ts';
import { actions, BENCH, getState, modelIn, questionsIn, stays, useStore, type Pick, type Question } from './store.ts';
import { SessionRules } from './sessionrules.tsx';

// The words in these tables are keys: each is translated where it is shown (`t()`), in the language of the moment.
const TITLES: Readonly<Record<Pick, string>> = { model: phrase('模型'), thinking: phrase('思考强度'), mode: phrase('权限') };

const NO_QUESTIONS: readonly Question[] = [];

/** How far each session's row of cards is. */
const rows = new Map<string, Row>();

/** The card the input shows now, open: what a key pressed anywhere in the window answers (`app.tsx`). */
let shown: Card | undefined;
export const cardShown = (): Card | undefined => shown;
/** No to the key on that card, as its button says it. */
let refusing: (() => void) | undefined;
export const refuseShown = (): void => refusing?.();

/** How long the input takes from the middle of the page to its foot. */
const GOES_DOWN_MS = 400;

/** From so many tokens on, reading a conversation again is worth a word. */
const WORTH_SAYING = 2048;

/** What a change of the model, or of how hard it thinks, comes to in this session: how much is read again, where its service tells what its cache gave. */
function Again({ id, model }: { readonly id: string; readonly model: SettingsView['models'][string] | undefined }) {
  const session = useStore((state) => state.sessions[id]);
  if (session === undefined) return null;
  const { context, hit } = metersOf(session.lines, session.window);
  if (hit === undefined || context.used < WORTH_SAYING) return null;
  const n = tokens(context.used);
  return (
    <p className="pop-note" data-note="again">
      {levelsFor(model, undefined).fixed !== undefined
        ? t('换模型会重新读取已有的 {n} token。', { n })
        : model?.keeps === true
          ? t('换模型会重新读取已有的 {n} token；改思考强度不会。', { n })
          : t('换模型会重新读取已有的 {n} token；改思考强度也可能会。', { n })}
    </p>
  );
}

export function Composer() {
  const sendKeys = useSendKeys();
  const active = useStore((state) => state.active);
  const shutIn = useShutIn();
  // The session's choices and whether it works; not its words, so streaming does not draw the input again.
  const sessionModel = useStore((state) => (state.active === BENCH ? undefined : state.sessions[state.active]?.model));
  const sessionThinking = useStore((state) => (state.active === BENCH ? undefined : state.sessions[state.active]?.thinking));
  const sessionMode = useStore((state) => (state.active === BENCH ? undefined : state.sessions[state.active]?.mode));
  const sessionRunning = useStore((state) => (state.active === BENCH ? false : state.sessions[state.active]?.running === true));
  const session = sessionModel === undefined || sessionMode === undefined ? undefined : { model: sessionModel, thinking: sessionThinking, mode: sessionMode, running: sessionRunning };
  const settings = useStore((state) => state.settings);
  const defaults = useStore((state) => state.defaults);
  /** The model in use; taken away or never chosen (`gone`), the next words open the choice. */
  const model = useStore((state) => modelIn(state, state.active).name);
  const gone = useStore((state) => modelIn(state, state.active).gone);
  const pop = useStore((state) => state.pop);
  const questions = useStore((state) => state.questions);
  /** This is a member's session: what it may do and which model it uses are its lead's to choose. */
  const member = useStore((state) => (state.active === BENCH ? undefined : state.sessions[state.active]?.member));
  // What waits for the person in this session.
  const keys = useMemo(() => (active === BENCH ? NO_QUESTIONS : questionsIn({ questions, sessions: getState().sessions }, active).sort(byPressing)), [questions, active, member]);
  const cards = useMemo(() => cardsOf(keys), [keys]);
  const waiting = useLookedAt(cards);
  const all = countOf(rows.get(active), cards.map((one) => one.id));
  rows.set(active, all);
  const row = waiting === undefined ? all : placed(all, cards.map((one) => one.id), waiting.id);
  /** The card in the input; folded, it is a line, and the words are for the agent again. */
  const folded = useFolded(waiting?.id);
  const running = session?.running ?? false;
  const now = useInput({ ...usePlace(active), waiting, cards, folded });
  const { card, key, input, ready, commanding, chip, goal, something, onCard, writing, add, send, hands, choose } = now;
  useLayoutEffect(() => {
    shown = card;
    return () => void (shown = undefined);
  }, [card]);
  // From when a press may answer each: those that wait, as they come, and the one in hand from when it is open.
  useLayoutEffect(() => cameUp(keys), [keys]);
  useLayoutEffect(() => {
    if (card !== undefined && !isPicked(card)) cameUp(card.questions, true);
  }, [card?.id]);
  /** Which answer of the card Enter is (`enterMeans`): none where it runs a command, picks from a list or sends to the agent. */
  const means = key === undefined || commanding || now.menu !== undefined || now.naming.open ? 'send' : enterMeans({ waiting: { kind: 'key', rule: key.rule !== undefined, danger: now.danger }, something, command: false, aside: chip?.kind === 'aside' || goal !== undefined });
  /** What is written goes back with a no: it says why. Words for something else stay where they are. */
  const withWhy = now.typed && chip === undefined && goal === undefined && !commanding;
  const refuse = (): void => void (key !== undefined && actions.answer(key.question, false, undefined, withWhy ? input.current?.value.trim() : undefined) && withWhy && now.write(''));
  useLayoutEffect(() => {
    refusing = key === undefined ? undefined : refuse;
    return () => void (refusing = undefined);
  });
  const capsule = useRef<HTMLDivElement>(null);
  const picks = useRef<Partial<Record<Pick | 'goal', HTMLButtonElement | null>>>({});
  // What another part of the window handed over to go with the next words (`handed.ts`).
  const given = handed.use((now) => now.items);
  useEffect(() => {
    if (given.length === 0) return;
    handed.set({ items: [] });
    for (const item of given) {
      const one = givenOf(item);
      add([one], item.to);
      giveBack(item.to ?? active, { text: '' }, { files: [one.key] });
    }
  }, [given]);

  /** Let go over the window: into the input; over the workbench, which has none, into a new session's. */
  const takeFiles = async (files: readonly File[]): Promise<void> => {
    const more = await pendingOf(files);
    if (active !== BENCH) return add(more);
    const id = await actions.newSession();
    if (id === undefined) letGo(more);
    else add(more, id);
  };
  /** A folder over the workbench is a project to work in; elsewhere the words name it. */
  const takeFolder = async (path: string): Promise<void> => {
    if (active !== BENCH) return now.nameFolder(path);
    const project = await actions.addProject(path);
    if (project !== undefined) await actions.newSession(project);
  };
  // Chosen in the search over everything: done here as from the menu.
  const choosing = useRef(choose);
  choosing.current = choose;
  useEffect(
    () =>
      onFunction((item, words) => {
        // On the workbench there is no input: what is written or run goes to a new session.
        if (getState().active !== BENCH || !forSession(item)) return choosing.current(item, words, false);
        void actions.newSession().then((id) => id !== undefined && choosing.current(item, words, false));
      }),
    [],
  );

  const mode = session?.mode ?? defaults.mode;
  /** The level chosen here; undefined: the model's settings decide. */
  const thinking = session === undefined ? defaults.thinking : session.thinking;
  const levels = levelsFor(settings?.models[model], thinking);
  /** The level in words, as its key says it. */
  const level = levels.now === undefined ? t('默认|thinking') : t(LEVEL_NAMES[levels.now]);
  const titled = modelTitle(model, settings?.models);
  /** The model by its name, in the parts that give way apart where there is little room (`inputroom.ts`). */
  const called = partsOf(gone && model === '' ? t('未选择模型') : model === '' ? t('模型') : titled, Object.keys(settings?.models ?? {}).map((name) => modelTitle(name, settings?.models)));
  const [bar, setBar] = useState<HTMLElement | null>(null);
  useInputRoom(bar, [t(MODES[mode].name), called.head, called.tail, called.whose, called.spare, gone, levels.fixed, level, running && something].join('\n'));
  /** What the key of the model says when it is pointed at or read out: all of it, whatever its row has room for. */
  const modelSaid = gone ? (model === '' ? t('未选择模型') : t('{model} 已移除', { model })) : t('模型：{model}；思考强度：{level}', { model: titled, level: levels.fixed !== undefined ? t(FIXED[levels.fixed].name) : levels.now === undefined ? t('由模型服务决定') : t(LEVEL_NAMES[levels.now]) });
  const scope = gone && pop === 'model' ? (model === '' ? t('未选择') : t('{model} 已移除', { model })) : pop === 'mode' ? t('立即生效') : t('下一步起生效');

  /**
   * The keys at the input's end: to send, and to stop. Over a card they stand beside the words: the filled one there is
   * the card's, so stopping is the quiet key, and sending comes with something to send.
   */
  const sending = (
    <>
      {running && (something || key !== undefined) ? (
        <button type="button" className="round ghost-stop" aria-label={t('停止')} title={key === undefined ? t('停止当前一轮（连按两次 Esc）') : t('停止当前一轮')} onClick={() => actions.stop()}>
          <Icon name="stop" />
        </button>
      ) : null}
      {key !== undefined && !something ? null : (
        <button
          type="button"
          className={running && !something ? 'round stop' : 'round go'}
          disabled={!ready || (!running && !something) || now.noGoalYet}

          aria-label={commanding ? t('运行') : goal !== undefined ? (goal.stood === undefined ? t('开始') : t('保存')) : !running ? t('发送') : !something ? t('停止') : chip?.kind === 'aside' ? t('单独问') : t('补充')}
          title={commanding ? t('运行（{keys}）', { keys: sendKeys.enter }) : goal !== undefined ? t(goal.stood === undefined ? phrase('开始（{keys}）') : phrase('保存（{keys}）'), { keys: sendKeys.enter }) : !running ? t('发送（{keys}）', { keys: sendKeys.enter }) : !something ? t('停止当前一轮（连按两次 Esc）') : chip?.kind === 'aside' ? t('单独问（{keys}）', { keys: sendKeys.enter }) : t('补充说明（{enter}），本轮结束后发送（{keys}）', sendKeys)}
          onClick={() => (running && !something ? actions.stop() : send())}
        >
          <Icon name={running && !something ? 'stop' : 'send'} />
        </button>
      )}
    </>
  );

  /** What the empty input says when words to the agent are all it takes. */
  const says = key !== undefined ? t('补充说明 · [{enter}] 发送 · 拒绝时作为理由附上', sendKeys) : running ? t('[{enter}] 补充说明 · [{keys}] 本轮结束后发送 · 两次 [Esc] 停止', sendKeys) : t('输入任务，[/] 功能，[@] 文件');

  // A menu grows out of its pill: the permission's stands at the input's left edge, the model's at its right,
  // the goal's over the pill.
  const trigger = pop === undefined ? undefined : picks.current[pop];
  const wide = capsule.current?.offsetWidth ?? 0;
  const [popWide, room] = pop === 'model' ? [Math.min(340, wide), wide - 340] : [360, wide - GOAL_WIDE];
  const left = pop === 'mode' || trigger === undefined || trigger === null ? 0 : pop === 'model' ? Math.max(0, wide - popWide) : Math.max(0, Math.min(trigger.offsetLeft - 6, room));
  const from = trigger === undefined || trigger === null ? 24 : trigger.offsetLeft + trigger.offsetWidth / 2 - left;
  /** Up and down move along a menu's rows. */
  const alongRows = (event: React.KeyboardEvent<HTMLElement>): void => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.menu-row')];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (step === 0 || at < 0) return;
    event.preventDefault();
    rows[(at + step + rows.length) % rows.length]?.focus();
  };

  // Opened, the control in it has the keys; closed, the words have them again.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (pop !== undefined) capsule.current?.querySelector<HTMLElement>(`.pop:not([data-parting]) ${pop === 'model' && gone ? '.menu-row' : ':is([aria-checked="true"], [role="slider"])'}`)?.focus();
    else if (wasOpen.current) input.current?.focus();
    wasOpen.current = pop !== undefined;
  }, [pop]);

  const [modeNow, modelNow] = [useRef<HTMLSpanElement>(null), useRef<HTMLSpanElement>(null)];
  /** Whose these are; while its own are not known yet, no one's. */
  const whose = session === undefined ? '' : active;
  useSwaps(modeNow, mode, whose);
  useSwaps(modelNow, model, whose);

  /** Nothing was said here yet: it stands in the middle of the page, and goes down with the first words (`fresh.ts`). */
  const middle = fresh.use((now) => now.session === active);
  const goesFrom = fresh.use((now) => (now.begun?.session === active ? now.begun.top : undefined));
  const dock = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (goesFrom === undefined) return;
    const down = (capsule.current?.getBoundingClientRect().top ?? goesFrom) - goesFrom;
    const over = (): void => void (fresh.get().begun?.session === active && fresh.set({ begun: undefined }));
    if (dock.current === null || down === 0 || reducedMotion()) return over();
    const goes = dock.current.animate([{ transform: `translateY(${String(-down)}px)` }, { transform: 'none' }], { duration: GOES_DOWN_MS, easing: OUT });
    goes.onfinish = over;
    // Left on its way, it is at the foot when one is back.
    return () => (goes.cancel(), over());
  }, [goesFrom, active]);

  // What waits for the person comes up out of the foot of the page with the input under it, and the input goes back down as
  // it is answered: the edge at the top stands where it was seen last, and goes from there (the conversation with it, `gliding.ts`).
  const tall = useRef(0);
  useLayoutEffect(() => {
    const its = capsule.current;
    if (its === null) return;
    const watching = new ResizeObserver(() => void (tall.current = its.offsetHeight));
    watching.observe(its);
    return () => watching.disconnect();
  }, []);
  const stood = useRef({ active, id: waiting?.id });
  useLayoutEffect(() => {
    const was = stood.current;
    stood.current = { active, id: waiting?.id };
    if (was.active !== active || was.id === waiting?.id || tall.current === 0 || dock.current === null || capsule.current === null || reducedMotion()) return;
    goes(dock.current, [0, capsule.current.offsetHeight - tall.current]);
    // What is in it now comes into sight on the way: the card's words and the input's are never read through each other.
    for (const one of capsule.current.children) if (!one.hasAttribute(GOING)) one.animate([{ opacity: 0 }, { opacity: 1 }], { duration: GIVES_MS, easing: 'linear' });
  }, [active, waiting?.id]);

  return (
    <footer className={middle ? 'composer unsaid' : 'composer'}>
      <div className={goesFrom === undefined ? 'dock' : 'dock begun'} ref={dock}>
      {middle || goesFrom !== undefined ? <NewHead key={`head-${active}`} id={active} /> : null}
      {active === BENCH ? null : <CopyLine key={`copy-${active}`} session={active} />}
      {active === BENCH ? null : (
        <div className="over-row">
          <TodoStrip key={active} id={active} />
          <AlongsideLine session={active} />
        </div>
      )}
      {active === BENCH ? null : <AsideCard key={`aside-${active}`} session={active} />}
      {active === BENCH ? null : <Queue key={`queue-${active}`} session={active} />}
      <div
        className={waiting === undefined ? 'capsule' : waiting.kind === 'answer' ? 'capsule wait answer' : now.danger ? 'capsule wait danger' : 'capsule wait'}
        ref={capsule}
        data-keys={now.byKeys ? '' : undefined}
      >
        <DropVeil off={!ready} bench={active === BENCH} onFiles={(files) => void takeFiles(files)} onFolder={(path) => void takeFolder(path)} />
        {waiting === undefined ? null : waiting.kind === 'key' ? <KeyCard card={waiting} cards={cards} waiting={keys} row={row} enter={means === 'approve'} something={something} withWhy={withWhy} refuse={refuse} /> : waiting.kind === 'page' ? <PageCard key={waiting.id} card={waiting} cards={cards} row={row} writing={writing} /> : waiting.kind === 'server' ? <ServerCard key={waiting.id} card={waiting} cards={cards} row={row} beside={!onCard} /> : <AnswerCard key={waiting.id} card={waiting} cards={cards} row={row} beside={!onCard} />}
        <InputWords now={now} says={says} blind={settings?.models[model]?.sees === false} {...(key === undefined || (!running && !something) ? {} : { keys: sending })} />
        {key !== undefined || onCard ? null : (
        // Its model and permission are not known before its record is read: the keys wait for them, with nothing on them that may be wrong.
        <div className={active !== BENCH && session === undefined ? 'controls unread-yet' : 'controls'} ref={setBar}>
          <AddKey now={now} />
          {member !== undefined ? null : (
          <button
            ref={(element) => {
              picks.current.mode = element;
            }}
            type="button"
            className={mode === 'trust' ? 'pick mode risky' : 'pick mode'}
            aria-haspopup="dialog"
            aria-expanded={pop === 'mode'}
            title={t('权限：{mode}', { mode: t(MODES[mode].name) })}
            aria-label={t('权限：{mode}', { mode: t(MODES[mode].name) })}
            disabled={!ready}
            onClick={() => actions.setPop(pop === 'mode' ? undefined : 'mode')}
          >
            <Icon name={MODES[mode].icon} />
            <span className="dim">{t('权限')}</span>
            <span className="now" ref={modeNow}>{t(MODES[mode].name)}</span>
            <Icon name="down" className="chev" />
          </button>
          )}
          {active === BENCH || member !== undefined ? null : <ServerPill session={active} row={bar} />}
          {member === undefined ? null : <span className="follows">{t('权限和模型与主会话相同')}</span>}
          {active === BENCH || member !== undefined ? null : (
            <GoalPill
              id={active}
              open={pop === 'goal'}
              row={bar}
              pickRef={(element) => {
                picks.current.goal = element;
              }}
              onOpen={() => actions.setPop('goal')}
            />
          )}
          <span className="spacer" />
          {member !== undefined ? null : (
          <button
            ref={(element) => {
              picks.current.model = element;
            }}
            type="button"
            className="pick model"
            aria-haspopup="dialog"
            aria-expanded={pop === 'model'}
            title={[modelSaid, ...(settings?.models[model] === undefined ? [] : [aboutModel(model, settings.models[model]).join(' · ')])].join('\n')}
            aria-label={modelSaid}
            disabled={!ready}
            onClick={() => actions.setPop(pop === 'model' ? undefined : 'model')}
          >
            <span className="name" ref={modelNow}>
              {called.head === '' ? null : <span className="head">{called.head}</span>}
              <span className="tail">{called.tail}</span>
              {called.whose === '' ? null : <span className={called.spare ? 'whose spare' : 'whose'}>{called.whose}</span>}
            </span>
            {!gone || model === '' ? null : (
              <>
                <span className="sep">·</span>
                <span>{t('已移除')}</span>
              </>
            )}
            {gone || levels.fixed === 'none' || levels.fixed === 'refused' ? null : (
              <>
                <span className="sep">·</span>
                <span className="dim">{t('思考')}</span>
                <Roll at={levels.now === undefined ? -1 : DEPTHS.indexOf(levels.now)} word={level} />
              </>
            )}
            <Icon name="down" className="chev" />
          </button>
          )}
          {sending}
        </div>
        )}
        {pop === 'goal' && active !== BENCH ? (
          <Leaving seen={stays()} className="pop goal" role="dialog" aria-label={t('目标')} style={{ '--left': `${String(left)}px`, '--from': `${String(Math.round(from))}px` } as CSSProperties}>
            <GoalPop id={active} onEdit={() => (actions.setPop(undefined), hands.goal(''))} />
          </Leaving>
        ) : pop === undefined || pop === 'goal' ? null : (
          <Leaving key={pop} seen={stays()} className={`pop ${pop}`} role="dialog" aria-label={t(TITLES[pop])} onKeyDown={alongRows} style={{ left, '--from': `${String(Math.round(from))}px` } as CSSProperties}>
            <div className="pop-head">
              <span>{t(TITLES[pop])}</span>
              <small>{scope}</small>
            </div>
            {pop === 'model' ? (
              <>
                <PlanLine />
                <div role="menu" aria-label={t('模型')} className="menu-list">
                  {Object.entries(settings?.models ?? {}).map(([name, entry]) => {
                    const missing = lacksKey(entry);
                    const title = partsOf(titleIn(name, entry, settings?.models), []);
                    const about = missing ? [whereOf(entry), t('未设置密钥')] : aboutModel(name, entry, settings?.default);
                    return (
                      <button key={name} type="button" className={missing ? 'menu-row on-line off' : 'menu-row on-line'} role="menuitemradio" aria-checked={name === model} title={missing ? t('打开模型设置') : [titleIn(name, entry, settings?.models), about.join(' · ')].join('\n')} onClick={() => (missing ? (actions.setPop(undefined), openSettings('models')) : void actions.choose('model', name))}>
                        <Icon name={isLocal(entry.baseUrl) ? 'monitor' : 'chip'} />
                        <span className="t">
                          <span className="model-name">
                            {title.head === '' ? null : <span>{title.head}</span>}
                            <b>{title.tail}</b>
                          </span>
                          <small className="where-from">{about.join(' · ')}</small>
                        </span>
                        {name === model ? <Icon name="check" /> : null}
                      </button>
                    );
                  })}
                </div>
                {active === BENCH ? null : <Again id={active} model={settings?.models[model]} />}
                <div className="pop-sep" />
                <div className="pop-row">
                  <span>{t('思考强度')}</span>
                  {levels.fixed !== undefined ? (
                    <span className="pop-follow">{t(FIXED[levels.fixed].name)}</span>
                  ) : (
                    <button type="button" className="depth-follow" aria-pressed={thinking === undefined} onClick={() => void actions.choose('thinking', thinking === undefined ? (levels.now ?? 'medium') : null)}>
                      {thinking === undefined ? <Icon name="check" /> : null}
                      {t('跟随模型设置')}
                    </button>
                  )}
                </div>
                <Depth label={t('思考强度')} stops={levels.offered.map((one) => t(LEVEL_NAMES[one]))} value={levels.now === undefined || levels.fixed !== undefined ? undefined : levels.offered.indexOf(levels.now)} none={levels.offered[0] === 'off'} onChange={(at) => void actions.choose('thinking', levels.offered[at]!)} />
                <p className="pop-note">
                  {levels.fixed !== undefined
                    ? t(FIXED[levels.fixed].note)
                    : levels.now === undefined
                      ? t('没有此模型的资料，思考强度由模型服务决定。')
                      : levels.instead !== undefined
                        ? t('此模型没有「{asked}」，使用最接近的「{level}」。', { asked: t(LEVEL_NAMES[levels.instead]), level: t(LEVEL_NAMES[levels.now]) })
                        : t(LEVEL_NOTES[levels.now])}
                </p>
                <div className="pop-sep" />
                <button type="button" className="menu-row on-line" onClick={() => (actions.setPop(undefined), openConnect())}>
                  <Icon name="plus" />
                  <span className="t">
                    <span>{t('添加其他模型…')}</span>
                  </span>
                </button>
              </>
            ) : (
              <>
                <div role="menu" aria-label={t('权限')} className="menu-list">
                  {TIERS.map((value) => (
                    <button key={value} type="button" className="menu-row on-line" role="menuitemradio" aria-checked={value === mode} onClick={() => (void actions.choose('mode', value), actions.setPop(undefined))}>
                      <Icon name={MODES[value].icon} />
                      <span className="t">
                        <span>{t(MODES[value].name)}</span>
                        <small>{modeShort(value, shutIn)}</small>
                      </span>
                      {value === mode ? <Icon name="check" /> : null}
                    </button>
                  ))}
                </div>
                {session === undefined ? null : <SessionRules key={active} session={active} />}
                <div className="pop-sep" />
                <p className="pop-note">
                  {sentences(!shutIn && t('命令可写入本机任何位置。'), t('已保存的规则在[设置 › 权限]中管理。'))
                    .split(/\[(.+?)\]/)
                    .map((part, at) =>
                      at % 2 === 0 ? (
                        part
                      ) : (
                        <button key={at} type="button" className="link" onClick={() => (actions.setPop(undefined), openSettings('permissions'))}>
                          {part}
                        </button>
                      ),
                    )}
                </p>
              </>
            )}
          </Leaving>
        )}
      </div>
      {middle || goesFrom !== undefined ? <NewFoot key={`foot-${active}`} id={active} /> : null}
      </div>
    </footer>
  );
}
