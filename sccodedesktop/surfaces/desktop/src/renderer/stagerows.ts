/**
 * What stands on the workbench's stage (`stage.tsx`, `stageall.tsx`), worked out from what the host says: which sessions,
 * and whether all of them or one. Of all of them, a card for each. Of one, the agent at its head, a card for each member
 * that took part in the turn, or, where it works alone, for each thing it reached for (files, commands, pages,
 * services), what waits for the person in the card it belongs to, and the tokens of the turn by who used them. Pure, so
 * what is shown can be checked without a window.
 */

import type { MemberView, SessionSummary } from '@sccode/session/protocol';
import type { CallView } from '@sccode/session/transcript';
import { didWords } from '@sccode/session/words';

import { askedFor } from './approving.ts';
import { nowOf, WAITING_TAGS, type Doings, type WaitingRow } from './benchrows.ts';
import { endedWell, endWord } from './endwords.ts';
import { folderName } from './foldername.ts';
import { goalPill } from './goalview.ts';
import { phrase, t } from './i18n.ts';
import type { KeyWhat } from './keyed.ts';
import { getPrefs } from './prefs.ts';
import { called } from './tabwords.ts';
import type { Answers } from './wentof.ts';

type Doing = Doings[string];
type Went = Answers;
type Reaches = NonNullable<Doing['did']>;
export type Reach = keyof Reaches;

/** A session with something under way or before the person; `since`: when that began. */
export interface Going {
  readonly session: string;
  readonly since?: string | undefined;
}

/**
 * The sessions that stand on the stage, each in its place from when it came there: another that begins comes after them,
 * and one that has ended keeps its place. `had`: those that stood there; none when the workbench is opened, which begins
 * with what goes on, the one that began first before the others.
 */
export function stoodOn(had: readonly string[], going: readonly Going[], known: (session: string) => boolean): readonly string[] {
  const came = [...going].sort((a, b) => ((a.since ?? '~') < (b.since ?? '~') ? -1 : (a.since ?? '~') > (b.since ?? '~') ? 1 : a.session < b.session ? -1 : 1)).map((one) => one.session);
  const next = [...new Set([...had, ...came])].filter(known);
  return next.length === had.length && next.every((one, at) => one === had[at]) ? had : next;
}

/** All of them at once, or what goes on in one. */
export type View = 'all' | { readonly session: string };
/**
 * What the stage shows: the session the person looks into (`into`), else all of them when there are several, else the one
 * there is, else the one that ended last. `was`: what it showed by itself before, which stays while somebody is in it.
 */
export function viewOf({ into, stood, ended, was, held, known }: { readonly into: string | undefined; readonly stood: readonly string[]; readonly ended: readonly string[]; readonly was: View | undefined; readonly held: boolean; readonly known: (session: string) => boolean }): View | undefined {
  if (into !== undefined && known(into)) return { session: into };
  if (held && was !== undefined && (was === 'all' ? stood.length > 1 : known(was.session))) return was;
  if (stood.length > 1) return 'all';
  const session = stood[0] ?? ended.find(known);
  return session === undefined ? undefined : { session };
}

export interface StageNode {
  readonly key: string;
  /** `ask`: what waits for the person and belongs to no other card. `behind`: a command that runs in the background. */
  readonly kind: 'member' | 'ask' | 'behind' | Reach;
  readonly name: string;
  /** It is over: a narrow card, with what it came to. */
  readonly slim: boolean;
  /** A step of it is under way. */
  readonly busy: boolean;
  readonly steps: readonly CallView[];
  readonly member?: MemberView;
  /** Tokens it used in this turn. */
  readonly tokens?: number;
  /** What was done, by kind, and how often. */
  readonly counts?: string;
  readonly since?: string;
  readonly ask?: WaitingRow;
}
/** A part of the turn's tokens; `node`: whose card it is of. */
export interface StagePart {
  readonly key: string;
  readonly name: string;
  readonly tokens: number;
}

