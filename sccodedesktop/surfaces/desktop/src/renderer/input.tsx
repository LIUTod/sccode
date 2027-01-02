/**
 * Words being written to a session, wherever that is: in its conversation (`composer.tsx`), or on the workbench. What is
 * typed and what goes with it is kept by session (`inputs.ts`); what waits for the person there may stand over the words
 * (`waiting`). A slash at the start is a command (3.6, `slash.ts`, `commands.ts`), `@` a name (`mentions.tsx`).
 *
 * `useInput(usePlace(session))` holds the rules, `InputWords` draws what was said before, quotes, files, long pastes, the
 * open list, the words and the goal's budget, one under the other, and `AddKey` the key for files and functions. What
 * else stands beside them is the place's own, and its key to send calls `send`. Words that go to other sessions than the
 * one they are kept by are told who by the place (`Others`: the foot of the workbench, `benchbar.ts`).
 */

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { checkIn } from '@sccode/session/goal';
import type { Attachment } from '@sccode/session/protocol';

import { cameUp, type Card } from './answering.ts';
import { COMMAND_ENTER, COMMAND_SHIFT_ENTER, lookAlong } from './approve.tsx';
import { asides, goesRight, useOnCard } from './asides.ts';
import { broughtBy, chosenOf, goingOf, isOfWords, letGo, pendingOf, Rail, type Pending } from './attach.tsx';
import { bridge } from './bridge.ts';
import { listsNow, runCommand, type Input } from './commands.ts';
import { addComments } from './comments.ts';
import { showEnd } from './conversation.tsx';
import { taken as wordsTaken } from './enlarged.tsx';
import { FnMenu } from './fnmenu.tsx';
import { budgetOf, draftFrom, NEW_GOAL, over, putBack, type GoalDraft } from './goaldraft.ts';
import { goalAuto, GoalLine } from './goalline.tsx';
import { goalNow } from './goalview.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { addFiles, cameIsShown, draftOf, earlier, enterMeans, filesOf, giveBack, isLong, keepDraft, leaveGoal, noteSaid, pasteNames, pressOf, saidIn, setDraft, setFiles, useCame, useDraft, useFiles, withQuotes, type Draft, type Paste, type Quote } from './inputs.ts';
import { knownOf } from './known.ts';
import { ofFolder } from './mention.ts';
import { MentionList, MentionMarks, useMentions, type Choosing } from './mentions.tsx';
import { MODES, TIERS } from './modes.ts';
import { CommentsChip } from './notes.tsx';
import { typedOwn } from './ownrun.ts';
import { getPrefs, usePref } from './prefs.ts';
import { sayLater } from './queued.ts';
import { PasteChip, QuoteIn, TextView } from './quote.tsx';
import { commentsOf, setComments, useComments } from './review.ts';
import { takePage } from './shownpages.tsx';
import { chipWords, commandNamed, commandsOf, completed, menuFor, plusOf, typedCommand, type Chip, type Fn, type Lists, type Menu, type Skill } from './slash.ts';
import { actions, BENCH, getState, projectIn, useStore, type Line } from './store.ts';
import { runOwn } from './work.ts';

/** The last thing done in the window was a step with Tab: what it reached shows that it has the keys. */
let stepped = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (event) => (stepped = event.key === 'Tab'), true);
  window.addEventListener('pointerdown', () => (stepped = false), true);
}

/** From this many lines on, the words can be opened over the window. */
const TALL_LINES = 4;

const NO_LINES: readonly Line[] = [];
const NO_QUOTES: readonly Quote[] = [];
const NO_PASTES: readonly Paste[] = [];

/** The skills by project (a project may have its own), asked for when a menu opens. */
const skillsKnown = new Map<string, readonly Skill[]>();
async function skillsNow(project: string): Promise<readonly Skill[]> {
  const answer = await actions.ask({ kind: 'memory', ...(project === '' ? {} : { project }) });
  if ('memory' in answer) skillsKnown.set(project, answer.memory.skills);
  return skillsKnown.get(project) ?? [];
}

/** What the person said in a session, oldest first, as they typed it. */
const saidBefore = (lines: readonly Line[]): string[] => lines.flatMap((line) => (line.kind === 'command' ? [`!${line.command}`] : line.kind === 'said' && line.who === 'person' ? [line.text ?? (line.parts ?? []).flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join('\n')] : []));

