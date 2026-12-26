/**
 * The input: one card over the page. On top the words (from 52 px tall); below, one row of 44: on the
 * left adding a file and the permission; on the right how full the context is, the model with how hard it thinks, and
 * one button — send; stop while it works and nothing is typed (Escape twice does the same); send again once something
 * is, beside a quiet stop. The choices are plain words, not pills; opened, a choice shows its control (the models and
 * the level together; a segmented choice for the permission) and its word is only lit, never inverted.
 *
 * Over it: the list of the task, the side question's card (3.9), words waiting for after the turn. In it: what waits for
 * the person (3.3, 3.4, 3.8), quotes, files and long pastes, the words. What is typed is kept for each session
 * (`inputs.ts`); a slash at the start is a command (3.6, `slash.ts`, `commands.ts`).
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import type { Attachment } from '@sccode/session/protocol';

import { AlongsideLine } from './alongsideline.tsx';
import { CopyLine } from './copies.tsx';
import { AnswerCard } from './answercard.tsx';
import { cameUp, cardsOf, type Card } from './answering.ts';
import { COMMAND_ENTER, COMMAND_SHIFT_ENTER, isPicked, KeyCard, lookAlong, useFolded, useLookedAt } from './approve.tsx';
import { countOf, type Row, placed } from './approving.ts';
import { AsideCard } from './aside.tsx';
import { asides, useTalk } from './asides.ts';
import { broughtBy, chosenOf, DropVeil, givenOf, goingOf, isOfWords, letGo, pendingOf, Rail, type Pending } from './attach.tsx';
import { byPressing } from './benchrows.ts';
import { bridge } from './bridge.ts';
import { forSession, listsNow, runCommand, type Input } from './commands.ts';
import { Depth, Roll } from './depth.tsx';
import { addComments } from './comments.ts';
import { showEnd } from './conversation.tsx';
import { onFunction } from './finding.ts';
import { FnMenu } from './fnmenu.tsx';
import { budgetOf, draftFrom, NEW_GOAL, over, putBack, type GoalDraft } from './goaldraft.ts';
import { goalAuto, GoalLine } from './goalline.tsx';
import { GOAL_WIDE, GoalPill, GoalPop } from './goalpop.tsx';
import { goalNow } from './goalview.ts';
import { handed } from './handed.ts';
import { phrase, sentences, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { partsOf, useInputRoom } from './inputroom.ts';
import { cameIsShown, draftOf, earlier, enterMeans, giveBack, isLong, keepDraft, leaveGoal, noteSaid, pasteNames, pressOf, saidIn, setDraft, tookFrom, useCame, useDraft, withQuotes, type Draft, type Paste, type Quote } from './inputs.ts';
import { named } from './mention.ts';
import { MentionList, MentionMarks, useMentions } from './mentions.tsx';
import { MODES, TIERS } from './modes.ts';
import { DEPTHS, FIXED, LEVEL_NAMES, LEVEL_NOTES, levelsFor } from './levels.ts';
import { CommentsChip } from './notes.tsx';
import { typedOwn } from './ownrun.ts';
import { PageCard } from './pagecard.tsx';
import { getPrefs, usePref } from './prefs.ts';
import { Queue } from './queue.tsx';
import { sayLater } from './queued.ts';
import { PasteChip, QuoteIn, TextView } from './quote.tsx';
import { commentsOf, setComments, useComments } from './review.ts';
import { lacksKey } from './settings/models.tsx';
import { aboutModel, isLocal } from './settings/whose.ts';
import { openConnect, openSettings } from './settings/nav.ts';
import { TodoStrip } from './todo.tsx';
import { chipWords, commandNamed, commandsOf, completed, menuFor, plusOf, typedCommand, type Chip, type Fn, type Menu, type Skill } from './slash.ts';
import { modeShort, useShutIn } from './shutin.ts';
import { actions, BENCH, getState, modelIn, questionsIn, useStore, type Line, type Mode, type Pick, type Question } from './store.ts';
import { SessionRules } from './sessionrules.tsx';
import { takePage } from './shownpages.tsx';
import { runOwn } from './work.ts';

// The words in these tables are keys: each is translated where it is shown (`t()`), in the language of the moment.
const TITLES: Readonly<Record<Pick, string>> = { model: phrase('模型'), thinking: phrase('思考强度'), mode: phrase('权限') };

/** The last thing done in the window was a step with Tab: what it reached shows that it has the keys. */
let stepped = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (event) => (stepped = event.key === 'Tab'), true);
  window.addEventListener('pointerdown', () => (stepped = false), true);
}

/** From this many lines on, the words can be opened over the window. */
const TALL_LINES = 4;

const NO_LINES: readonly Line[] = [];
const NO_QUESTIONS: readonly Question[] = [];

const NO_QUOTES: readonly Quote[] = [];
const NO_PASTES: readonly Paste[] = [];

/** Pictures and files waiting in the tabs not in front: they live as long as the window. */
const besides = new Map<string, readonly Pending[]>();
/** How far each session's row of cards is. */
const rows = new Map<string, Row>();

/** The skills by project (a project may have its own), asked for when a menu opens. */
const skillsKnown = new Map<string, readonly Skill[]>();
async function skillsNow(project: string): Promise<readonly Skill[]> {
  const answer = await actions.ask({ kind: 'memory', ...(project === '' ? {} : { project }) });
  if ('memory' in answer) skillsKnown.set(project, answer.memory.skills);
  return skillsKnown.get(project) ?? [];
}

/** What the person said in a session, oldest first, as they typed it. */
const saidBefore = (lines: readonly Line[]): string[] => lines.flatMap((line) => (line.kind === 'command' ? [`!${line.command}`] : line.kind === 'said' && line.who === 'person' ? [line.text ?? (line.parts ?? []).flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join('\n')] : []));

/** The empty input's words with their keys drawn as keys; the input itself says the same to a screen reader. */
function Hint({ text }: { readonly text: string }) {
  return (
    <div className="hint" aria-hidden="true">
      {text.split(/\[(.+?)\]/).map((part, at) => (at % 2 === 1 ? <kbd key={at}>{part}</kbd> : part))}
    </div>
  );
}

/** The card the input shows now, open: what a key pressed anywhere in the window answers (`app.tsx`). */
let shown: Card | undefined;
export const cardShown = (): Card | undefined => shown;

/** `slash`: by what is typed; `all`: everything a slash alone lists, over words that stay. */
type Open = { readonly from: 'slash' | 'all' | 'plus' | 'skills'; readonly at: number };