export interface Stage {
  /** A turn runs. */
  readonly live: boolean;
  /** There is something `stop` ends: a turn, members at work, or what would go on by itself. A command in the background is stopped where they are listed. */
  readonly stops: boolean;
  /** `later`: nothing runs, and it goes on by itself. */
  readonly state: 'waiting' | 'running' | 'later' | 'over';
  readonly dot: string;
  readonly word: string;
  readonly since?: string;
  readonly over?: string;
  /** What the agent is at. */
  readonly now: string;
  /** With members: what it used itself. */
  readonly own?: number;
  readonly total: number;
  readonly parts: readonly StagePart[];
  readonly nodes: readonly StageNode[];
  /** Tokens left of the session's budget. */
  readonly left?: number;
  /** The turn is over, and how it went is known. */
  readonly went?: Went;
}

const REACHES: Readonly<Record<Reach, string>> = { files: phrase('文件'), commands: phrase('命令|reach'), web: phrase('网页'), services: phrase('MCP 服务') };

/** A step as the host tells it in short, as the words for steps take it. */
const asCall = ({ id, tool, args, ok }: NonNullable<Reaches[Reach]>['lately'][number]): CallView => ({ id, tool, args, nested: [], ...(ok === undefined ? {} : { result: { ok } }) }) as CallView;
const open = (steps: readonly CallView[]): boolean => steps.some((one) => one.result === undefined);

/** Whose step it is that is asked about; none: it stands in a card of its own. */
const ASKS: Readonly<Partial<Record<KeyWhat, Reach>>> = {
  run: 'commands', unread: 'commands', type: 'commands', outward: 'commands', unconfined: 'commands', 'unconfined-terminal': 'commands', network: 'commands', 'print-keys': 'commands', home: 'commands',
  read: 'files', write: 'files', 'write-outside': 'files', 'write-folder': 'files', 'read-keys': 'files', 'write-keys': 'files',
  page: 'web',
  service: 'services', services: 'services', 'services-changed': 'services',
};
const asksIn = ({ card }: WaitingRow): Reach | undefined => (card?.kind !== 'key' || card.questions[0].member !== undefined ? undefined : ASKS[askedFor(card.questions[0].text).what]);

/**
 * What a session does, of what the host says of it and what it did last. `live`: a turn runs. Between turns one is all the
 * same under way: while it closes (`ending`), or a goal goes from one turn to the next, what it did last stands.
 */
export function atNow({ now, last, ending }: { readonly now: Doing | undefined; readonly last: Doing | undefined; readonly ending: boolean }): { readonly doing: Doing | undefined; readonly live: boolean } {
  if (now?.between !== true) return { doing: now, live: now?.turn !== undefined };
  return { doing: last !== undefined && (ending || last.goal !== undefined) ? last : now, live: true };
}

/** The command in the background that has run longest, and how many beside it. */
const behindOf = (doing: Doing | undefined): StageNode[] =>
  doing?.behind === undefined ? [] : [{ key: 'behind', kind: 'behind', name: t('后台命令'), slim: false, busy: true, steps: [behindStep(doing.behind)], since: doing.behind.began, ...(doing.jobs! > 1 ? { counts: t('另有 {n} 条', { n: doing.jobs! - 1 }) } : {}) }];
const behindStep = ({ command, began }: NonNullable<Doing['behind']>): CallView => asCall({ id: `behind ${began}`, tool: 'shell', args: { command } });

/**
 * `doing`: what it does now, or did last while how the turn went is not here yet (`live` says which). `rows`: what of it
 * waits for the person. `crew`: its members as they stand.
 */