/** What is said is kept and looked for by the project a session belongs to, also of one that works in a copy of it. */
const saidUnder = (session: string): string => projectIn(getState(), session) ?? '';

/** The empty input's words with their keys drawn as keys; the input itself says the same to a screen reader. */
function Hint({ text }: { readonly text: string }) {
  return (
    <div className="hint" aria-hidden="true">
      {text.split(/\[(.+?)\]/).map((part, at) => (at % 2 === 1 ? <kbd key={at}>{part}</kbd> : part))}
    </div>
  );
}

/** `slash`: by what is typed; `all`: everything a slash alone lists, over words that stay. */
type Open = { readonly from: 'slash' | 'all' | 'plus' | 'skills'; readonly at: number };

/**
 * The sessions the words go to, where they are kept by another name than that of the one they go to: as many as were
 * chosen for them, none to begin with. What each function does for them is theirs to say; the rest is as in any input.
 */
export interface Others extends Choosing {
  /** They cannot go as they are, which is said: nobody is chosen, or several for what takes one (`one`: its name). */
  refuses(one?: string): boolean;
  /** To each of them. False: those that did not take them are the ones chosen now, and the words come back here. `kept`: they stand in the inputs of those, as other words are written here by then. */
  say(text: string, attachments: readonly Attachment[], how: { readonly later: boolean; readonly draft: Draft; readonly files: readonly Pending[] }): Promise<boolean | 'kept'>;
  /** Which functions are listed for what is typed of a name, and which of the `+` menu's. */
  lists(all: readonly Fn[], typed: string): readonly Fn[];
  adds(all: readonly Fn[]): readonly Fn[];
  /** What their words are chosen from. */
  readonly values: Lists;
  /** A function chosen, done for them; false: it goes on in the input. */
  does(item: Fn, words: string): boolean;
  /** The name of a function that takes one session at a time. */
  alone(item: Fn): string | undefined;
  /** One chosen before anybody was, done now that somebody is; false: there is none. */
  first(): boolean;
  /** For whom what is chosen in the list is. */
  readonly whom: string;
  /** Whom they go to is given, not chosen: `@` names what can be referred to, as in that session's conversation. */
  readonly given?: true;
  /** Words, a command or a goal are on their way; whether they were taken. */
  went?(taken: Promise<boolean | 'kept'>): void;
}

/** Where words are written: `usePlace` says it of a session. */
export interface Place {
  /** The session that is told; its draft and files are kept by the same name, so another place for it goes on where this one stopped. */
  readonly id: string;
  /** The folder it works in: whose files `@` names. */
  readonly project: string;
  /** Whose skills are listed: the session's project; where there is no session none, so only the person's own. */
  readonly home: string;
  readonly running: boolean;
  /** There are turns to go back to. */
  readonly turns: boolean;
  /** A member's session: what is its lead's to choose is not offered here, and no command is run. */
  readonly member: boolean;
  /** What waits for the person there, when it is drawn over these words, and all that do; `folded`: as one line, and the words are for the agent. */
  readonly waiting?: Card | undefined;
  readonly cards?: readonly Card[];
  readonly folded?: boolean;
  readonly to?: Others;
}

export function usePlace(id: string): Place {
  const project = useStore((state) => (id === BENCH ? state.projects[0] : state.sessions[id]?.project) ?? '');
  return {
    id,
    project,
    home: id === BENCH ? '' : project,
    running: useStore((state) => id !== BENCH && state.sessions[id]?.running === true),
    turns: useStore((state) => id !== BENCH && (state.sessions[id]?.lines.some((line) => line.kind === 'turn-start') ?? false)),
    member: useStore((state) => id !== BENCH && state.sessions[id]?.member !== undefined),
  };
}

/** The keys that send, as they are written in the window. */
export const useSendKeys = (): { readonly enter: string; readonly keys: string } => (usePref('send') === 'enter' ? { enter: 'Enter', keys: COMMAND_ENTER } : { enter: COMMAND_ENTER, keys: COMMAND_SHIFT_ENTER });

export type InputNow = ReturnType<typeof useInput>;