export function Composer() {
  const sendKeys = usePref('send') === 'enter' ? { enter: 'Enter', keys: COMMAND_ENTER } : { enter: COMMAND_ENTER, keys: COMMAND_SHIFT_ENTER };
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
  const card = folded ? undefined : waiting;
  /** The key asked for, when the card is for that: the words here are why not. Questions have fields of their own. */
  const key = card?.kind === 'key' ? card.questions[0] : undefined;
  /** The page that asks for the person. */
  const page = card?.kind === 'page' ? card.questions[0] : undefined;
  useLayoutEffect(() => {
    shown = card;
    return () => void (shown = undefined);
  }, [card]);
  // From when a press may answer each: those that wait, as they come, and the one in hand from when it is open.
  useLayoutEffect(() => cameUp(keys), [keys]);
  useLayoutEffect(() => {
    if (card !== undefined && !isPicked(card)) cameUp(card.questions, true);
  }, [card?.id]);
  const danger = (waiting?.questions[0].dangers ?? []).length > 0;
  const input = useRef<HTMLTextAreaElement>(null);
  /** Whether there are words, and whether they are a command: looked at whenever they change. */
  const look = (text: string): void => {
    setTyped(text.trim() !== '');
    setCommanding(ownIn(text) !== undefined || (/^[!\uff01]$/.test(text) && ownIn(`${text}x`) !== undefined));
  };
  const capsule = useRef<HTMLDivElement>(null);
  const picks = useRef<Partial<Record<Pick | 'goal', HTMLButtonElement | null>>>({});
  const [typed, setTyped] = useState(false);
  /** What is typed is a command of the person's own (`ownrun.ts`), or its sign alone. */
  const [commanding, setCommanding] = useState(false);
  const [pending, setPending] = useState<readonly Pending[]>([]);
  const held = useRef(pending);
  held.current = pending;
  /** The session whose files `held` are: the one in front, once its draft is in the input. */
  const holds = useRef(active);
  const filesOf = (id: string): readonly Pending[] => (id === holds.current ? held.current : (besides.get(id) ?? []));
  /** Files read for a session go with that one, though another may be in front by then. */
  const put = (more: readonly Pending[], to: string): void => {
    const had = filesOf(to);
    const all = [...had, ...more.filter((item) => !had.some((one) => one.key === item.key))];
    if (to !== holds.current) return void besides.set(to, all);
    held.current = all;
    setPending(all);
  };
  const add = (more: readonly Pending[], to = active): void => {
    put(more, to);
    if (to === holds.current) input.current?.focus();
  };
  const remove = (key: string): void =>
    setPending((now) => {
      const gone = now.find((item) => item.key === key);
      if (gone !== undefined) letGo([gone]);
      return now.filter((item) => item.key !== key);
    });
  // What goes with the words, kept in the session's draft: a mark, quotes, long pastes.
  const chip = useDraft(active, (kept) => kept.chip);
  const quotes = useDraft(active, (kept) => kept.quotes) ?? NO_QUOTES;
  const pastes = useDraft(active, (kept) => kept.pastes) ?? NO_PASTES;
  const setChip = (next: Chip | undefined): void => keepDraft(active, { chip: next });
  /** A goal being written here: its words are the input's, its budget the line under them (`goalline.tsx`). */
  const goal = chip?.goal;
  const noGoalYet = goal !== undefined && (!(typed || quotes.length > 0 || pastes.length > 0) || budgetOf(goal).why !== undefined);
  /** The files that go with what is written now: not those set aside while a goal is changed. */
  const files = goal?.stood === undefined ? pending : pending.filter((one) => !goal.stood!.files.includes(one.key));
  /** A goal being changed is left, saved or not: what stood in the input before its words stands there again. */
  const leave = (): void => {
    if (goal?.stood === undefined) return;
    leaveGoal(active, project);
    show();
  };
  /** Puts a goal to be changed (`written`) over what stands in the input of a session. */
  const putOver = (written: Draft, to = active): void => {
    const box = getState().active === to ? input.current : null;
    setDraft(to, over({ ...draftOf(to), at: box === null ? undefined : [box.selectionStart, box.selectionEnd] }, filesOf(to).map((one) => one.key), written));
  };
  /** The mark taken away; of a goal that was to be changed, its words too. */
  const dropChip = (): void => {
    if (goal?.stood === undefined) setChip(undefined);
    else leave();
    input.current?.focus();
  };
  /** The command in what is typed: not after a mark, nor to a member, whose project is its lead's to work in. */
  const ownIn = (text: string): string | undefined => (chip !== undefined || member !== undefined ? undefined : typedOwn(text));
  const talking = useTalk(active)?.open === true;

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

  // The function menu: opened by a slash at the start, or by +.
  const turns = useStore((state) => state.active !== BENCH && (state.sessions[state.active]?.lines.some((line) => line.kind === 'turn-start') ?? false));
  const [menu, setMenu] = useState<Open | undefined>();
  const [value, setValue] = useState('');
  /** The words the menu was closed on with Escape: it stays closed until they change. */
  const closedOn = useRef<string | undefined>(undefined);
  /** Whose skills they are: the session's project; on the workbench none, so only the person's own. */
  const home = useStore((state) => (state.active === BENCH ? '' : (state.sessions[state.active]?.project ?? '')));
  const [skills, setSkills] = useState<readonly Skill[]>([]);
  useEffect(() => setSkills(skillsKnown.get(home) ?? []), [home]);
  const menuOpen = menu !== undefined;
  useEffect(() => {
    if (!menuOpen) return;
    let live = true;
    void skillsNow(home).then((now) => live && setSkills(now));
    return () => {
      live = false;
    };
  }, [menuOpen, home]);
  const running = session?.running ?? false;
  const has = { session: active !== BENCH && member === undefined, turns: turns && member === undefined, open: active !== BENCH, running };
  const lists = (): ReturnType<typeof listsNow> =>
    listsNow({ modes: TIERS.map((one) => ({ value: one, name: MODES[one].name })), goal: ['active', 'paused', 'blocked'].includes(goalNow(getState().sessions[active])?.state ?? '') });
  /** What a text is as a command now; undefined: it is not one. */
  const viewOf = (text: string, known: readonly Skill[] = skills): Menu | undefined => {
    const command = typedCommand(text);
    return command === undefined ? undefined : menuFor(command, commandsOf(known, has), lists());
  };
  const view = useMemo(() => (menu?.from === 'slash' ? viewOf(value) : menu?.from === 'all' ? viewOf('/') : undefined), [menu?.from, value, skills, active, settings, turns, running]);
  const items: readonly Fn[] = menu === undefined ? [] : menu.from === 'slash' || menu.from === 'all' ? (view?.items ?? []) : menu.from === 'plus' ? plusOf(skills.length, has) : commandsOf(skills, has).filter((item) => item.group === 'skills');
  const chosen = menu === undefined ? -1 : Math.min(menu.at, items.length - 1);

  const ready = settings !== undefined && settings.problem === undefined;
  const comments = useComments(active).length;
  /** Comments on changes that go with the next words: none with a goal that is changed. */
  const noted = goal?.stood === undefined ? comments : 0;
  // A card that comes up while the person writes does not take what they wrote for its answer (`enterMeans`).
  const [writing, setWriting] = useState(false);
  const besideWords = pending.length > 0 || quotes.length > 0 || pastes.length > 0 || noted > 0 || (chip !== undefined && chip.kind !== 'aside');
  const something = typed || besideWords;

  /** A question is answered on its card: the input makes room for it, unless there is something in it for the agent. */
  const onCard = card?.kind === 'answer' && !something && chip === undefined && !writing;
  /** The keys to where words are typed now. */
  const toWords = (): void => (onCard ? capsule.current?.querySelector<HTMLElement>('.q-own textarea') : input.current)?.focus();
  // They go along when the card takes the place of the input, and when it gives it back; from elsewhere they are not taken.
  const inCard = useRef(false);
  const cardFor = onCard ? card.id : undefined;
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (at === input.current || (inCard.current && (at === document.body || at?.closest('.q-own') !== null))) toWords();
    inCard.current = cardFor !== undefined;
  }, [cardFor]);

  /** Several lines: the corner offers them over the window. */
  const [tall, setTall] = useState(false);
  const grow = (): void => {
    const box = input.current;
    if (box === null) return;
    box.style.height = 'auto';
    const { scrollHeight } = box;
    // At most eight lines, or two fifths of a low window (`max-height`); more scroll inside the words.
    box.style.height = `${String(Math.min(216, scrollHeight))}px`;
    const look = getComputedStyle(box);
    setTall((scrollHeight - parseFloat(look.paddingTop) - parseFloat(look.paddingBottom)) / parseFloat(look.lineHeight) > TALL_LINES - 0.5);
  };
  // The corner's button takes room from the lines: they are measured again.
  useLayoutEffect(grow, [tall]);
  /** Puts words in the input, as if they had been typed. */
  const write = (text: string): void => {
    if (input.current === null) return;
    input.current.value = text;
    grow();
    look(text);
    keepDraft(active, { text });
    if (text.trim() === '') setWriting(false);
  };

  /** Puts the words of the session's draft in the input, the caret where it was when they were set aside. */
  const show = (): void => {
    const box = input.current;
    if (box === null) return;
    const { text, at } = draftOf(active);
    box.value = text;
    grow();
    look(text);
    if (text.trim() === '') setWriting(false);
    if (at === undefined) return;
    box.setSelectionRange(...at);
    keepDraft(active, { at: undefined });
  };
  // The words of a goal come over what stands there when it is to be changed, and go again, whoever puts them there or takes them away.
  const stood = goal?.stood;
  useLayoutEffect(() => {
    show();
    setRecalled(undefined);
  }, [stood]);

  // Each session has its own draft: the words, what goes with them, the files.
  useEffect(() => {
    if (input.current === null) return;
    show();
    holds.current = active;
    setPending(besides.get(active) ?? besides.get(tookFrom(active) ?? '') ?? []);
    setMenu(undefined);
    setRecalled(undefined);
    // The input is where the hands are: it has the focus whenever a tab comes to the front.
    toWords();
    return () => void besides.set(active, held.current);
  }, [active]);
  // What came from elsewhere is in the session's draft (`intoInput`): the words show it, the caret after them. Beside a goal being changed it is not seen, which is said.
  const came = useCame(active);
  useLayoutEffect(() => {
    const box = input.current;
    if (came === undefined || box === null) return;
    cameIsShown(active);
    if (goal?.stood !== undefined) return actions.say(t('已放入原来的输入内容，结束修改目标后显示'));
    // Just come to the front: it is shown with the session's own words and caret (above).
    if (holds.current !== active) return;
    const { value, selectionStart, selectionEnd } = box;
    show();
    setRecalled(undefined);
    if (!came.stays) box.focus();
    else if (value.trim() !== '') box.setSelectionRange(selectionStart, selectionEnd);
  }, [came]);

  /** The words opened over the window, and where the caret was. */
  const [large, setLarge] = useState<{ readonly text: string; readonly caret: number } | undefined>();
  useEffect(() => setLarge(undefined), [active]);
  /** The input was reached with the keys: it says so with a ring. */
  const [byKeys, setByKeys] = useState(false);

  const asked = waiting?.id;
  useEffect(() => setWriting(asked !== undefined && (input.current?.value.trim() ?? '') !== ''), [asked]);

  // ↑ in an empty input brings back what was said before; Escape puts the empty input back.
  const naming = useMentions({ session: active, project: useStore((state) => (state.active === BENCH ? state.projects[0] : state.sessions[state.active]?.project) ?? ''), input, write, off: menu !== undefined || !ready || commanding });
  const [recalled, setRecalled] = useState<{ readonly texts: readonly string[]; readonly at: number } | undefined>();
  const project = useStore((state) => (state.active === BENCH ? state.projects[0] : state.sessions[state.active]?.project) ?? '');
  const recall = (by: 1 | -1): boolean => {
    const texts = recalled?.texts ?? (by > 0 ? earlier(saidIn(project), active, saidBefore(getState().sessions[active]?.lines ?? NO_LINES)) : []);
    const at = (recalled?.at ?? -1) + by;
    if (at >= texts.length) return recalled !== undefined;
    write(texts[at] ?? '');
    setRecalled(at < 0 ? undefined : { texts, at });
    return true;
  };

  /** Sends words with all that goes with them; `later`: after the turn at work. */
  const sendWords = (words: string, later = false): void => {
    const quoted = withQuotes(quotes, words);
    const names = pasteNames(pastes);
    const pasted = pastes.map((one, n) => ({ name: names[n]!, text: one.text }));
    const beside = naming.beside(words);
    if (chip?.kind === 'aside') {
      // A question takes the texts pasted with it as words; files stay for what is said next.
      const question = [quoted, ...pasted.map((one) => one.text), ...beside.map((one) => `${one.name}: ${one.text}`)].filter((text) => text !== '').join('\n\n');
      if (question === '') return;
      write('');
      keepDraft(active, { quotes: undefined, pastes: undefined });
      return void asides.ask(active, question);
    }
    const comments = commentsOf(active);
    const said = addComments(quoted, comments);
    if ((said === '' && pasted.length + beside.length + pending.length === 0) || !ready || actions.lacksModel()) return;
    const from = active;
    const was = draftOf(from);
    const files = pending;
    write('');
    setPending([]);
    keepDraft(from, { chip: undefined, quotes: undefined, pastes: undefined });
    if (comments.length > 0) setComments(from, []);
    // Said while a turn works, they wait over the input: the conversation stays where it is read.
    if (!running) showEnd(from);
    const given: Attachment[] = [...pasted, ...beside];
    // Words alone go at once; a large picture just added may still be being drawn smaller.
    const going = files.length === 0 ? undefined : goingOf(files);
    const go = (attachments: readonly Attachment[]): Promise<boolean> => (later && running ? sayLater(from, said, attachments) : actions.send(said, attachments, from));
    const unread = (error: unknown): boolean => (actions.fail(t('消息未发送'), error instanceof Error ? error.message : String(error)), false);
    void (going === undefined ? go(given) : going.then((ready) => go([...given, ...ready]), unread)).then((taken) => {
      if (taken) return letGo(files);
      // Not taken: the words and all that went with them are the person's still, beside what they have written since.
      giveBack(from, was, { files: files.map((one) => one.key), stays: true });
      if (comments.length > 0) setComments(from, [...comments, ...commentsOf(from)]);
      put(files, from);
    });
  };
  /** Runs a command of the person's own; what else is in the input stays there. Not run: it is theirs to change. */
  const runTyped = (text: string, command: string): void => {
    const from = active;
    noteSaid(project, { session: from, text });
    setRecalled(undefined);
    write('');
    showEnd(from);
    void runOwn(command, from).then((ran) => {
      if (!ran && putBack(draftOf(from)).text === '') giveBack(from, { text }, { stays: true });
    });
  };
  /** The goal in the input set, or changed: what stood there before one that is changed comes back. Not taken, it is still being written. */
  const setGoal = (words: string, draft: GoalDraft): void => {
    const text = [withQuotes(quotes, words), ...pastes.map((one) => one.text), ...naming.beside(words).map((one) => `${one.name}: ${one.text}`)].filter((one) => one !== '').join('\n\n');
    const { budget, why } = budgetOf(draft);
    if (text === '' || why !== undefined) return;
    const from = active;
    const was = draftOf(from);
    if (draft.stood === undefined) {
      write('');
      keepDraft(from, { chip: undefined, quotes: undefined, pastes: undefined });
    } else leave();
    void actions.setGoal(text, budget, goalAuto(from, draft)).then((taken) => {
      if (taken) return;
      if (draft.stood !== undefined) return putOver(was, from);
      const now = putBack(draftOf(from));
      if (now.text === '' && now.chip === undefined) giveBack(from, was, { stays: true });
    });
  };
  /** What is in the input, sent. */
  const send = (later = false): void => {
    const words = input.current?.value.trim() ?? '';
    const own = ownIn(input.current?.value ?? '');
    if (own !== undefined) return runTyped(words, own);
    // The sign alone: nothing to run yet.
    if (commanding) return;
    if (member !== undefined && chip === undefined && typedOwn(words) !== undefined) return actions.say(t('在成员的会话中不能运行命令'));
    if (goal !== undefined && (noGoalYet || actions.lacksModel())) return;
    // Remember and schedule need the words; a skill may go on its own.
    if (chip !== undefined && chip.kind !== 'skill' && words === '' && quotes.length === 0 && pastes.length === 0 && noted === 0) return;
    if (actions.lacksModel()) return;
    if (words !== '') noteSaid(project, { session: active, text: words });
    setRecalled(undefined);
    if (goal !== undefined) return setGoal(words, goal);
    sendWords(chip === undefined ? words : chipWords(chip, words), later);
  };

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
    if (active !== BENCH) return nameFolder(path);
    const project = await actions.addProject(path);
    if (project !== undefined) await actions.newSession(project);
  };
  const pickFiles = (): void =>
    void bridge
      .pickFiles()
      .then(chosenOf)
      .then((more) => add(more));
  /** A folder let go over the window: the words name it, as `@` would. */
  const nameFolder = (path: string): void => {
    const inside = project !== '' && /^[\\/]/.test(path.slice(project.length)) && path.startsWith(project);
    const text = named(`${(inside ? path.slice(project.length + 1) : path).replaceAll('\\', '/')}/`);
    const had = input.current?.value ?? '';
    write(`${had}${had === '' || /\s$/.test(had) ? '' : ' '}${text} `);
    keepDraft(active, { mentions: [...(draftOf(active).mentions ?? []).filter((one) => one.text !== text), { text, kind: 'folder' }] });
    input.current?.focus();
  };
  const wordsIn = (): boolean => (input.current?.value ?? '').trim() !== '';
  const hands: Input = {
    mark: (next) => (leave(), setChip(next)),
    goal(words) {
      // It is being changed already.
      if (goal?.stood !== undefined && words === '') return;
      leave();
      const had = goalNow(getState().sessions[active]);
      // After one that is done, other words are another goal.
      const has = had?.state === 'done' && words !== '' ? undefined : had;
      // A goal that is there is changed, in place of what stands in the input, which is kept for after.
      if (has !== undefined) return putOver({ text: words === '' ? has.text : words, chip: { kind: 'goal', name: '', goal: draftFrom(has) } });
      setChip({ kind: 'goal', name: '', goal: NEW_GOAL });
      if (words !== '') write(words);
    },
    send(text) {
      if (goal?.stood === undefined && !wordsIn()) return sendWords(text);
      // What is typed is for something else: they go alone.
      if (!running) showEnd(active);
      void actions.send(text);
    },
    run(command) {
      leave();
      if (command.trim() !== '') return runTyped(`!${command.trim()}`, command.trim());
      setChip(undefined);
      // Words that are typed are the command.
      const had = input.current?.value ?? '';
      const now = /^[!\uff01]/.test(had) ? had : `!${had}`;
      write(now);
      setCommanding(member === undefined && (now.length === 1 || typedOwn(now) !== undefined));
    },
    list() {
      if (goal?.stood !== undefined || wordsIn()) return setMenu({ from: 'all', at: 0 });
      // A mark and a command do not go together: the slash is one again.
      setChip(undefined);
      write('/');
      setValue('/');
      setMenu({ from: 'slash', at: 0 });
    },
  };
  /** What a row of the menu does, with the words typed after its command; `typed`: what is in the input is that command, not words of the person's that begin with a slash. */
  const choose = (item: Fn, words = '', typed = menu?.from === 'slash'): void => {
    const text = input.current?.value ?? '';
    setMenu(undefined);
    // The command was only to find the row; words given to it can be brought back with ↑.
    if (typed) {
      if (/\s\S/.test(text)) noteSaid(project, { session: active, text: text.trim() });
      write('');
    }
    if (item.id === 'attach') return pickFiles();
    if (item.id === 'pick-skill') return setMenu({ from: 'skills', at: 0 });
    if (item.id === 'mention') {
      // As if it were typed where the caret is: the list of names opens on it.
      const box = input.current;
      if (box === null) return;
      box.focus();
      const before = box.value.slice(0, box.selectionStart);
      box.setRangeText(before === '' || /\s$/.test(before) ? '@' : ' @', box.selectionStart, box.selectionEnd, 'end');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (item.id === 'all') hands.list();
    else if (item.id === 'as-text') sendWords(text.trim());
    else runCommand(item, words, hands);
    // What opens something of its own has the focus there.
    if (!['find', 'model', 'thinking', 'mode'].includes(item.of === undefined ? item.id : '')) input.current?.focus();
  };
  /** Enter on what is typed as a command; false: it is not one. */
  const enterCommand = (text: string): boolean => {
    let now = viewOf(text);
    if (now === undefined) return false;
    // The skills may not have come yet.
    if (now.kind === 'unknown' && !skillsKnown.has(home)) {
      void skillsNow(home).then((known) => {
        setSkills(known);
        now = viewOf(text, known);
        if (input.current?.value !== text) return;
        if (now?.kind === 'words') choose(now.items[0], now.words, true);
        else if (now?.kind === 'commands' && commandNamed(now.items, now.query) !== undefined) choose(now.items[0]!, '', true);
      });
      setValue(text);
      setMenu({ from: 'slash', at: -1 });
      return true;
    }
    const at = menu?.from === 'slash' ? chosen : now.kind === 'unknown' || (now.kind === 'values' && now.query === '') ? -1 : 0;
    const item = now.items[at];
    if (now.kind === 'values') {
      if (item !== undefined) choose(item, '', true);
      else if (now.query === '') choose(now.command, '', true);
      else {
        // Nothing it can be is called that: the menu says so. Closed on it with Escape, it is text.
        if (menu?.from !== 'slash' && closedOn.current === text) return false;
        setValue(text);
        setMenu({ from: 'slash', at: -1 });
      }
      return true;
    }
    if (now.kind === 'unknown') {
      // Closed on it with Escape: it is text. Else the first Enter shows what there is, and the next one chooses.
      if (menu?.from !== 'slash' && closedOn.current === text) return false;
      if (item !== undefined) choose(item, item.id === 'as-text' ? '' : (typedCommand(text)?.words?.trim() ?? ''), true);
      else {
        setValue(text);
        setMenu({ from: 'slash', at: 0 });
      }
      return true;
    }
    // Without the menu only a whole name is a command: `/x` closed on is text.
    if (menu?.from !== 'slash' && now.kind === 'commands' && commandNamed(now.items, now.query) === undefined) return false;
    if (item !== undefined) choose(item, now.kind === 'words' ? now.words : '', true);
    return true;
  };
  // Chosen in the search over everything: done here as from the menu.
  const choosing = useRef(choose);
  choosing.current = choose;
  useEffect(
    () =>
      onFunction((item) => {
        // On the workbench there is no input: what is written or run goes to a new session.
        if (getState().active !== BENCH || !forSession(item)) return choosing.current(item, '', false);
        void actions.newSession().then((id) => id !== undefined && choosing.current(item, '', false));
      }),
    [],
  );

  const mode = session?.mode ?? defaults.mode;
  /** The level chosen here; undefined: the model's settings decide. */
  const thinking = session === undefined ? defaults.thinking : session.thinking;
  const levels = levelsFor(settings?.models[model], thinking);
  /** The level in words, as its key says it. */
  const level = levels.now === undefined ? t('默认|thinking') : t(LEVEL_NAMES[levels.now]);
  /** The model by its name, in the parts that give way apart where there is little room (`inputroom.ts`). */
  const called = partsOf(gone && model === '' ? t('未选择模型') : model === '' ? t('模型') : model, Object.keys(settings?.models ?? {}));
  const [bar, setBar] = useState<HTMLElement | null>(null);
  useInputRoom(bar, [t(MODES[mode].name), called.head, called.tail, called.whose, called.spare, gone, levels.fixed, level, running && something].join('\n'));
  /** What the key of the model says when it is pointed at or read out: all of it, whatever its row has room for. */
  const modelSaid = gone ? (model === '' ? t('未选择模型') : t('{model} 已移除', { model })) : t('模型：{model}；思考强度：{level}', { model, level: levels.fixed !== undefined ? t(FIXED[levels.fixed].name) : levels.now === undefined ? t('由服务决定') : t(LEVEL_NAMES[levels.now]) });
  const scope = gone && pop === 'model' ? (model === '' ? t('未选择') : t('{model} 已移除', { model })) : pop === 'mode' ? t('立即生效') : t('下一次请求起生效');

  /** What the empty input says: what to write there now, its keys in brackets (`Hint`). */
  const hint =
    settings === undefined
      ? '' // Not known yet: nothing is said rather than the wrong thing.
      : !ready
        ? t('需要先配置模型')
        : goal !== undefined
          ? running
            ? t('要完成的任务，当前一轮结束后开始')
            : t('要完成的任务，逐轮执行直至完成')
        : chip?.kind === 'aside'
          ? talking
            ? t('继续提问，[Esc] 关闭')
            : t('提问，不进入对话')
          : key !== undefined
            ? t('或输入拒绝理由，按回车键发送')
            : running
              ? t('补充说明 · [{enter}] 下一步前加入 · [{keys}] 本轮之后 · 连按两次 [Esc] 停止', sendKeys)
              : t('输入任务，[/] 功能，[@] 文件');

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
    if (pop !== undefined) capsule.current?.querySelector<HTMLElement>(pop === 'model' && gone ? '.pop .menu-row' : '.pop [aria-checked="true"], .pop [role="slider"]')?.focus();
    else if (wasOpen.current) input.current?.focus();
    wasOpen.current = pop !== undefined;
  }, [pop]);

  return (
    <footer className="composer">
      <div className="dock">
      {active === BENCH ? null : <AlongsideLine session={active} />}
      {active === BENCH ? null : <CopyLine key={`copy-${active}`} session={active} />}
      {active === BENCH ? null : <TodoStrip key={active} id={active} />}
      {active === BENCH ? null : <AsideCard key={`aside-${active}`} session={active} />}
      {active === BENCH ? null : <Queue key={`queue-${active}`} session={active} />}
      <div
        className={waiting === undefined ? 'capsule' : waiting.kind === 'answer' ? 'capsule wait answer' : danger ? 'capsule wait danger' : 'capsule wait'}
        ref={capsule}
        data-keys={byKeys ? '' : undefined}
      >
        <DropVeil off={!ready} bench={active === BENCH} onFiles={(files) => void takeFiles(files)} onFolder={(path) => void takeFolder(path)} />
        {waiting === undefined ? null : waiting.kind === 'key' ? <KeyCard card={waiting} cards={cards} waiting={keys} row={row} writing={writing} /> : waiting.kind === 'page' ? <PageCard key={waiting.id} card={waiting} cards={cards} row={row} writing={writing} /> : <AnswerCard key={waiting.id} card={waiting} cards={cards} row={row} beside={!onCard} />}
        {recalled === undefined ? null : (
          <div className="recall">
            <span className="on-line">
              <Icon name="clock" />
              {t('已发送的消息')} · {recalled.at + 1}/{recalled.texts.length}
            </span>
            <span className="on-line">
              <kbd>↑</kbd> <kbd>↓</kbd> {t('翻看')}
            </span>
            <span className="on-line">
              <kbd>Esc</kbd> {t('清空')}
            </span>
          </div>
        )}
        {!commanding || recalled !== undefined ? null : (
          <div className="recall own-typed" role="status">
            <span className="on-line">
              <Icon name="terminal" />
              {t('在项目文件夹中运行，不经过模型')}
            </span>
            <span className="on-line">
              <kbd>{sendKeys.enter}</kbd> {t('运行')}
            </span>
          </div>
        )}
        {quotes.map((quote, at) => (
          <QuoteIn key={at} quote={quote} onRemove={() => (keepDraft(active, { quotes: quotes.filter((one) => one !== quote) }), input.current?.focus())} />
        ))}
        <Rail items={files} blind={settings?.models[model]?.sees === false} onRemove={(key) => (remove(key), input.current?.focus())} />
        {pastes.length === 0 && noted === 0 ? null : (
          <div className="chips">
            {noted === 0 ? null : <CommentsChip session={active} />}
            {pastes.map((paste) => (
              <PasteChip
                key={paste.key}
                paste={paste}
                onChange={(text) => keepDraft(active, { pastes: pastes.map((one) => (one.key === paste.key ? { ...one, text } : one)) })}
                onPour={() => {
                  const now = input.current?.value ?? '';
                  write(now === '' ? paste.text : `${now}\n${paste.text}`);
                  keepDraft(active, { pastes: pastes.filter((one) => one.key !== paste.key) });
                }}
                onRemove={() => (keepDraft(active, { pastes: pastes.filter((one) => one.key !== paste.key) }), input.current?.focus())}
              />
            ))}
          </div>
        )}
        {menu === undefined ? null : (
          <FnMenu id="fn-list" items={items} view={view} over={menu.from === 'all'} at={chosen} onPick={(item) => choose(item, view?.kind === 'words' ? view.words : view?.kind === 'unknown' && item.id !== 'as-text' ? (typedCommand(value)?.words?.trim() ?? '') : '')} onHover={(at) => setMenu({ ...menu, at })} />
        )}
        {menu !== undefined || naming.list === undefined || !naming.open ? null : <MentionList id="fn-list" list={naming.list} />}
        <div className="words" hidden={onCard}>
        {chip === undefined ? null : (
          <span className="chip-fn" title={chip.kind === 'skill' ? t('使用技能 {name}', { name: chip.name }) : undefined}>
            <Icon name={chip.kind === 'skill' ? 'bolt' : chip.kind === 'remember' ? 'book' : chip.kind === 'aside' ? 'aside' : chip.kind === 'goal' ? 'flag' : 'calendar'} />
            {chip.kind === 'skill' ? chip.name : chip.kind === 'remember' ? t('记住') : chip.kind === 'aside' ? t('顺便问') : chip.kind === 'goal' ? (goal?.stood === undefined ? t('目标') : t('修改目标')) : t('定时')}
            <button type="button" aria-label={t('移除标记')} onClick={dropChip}>
              <Icon name="x" />
            </button>
          </span>
        )}
        <div className={tall && key === undefined ? 'field-words tall' : 'field-words'}>
        <MentionMarks session={active} input={input} />
        <textarea
          ref={input}
          rows={1}
          aria-label={t('输入')}
          aria-controls={menu === undefined && !naming.open ? undefined : 'fn-list'}
          aria-activedescendant={naming.open && naming.list !== undefined ? `fn-list-${String(naming.list.at)}` : chosen < 0 ? undefined : `fn-list-${String(chosen)}`}
          disabled={!ready}
          className={(menu?.from === 'slash' && view?.kind !== 'unknown') || naming.alone ? 'command' : commanding ? 'own-command' : hint === '' ? undefined : 'hinted'}
          placeholder={hint.replaceAll(/[[\]]/g, '')}
          onInput={() => {
            grow();
            const text = input.current?.value ?? '';
            look(text);
            keepDraft(active, { text });
            setRecalled(undefined);
            if (text.trim() === '' && key !== undefined) setWriting(false);
            // A slash at the very start opens the menu; what follows it narrows the rows. Closed with Escape, it stays
            // closed for that text, and while the words after that command are written.
            const command = chip === undefined ? typedCommand(text) : undefined;
            const closed = closedOn.current !== undefined && (closedOn.current === text || (command?.words !== undefined && typedCommand(closedOn.current)?.name === command.name));
            const now = command === undefined || closed ? undefined : viewOf(text);
            if (!closed) closedOn.current = undefined;
            // A reason for a no may begin with a slash; the menu does not come over it for that.
            if (now !== undefined && !(key !== undefined && now.kind === 'unknown')) {
              setValue(text);
              setMenu({ from: 'slash', at: now.kind === 'unknown' || (now.kind === 'values' && now.query === '') ? -1 : 0 });
            } else if (menu?.from === 'slash' || menu?.from === 'all') setMenu(undefined);
            naming.look();
          }}
          // The caret moved with the mouse or the arrows: into a name, or out of it.
          onSelect={() => naming.look()}
          onFocus={() => setByKeys(stepped)}
          onPointerDown={() => setByKeys(false)}
          onBlur={(event) => {
            setByKeys(false);
            naming.close();
            // Emptied and left: the place is the question's. By what stands in it now, which may not be drawn yet.
            if (!besideWords && event.currentTarget.value.trim() === '') setWriting(false);
          }}
          onPaste={(event) => {
            const { files, folders } = broughtBy(event.clipboardData);
            const text = event.clipboardData.getData('text/plain');
            const some = files.length + folders.length > 0 && !isOfWords(event.clipboardData);
            if (!some && !isLong(text)) return;
            event.preventDefault();
            if (some) {
              folders.forEach(nameFolder);
              if (files.length > 0) void pendingOf(files).then((more) => add(more));
            }
            // A long text is a piece of its own beside the words.
            else keepDraft(active, { pastes: [...pastes, { key: `${String(Date.now())}-${String(pastes.length)}`, text: text.replaceAll('\r\n', '\n') }] });
          }}
          onKeyDown={(event) => {
            const { value: text, selectionStart, selectionEnd } = event.currentTarget;
            // The menu open: arrows move along it, Enter chooses, Tab completes, Escape closes it (and only it).
            if (menu !== undefined && !event.nativeEvent.isComposing) {
              const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
              if (move !== 0 && items.length > 0 && view?.kind !== 'words') {
                event.preventDefault();
                setMenu({ ...menu, at: chosen < 0 ? (move > 0 ? 0 : items.length - 1) : (chosen + move + items.length) % items.length });
                return;
              }
              if (event.key === 'Tab' && !event.shiftKey) {
                const item = items[Math.max(0, chosen)];
                const whole = item === undefined || view === undefined || menu.from === 'all' ? undefined : completed(view, item);
                if (item !== undefined && view?.kind !== 'words') {
                  event.preventDefault();
                  if (whole === undefined) return choose(item);
                  write(whole);
                  setValue(whole);
                  const now = viewOf(whole);
                  setMenu(now === undefined ? undefined : { from: 'slash', at: now.kind === 'values' && now.query === '' ? -1 : 0 });
                  return;
                }
              }
              if (event.key === 'Enter' && !event.shiftKey && menu.from !== 'slash') {
                const item = items[chosen];
                if (item !== undefined) {
                  event.preventDefault();
                  return choose(item);
                }
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closedOn.current = text;
                setMenu(undefined);
                return;
              }
            }
            if (naming.key(event)) return;
            // What was said before: from an empty input, and on from there while it is not changed.
            const plain = !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing;
            if (plain && key === undefined && (recalled !== undefined || text === '')) {
              const by = event.key === 'ArrowUp' && !text.slice(0, selectionStart).includes('\n') ? 1 : event.key === 'ArrowDown' && !text.slice(selectionEnd).includes('\n') ? -1 : 0;
              if (by !== 0 && (by > 0 || recalled !== undefined) && recall(by)) return event.preventDefault();
              if (event.key === 'Escape' && recalled !== undefined) {
                event.preventDefault();
                event.stopPropagation();
                write('');
                setRecalled(undefined);
                return;
              }
            }
            // Several keys wait: the arrows go along them, while no words are written.
            if (plain && key !== undefined && text === '' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
              lookAlong(cards, card!, event.key === 'ArrowUp' ? -1 : 1);
              return event.preventDefault();
            }
            // A goal being changed is left as it was.
            if (event.key === 'Escape' && goal?.stood !== undefined && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              dropChip();
              return;
            }
            // At the very start, Backspace takes the mark away.
            if (event.key === 'Backspace' && chip !== undefined && selectionStart === 0 && selectionEnd === 0) {
              event.preventDefault();
              dropChip();
              return;
            }
            // Enter sends; Shift+Enter is a new line; while an input method is composing, Enter belongs to it.
            const command = bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey;
            const press = pressOf(getPrefs().send, command, event.shiftKey);
            if (event.key === 'Enter' && !(event.shiftKey && press === 'line') && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              const words = text.trim();
              if (commanding) {
                // As words are sent: where Enter alone is a new line, so it is in a command. The sign alone runs nothing.
                if (press === 'line') return;
                event.preventDefault();
                if (ownIn(text) !== undefined) send();
                return;
              }
              if (chip === undefined && typedCommand(text) !== undefined && !(key !== undefined && viewOf(text)?.kind === 'unknown') && enterCommand(text)) return event.preventDefault();
              const means = enterMeans({ ...(key === undefined && page === undefined ? {} : { waiting: { kind: page === undefined ? 'key' : 'page', rule: key?.rule !== undefined, danger } }), text: words, command, writing, aside: chip?.kind === 'aside' || goal !== undefined });
              // Where Enter alone is a new line, it is that only for words that would go to the agent: a card still takes it.
              if (means === 'send' && press === 'line') return;
              event.preventDefault();
              if (means === 'send') return send(press === 'later');
              // Held down, it is one press: the card that comes up under it is not answered by it.
              if (means === 'nothing' || event.repeat) return;
              if (means === 'take') return page === undefined ? undefined : void takePage(page);
              if (key === undefined) return;
              if (means === 'approve' || means === 'approve-session') return void actions.answer(key.question, true, means === 'approve' ? undefined : 'session');
              // The words are why not: they go back with it.
              if (actions.answer(key.question, false, undefined, words)) write('');
            }
          }}
        />
        <Hint text={hint} />
        {tall && key === undefined ? (
          <button type="button" className="expand" aria-label={t('展开编辑')} title={t('展开编辑')} onMouseDown={(event) => event.preventDefault()} onClick={() => setLarge({ text: input.current?.value ?? '', caret: input.current?.selectionStart ?? 0 })}>
            <Icon name="grow" />
          </button>
        ) : null}
        </div>
        </div>
        {large === undefined ? null : (
          <TextView
            title={t('编辑消息')}
            text={large.text}
            caret={large.caret}
            onChange={(text) => (setLarge({ ...large, text }), write(text))}
            onKey={(event) => {
              if (event.key !== 'Enter' || !(bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey) || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (large.text.trim() === '') return;
              setLarge(undefined);
              send();
            }}
            foot={
              <>
                <small>{t('[Enter] 换行 · [{keys}] 发送', { keys: COMMAND_ENTER }).split(/\[(.+?)\]/).map((part, at) => (at % 2 === 1 ? <kbd key={at}>{part}</kbd> : part))}</small>
                <span className="spacer" />
                <button type="button" className="btn quiet small" onClick={() => setLarge(undefined)}>
                  {t('完成')}
                </button>
                <button type="button" className="btn primary small" disabled={large.text.trim() === ''} onClick={() => (setLarge(undefined), send())}>
                  {running ? t('补充') : t('发送')}
                </button>
              </>
            }
            onClose={() => setLarge(undefined)}
          />
        )}
        {goal === undefined ? null : <GoalLine session={active} draft={goal} onChange={(change) => setChip({ kind: 'goal', name: '', goal: { ...(draftOf(active).chip?.goal ?? goal), ...change } })} onEnter={() => send()} onLeave={goal.stood === undefined ? undefined : dropChip} />}
        {key !== undefined || onCard ? null : (
        // Its model and permission are not known before its record is read: the keys wait for them, with nothing on them that may be wrong.
        <div className={active !== BENCH && session === undefined ? 'controls unread-yet' : 'controls'} ref={setBar}>
          <button
            type="button"
            className="round add"
            aria-label={t('添加')}
            aria-haspopup="listbox"
            aria-expanded={menu?.from === 'plus' || menu?.from === 'skills'}
            title={t('图片、文件和功能（也可拖入或粘贴截图，或在开头输入 /）')}
            disabled={!ready}
            // The input keeps the focus, so the arrows reach the menu.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setMenu(menu?.from === 'plus' || menu?.from === 'skills' ? undefined : { from: 'plus', at: 0 });
              input.current?.focus();
            }}
          >
            <Icon name="plus" />
          </button>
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
            <span className="now">{t(MODES[mode].name)}</span>
            <Icon name="down" className="chev" />
          </button>
          )}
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
            <span className="name">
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
          {running && something ? (
            <button type="button" className="round ghost-stop" aria-label={t('停止')} title={t('停止当前一轮（连按两次 Esc）')} onClick={() => actions.stop()}>
              <Icon name="stop" />
            </button>
          ) : null}
          <button
            type="button"
            className={running && !something ? 'round stop' : 'round go'}
            disabled={!ready || (!running && !something) || noGoalYet}
            aria-label={commanding ? t('运行') : goal !== undefined ? (goal.stood === undefined ? t('开始') : t('保存')) : !running ? t('发送') : !something ? t('停止') : chip?.kind === 'aside' ? t('顺便问') : t('补充')}
            title={commanding ? t('运行（{keys}）', { keys: sendKeys.enter }) : goal !== undefined ? t(goal.stood === undefined ? phrase('开始（{keys}）') : phrase('保存（{keys}）'), { keys: sendKeys.enter }) : !running ? t('发送（{keys}）', { keys: sendKeys.enter }) : !something ? t('停止当前一轮（连按两次 Esc）') : chip?.kind === 'aside' ? t('顺便问（{keys}）', { keys: sendKeys.enter }) : t('补充：在下一步之前加入（{enter}）；本轮结束后发送（{keys}）', sendKeys)}
            onClick={() => (running && !something ? actions.stop() : send())}
          >
            <Icon name={running && !something ? 'stop' : 'send'} />
          </button>
        </div>
        )}
        {pop === 'goal' && active !== BENCH ? (
          <div className="pop goal" role="dialog" aria-label={t('目标')} style={{ '--left': `${String(left)}px`, '--from': `${String(Math.round(from))}px` } as CSSProperties}>
            <GoalPop id={active} onEdit={() => (actions.setPop(undefined), hands.goal(''))} />
          </div>
        ) : pop === undefined || pop === 'goal' ? null : (
          <div className={`pop ${pop}`} role="dialog" aria-label={t(TITLES[pop])} onKeyDown={alongRows} style={{ left, '--from': `${String(Math.round(from))}px` } as CSSProperties}>
            <div className="pop-head">
              <span>{t(TITLES[pop])}</span>
              <small>{scope}</small>
            </div>
            {pop === 'model' ? (
              <>
                <div role="menu" aria-label={t('模型')} className="menu-list">
                  {Object.entries(settings?.models ?? {}).map(([name, entry]) => {
                    const missing = lacksKey(entry);
                    const about = missing ? [t('未设置密钥')] : aboutModel(name, entry, settings?.default);
                    return (
                      <button key={name} type="button" className={missing ? 'menu-row on-line off' : 'menu-row on-line'} role="menuitemradio" aria-checked={name === model} title={missing ? t('打开模型设置') : [name, about.join(' · ')].join('\n')} onClick={() => (missing ? (actions.setPop(undefined), openSettings('models')) : void actions.choose('model', name))}>
                        <Icon name={isLocal(entry.baseUrl) ? 'monitor' : 'chip'} />
                        <span className="t">
                          <span>{name}</span>
                          <small className="where-from">{about.join(' · ')}</small>
                        </span>
                        {name === model ? <Icon name="check" /> : null}
                      </button>
                    );
                  })}
                </div>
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
                      ? t('模型目录中没有此模型，思考强度由服务决定。')
                      : levels.instead !== undefined
                        ? t('此模型没有「{asked}」，使用最接近的「{level}」。', { asked: t(LEVEL_NAMES[levels.instead]), level: t(LEVEL_NAMES[levels.now]) })
                        : t(LEVEL_NOTES[levels.now])}
                </p>
                <div className="pop-sep" />
                <button type="button" className="menu-row on-line" onClick={() => (actions.setPop(undefined), openConnect())}>
                  <Icon name="plus" />
                  <span className="t">
                    <span>{t('从目录添加模型…')}</span>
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
                  {sentences(!shutIn && t('本机没有沙箱，命令的写入范围不受限制。'), t('已保存的规则在[设置 › 权限]中管理。'))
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
          </div>
        )}
      </div>
      </div>
    </footer>
  );
}