export function stageOf({ summary, doing, live, went, crew = [], rows }: { readonly summary: SessionSummary | undefined; readonly doing?: Doing | undefined; readonly live: boolean; readonly went?: Went | undefined; readonly crew?: readonly MemberView[] | undefined; readonly rows: readonly WaitingRow[] }): Stage {
  const over = !live && went !== undefined;
  const turn = over ? went.turn : doing?.turn;
  const did: Reaches = (over ? went.did : doing?.did) ?? {};
  const used = over ? went.used : doing?.used;
  const spent = (over ? went.spent : doing?.members?.used) ?? {};
  const budget = live ? doing?.budget : (went?.budget ?? doing?.budget);
  const left = budget === undefined ? {} : { left: Math.max(0, budget.tokens - budget.spent) };

  // Those of this turn: one given its work in an earlier one, and done with it, is not of it.
  const now = new Map(crew.map((one) => [one.session, one]));
  const of = over ? (went.members ?? []).map((one) => now.get(one.session) ?? one) : [];
  const its = [...of, ...crew.filter((one) => !of.some((had) => had.session === one.session) && (one.working || (turn !== undefined && one.began !== undefined && one.began >= turn.since && !over)))];

  const asked = [...rows];
  const take = (which: (row: WaitingRow) => boolean): { readonly ask?: WaitingRow } => {
    const at = asked.findIndex(which);
    return at < 0 ? {} : { ask: asked.splice(at, 1)[0]! };
  };
  const members = its.map((member): StageNode => {
    const ask = take(({ card }) => card?.questions[0].member === member.name);
    return { key: member.session, kind: 'member', name: member.name, slim: !member.working && ask.ask === undefined, busy: member.working && open(member.lately), steps: member.lately, member, tokens: spent[member.session] ?? 0, ...ask };
  });
  // Where members work, the agent waits for them, and its own step is said in its card; alone, its steps are the cards.
  const alone = members.every((one) => one.slim) && !(over && members.length > 0);
  const behind = behindOf(doing);
  const reached = !alone || (over && behind.length > 0)
    ? []
    : (Object.entries(did) as [Reach, NonNullable<Reaches[Reach]>][]).map(([reach, { counts, lately }]): StageNode => {
        const steps = lately.map(asCall);
        const busy = live && open(steps);
        const ask = busy ? take((row) => asksIn(row) === reach) : {};
        return { key: reach, kind: reach, name: t(REACHES[reach]), slim: !live, busy, steps, counts: didWords(counts, getPrefs().language), ...ask };
      });
  const others = asked.map((ask): StageNode => ({ key: ask.key, kind: 'ask', name: t(WAITING_TAGS[ask.kind]), slim: false, busy: false, steps: [], ask }));

  const own = used === undefined ? 0 : used.read + used.cached + used.written;
  const crewed = members.length > 0;
  const parts: StagePart[] = crewed
    ? [{ key: 'lead', name: t('主会话'), tokens: own }, ...members.map((one) => ({ key: one.key, name: one.name, tokens: one.tokens! }))]
    : used === undefined
      ? []
      : [
          { key: 'cached', name: t('缓存'), tokens: used.cached },
          { key: 'read', name: t('输入|tokens'), tokens: used.read },
          { key: 'written', name: t('输出'), tokens: used.written },
        ];

  const at = (waits: string | undefined): Pick<Stage, 'state' | 'dot' | 'word' | 'now'> => {
    const working = its.filter((one) => one.working).length;
    if (waits !== undefined) return { state: 'waiting', dot: 'waiting', word: t('待处理'), now: waits };
    if (live) return { state: 'running', dot: 'running', word: t('运行中'), now: working > 0 && doing?.step?.tool === 'member' ? t('等待 {n} 个成员', { n: working }) : (nowOf(doing!, summary?.project ?? '')[0] ?? t('正在生成回复')) };
    const goes = doing === undefined || doing.turn !== undefined ? undefined : nowOf(doing, summary?.project ?? '')[0];
    const runs = working > 0 || doing?.jobs !== undefined;
    if (goes !== undefined) return { state: 'later', dot: runs ? 'running' : 'hold', word: runs ? t('运行中') : t('等待中'), now: goes };
    const end = went ?? summary?.last;
    if (end === undefined || end.state === 'running') return { state: 'over', dot: 'unread', word: t('已结束'), now: t('已结束') };
    return { state: 'over', dot: endedWell(end) ? 'ok' : end.state === 'failed' || end.state === 'lost' ? 'bad' : 'unread', word: endWord(end), now: endWord(end) };
  };
  const [first] = rows;
  const who = first?.card?.questions[0].member;
  return {
    ...at(first === undefined ? undefined : who === undefined ? t(WAITING_TAGS[first.kind]) : t('{name} {what}', { name: who, what: t(WAITING_TAGS[first.kind]) })),
    live,
    stops: live || (doing !== undefined && doing.turn === undefined && (doing.goal !== undefined || doing.resumeAt !== undefined || its.some((one) => one.working))),
    ...(turn === undefined ? {} : { since: turn.since }),
    ...(over && went.over !== undefined ? { over: went.over } : {}),
    ...(crewed ? { own } : {}),
    total: own + members.reduce((sum, one) => sum + one.tokens!, 0),
    parts,
    nodes: [...others, ...members, ...reached, ...behind],
    ...left,
    ...(over ? { went } : {}),
  };
}