export function useInput({ id, project, home, running, turns, member, waiting, cards = [], folded = false, to }: Place) {
  /** The sessions the words go to; `goes`: the one, undefined when nobody is chosen, or several are. */
  const those = to?.ids ?? [id];
  const goes = those.length === 1 ? those[0] : undefined;
  const settings = useStore((state) => state.settings);
  const ready = settings !== undefined && settings.problem === undefined;
  const card = folded ? undefined : waiting;
  /** The key asked for, when the card is for that: the words here are why not. Questions have fields of their own. */
  const key = card?.kind === 'key' ? card.questions[0] : undefined;
  /** The page that asks for the person. */
  const page = card?.kind === 'page' ? card.questions[0] : undefined;
  const danger = (waiting?.questions[0].dangers ?? []).length > 0;
  const input = useRef<HTMLTextAreaElement>(null);
  /** Whose draft the words show. */
  const shows = useRef(id);
  /** Whether there are words, and whether they are a command: looked at whenever they change. */
  const look = (text: string): void => {
    setTyped(text.trim() !== '');
    setCommanding(ownIn(text) !== undefined || (/^[!\uff01]$/.test(text) && ownIn(`${text}x`) !== undefined));
  };
  const [typed, setTyped] = useState(false);
  /** What is typed is a command of the person's own (`ownrun.ts`), or its sign alone. */
  const [commanding, setCommanding] = useState(false);
  const pending = useFiles(id);
  /** Files read for a session go with that one, though another may be in front by then. */
  const add = (more: readonly Pending[], to = id): void => {
    addFiles(to, more);
    if (to === shows.current) input.current?.focus();
  };
  const remove = (key: string): void => {
    letGo(pending.filter((item) => item.key === key));
    setFiles(id, filesOf(id).filter((item) => item.key !== key));
  };
  // What goes with the words, kept in the session's draft: a mark, quotes, long pastes.
  const chip = useDraft(id, (kept) => kept.chip);
  const quotes = useDraft(id, (kept) => kept.quotes) ?? NO_QUOTES;
  const pastes = useDraft(id, (kept) => kept.pastes) ?? NO_PASTES;
  const setChip = (next: Chip | undefined): void => keepDraft(id, { chip: next });
  /** A goal being written here: its words are the input's, its budget the line under them (`goalline.tsx`). */
  const goal = chip?.goal;
  const noGoalYet = goal !== undefined && (!(typed || quotes.length > 0 || pastes.length > 0) || budgetOf(goal).why !== undefined);
  /** The files that go with what is written now: not those set aside while a goal is changed. */
  const files = goal?.stood === undefined ? pending : pending.filter((one) => !goal.stood!.files.includes(one.key));
  /** A goal being changed is left, saved or not: what stood in the input before its words stands there again. */
  const leave = (): void => {
    if (goal?.stood === undefined) return;
    leaveGoal(id, saidUnder(goes ?? id));
    show();
  };
  /** Puts a goal to be changed (`written`) over what stands in the input of a session. */
  const putOver = (written: Draft, to = id): void => {
    const box = to === shows.current ? input.current : null;
    setDraft(to, over({ ...draftOf(to), at: box === null ? undefined : [box.selectionStart, box.selectionEnd] }, filesOf(to).map((one) => one.key), written));
  };
  /** The mark taken away; of a goal that was to be changed, its words too. */
  const dropChip = (): void => {
    if (goal?.stood === undefined) setChip(undefined);
    else leave();
    input.current?.focus();
  };
  /** The command in what is typed: not after a mark, nor to a member, whose project is its lead's to work in. */
  const ownIn = (text: string): string | undefined => (chip !== undefined || member ? undefined : typedOwn(text));

  // The function menu: opened by a slash at the start, or by +.
  const [menu, setMenu] = useState<Open | undefined>();
  const [value, setValue] = useState('');
  /** The words the menu was closed on with Escape: it stays closed until they change. */
  const closedOn = useRef<string | undefined>(undefined);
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
  const has = { session: id !== BENCH && !member, turns: turns && !member, open: id !== BENCH, running: running || to !== undefined };
  const lists = (): Lists =>
    to?.values ?? listsNow(id, { modes: TIERS.map((one) => ({ value: one, name: MODES[one].name })), goal: ['active', 'paused', 'blocked'].includes(goalNow(getState().sessions[id])?.state ?? '') });
  /** What a text is as a command now; undefined: it is not one. */
  const viewOf = (text: string, known: readonly Skill[] = skills): Menu | undefined => {
    const command = typedCommand(text);
    if (command === undefined) return undefined;
    const all = commandsOf(known, has);
    return menuFor(command, to === undefined ? all : to.lists(all, command.name), lists());
  };
  const view = useMemo(() => (menu?.from === 'slash' ? viewOf(value) : menu?.from === 'all' ? viewOf('/') : undefined), [menu?.from, value, skills, id, settings, turns, running, to?.ids]);
  const items: readonly Fn[] = menu === undefined ? [] : menu.from === 'slash' || menu.from === 'all' ? (view?.items ?? []) : menu.from === 'plus' ? (to?.adds(plusOf(skills.length, has)) ?? plusOf(skills.length, has)) : commandsOf(skills, has).filter((item) => item.group === 'skills');
  /** The row `by` from `at` that can be chosen now; where none can, the one there. */
  const free = (at: number, by: number): number => {
    const next = items.map((_, n) => (at + n * by + items.length * items.length) % items.length).find((one) => items[one]?.off !== true);
    return next ?? at;
  };
  const chosen = menu === undefined ? -1 : menu.at < 0 || items.length === 0 ? Math.min(menu.at, items.length - 1) : free(Math.min(menu.at, items.length - 1), 1);

  const comments = useComments(id).length;
  /** Comments on changes that go with the next words: none with a goal that is changed. */
  const noted = goal?.stood === undefined ? comments : 0;
  // A card of questions that comes up while the person writes leaves them the input (`onCard`).
  const [writing, setWriting] = useState(false);
  const besideWords = pending.length > 0 || quotes.length > 0 || pastes.length > 0 || noted > 0 || (chip !== undefined && chip.kind !== 'aside');
  const something = typed || besideWords;

  /** A question is answered on its card, and a password goes in a field of its own: the input makes room for it, unless there is something in it for the agent. */
  const ownField = card?.kind === 'answer' || (card?.kind === 'server' && card.questions[0].server?.asks.kind !== 'print');
  const onCard = ownField && !something && chip === undefined && !writing;
  /** The keys to where words are typed now. */
  const toWords = (): void => (onCard ? input.current?.closest('.capsule')?.querySelector<HTMLElement>('.q-own :is(textarea, input)') : input.current)?.focus();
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
  // The corner's button takes room from the lines, and over them may wait something the person is asked: they are measured again.
  useLayoutEffect(grow, [tall, waiting === undefined]);
  /** Puts words in the input, as if they had been typed. */
  const write = (text: string): void => {
    if (input.current === null) return;
    input.current.value = text;
    grow();
    look(text);
    keepDraft(id, { text });
    if (text.trim() === '') setWriting(false);
  };

  /** Puts the words of the session's draft in the input, the caret where it was when they were set aside. */
  const show = (): void => {
    const box = input.current;
    if (box === null) return;
    const { text, at } = draftOf(id);
    box.value = text;
    grow();
    look(text);
    if (text.trim() === '') setWriting(false);
    if (at === undefined) return;
    box.setSelectionRange(...at);
    keepDraft(id, { at: undefined });
  };
  // The words of a goal come over what stands there when it is to be changed, and go again, whoever puts them there or takes them away.
  const stood = goal?.stood;
  useLayoutEffect(() => {
    show();
    setRecalled(undefined);
  }, [stood]);

  // Each session has its own draft.
  useEffect(() => {
    if (input.current === null) return;
    show();
    shows.current = id;
    setMenu(undefined);
    setRecalled(undefined);
    // The input is where the hands are: it has the focus whenever a tab comes to the front.
    toWords();
  }, [id]);
  // What came from elsewhere is in the session's draft (`intoInput`): the words show it, the caret after them. Beside a goal being changed it is not seen, which is said.
  const came = useCame(id);
  useLayoutEffect(() => {
    const box = input.current;
    if (came === undefined || box === null) return;
    cameIsShown(id);
    if (goal?.stood !== undefined) return actions.say(t('已放入原来输入的内容，改完目标后显示'));
    // Just come to the front: it is shown with the session's own words and caret (above).
    if (shows.current !== id) return;
    const { value, selectionStart, selectionEnd } = box;
    show();
    setRecalled(undefined);
    if (!came.stays) box.focus();
    else if (value.trim() !== '') box.setSelectionRange(selectionStart, selectionEnd);
  }, [came]);

  /** The input was reached with the keys: it says so with a ring. */
  const [byKeys, setByKeys] = useState(false);

  const asked = waiting?.id;
  useEffect(() => setWriting(asked !== undefined && (input.current?.value.trim() ?? '') !== ''), [asked]);

  // ↑ in an empty input brings back what was said before; Escape puts the empty input back.
  const naming = useMentions({ session: id, project, choosing: to?.given === true ? undefined : to, input, write, off: menu !== undefined || !ready || commanding });
  const [recalled, setRecalled] = useState<{ readonly texts: readonly string[]; readonly at: number } | undefined>();
  const recall = (by: 1 | -1): boolean => {
    const texts = recalled?.texts ?? (by > 0 ? earlier([...new Set(those.map(saidUnder))].flatMap(saidIn), goes ?? '', saidBefore(getState().sessions[goes ?? '']?.lines ?? NO_LINES)) : []);
    const at = (recalled?.at ?? -1) + by;
    if (at >= texts.length) return recalled !== undefined;
    write(texts[at] ?? '');
    setRecalled(at < 0 ? undefined : { texts, at });
    return true;
  };

  /** What was typed, for ↑ to bring back: in each session it goes to. */
  const note = (text: string): void => {
    for (const session of those) noteSaid(saidUnder(session), { session, text });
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
      keepDraft(id, { quotes: undefined, pastes: undefined });
      void asides.ask(id, question);
      // Shown at the right, what follows is written there.
      if (goesRight(id)) setChip(undefined);
      // Its answer is read in the conversation.
      return to === undefined ? undefined : void actions.open(id);
    }
    const comments = commentsOf(id);
    const said = addComments(quoted, comments);
    if ((said === '' && pasted.length + beside.length + pending.length === 0) || !ready || to?.refuses() === true || actions.lacksModel(id)) return;
    const from = id;
    const was = draftOf(from);
    const files = pending;
    write('');
    setFiles(from, []);
    keepDraft(from, { chip: undefined, quotes: undefined, pastes: undefined });
    if (comments.length > 0) setComments(from, []);
    // Said while a turn works, they wait over the input: the conversation stays where it is read.
    if (!running && to === undefined) showEnd(from);
    const given: Attachment[] = [...pasted, ...beside];
    // Words alone go at once; a large picture just added may still be being drawn smaller.
    const going = files.length === 0 ? undefined : goingOf(files);
    const go = (attachments: readonly Attachment[]): Promise<boolean | 'kept'> => (to !== undefined ? to.say(said, attachments, { later, draft: was, files }) : later && running ? sayLater(from, said, attachments) : actions.send(said, attachments, from));
    const unread = (error: unknown): boolean => (actions.fail(t('消息未发送'), error instanceof Error ? error.message : String(error)), false);
    const told = going === undefined ? go(given) : going.then((ready) => go([...given, ...ready]), unread);
    to?.went?.(told);
    void told.then((taken) => {
      if (taken === 'kept') return;
      if (taken) {
        letGo(files);
        // Kept for after the turn, they wait over the input, which stays for the next.
        if (to === undefined && !(later && running)) wordsTaken(from);
        return;
      }
      // Not taken: the words and all that went with them are the person's still, beside what they have written since.
      giveBack(from, was, { files: files.map((one) => one.key), stays: true });
      if (comments.length > 0) setComments(from, [...comments, ...commentsOf(from)]);
      addFiles(from, files);
    });
  };
  /** Runs a command of the person's own; what else is in the input stays there. Not run: it is theirs to change. */
  const runTyped = (text: string, command: string): void => {
    if (to?.refuses(t('运行命令')) === true || goes === undefined) return;
    const from = id;
    note(text);
    setRecalled(undefined);
    write('');
    if (to === undefined) showEnd(from);
    const taken = runOwn(command, goes);
    to?.went?.(taken);
    void taken.then((ran) => {
      if (!ran && putBack(draftOf(from)).text === '') giveBack(from, { text }, { stays: true });
    });
  };
  /** The goal in the input set, or changed: what stood there before one that is changed comes back. Not taken, it is still being written. */
  const setGoal = (words: string, draft: GoalDraft): void => {
    const text = [withQuotes(quotes, words), ...pastes.map((one) => one.text), ...naming.beside(words).map((one) => `${one.name}: ${one.text}`)].filter((one) => one !== '').join('\n\n');
    const { budget, why } = budgetOf(draft);
    if (text === '' || why !== undefined || to?.refuses(t('目标')) === true || goes === undefined) return;
    const from = id;
    const was = draftOf(from);
    if (draft.stood === undefined) {
      write('');
      keepDraft(from, { chip: undefined, quotes: undefined, pastes: undefined });
    } else leave();
    const set = actions.setGoal(text, budget, goalAuto(goes, draft), goes, checkIn(draft.check));
    to?.went?.(set);
    void set.then((taken) => {
      if (taken) return;
      if (draft.stood !== undefined) return putOver(was, from);
      const now = putBack(draftOf(from));
      if (now.text === '' && now.chip === undefined) giveBack(from, was, { stays: true });
    });
  };
  /** What is in the input, sent. */
  const send = (later = false): void => {
    if (to?.first() === true) return;
    const words = input.current?.value.trim() ?? '';
    const own = ownIn(input.current?.value ?? '');
    if (own !== undefined) return runTyped(words, own);
    // The sign alone: nothing to run yet.
    if (commanding) return;
    if (member && chip === undefined && typedOwn(words) !== undefined) return actions.say(t('在成员的会话中不能运行命令'));
    if (goal !== undefined && (noGoalYet || actions.lacksModel(id))) return;
    // Remember and schedule need the words; a skill may go on its own.
    if (chip !== undefined && chip.kind !== 'skill' && words === '' && quotes.length === 0 && pastes.length === 0 && noted === 0) return;
    if (to?.refuses(chip?.kind === 'remember' ? t('记住') : chip?.kind === 'schedule' ? t('定时') : chip?.kind === 'goal' ? t('目标') : undefined) === true || actions.lacksModel(id)) return;
    if (words !== '') note(words);
    setRecalled(undefined);
    if (goal !== undefined) return setGoal(words, goal);
    sendWords(chip === undefined ? words : chipWords(chip, words), later);
    // A second press of Enter, close on the first, is not a yes to the card that waits on.
    if (key !== undefined) cameUp([key], true);
  };

  const pickFiles = (): void =>
    void bridge
      .pickFiles()
      .then(chosenOf)
      .then((more) => add(more));
  /** A folder let go over the window: the words name it, as `@` would. */
  const nameFolder = (path: string): void => {
    const its = ofFolder(path, project);
    const had = input.current?.value ?? '';
    write(`${had}${had === '' || /\s$/.test(had) ? '' : ' '}${its.text} `);
    keepDraft(id, { mentions: [...(draftOf(id).mentions ?? []).filter((one) => one.text !== its.text), its] });
    input.current?.focus();
  };
  const wordsIn = (): boolean => (input.current?.value ?? '').trim() !== '';
  const hands: Input = {
    session: goes ?? BENCH,
    mark: (next) => (leave(), setChip(next)),
    goal(words) {
      // It is being changed already.
      if (goal?.stood !== undefined && words === '') return;
      leave();
      const had = goalNow(knownOf(goes ?? ''));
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
      if (to !== undefined) return void (to.refuses() || to.say(text, [], { later: false, draft: { text }, files: [] }));
      if (!running) showEnd(id);
      void actions.send(text, [], id);
    },
    run(command) {
      leave();
      if (command.trim() !== '') return runTyped(`!${command.trim()}`, command.trim());
      setChip(undefined);
      // Words that are typed are the command.
      const had = input.current?.value ?? '';
      const now = /^[!\uff01]/.test(had) ? had : `!${had}`;
      write(now);
      setCommanding(!member && (now.length === 1 || typedOwn(now) !== undefined));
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
    if (item.off === true) return;
    const text = input.current?.value ?? '';
    setMenu(undefined);
    // The command was only to find the row; words given to it can be brought back with ↑.
    if (typed) {
      if (/\s\S/.test(text)) note(text.trim());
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
    else if (item.id === 'as-text') {
      if (to?.refuses() === true) write(text);
      else sendWords(text.trim());
    } else if (to !== undefined) forThem(item, words, to);
    else runCommand(item, words, hands);
    // What opens something of its own has the focus there.
    if (!['find', 'model', 'thinking', 'mode', ...(words === '' && goesRight(id) ? ['aside'] : [])].includes(item.of === undefined ? item.id : '')) input.current?.focus();
  };
  /** The same, for the sessions the words go to. */
  const forThem = (item: Fn, words: string, to: Others): void => {
    // Their models, levels and permissions are chosen in the same list: there is no key here that opens them.
    if (item.of === undefined && item.command !== undefined && item.list !== undefined && item.list !== 'goal') {
      const whole = `/${item.command} `;
      write(whole);
      setValue(whole);
      return setMenu({ from: 'slash', at: -1 });
    }
    if (to.does(item, words)) return;
    // Words given with it do not go before there is someone they can go to: they are written after its mark.
    if (words === '' || item.id === 'goal' || !to.refuses(to.alone(item))) return runCommand(item, words, hands);
    runCommand(item, '', hands);
    write(item.id === 'run' ? `!${words}` : words);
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

  return { id, goes, to, running, card, key, page, danger, cards, ready, input, commanding, chip, setChip, dropChip, quotes, pastes, goal, noGoalYet, files, add, remove, menu, free, setMenu, value, setValue, closedOn, view, viewOf, items, chosen, noted, writing, setWriting, besideWords, typed, something, onCard, tall, grow, look, write, byKeys, setByKeys, naming, recalled, setRecalled, recall, ownIn, send, nameFolder, hands, choose, enterCommand };
}

/** `says`: what the empty input says when words to the agent are all it takes; `keys`: those that stand beside the words, where the row under them is away; `blind`: the model they go to is known to take no pictures, or the names of the sessions of which that is known. */
export function InputWords({ now, says, blind, keys }: { readonly now: InputNow; readonly says: string; readonly blind: boolean | readonly string[]; readonly keys?: ReactNode }) {
  const { id, goes, to, running, card, key, page, danger, cards, ready, input, commanding, chip, setChip, dropChip, quotes, pastes, goal, files, add, remove, menu, free, setMenu, value, setValue, closedOn, view, viewOf, items, chosen, noted, writing, setWriting, besideWords, onCard, tall, grow, look, write, setByKeys, naming, recalled, setRecalled, recall, ownIn, send, nameFolder, choose, enterCommand } = now;
  const settings = useStore((state) => state.settings);
  const sendKeys = useSendKeys();
  const talking = useOnCard(id);
  /** The open list's: there may be another input beside this one. */
  const listed = useId();
  /** The words opened over the window, and where the caret was. */
  const [large, setLarge] = useState<{ readonly text: string; readonly caret: number } | undefined>();
  useEffect(() => setLarge(undefined), [id]);
  // In a narrower place the words take more lines, and a line of the workbench has less room around them: they are measured again.
  const measure = useRef(grow);
  measure.current = grow;
  useEffect(() => {
    let frame = 0;
    const sizes = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measure.current());
    });
    sizes.observe(input.current!);
    return () => (cancelAnimationFrame(frame), sizes.disconnect());
  }, []);
  /** What the empty input says: what to write there now, its keys in brackets (`Hint`). */
  const hint =
    settings === undefined
      ? '' // Not known yet: nothing is said rather than the wrong thing.
      : !ready
        ? t('需要先配置模型')
        : goal !== undefined
          ? running
            ? t('要完成的任务，当前一轮结束后开始')
            : t('要完成的任务，自动执行到完成')
          : chip?.kind === 'aside'
            ? talking
              ? t('继续提问，[Esc] 关闭')
              : t('提问，不进入对话')
            : says;

  return (
    <>
      {recalled === undefined ? null : (
        <div className="recall">
          <span className="on-line">
            <Icon name="clock" />
            {t('已发送的消息')} · {recalled.at + 1}/{recalled.texts.length}
          </span>
          <span className="on-line">
            <kbd>↑</kbd> <kbd>↓</kbd> {t('浏览')}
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
        <QuoteIn key={at} quote={quote} onRemove={() => (keepDraft(id, { quotes: quotes.filter((one) => one !== quote) }), input.current?.focus())} />
      ))}
      <Rail items={files} blind={blind} onRemove={(key) => (remove(key), input.current?.focus())} />
      {pastes.length === 0 && noted === 0 ? null : (
        <div className="chips">
          {noted === 0 ? null : <CommentsChip session={id} />}
          {pastes.map((paste) => (
            <PasteChip
              key={paste.key}
              paste={paste}
              onChange={(text) => keepDraft(id, { pastes: pastes.map((one) => (one.key === paste.key ? { ...one, text } : one)) })}
              onPour={() => {
                const now = input.current?.value ?? '';
                write(now === '' ? paste.text : `${now}\n${paste.text}`);
                keepDraft(id, { pastes: pastes.filter((one) => one.key !== paste.key) });
              }}
              onRemove={() => (keepDraft(id, { pastes: pastes.filter((one) => one.key !== paste.key) }), input.current?.focus())}
            />
          ))}
        </div>
      )}
      {menu === undefined ? null : (
        <FnMenu id={listed} items={items} view={view} over={menu.from === 'all'} whom={to?.whom} at={chosen} onPick={(item) => choose(item, view?.kind === 'words' ? view.words : view?.kind === 'unknown' && item.id !== 'as-text' ? (typedCommand(value)?.words?.trim() ?? '') : '')} onHover={(at) => setMenu({ ...menu, at })} />
      )}
      {menu !== undefined || naming.list === undefined || !naming.open ? null : <MentionList id={listed} list={naming.list} />}
      <div className="words" hidden={onCard}>
      {chip === undefined ? null : (
        <span className="chip-fn" title={chip.kind === 'skill' ? t('使用技能 {name}', { name: chip.name }) : undefined}>
          <Icon name={chip.kind === 'skill' ? 'bolt' : chip.kind === 'remember' ? 'book' : chip.kind === 'aside' ? 'aside' : chip.kind === 'goal' ? 'flag' : 'calendar'} />
          {chip.kind === 'skill' ? chip.name : chip.kind === 'remember' ? t('记住') : chip.kind === 'aside' ? t('单独问') : chip.kind === 'goal' ? (goal?.stood === undefined ? t('目标') : t('修改目标')) : t('定时')}
          <button type="button" aria-label={t('移除标记')} onClick={dropChip}>
            <Icon name="x" />
          </button>
        </span>
      )}
      <div className={tall && key === undefined ? 'field-words tall' : 'field-words'}>
      <MentionMarks session={id} input={input} />
      <textarea
        ref={input}
        rows={1}
        aria-label={t('输入')}
        aria-controls={menu === undefined && !naming.open ? undefined : listed}
        aria-activedescendant={naming.open && naming.list !== undefined ? `${listed}-${String(naming.list.at)}` : chosen < 0 ? undefined : `${listed}-${String(chosen)}`}
        disabled={!ready}
        className={(menu?.from === 'slash' && view?.kind !== 'unknown') || naming.alone ? 'command' : commanding ? 'own-command' : hint === '' ? undefined : 'hinted'}
        placeholder={hint.replaceAll(/[[\]]/g, '')}
        onInput={() => {
          grow();
          const text = input.current?.value ?? '';
          look(text);
          keepDraft(id, { text });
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
          else keepDraft(id, { pastes: [...pastes, { key: `${String(Date.now())}-${String(pastes.length)}`, text: text.replaceAll('\r\n', '\n') }] });
        }}
        onKeyDown={(event) => {
          const { value: text, selectionStart, selectionEnd } = event.currentTarget;
          // The menu open: arrows move along it, Enter chooses, Tab completes, Escape closes it (and only it).
          if (menu !== undefined && !event.nativeEvent.isComposing) {
            const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            if (move !== 0 && items.length > 0 && view?.kind !== 'words') {
              event.preventDefault();
              setMenu({ ...menu, at: free(chosen < 0 ? (move > 0 ? 0 : items.length - 1) : (chosen + move + items.length) % items.length, move) });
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
            if (chip === undefined && typedCommand(text) !== undefined && enterCommand(text)) return event.preventDefault();
            const means = enterMeans({ ...(key === undefined && page === undefined ? {} : { waiting: { kind: page === undefined ? 'key' : 'page', rule: key?.rule !== undefined, danger } }), something: words !== '' || besideWords, command, aside: chip?.kind === 'aside' || goal !== undefined });
            // Where Enter alone is a new line, it is that only for words that would go to the agent: a card still takes it.
            if (means === 'send' && press === 'line') return;
            event.preventDefault();
            if (means === 'send') return send(press === 'later');
            // Held down, it is one press: the card that comes up under it is not answered by it.
            if (means === 'nothing' || event.repeat) return;
            if (means === 'take') return page === undefined ? undefined : void takePage(page);
            if (key !== undefined) actions.answer(key.question, true, means === 'approve' ? undefined : 'session');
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
      {keys === undefined ? null : <div className="words-keys">{keys}</div>}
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
      {goal === undefined ? null : <GoalLine session={goes ?? id} draft={goal} onChange={(change) => setChip({ kind: 'goal', name: '', goal: { ...(draftOf(id).chip?.goal ?? goal), ...change } })} onEnter={() => send()} onLeave={goal.stood === undefined ? undefined : dropChip} />}
    </>
  );
}

/** Files, and all that can be done besides writing. */
export function AddKey({ now: { menu, setMenu, input, ready } }: { readonly now: InputNow }) {
  return (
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
  );
}