/** One of its steps on a session's card; `who`: the member whose it is. */
export interface CardStep {
  readonly call: CallView;
  readonly who?: string;
}
/** A session among all of them, on a card of its own. */
export interface SessionCard {
  readonly key: string;
  readonly title: string;
  /** Its project's folder. */
  readonly where?: string;
  readonly state: Stage['state'];
  readonly dot: string;
  readonly word: string;
  readonly slim: boolean;
  readonly steps: readonly CardStep[];
  readonly ask?: WaitingRow;
  /** What kind of work it is, or how far: a goal's rounds, its list, a scheduled task, a command in the background, its members. */
  readonly fact?: string;
  /** How far, as a share. */
  readonly share?: number;
  /** Tokens of this turn; of a goal, all it has used. */
  readonly tokens: number;
  /** It has gone on since then, and for so many seconds before that. */
  readonly since?: string;
  readonly before: number;
  readonly over?: string;
  /** Nothing is under way in it: since when. */
  readonly at?: string;
  /** As the stage has it. */
  readonly stops: boolean;
  /** Changes with each step that begins in it. */
  readonly sign: string;
  readonly said?: string;
  readonly files: number;
}

/** `live` and the others as for `stageOf`, which says how the session stands. */
export function cardOf(given: Parameters<typeof stageOf>[0] & { readonly session: string }): SessionCard {
  const { session, summary, doing, went, live, rows } = given;
  const stage = stageOf(given);
  const slim = stage.state === 'over';
  const goal = slim ? undefined : doing?.goal;
  const working = stage.nodes.filter((one) => one.kind === 'member' && one.member!.working);
  const own = live ? (doing?.lately ?? []).map(asCall) : [];
  const steps: CardStep[] = working.length > 0 ? working.flatMap((one) => (one.steps.length === 0 ? [] : [{ call: one.steps.at(-1)!, who: one.name }])).slice(0, 3) : own.length > 0 ? own.map((call) => ({ call })) : slim || doing?.behind === undefined ? [] : [{ call: behindStep(doing.behind) }];
  const { todo, members } = doing ?? {};
  const turns = goal?.budget.turns;
  const [fact, share]: [string | undefined, number?] =
    rows.length > 1
      ? [t('另有 {n} 项待处理', { n: rows.length - 1 })]
      : goal !== undefined
        ? [goalPill({ text: goal.text, budget: goal.budget, state: goal.state, from: 0 }, goal.used), turns !== undefined ? goal.used.turns / turns : goal.budget.tokens !== undefined ? goal.used.tokens / goal.budget.tokens : goal.used.minutes / goal.budget.minutes!]
        : live && todo !== undefined
          ? [t('待办 {done}/{all}', { done: todo.done, all: todo.all }), todo.done / todo.all]
          : (members?.working ?? 0) > 0
            ? [t('{n} 个成员', { n: stage.nodes.filter((one) => one.kind === 'member').length })]
            : doing?.turn?.by === 'schedule'
              ? [t('定时任务')]
              : !live && doing?.behind !== undefined
                ? [doing.jobs! > 1 ? t('{n} 条后台命令', { n: doing.jobs! }) : t('后台命令')]
                : [undefined];
  const ended = stage.over ?? summary?.last?.at;
  // Its time goes on while something does; of one that waits with nothing under way, when it came to that.
  const since = live ? stage.since : (doing?.behind?.began ?? (slim ? stage.since : undefined));
  return {
    key: session,
    title: called(summary),
    ...(summary === undefined || summary.project === '' ? {} : { where: folderName(summary.belongs ?? summary.project) }),
    state: stage.state,
    dot: stage.dot,
    word: stage.word,
    slim,
    steps,
    ...(rows[0] === undefined ? {} : { ask: rows[0] }),
    ...(fact === undefined ? {} : { fact }),
    ...(share === undefined || !Number.isFinite(share) ? {} : { share: Math.min(1, share) }),
    tokens: goal?.used.tokens ?? (live || slim ? stage.total : 0),
    ...(since === undefined ? {} : { since }),
    // An older service still at work does not say it.
    before: (goal?.worked as number | undefined) ?? 0,
    ...(ended === undefined || live ? {} : slim ? { over: ended } : since === undefined ? { at: ended } : {}),
    stops: stage.stops,
    sign: [...working.map((one) => one.steps.at(-1)?.id ?? ''), own.at(-1)?.id ?? ''].join(' '),
    ...(went?.said === undefined || !slim ? {} : { said: went.said }),
    files: slim ? (went?.files?.count ?? 0) : 0,
  } as SessionCard;
}

/** The least a card with its steps is wide. */
const FULL = 208;
const GAP = 12;
/** How wide the card with the result is, held against one with its steps (`styles/stage.css`). */
export const RESULT = 2.1;
/** The same of a member's or a session's card that is over; a session's title has to stand in it. */
export const [SLIM, SLIM_SESSION] = [0.46, 0.7];
/** What is asked for leave stands in its card whole, with what is to be known of it: that one is wider. */
export const asksLeave = (ask: WaitingRow | undefined): boolean => ask?.card?.kind === 'key';
export const shareOf = ({ slim, ask }: { readonly slim: boolean; readonly ask?: WaitingRow | undefined }, over = SLIM): number => (slim ? over : asksLeave(ask) ? 1.5 : 1);
/** Side by side while each has its room; else under each other. */
export function wayOf(width: number, shares: readonly number[]): 'across' | 'down' {
  const room = (width - GAP * (shares.length - 1)) / shares.reduce((sum, one) => sum + one, 0);
  return width >= 2 * FULL && (shares.length === 0 || room >= FULL) ? 'across' : 'down';
}

/** So many cards stand in the stage at once, those that are over first left out: they are told by their number. */
const MOST = 12;
export function shownOf(nodes: readonly StageNode[]): { readonly shown: readonly StageNode[]; readonly more: number } {
  if (nodes.length <= MOST) return { shown: nodes, more: 0 };
  const over = nodes.filter((one) => one.slim);
  const out = new Set(over.slice(0, nodes.length - MOST));
  return { shown: nodes.filter((one) => !out.has(one)), more: out.size };
}

/** What the bar's whole length stands for, and where on it the budget ends: at what the turn comes to when the rest is used. */
export function scaleOf(total: number, left: number | undefined): { readonly max: number; readonly mark?: number } {
  if (left === undefined) return { max: Math.max(1, total) };
  const mark = total + left;
  return { max: Math.max(1, mark * 1.15, total * 1.04), mark };
}
/** To two figures: what a hand sets on a bar is no more exact. */
const unitOf = (n: number): number => (n < 100 ? 1 : 10 ** (Math.floor(Math.log10(n)) - 1));
export const rounded = (n: number): number => Math.max(0, Math.round(n / unitOf(n)) * unitOf(n));
/** Keys move the end of the budget by this share of what the bar stands for, and always by what its figures show. */
const BY_KEY = 0.02;
export const nudged = (left: number, by: number, max: number): number => rounded(Math.max(0, left + by * Math.max(unitOf(left), max * BY_KEY)));
/** How strong each part of the bar is drawn, from the first to the last. */
export const inkOf = (at: number, of: number): number => (of <= 1 ? 82 : Math.round(82 - (56 * at) / Math.max(4, of - 1)));
